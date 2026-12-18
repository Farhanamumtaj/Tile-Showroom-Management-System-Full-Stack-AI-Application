
import { Router } from "express";
import crypto from "crypto";
import prisma from "../lib/prisma.js";
import { requireAuth } from "../auth.js";
import { geocodeDeliveryAddress, GeocodingError } from "../services/geocodingService.js";
import {
  calculateOrderPricing,
  PricingError,
} from "../services/pricingService.js";

const router = Router();

const QUOTATION_VALIDITY_MINUTES = 30;
const BRANCH_DISTANCE_TIE_KM = 1;

function distanceKm(a, b) {
  const radians = (value) => (value * Math.PI) / 180;
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

async function resolveBranchCandidates(address) {
  const pincode = String(address.pincode || "").trim();
  const serving = await prisma.branch.findMany({
    where: { isActive: true, servicePincodes: { has: pincode } },
    select: { id: true, code: true, latitude: true, longitude: true },
  });
  const usedFallback = serving.length === 0;
  const branches = usedFallback
    ? await prisma.branch.findMany({ where: { isActive: true }, select: { id: true, code: true, latitude: true, longitude: true } })
    : serving;

  if (!branches.length) throw new Error("No active branch is available for this delivery.");
  const location = branches.length > 1 ? await geocodeDeliveryAddress(address) : null;
  if (location && branches.some((branch) => !Number.isFinite(branch.latitude) || !Number.isFinite(branch.longitude))) {
    throw new Error("Every active branch needs valid coordinates for distance-based assignment.");
  }
  return { branches, location, usedFallback };
}

async function assignChatbotOrderStock(tx, order, quotationItems, branchContext) {
  // Aggregate stock requirements by product. Custom photo tile lines may
  // share a productId but have different upload customizations.
  const requiredByProduct = new Map();
  for (const item of quotationItems) {
    const quantity = Number(item.quantity ?? item.boxes);
    requiredByProduct.set(item.productId, (requiredByProduct.get(item.productId) || 0) + quantity);
  }
  const requiredItems = [...requiredByProduct.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  const productIds = requiredItems.map((item) => item.productId);
  const branches = await tx.branch.findMany({
    where: { id: { in: branchContext.branches.map((branch) => branch.id) }, isActive: true },
    include: {
      inventories: {
        where: { productId: { in: productIds } },
        select: { productId: true, onHand: true, reserved: true },
      },
    },
  });
  if (!branches.length) throw new Error("No active branch is available for this delivery.");

  const candidates = branches.map((branch) => {
    const inventoryMap = new Map(branch.inventories.map((row) => [row.productId, row]));
    const shortages = requiredItems.map((item) => {
      const available = Math.max(0, (inventoryMap.get(item.productId)?.onHand || 0) - (inventoryMap.get(item.productId)?.reserved || 0));
      return { productId: item.productId, requestedQuantity: item.quantity, availableQuantity: available, shortageQuantity: Math.max(0, item.quantity - available) };
    });
    const totalSurplus = shortages.reduce((sum, row) => sum + Math.max(0, row.availableQuantity - row.requestedQuantity), 0);
    const totalShortage = shortages.reduce((sum, row) => sum + row.shortageQuantity, 0);
    const branchLocation = branchContext.location && Number.isFinite(branch.latitude) && Number.isFinite(branch.longitude)
      ? { latitude: branch.latitude, longitude: branch.longitude } : null;
    return { branch, shortages, totalSurplus, totalShortage, canFulfil: totalShortage === 0, distance: branchContext.location && branchLocation ? distanceKm(branchContext.location, branchLocation) : null };
  });

  const eligible = candidates.filter((candidate) => candidate.canFulfil);
  const pool = eligible.length ? eligible : candidates;
  pool.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  const nearestDistance = pool[0].distance;
  const near = nearestDistance === null ? pool : pool.filter((candidate) => candidate.distance <= nearestDistance + BRANCH_DISTANCE_TIE_KM);
  near.sort((a, b) => eligible.length
    ? b.totalSurplus - a.totalSurplus || (a.distance ?? 0) - (b.distance ?? 0)
    : a.totalShortage - b.totalShortage || (a.distance ?? 0) - (b.distance ?? 0));
  const selected = near[0];

  await tx.order.update({
    where: { id: order.id },
    data: {
      branchId: selected.branch.id,
      status: selected.canFulfil ? "PENDING_PAYMENT" : "PENDING_STOCK",
      procurementStatus: selected.canFulfil ? "STOCK_RESERVED" : "REPLENISHMENT_REQUIRED",
    },
  });

  if (selected.canFulfil) {
    for (const item of requiredItems) {
      const quantity = item.quantity;
      const updated = await tx.branchInventory.updateMany({
        where: { branchId: selected.branch.id, productId: item.productId, onHand: { gte: quantity } },
        data: { reserved: { increment: quantity } },
      });
      if (updated.count !== 1) throw new Error("Branch stock changed while confirming this order. Please prepare a new quotation.");
      await tx.stockReservation.create({ data: { orderId: order.id, branchId: selected.branch.id, productId: item.productId, quantity, status: "ACTIVE" } });
      await tx.stockMovement.create({ data: { branchId: selected.branch.id, productId: item.productId, movementType: "RESERVED", quantity, referenceType: "ORDER", referenceId: order.id, notes: "Stock reserved for accepted chatbot quotation." } });
    }
  } else {
    for (const shortage of selected.shortages.filter((row) => row.shortageQuantity > 0)) {
      await tx.orderShortage.upsert({
        where: { orderId_productId: { orderId: order.id, productId: shortage.productId } },
        update: { branchId: selected.branch.id, requestedQuantity: shortage.requestedQuantity, availableQuantity: shortage.availableQuantity, shortageQuantity: shortage.shortageQuantity, status: "OPEN" },
        create: { orderId: order.id, branchId: selected.branch.id, productId: shortage.productId, requestedQuantity: shortage.requestedQuantity, availableQuantity: shortage.availableQuantity, shortageQuantity: shortage.shortageQuantity, status: "OPEN" },
      });
      await tx.stockMovement.create({ data: { branchId: selected.branch.id, productId: shortage.productId, movementType: "SHORTAGE_RECORDED", quantity: shortage.shortageQuantity, referenceType: "ORDER", referenceId: order.id, notes: "Shortage recorded from accepted chatbot quotation." } });
    }
  }
  return selected;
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
    category: item.product.category ?? null,
    size: `${item.product.w} x ${item.product.h} mm`,
    material: item.product.material ?? null,
    finish: item.product.finish ?? null,
    color: item.product.color ?? null,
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

function createComparison(items) {
  return {
    disclaimer:
      "These are simulated demonstration prices, not verified competitor quotations.",
    companies: [
      { name: "Company A", increase: 5 },
      { name: "Company B", increase: 8 },
      { name: "Company C", increase: 10 },
    ],
    products: items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      sumanPricePerSqft: item.pricePerSqft,
      competitors: [
        {
          company: "Company A",
          pricePerSqft: Number(
            (item.pricePerSqft * 1.05).toFixed(2)
          ),
        },
        {
          company: "Company B",
          pricePerSqft: Number(
            (item.pricePerSqft * 1.08).toFixed(2)
          ),
        },
        {
          company: "Company C",
          pricePerSqft: Number(
            (item.pricePerSqft * 1.10).toFixed(2)
          ),
        },
      ],
    })),
  };
}

