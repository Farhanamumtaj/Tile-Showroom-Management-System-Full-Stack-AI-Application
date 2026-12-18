
import { Router } from "express";
import prisma from "../lib/prisma.js";
import { requireAuth } from "../auth.js";
import { sendTransactionalEmail } from "../services/emailService.js";
import Razorpay from "razorpay";
import crypto from "crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BranchAssignmentError,
} from "../services/branchAssignmentService.js";

import {
  geocodeDeliveryAddress,
  GeocodingError,
} from "../services/geocodingService.js";

import {
  calculateOrderPricing,
  PricingError,
} from "../services/pricingService.js";

const router = Router();

if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
  throw new Error("Razorpay API keys are missing from backend .env");
}

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const DISTANCE_TIE_THRESHOLD_KM = 1;

class PaymentReconciliationError extends Error {
  constructor(message) {
    super(message);
    this.name = "PaymentReconciliationError";
  }
}

function createQuotationNumber() {
  return `QT-${Date.now()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
}

function buildQuotationItems(pricing) {
  return pricing.items.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    category: item.product.category,
    size: `${item.product.w} x ${item.product.h} mm`,
    material: item.product.material,
    finish: item.product.finish,
    color: item.product.color,
    pcsPerBox: item.product.pcsPerBox,
    boxes: item.quantity,
    quantity: item.quantity,
    unitLabel: item.unitLabel || item.product.unitLabel || "box",
    productType: item.productType || item.product.productType || "TILE",
    boxCoverageSqft: item.boxCoverageSqft,
    pricePerBox: item.pricePerBox,
    lineTotal: item.lineTotal,
    customization: item.customization || null,
    pricePerSqft: item.product.pricePerSqft,
  }));
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;

  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    earthRadiusKm *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

function normalizeOrderItems(items) {
  const quantities = new Map();

  for (const item of items) {
    const quantity = Number(item.quantity);

    if (
      !item.productId ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0
    ) {
      throw new BranchAssignmentError(
        "Invalid product or quantity in order.",
        400
      );
    }

    quantities.set(
      item.productId,
      (quantities.get(item.productId) || 0) + quantity
    );
  }

  return quantities;
}

// Select the address lookup strategy before the transaction.
// If a PIN has no configured serving branch, all active branches become
// fallback candidates and the customer's verified address coordinates are
// required to choose the nearest one. A single possible branch needs no
// distance calculation.
async function getDeliveryLocationIfNeeded(address) {
  const pincode = String(address.pincode).trim();

  const servingBranches = await prisma.branch.findMany({
    where: {
      isActive: true,
      servicePincodes: { has: pincode },
    },
    select: { id: true },
  });

  const candidateBranches = servingBranches.length
    ? servingBranches
    : await prisma.branch.findMany({
        where: { isActive: true },
        select: { id: true },
      });

  if (candidateBranches.length === 0) {
    throw new BranchAssignmentError(
      "No active branch is currently available to fulfil this order.",
      503
    );
  }

  if (candidateBranches.length === 1) {
    return null;
  }

  return geocodeDeliveryAddress(address);
}

// Creates quotation and order in the same transaction.
async function createOrderWithQuotation(
  tx,
  {
    customerId,
    pricing,
    source,
    address,
    notes,
  }
) {
  const now = new Date();

  const quotation = await tx.quotation.create({
    data: {
      quotationNo: createQuotationNumber(),
      customerId,
      source,
      items: buildQuotationItems(pricing),
      totalBoxes: pricing.totalBoxes,
      subtotalAmount: pricing.subtotalAmount,
      discountAmount: pricing.discountAmount,
      discountRate: pricing.discountRate,
      discountType: pricing.discountType,
      totalAmount: pricing.totalAmount,
      status: "CONVERTED",
      acceptedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
    },
  });

  const order = await tx.order.create({
    data: {
      customerId,
      subtotalAmount: pricing.subtotalAmount,
      discountAmount: pricing.discountAmount,
      discountRate: pricing.discountRate,
      discountType: pricing.discountType,
      totalBoxes: pricing.totalBoxes,
      totalAmount: pricing.totalAmount,

      // Assignment determines whether this becomes PENDING_PAYMENT
      // or remains PENDING_STOCK.
      status: "PENDING_STOCK",
      procurementStatus: "CHECKING_STOCK",

      deliveryAddress: address,
      notes,

      items: {
        create: pricing.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          pricePerBox: item.pricePerBox,
          customization: item.customization || undefined,
        })),
      },
    },
  });

  await tx.quotation.update({
    where: { id: quotation.id },
    data: { orderId: order.id },
  });

  return tx.order.findUnique({
    where: { id: order.id },
    include: {
      items: {
        include: { product: true },
      },
      quotation: true,
      branch: true,
      shortages: {
        include: { product: true },
      },
    },
  });
}

// Select a serving branch, then either reserve the COMPLETE order
// or record the shortages. Never reserve only part of an order.
//
// This must run inside a Serializable Prisma transaction.
async function assignBranchOrRecordShortage(
  tx,
  order,
  address,
  deliveryLocation
) {
  const pincode = String(address.pincode).trim();

  const requiredStock = normalizeOrderItems(
    order.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
    }))
  );

  const productIds = [...requiredStock.keys()];

  const branchInclude = {
    inventories: {
      where: { productId: { in: productIds } },
      select: { productId: true, onHand: true, reserved: true },
    },
  };

  let branches = await tx.branch.findMany({
    where: {
      isActive: true,
      servicePincodes: { has: pincode },
    },
    include: branchInclude,
  });

  // FALLBACK: if no branch explicitly serves this PIN, compare every active
  // branch using the verified customer address and its available stock.
  // This is an intentional fallback, not a claim that the PIN is configured
  // in the branch's normal service area.
  const usedDistanceFallback = branches.length === 0;
  if (usedDistanceFallback) {
    branches = await tx.branch.findMany({
      where: { isActive: true },
      include: branchInclude,
    });
  }

  if (!branches.length) {
    throw new BranchAssignmentError(
      "No active branch is currently available to fulfil this order.",
      503
    );
  }

  const needsDistance = branches.length > 1;
  if (needsDistance) {
    if (
      !deliveryLocation ||
      !Number.isFinite(deliveryLocation.latitude) ||
      !Number.isFinite(deliveryLocation.longitude)
    ) {
      throw new BranchAssignmentError(
        "We could not determine your delivery location accurately. Please verify your full address and pincode."
      );
    }

    // Ignore branches without configured coordinates instead of pretending
    // their distance is zero. If all branches lack coordinates, fail safely.
    branches = branches.filter(
      (branch) =>
        Number.isFinite(branch.latitude) &&
        Number.isFinite(branch.longitude)
    );

    if (!branches.length) {
      throw new BranchAssignmentError(
        "Active branches need valid map coordinates before distance-based assignment can be used.",
        503
      );
    }
  }

  const candidates = branches.map((branch) => {
    const inventoryByProduct = new Map(
      branch.inventories.map((inventory) => [
        inventory.productId,
        inventory,
      ])
    );

    let canFulfil = true;
    let totalSurplus = 0;

    const shortages = [];

    for (const [productId, requestedQuantity] of requiredStock) {
      const inventory = inventoryByProduct.get(productId);
      const available = inventory
        ? Math.max(0, inventory.onHand - inventory.reserved)
        : 0;

      const shortage = Math.max(
        0,
        requestedQuantity - available
      );

      if (shortage > 0) {
        canFulfil = false;
      }

      totalSurplus += Math.max(
        0,
        available - requestedQuantity
      );

      shortages.push({
        productId,
        requestedQuantity,
        availableQuantity: available,
        shortageQuantity: shortage,
      });
    }

    const distanceKm =
      branches.length === 1 && !usedDistanceFallback
        ? null
        : deliveryLocation &&
            Number.isFinite(branch.latitude) &&
            Number.isFinite(branch.longitude)
          ? haversineKm(
              deliveryLocation.latitude,
              deliveryLocation.longitude,
              branch.latitude,
              branch.longitude
            )
          : null;

    return {
      branch,
      canFulfil,
      totalSurplus,
      shortages,
      distanceKm,
    };
  });

  const fullyEligible = candidates.filter(
    (candidate) => candidate.canFulfil
  );

  let selected;

  if (fullyEligible.length > 0) {
    // Prefer the nearest branch.
    fullyEligible.sort(
      (a, b) =>
        (a.distanceKm ?? 0) - (b.distanceKm ?? 0)
    );

    const nearestDistance = fullyEligible[0].distanceKm;

    const nearbyCandidates =
      nearestDistance === null
        ? fullyEligible
        : fullyEligible.filter(
            (candidate) =>
              candidate.distanceKm <=
              nearestDistance + DISTANCE_TIE_THRESHOLD_KM
          );

    // Within the 1 km band, prefer the higher remaining stock surplus.
    nearbyCandidates.sort(
      (a, b) =>
        b.totalSurplus - a.totalSurplus ||
        (a.distanceKm ?? 0) - (b.distanceKm ?? 0) ||
        a.branch.code.localeCompare(b.branch.code)
    );

    selected = nearbyCandidates[0];
  } else {
    // No branch can fulfil the complete order. Keep the order pending and
    // assign procurement to the nearest branch. If branches are within 1 km
    // of the nearest, prefer the branch that already has the greatest stock
    // coverage for this order (least total shortage).
    candidates.sort(
      (a, b) =>
        (a.distanceKm ?? 0) - (b.distanceKm ?? 0) ||
        a.branch.code.localeCompare(b.branch.code)
    );

    const nearestDistance = candidates[0].distanceKm;
    const nearbyCandidates =
      nearestDistance === null
        ? candidates
        : candidates.filter(
            (candidate) =>
              candidate.distanceKm <=
              nearestDistance + DISTANCE_TIE_THRESHOLD_KM
          );

    nearbyCandidates.sort(
      (a, b) =>
        a.shortages.reduce((sum, item) => sum + item.shortageQuantity, 0) -
          b.shortages.reduce((sum, item) => sum + item.shortageQuantity, 0) ||
        b.totalSurplus - a.totalSurplus ||
        (a.distanceKm ?? 0) - (b.distanceKm ?? 0) ||
        a.branch.code.localeCompare(b.branch.code)
    );

    selected = nearbyCandidates[0];
  }

  // Record the intended branch.
  await tx.order.update({
    where: { id: order.id },
    data: {
      branchId: selected.branch.id,
    },
  });

  if (!selected.canFulfil) {
    // Do not reserve any product when the complete order cannot be fulfilled.
    // Save only products that actually have a shortage.
    for (const shortage of selected.shortages) {
      if (shortage.shortageQuantity <= 0) continue;

      await tx.orderShortage.upsert({
        where: {
          orderId_productId: {
            orderId: order.id,
            productId: shortage.productId,
          },
        },
        update: {
          branchId: selected.branch.id,
          requestedQuantity: shortage.requestedQuantity,
          availableQuantity: shortage.availableQuantity,
          shortageQuantity: shortage.shortageQuantity,
          status: "OPEN",
        },
        create: {
          orderId: order.id,
          branchId: selected.branch.id,
          productId: shortage.productId,
          requestedQuantity: shortage.requestedQuantity,
          availableQuantity: shortage.availableQuantity,
          shortageQuantity: shortage.shortageQuantity,
          status: "OPEN",
        },
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "PENDING_STOCK",
        procurementStatus: "REPLENISHMENT_REQUIRED",
      },
    });

    await tx.stockMovement.createMany({
      data: selected.shortages
        .filter((item) => item.shortageQuantity > 0)
        .map((item) => ({
          branchId: selected.branch.id,
          productId: item.productId,
          movementType: "SHORTAGE_RECORDED",
          quantity: item.shortageQuantity,
          referenceType: "ORDER",
          referenceId: order.id,
          notes: "Customer order requires additional stock.",
        })),
    });

    return {
      branchId: selected.branch.id,
      branchName: selected.branch.name,
      branchCode: selected.branch.code,
      distanceKm: selected.distanceKm === null ? null : Number(selected.distanceKm.toFixed(2)),
      assignmentMethod: usedDistanceFallback ? "NEAREST_ACTIVE_BRANCH_FALLBACK" : "SERVICE_PIN_MATCH",
      status: "PENDING_STOCK",
      shortages: selected.shortages.filter(
        (item) => item.shortageQuantity > 0
      ),
    };
  }

  // Complete order can be fulfilled. Reserve every item.
  // Serializable transaction protects against concurrent checkout.
  for (const [productId, quantity] of requiredStock) {
    const inventoryUpdate = await tx.branchInventory.updateMany({
      where: {
        branchId: selected.branch.id,
        productId,
        onHand: { gte: quantity },
      },
      data: {
        reserved: {
          increment: quantity,
        },
      },
    });

    if (inventoryUpdate.count !== 1) {
      throw new BranchAssignmentError(
        "Stock changed while your order was being placed. Please try again."
      );
    }

    await tx.stockReservation.create({
      data: {
        orderId: order.id,
        branchId: selected.branch.id,
        productId,
        quantity,
        status: "ACTIVE",
      },
    });

    await tx.stockMovement.create({
      data: {
        branchId: selected.branch.id,
        productId,
        movementType: "RESERVED",
        quantity,
        referenceType: "ORDER",
        referenceId: order.id,
        notes: "Stock reserved for customer checkout.",
      },
    });
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      status: "PENDING_PAYMENT",
      procurementStatus: "NOT_REQUIRED",
    },
  });

  return {
    branchId: selected.branch.id,
    branchName: selected.branch.name,
    branchCode: selected.branch.code,
    distanceKm: selected.distanceKm === null ? null : Number(selected.distanceKm.toFixed(2)),
    assignmentMethod: usedDistanceFallback ? "NEAREST_ACTIVE_BRANCH_FALLBACK" : "SERVICE_PIN_MATCH",
    status: "PENDING_PAYMENT",
    shortages: [],
  };
}

function formatOrder(order, customer) {
  return {
    id: order.id,
    userEmail: customer.email,
    userName: customer.name,

    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.product.name,
      size: `${item.product.w} x ${item.product.h} mm`,
      boxes: item.quantity,
      pcsPerBox: item.product.pcsPerBox,
      productType: item.product.productType || "TILE",
      unitLabel: item.product.unitLabel || "box",
      customization: item.customization || null,
      pricePerBox: item.pricePerBox,
      lineTotal: Number(
        (item.quantity * item.pricePerBox).toFixed(2)
      ),
    })),

    subtotalAmount: order.subtotalAmount,
    discountAmount: order.discountAmount,
    discountRate: order.discountRate,
    discountType: order.discountType,
    totalBoxes: order.totalBoxes,
    total: order.totalAmount,

    quotationId: order.quotation?.id || null,
    quotationNo: order.quotation?.quotationNo || null,

    documents: {
      quotation: Boolean(order.quotation),
      paymentProof: order.payment?.status === "PAID",
      invoice: Boolean(order.invoice),
    },

    branch: order.branch
      ? {
          id: order.branch.id,
          name: order.branch.name,
          code: order.branch.code,
        }
      : null,

    shortages: (order.shortages || []).map((shortage) => ({
      productId: shortage.productId,
      productName: shortage.product?.name || null,
      requestedQuantity: shortage.requestedQuantity,
      availableQuantity: shortage.availableQuantity,
      shortageQuantity: shortage.shortageQuantity,
      status: shortage.status,
    })),

    procurementStatus: order.procurementStatus,
    address: order.deliveryAddress,
    notes: order.notes,
    status: order.status,
    deliveredAt: order.deliveredAt,
    createdAt: order.createdAt.toISOString(),

    message:
      order.status === "PENDING_STOCK"
        ? "Your order has been received. Some products require replenishment before payment can be completed."
        : order.status === "PENDING_PAYMENT"
          ? "Stock is reserved. You can proceed to payment."
          : null,
  };
}

function handleOrderError(error, res, defaultMessage) {
  if (error instanceof PricingError) {
    return res.status(error.statusCode).json({
      error: error.message,
    });
  }

  if (
    error instanceof BranchAssignmentError ||
    error instanceof GeocodingError
  ) {
    return res.status(error.statusCode).json({
      error: error.message,
    });
  }

  if (error.code === "P2034") {
    return res.status(409).json({
      error: "Stock availability changed during checkout. Please try again.",
    });
  }

  console.error(defaultMessage, error);

  return res.status(500).json({
    error: defaultMessage,
  });
}

// ----------------------------------------------------
// GET SAVED DELIVERY ADDRESS
// ----------------------------------------------------

router.get("/saved-address", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
      select: {
        name: true,
        phone: true,
        deliveryAddress: true,
      },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    res.json({
      name: customer.deliveryAddress?.name || customer.name || "",
      phone: customer.deliveryAddress?.phone || customer.phone || "",
      line: customer.deliveryAddress?.line || "",
      city: customer.deliveryAddress?.city || "",
      pincode: customer.deliveryAddress?.pincode || "",
    });
  } catch (error) {
    console.error("Fetching saved address failed:", error);

    res.status(500).json({
      error: "Unable to fetch saved address.",
    });
  }
});

// ----------------------------------------------------
// PRIVATE CUSTOM PHOTO TILE UPLOADS
// ----------------------------------------------------

const ordersDir = path.dirname(fileURLToPath(import.meta.url));
const privateTileUploadDir = path.resolve(ordersDir, "../../private-uploads/custom-tiles");
const MAX_CUSTOM_TILE_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_CUSTOM_TILE_MIME = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);

router.post("/custom-tile-upload", requireAuth, async (req, res) => {
  let storageKey;
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
      select: { id: true },
    });
    if (!customer) return res.status(404).json({ error: "Customer account not found." });

    const mimeType = String(req.body?.mimeType || "").toLowerCase();
    const extension = ALLOWED_CUSTOM_TILE_MIME.get(mimeType);
    const base64 = String(req.body?.base64 || "");
    const originalName = String(req.body?.fileName || "custom-tile-image").slice(0, 120);
    if (!extension || !base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      return res.status(400).json({ error: "Upload a JPEG, PNG, or WebP image." });
    }

    const buffer = Buffer.from(base64, "base64");
    if (!buffer.length || buffer.length > MAX_CUSTOM_TILE_IMAGE_BYTES) {
      return res.status(413).json({ error: "Image must be smaller than 5 MB." });
    }
    // Check file signatures rather than trusting the supplied MIME type.
    const signatures = {
      "image/jpeg": buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
      "image/png": buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "image/webp": buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP",
    };
    if (!signatures[mimeType]) return res.status(400).json({ error: "The uploaded file content does not match its image type." });

    await fs.mkdir(privateTileUploadDir, { recursive: true });
    storageKey = `${crypto.randomBytes(24).toString("hex")}${extension}`;
    await fs.writeFile(path.join(privateTileUploadDir, storageKey), buffer, { flag: "wx", mode: 0o600 });

    const upload = await prisma.customTileUpload.create({
      data: { customerId: customer.id, fileName: path.basename(originalName), mimeType, sizeBytes: buffer.length, storageKey },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
    });
    return res.status(201).json({ upload });
  } catch (error) {
    if (storageKey) await fs.unlink(path.join(privateTileUploadDir, storageKey)).catch(() => {});
    console.error("Custom tile upload failed:", error.message);
    return res.status(500).json({ error: "Unable to save the custom tile image." });
  }
});

router.get("/custom-tile-upload/:id", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({ where: { email: req.user.email }, select: { id: true } });
    const upload = await prisma.customTileUpload.findFirst({
      where: req.user.admin ? { id: req.params.id } : { id: req.params.id, customerId: customer?.id || "" },
    });
    if (!upload) return res.status(404).end();
    const filePath = path.join(privateTileUploadDir, upload.storageKey);
    await fs.access(filePath);
    res.setHeader("Content-Type", upload.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.sendFile(filePath);
  } catch {
    return res.status(404).end();
  }
});

// ----------------------------------------------------
// CREATE NORMAL CART ORDER
// ----------------------------------------------------

router.post("/", requireAuth, async (req, res) => {
  try {
    const { items, address = {}, notes = "" } = req.body;

    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({
        error: "Your cart is empty.",
      });
    }

    if (
      !address.name ||
      !address.phone ||
      !address.line ||
      !address.city ||
      !address.pincode
    ) {
      return res.status(400).json({
        error: "Please fill in the full delivery address and phone number.",
      });
    }

    const savedAddress = {
      name: String(address.name).trim(),
      phone: String(address.phone).trim(),
      line: String(address.line).trim(),
      city: String(address.city).trim(),
      pincode: String(address.pincode).replace(/\s/g, ""),
    };

    if (!/^[1-9]\d{5}$/.test(savedAddress.pincode)) {
      return res.status(400).json({
        error: "Please enter a valid 6-digit Indian PIN code.",
      });
    }

    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer account not found. Please sign in again.",
      });
    }

    // Geocoding is skipped when only one branch serves this PIN.
    const deliveryLocation =
      await getDeliveryLocationIfNeeded(savedAddress);

    const result = await prisma.$transaction(
      async (tx) => {
        const pricing = await calculateOrderPricing(
          tx,
          items,
          { negotiationEligible: false, customerId: customer.id }
        );

        const updatedCustomer = await tx.customer.update({
          where: { id: customer.id },
          data: {
            name: savedAddress.name,
            phone: savedAddress.phone,
            address: savedAddress.line,
            deliveryAddress: savedAddress,
          },
        });

        const order = await createOrderWithQuotation(tx, {
          customerId: customer.id,
          pricing,
          source: "CART",
          address: savedAddress,
          notes: String(notes ?? "").slice(0, 500),
        });

        await assignBranchOrRecordShortage(
          tx,
          order,
          savedAddress,
          deliveryLocation
        );

        const finalOrder = await tx.order.findUnique({
          where: { id: order.id },
          include: {
            items: { include: { product: true } },
            quotation: true,
            branch: true,
            payment: true,
            invoice: true,
            shortages: { include: { product: true } },
          },
        });

        return {
          order: finalOrder,
          updatedCustomer,
        };
      },
      {
        isolationLevel: "Serializable",
      }
    );

    void sendTransactionalEmail(result.updatedCustomer.id, `Order received · ${result.order.id}`, `Hello {{name}},\n\nWe have received your order ${result.order.id}. Current status: ${result.order.status}. You can view progress in My Orders.\n\nSuman Trading Company, Madurai.`);
    res.status(201).json(
      formatOrder(result.order, result.updatedCustomer)
    );
  } catch (error) {
    return handleOrderError(
      error,
      res,
      "Unable to create order."
    );
  }
});

// ----------------------------------------------------
// SAVE CHATBOT DELIVERY ADDRESS
// ----------------------------------------------------

router.post("/delivery-address", requireAuth, async (req, res) => {
  try {
    const clean = (value) => String(value ?? "").trim();

    const name = clean(req.body.name);
    const line = clean(req.body.line);
    const city =
      clean(req.body.city) ||
      clean(req.body.line).split(",").pop().trim();

    const pincode = clean(req.body.pincode).replace(/\s/g, "");

    const phone = clean(req.body.phone)
      .replace(/[\s+-]/g, "")
      .replace(/^91(?=\d{10}$)/, "");

    if (name.length < 2) {
      return res.status(400).json({
        error: "Please enter your full name.",
      });
    }

    if (line.length < 5) {
      return res.status(400).json({
        error: "Please enter your full delivery address.",
      });
    }

    if (!/^[1-9]\d{5}$/.test(pincode)) {
      return res.status(400).json({
        error: "Pincode must be 6 digits.",
      });
    }

    if (!/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({
        error: "Phone must be a 10-digit Indian mobile number.",
      });
    }

    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer account not found.",
      });
    }

    await prisma.customer.update({
      where: { id: customer.id },
      data: {
        phone,
        address: line,
        deliveryAddress: {
          name,
          phone,
          line,
          city,
          pincode,
        },
      },
    });

    res.json({ success: true });
  } catch (error) {
    console.error("Saving delivery address failed:", error);

    res.status(500).json({
      error: "Unable to save delivery details.",
    });
  }
});

// ----------------------------------------------------
// CONFIRM CHATBOT ORDER
// ----------------------------------------------------

router.post("/confirm-chat-order", requireAuth, async (req, res) => {
  try {
    const { intentId } = req.body;

    if (!intentId) {
      return res.status(400).json({
        error: "Order preview ID is missing.",
      });
    }

    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer account not found.",
      });
    }

    const address = customer.deliveryAddress;

    if (
      !address?.name ||
      !address?.phone ||
      !address?.line ||
      !address?.city ||
      !address?.pincode
    ) {
      return res.status(400).json({
        error: "Please add your delivery address before confirming your order.",
        needsAddress: true,
      });
    }

    const normalizedAddress = {
      name: String(address.name).trim(),
      phone: String(address.phone).trim(),
      line: String(address.line).trim(),
      city: String(address.city).trim(),
      pincode: String(address.pincode).replace(/\s/g, ""),
    };

    if (!/^[1-9]\d{5}$/.test(normalizedAddress.pincode)) {
      return res.status(400).json({
        error: "Please update your delivery PIN code.",
        needsAddress: true,
      });
    }

    const deliveryLocation =
      await getDeliveryLocationIfNeeded(normalizedAddress);

    const result = await prisma.$transaction(
      async (tx) => {
        const intent = await tx.chatOrderIntent.findFirst({
          where: {
            id: intentId,
            customerId: customer.id,
          },
        });

        if (!intent) {
          return { error: "ORDER_PREVIEW_NOT_FOUND" };
        }

        if (intent.status !== "AWAITING_CONFIRMATION") {
          return { error: "ORDER_PREVIEW_ALREADY_USED" };
        }

        if (intent.expiresAt <= new Date()) {
          await tx.chatOrderIntent.update({
            where: { id: intent.id },
            data: { status: "EXPIRED" },
          });

          return { error: "ORDER_PREVIEW_EXPIRED" };
        }

        const pricing = await calculateOrderPricing(
          tx,
          [
            {
              productId: intent.productId,
              boxes: intent.quantity,
            },
          ],
          { negotiationEligible: false }
        );

        if (
          Math.abs(
            pricing.subtotalAmount - intent.totalAmount
          ) > 0.01
        ) {
          await tx.chatOrderIntent.update({
            where: { id: intent.id },
            data: { status: "PRICE_CHANGED" },
          });

          return { error: "ORDER_PRICE_CHANGED" };
        }

        const claimed = await tx.chatOrderIntent.updateMany({
          where: {
            id: intent.id,
            customerId: customer.id,
            status: "AWAITING_CONFIRMATION",
            expiresAt: { gt: new Date() },
          },
          data: {
            status: "CONFIRMED",
          },
        });

        if (claimed.count !== 1) {
          return { error: "ORDER_PREVIEW_ALREADY_USED" };
        }

        const order = await createOrderWithQuotation(tx, {
          customerId: customer.id,
          pricing,
          source: "CHATBOT",
          address: normalizedAddress,
          notes: "Order created through tile advisor chatbot.",
        });

        await assignBranchOrRecordShortage(
          tx,
          order,
          normalizedAddress,
          deliveryLocation
        );

        const finalOrder = await tx.order.findUnique({
          where: { id: order.id },
          include: {
            items: { include: { product: true } },
            quotation: true,
            branch: true,
            payment: true,
            invoice: true,
            shortages: { include: { product: true } },
          },
        });

        return { order: finalOrder };
      },
      {
        isolationLevel: "Serializable",
      }
    );

    if (result.error) {
      const errors = {
        ORDER_PREVIEW_NOT_FOUND: [
          404,
          "Order preview not found.",
        ],
        ORDER_PREVIEW_ALREADY_USED: [
          400,
          "This order preview has already been used.",
        ],
        ORDER_PREVIEW_EXPIRED: [
          400,
          "Your order preview has expired. Please request a new one.",
        ],
        ORDER_PRICE_CHANGED: [
          409,
          "The product price has changed. Please request a new order preview.",
        ],
      };

      const [status, message] = errors[result.error] || [
        400,
        "Unable to confirm this order preview.",
      ];

      return res.status(status).json({
        error: message,
        invalidPreview: true,
      });
    }

    void sendTransactionalEmail(customer.id, `Order received · ${result.order.id}`, `Hello {{name}},\n\nWe have received your order ${result.order.id}. Current status: ${result.order.status}. You can view progress in My Orders.\n\nSuman Trading Company, Madurai.`);
    res.status(201).json({
      ...formatOrder(result.order, customer),
      message:
        result.order.status === "PENDING_STOCK"
          ? "Your order has been received. We will arrange the unavailable stock before payment."
          : "Stock is reserved. You can now proceed to payment.",
    });
  } catch (error) {
    return handleOrderError(
      error,
      res,
      "Unable to confirm your order."
    );
  }
});

// ----------------------------------------------------
// GET QUOTATION
// ----------------------------------------------------

router.get("/quotations/:id", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    const quotation = await prisma.quotation.findFirst({
      where: {
        id: req.params.id,
        customerId: customer.id,
      },
      include: {
        customer: true,
      },
    });

    if (!quotation) {
      return res.status(404).json({
        error: "Quotation not found.",
      });
    }

    res.json({
      quotation: {
        id: quotation.id,
        quotationNo: quotation.quotationNo,
        items: quotation.items,
        totalBoxes: quotation.totalBoxes,
        subtotalAmount: quotation.subtotalAmount,
        discountAmount: quotation.discountAmount,
        discountRate: quotation.discountRate,
        discountType: quotation.discountType,
        totalAmount: quotation.totalAmount,
        status: quotation.status,
        expiresAt: quotation.expiresAt,
        acceptedAt: quotation.acceptedAt,
        createdAt: quotation.createdAt,
      },
      customer: {
        name: quotation.customer.name,
        email: quotation.customer.email,
        phone: quotation.customer.phone,
        deliveryAddress: quotation.customer.deliveryAddress,
      },
    });
  } catch (error) {
    console.error("Fetching quotation failed:", error);

    res.status(500).json({
      error: "Unable to fetch quotation.",
    });
  }
});

// ----------------------------------------------------
// GET PAYMENT PROOF
// ----------------------------------------------------

router.get("/:id/payment-proof", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    const order = await prisma.order.findFirst({
      where: {
        id: req.params.id,
        customerId: customer.id,
      },
      include: {
        payment: true,
        quotation: true,
      },
    });

    if (!order) {
      return res.status(404).json({
        error: "Order not found.",
      });
    }

    if (
      order.status !== "PAID" &&
      order.status !== "DELIVERED"
    ) {
      return res.status(409).json({
        error: "Payment proof is available after payment has been verified.",
      });
    }

    if (
      !order.payment ||
      order.payment.status !== "PAID" ||
      !order.payment.razorpayPaymentId
    ) {
      return res.status(409).json({
        error: "Verified payment details are not available.",
      });
    }

    res.json({
      paymentProof: {
        orderId: order.id,
        quotationNo: order.quotation?.quotationNo || null,
        paymentStatus: order.payment.status,
        paymentAmount: order.payment.amount,
        currency: "INR",
        razorpayOrderId: order.payment.razorpayOrderId,
        razorpayPaymentId: order.payment.razorpayPaymentId,
        orderDate: order.createdAt,
        verified: true,
      },
      customer: {
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
      },
    });
  } catch (error) {
    console.error("Fetching payment proof failed:", error);

    res.status(500).json({
      error: "Unable to fetch payment proof.",
    });
  }
});

// ----------------------------------------------------
// GET INVOICE
// ----------------------------------------------------

router.get("/:id/invoice", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        orderId: req.params.id,
        order: {
          customerId: customer.id,
          deliveredAt: { not: null },
        },
      },
      include: {
        order: {
          include: {
            items: {
              include: { product: true },
            },
            payment: true,
            customer: true,
            quotation: true,
            branch: true,
            shortages: {
              include: { product: true },
            },
          },
        },
      },
    });

    if (!invoice) {
      return res.status(404).json({
        error: "Invoice is available after your order has been delivered.",
      });
    }

    res.json({
      invoiceNo: invoice.invoiceNo,
      invoiceDate: invoice.invoiceDate,
      amount: invoice.amount,
      order: formatOrder(invoice.order, invoice.order.customer),
      payment: {
        status: invoice.order.payment?.status,
        razorpayPaymentId:
          invoice.order.payment?.razorpayPaymentId,
      },
    });
  } catch (error) {
    console.error("Fetching invoice failed:", error);

    res.status(500).json({
      error: "Unable to fetch invoice.",
    });
  }
});

// ----------------------------------------------------
// GET CUSTOMER ORDERS
// ----------------------------------------------------

router.get("/mine", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.json([]);
    }

    const orders = await prisma.order.findMany({
      where: { customerId: customer.id },
      include: {
        items: {
          include: { product: true },
        },
        quotation: true,
        payment: true,
        invoice: true,
        branch: true,
        shortages: {
          include: { product: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json(
      orders.map((order) => formatOrder(order, customer))
    );
  } catch (error) {
    console.error("Fetching orders failed:", error);

    res.status(500).json({
      error: "Unable to fetch orders.",
    });
  }
});

// ----------------------------------------------------
// VERIFY RAZORPAY PAYMENT AND CONSUME RESERVATION
// ----------------------------------------------------

router.post("/verify-payment", requireAuth, async (req, res) => {
  try {
    const {
      localOrderId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      !localOrderId ||
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({
        error: "Missing payment verification details.",
      });
    }

    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    const payment = await prisma.payment.findUnique({
      where: { orderId: localOrderId },
      include: { order: true },
    });

    if (
      !payment ||
      payment.order.customerId !== customer.id ||
      payment.razorpayOrderId !== razorpay_order_id
    ) {
      return res.status(400).json({
        error: "Payment or order details do not match.",
      });
    }

    if (
      payment.status === "PAID" &&
      payment.razorpayPaymentId === razorpay_payment_id
    ) {
      return res.json({
        success: true,
        message: "Payment already verified.",
        orderId: localOrderId,
      });
    }

    if (payment.order.status !== "PENDING_PAYMENT") {
      return res.status(400).json({
        error: "This order is not ready for payment.",
      });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const expectedBuffer = Buffer.from(expectedSignature, "hex");
    const receivedBuffer = Buffer.from(razorpay_signature, "hex");

    if (
      expectedBuffer.length !== receivedBuffer.length ||
      !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
    ) {
      return res.status(400).json({
        error: "Invalid payment signature.",
      });
    }

    const razorpayPayment = await razorpay.payments.fetch(
      razorpay_payment_id
    );

    const expectedAmount = Math.round(
      Number(payment.amount) * 100
    );

    if (
      razorpayPayment.order_id !== razorpay_order_id ||
      razorpayPayment.status !== "captured" ||
      razorpayPayment.amount !== expectedAmount ||
      razorpayPayment.currency !== "INR"
    ) {
      return res.status(400).json({
        error: "Payment is not successfully captured.",
      });
    }

    const transactionResult = await prisma.$transaction(
      async (tx) => {
        const currentPayment = await tx.payment.findUnique({
          where: { orderId: localOrderId },
          include: { order: true },
        });

        if (!currentPayment) {
          throw new PaymentReconciliationError(
            "Payment record is missing."
          );
        }

        if (
          currentPayment.status === "PAID" &&
          currentPayment.razorpayPaymentId === razorpay_payment_id
        ) {
          return { alreadyPaid: true };
        }

        if (
          currentPayment.status !== "PENDING" ||
          currentPayment.order.status !== "PENDING_PAYMENT"
        ) {
          throw new PaymentReconciliationError(
            "Order payment status changed during verification."
          );
        }

        const orderItems = await tx.orderItem.findMany({
          where: { orderId: localOrderId },
        });

        const reservations = await tx.stockReservation.findMany({
          where: {
            orderId: localOrderId,
            status: "ACTIVE",
          },
        });

        const required = new Map();

        for (const item of orderItems) {
          required.set(
            item.productId,
            (required.get(item.productId) || 0) + item.quantity
          );
        }

        const reserved = new Map();

        for (const reservation of reservations) {
          reserved.set(
            reservation.productId,
            (reserved.get(reservation.productId) || 0) +
              reservation.quantity
          );
        }

        if (
          required.size !== reserved.size ||
          [...required].some(
            ([productId, quantity]) =>
              reserved.get(productId) !== quantity
          )
        ) {
          throw new PaymentReconciliationError(
            "Active stock reservations do not match the order. Payment requires manual reconciliation."
          );
        }

        if (!reservations.length) {
          throw new PaymentReconciliationError(
            "No active stock reservations were found for this order."
          );
        }

        for (const reservation of reservations) {
          const inventoryUpdate =
            await tx.branchInventory.updateMany({
              where: {
                branchId: reservation.branchId,
                productId: reservation.productId,
                onHand: { gte: reservation.quantity },
                reserved: { gte: reservation.quantity },
              },
              data: {
                onHand: {
                  decrement: reservation.quantity,
                },
                reserved: {
                  decrement: reservation.quantity,
                },
              },
            });

          if (inventoryUpdate.count !== 1) {
            throw new PaymentReconciliationError(
              `Unable to consume reserved inventory for product ${reservation.productId}.`
            );
          }

          await tx.stockReservation.update({
            where: { id: reservation.id },
            data: { status: "CONSUMED" },
          });

          await tx.stockMovement.create({
            data: {
              branchId: reservation.branchId,
              productId: reservation.productId,
              movementType: "SALE",
              quantity: reservation.quantity,
              referenceType: "ORDER",
              referenceId: localOrderId,
              notes: "Reserved inventory consumed after verified payment.",
            },
          });
        }

        await tx.payment.update({
          where: { orderId: localOrderId },
          data: {
            razorpayPaymentId: razorpay_payment_id,
            status: "PAID",
          },
        });

        await tx.order.update({
          where: { id: localOrderId },
          data: { status: "PAID" },
        });

        return { alreadyPaid: false };
      },
      {
        isolationLevel: "Serializable",
      }
    );

    if (!transactionResult.alreadyPaid) void sendTransactionalEmail(payment.order.customerId, `Payment confirmed · ${localOrderId}`, `Hello {{name}},\n\nYour payment for order ${localOrderId} has been verified successfully. Thank you for shopping with Suman Trading Company.`);
    res.json({
      success: true,
      message: transactionResult.alreadyPaid
        ? "Payment already verified."
        : "Payment verified successfully.",
      orderId: localOrderId,
    });
  } catch (error) {
    console.error("Payment verification failed:", error);

    if (error instanceof PaymentReconciliationError) {
      return res.status(409).json({
        error: error.message,
        contactSupport: true,
      });
    }

    if (error.code === "P2034") {
      return res.status(409).json({
        error: "Payment was captured, but inventory verification encountered a conflict. Please contact support.",
        contactSupport: true,
      });
    }

    res.status(500).json({
      error: "Unable to verify payment. Contact support if money was deducted.",
    });
  }
});

// ----------------------------------------------------
// CREATE RAZORPAY PAYMENT ORDER
// ----------------------------------------------------

router.post("/:id/payment", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer not found.",
      });
    }

    const order = await prisma.order.findFirst({
      where: {
        id: req.params.id,
        customerId: customer.id,
      },
      include: {
        items: true,
      },
    });

    if (!order) {
      return res.status(404).json({
        error: "Order not found.",
      });
    }

    // Pending-stock orders cannot initiate payment.
    if (order.status !== "PENDING_PAYMENT") {
      return res.status(409).json({
        error:
          order.status === "PENDING_STOCK"
            ? "Your order is waiting for stock replenishment. Payment will be available after stock is reserved."
            : "This order is not awaiting payment.",
      });
    }

    if (!order.branchId) {
      return res.status(409).json({
        error: "No branch has been assigned to this order.",
      });
    }

    const reservations = await prisma.stockReservation.findMany({
      where: {
        orderId: order.id,
        status: "ACTIVE",
      },
    });

    const required = new Map();

    for (const item of order.items) {
      required.set(
        item.productId,
        (required.get(item.productId) || 0) + item.quantity
      );
    }

    const reserved = new Map();

    for (const reservation of reservations) {
      reserved.set(
        reservation.productId,
        (reserved.get(reservation.productId) || 0) +
          reservation.quantity
      );
    }

    if (
      required.size !== reserved.size ||
      [...required].some(
        ([productId, quantity]) =>
          reserved.get(productId) !== quantity
      )
    ) {
      return res.status(409).json({
        error: "Complete stock reservation is not available. Payment cannot be initiated.",
      });
    }

    const amountInPaise = Math.round(
      Number(order.totalAmount) * 100
    );

    if (
      !Number.isSafeInteger(amountInPaise) ||
      amountInPaise < 100
    ) {
      return res.status(400).json({
        error: "Invalid payment amount.",
      });
    }

    const existingPayment = await prisma.payment.findUnique({
      where: { orderId: order.id },
    });

    if (
      existingPayment?.status === "PENDING" &&
      existingPayment.razorpayOrderId
    ) {
      return res.json({
        keyId: process.env.RAZORPAY_KEY_ID,
        razorpayOrderId: existingPayment.razorpayOrderId,
        amount: amountInPaise,
        currency: "INR",
        localOrderId: order.id,
      });
    }

    const razorpayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: "INR",
      receipt: order.id,
      notes: {
        localOrderId: order.id,
      },
    });

    await prisma.payment.upsert({
      where: { orderId: order.id },
      update: {
        razorpayOrderId: razorpayOrder.id,
        razorpayPaymentId: null,
        amount: order.totalAmount,
        status: "PENDING",
      },
      create: {
        orderId: order.id,
        razorpayOrderId: razorpayOrder.id,
        amount: order.totalAmount,
        status: "PENDING",
      },
    });

    res.json({
      keyId: process.env.RAZORPAY_KEY_ID,
      razorpayOrderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      localOrderId: order.id,
    });
  } catch (error) {
    console.error("Razorpay order creation failed:", error);

    res.status(500).json({
      error: "Unable to initiate payment.",
    });
  }
});

export default router;