function getDiscount(totalBoxes, subtotalAmount, negotiationRequested) {
  let discountType = "NONE";
  let discountRate = 0;

  if (totalBoxes >= 300 && totalBoxes <= 500) {
    discountType = "BULK_10";
    discountRate = 0.10;
  } else if (totalBoxes > 500) {
    discountType = "BULK_15";
    discountRate = 0.15;
  } else if (negotiationRequested) {
    discountType = "NEGOTIATION_1";
    discountRate = 0.01;
  }

  const discountAmount = Number(
    (subtotalAmount * discountRate).toFixed(2)
  );

  return {
    discountType,
    discountRate,
    discountAmount,
    totalAmount: Number(
      (subtotalAmount - discountAmount).toFixed(2)
    ),
  };
}

function formatQuotation(quotation) {
  return {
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
  };
}

// Create a pending quotation after the customer explicitly asks to negotiate.
router.post("/", requireAuth, async (req, res) => {
  try {
    const { items: requestedItems } = req.body;
    const items = Array.isArray(requestedItems)
      ? requestedItems
          .map((item) => ({
            productId: item.productId,
            boxes: Number(item.boxes),
          }))
          .filter(
            (item) =>
              typeof item.productId === "string" &&
              item.productId.trim() &&
              Number.isInteger(item.boxes) &&
              item.boxes > 0 &&
              item.boxes <= 9999
          )
      : [];

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: "No valid products were supplied for negotiation.",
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

    // This first quotation does not grant the negotiation discount.
    // Automatic bulk discounts are still calculated by the shared service.
    const pricing = await calculateOrderPricing(
      prisma,
      items,
      { negotiationEligible: false, customerId: customer.id }
    );

    const quotationItems = buildQuotationItems(pricing);

    const quotation = await prisma.quotation.create({
      data: {
        quotationNo: createQuotationNumber(),
        customerId: customer.id,
        source: "CHATBOT",
        items: quotationItems,
        totalBoxes: pricing.totalBoxes,
        subtotalAmount: pricing.subtotalAmount,
        discountAmount: pricing.discountAmount,
        discountRate: pricing.discountRate,
        discountType: pricing.discountType,
        totalAmount: pricing.totalAmount,
        status: "PENDING",
        expiresAt: new Date(
          Date.now() + QUOTATION_VALIDITY_MINUTES * 60 * 1000
        ),
      },
    });

    res.status(201).json({
      quotation: formatQuotation(quotation),
      comparison: createComparison(quotationItems),
      negotiationDiscountAvailable: pricing.totalBoxes < 300,
      message:
        "Your quotation and simulated competitor comparison are ready.",
    });
  } catch (error) {
    console.error("Negotiation quotation creation failed:", error);

    if (error instanceof PricingError) {
      return res.status(error.statusCode).json({
        error: error.message,
      });
    }

    res.status(500).json({
      error: "Unable to prepare your quotation.",
    });
  }
});

// Apply the negotiation discount after the customer explicitly insists.
router.post("/:id/request-discount", requireAuth, async (req, res) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { email: req.user.email },
    });

    if (!customer) {
      return res.status(404).json({
        error: "Customer account not found.",
      });
    }

    const quotation = await prisma.quotation.findFirst({
      where: {
        id: req.params.id,
        customerId: customer.id,
      },
    });

    if (!quotation) {
      return res.status(404).json({
        error: "Quotation not found.",
      });
    }

    if (quotation.status !== "PENDING") {
      return res.status(400).json({
        error: "This quotation can no longer be changed.",
      });
    }

    if (quotation.expiresAt <= new Date()) {
      await prisma.quotation.update({
        where: { id: quotation.id },
        data: { status: "EXPIRED" },
      });

      return res.status(400).json({
        error: "This quotation has expired. Please request a new one.",
      });
    }

    // Bulk discount always takes priority.
    // The 1% discount is available only below 300 total boxes.
    const discount = getDiscount(
      quotation.totalBoxes,
      quotation.subtotalAmount,
      true
    );

    const updated = await prisma.quotation.updateMany({
      where: {
        id: quotation.id,
        customerId: customer.id,
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
      data: {
        discountType: discount.discountType,
        discountRate: discount.discountRate,
        discountAmount: discount.discountAmount,
        totalAmount: discount.totalAmount,
      },
    });

    if (updated.count !== 1) {
      return res.status(409).json({
        error: "The quotation changed or expired. Please refresh it.",
      });
    }

    const updatedQuotation = await prisma.quotation.findUnique({
      where: { id: quotation.id },
    });

    res.json({
      quotation: formatQuotation(updatedQuotation),
      message:
        quotation.totalBoxes < 300
          ? "The 1% negotiation discount has been applied."
          : "Your automatic bulk discount already provides the applicable discount.",
    });
  } catch (error) {
    console.error("Negotiation discount request failed:", error);

    res.status(500).json({
      error: "Unable to update the quotation.",
    });
  }
});

// Accept the saved quotation and create the order.
router.post("/:id/accept", requireAuth, async (req, res) => {
  try {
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
        error: "Please add your delivery address before accepting the quotation.",
        needsAddress: true,
      });
    }

    let branchContext;
    try {
      branchContext = await resolveBranchCandidates(address);
    } catch (locationError) {
      const status = locationError instanceof GeocodingError ? locationError.statusCode : 503;
      return res.status(status).json({ error: locationError.message });
    }

    const result = await prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: {
          id: req.params.id,
          customerId: customer.id,
        },
      });

      if (!quotation) {
        return { error: "NOT_FOUND" };
      }

      if (quotation.status !== "PENDING") {
        return { error: "NOT_PENDING" };
      }

      if (quotation.expiresAt <= new Date()) {
        await tx.quotation.update({
          where: { id: quotation.id },
          data: { status: "EXPIRED" },
        });

        return { error: "EXPIRED" };
      }

      if (!Array.isArray(quotation.items) || quotation.items.length === 0) {
        return { error: "INVALID_ITEMS" };
      }

      // Validate product IDs, but use branch inventory (onHand - reserved)
      // as the stock authority instead of the legacy global Product.stock field.
      const quotedProductIds = [...new Set(quotation.items.map((item) => item.productId))];
      const existingProducts = await tx.product.findMany({
        where: { id: { in: quotedProductIds } },
        select: { id: true },
      });
      if (existingProducts.length !== quotedProductIds.length) {
        return { error: "PRODUCT_UNAVAILABLE" };
      }

      // Claim the quotation atomically to prevent duplicate acceptance.
      const claimed = await tx.quotation.updateMany({
        where: {
          id: quotation.id,
          customerId: customer.id,
          status: "PENDING",
          expiresAt: { gt: new Date() },
          orderId: null,
        },
        data: {
          status: "ACCEPTED",
          acceptedAt: new Date(),
        },
      });

      if (claimed.count !== 1) {
        return { error: "NOT_PENDING" };
      }

      const order = await tx.order.create({
        data: {
          customerId: customer.id,
          subtotalAmount: quotation.subtotalAmount,
          discountAmount: quotation.discountAmount,
          discountRate: quotation.discountRate,
          discountType: quotation.discountType,
          totalBoxes: quotation.totalBoxes,
          totalAmount: quotation.totalAmount,
          status: "PENDING_PAYMENT",
          deliveryAddress: address,
          notes: "Order created from an accepted chatbot quotation.",
          items: {
            create: quotation.items.map((item) => ({
              productId: item.productId,
              quantity: item.boxes,
              pricePerBox: item.pricePerBox,
              customization: item.customization || undefined,
            })),
          },
        },
      });

      const assignment = await assignChatbotOrderStock(tx, order, quotation.items, branchContext);

      const convertedQuotation = await tx.quotation.update({
        where: { id: quotation.id },
        data: {
          status: "CONVERTED",
          orderId: order.id,
        },
      });

      const completeOrder = await tx.order.findUnique({
        where: { id: order.id },
        include: {
          items: {
            include: { product: true },
          },
          quotation: true,
          branch: true,
          shortages: { include: { product: true } },
        },
      });

      return {
        order: completeOrder,
        quotation: convertedQuotation,
        assignment,
      };
    }, { isolationLevel: "Serializable" });

    if (result.error) {
      const errors = {
        NOT_FOUND: [404, "Quotation not found."],
        NOT_PENDING: [409, "This quotation has already been used."],
        EXPIRED: [400, "This quotation has expired. Please request a new one."],
        INVALID_ITEMS: [400, "The quotation contains invalid items."],
        PRODUCT_UNAVAILABLE: [400, "One or more products are no longer available."],
        INSUFFICIENT_STOCK: [
          400,
          `Only ${result.availableBoxes} boxes are currently available.`,
        ],
      };

      const [status, message] = errors[result.error] || [
        400,
        "Unable to accept this quotation.",
      ];

      return res.status(status).json({
        error: message,
      });
    }

    res.status(201).json({
      success: true,
      order: {
        id: result.order.id,
        status: result.order.status,
        total: result.order.totalAmount,
        subtotalAmount: result.order.subtotalAmount,
        discountAmount: result.order.discountAmount,
        discountRate: result.order.discountRate,
        discountType: result.order.discountType,
        totalBoxes: result.order.totalBoxes,
        quotationNo: result.quotation.quotationNo,
        branchName: result.order.branch?.name || null,
        shortages: (result.order.shortages || []).map((item) => ({
          productName: item.product?.name || "Product",
          requestedQuantity: item.requestedQuantity,
          availableQuantity: item.availableQuantity,
          shortageQuantity: item.shortageQuantity,
        })),
      },
      message: result.order.status === "PENDING_STOCK"
        ? `Quotation accepted. ${result.order.branch?.name || "The assigned branch"} needs replenishment before payment can be completed.`
        : `Quotation accepted. Stock is reserved at ${result.order.branch?.name || "the assigned branch"}; you can proceed to payment.`,
    });
  } catch (error) {
    console.error("Quotation acceptance failed:", error);

    const status = error instanceof GeocodingError ? error.statusCode : 500;
    res.status(status).json({
      error: error.message || "Unable to accept the quotation.",
    });
  }
});

export default router;
