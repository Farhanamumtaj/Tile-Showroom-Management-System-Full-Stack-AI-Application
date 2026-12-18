
export class PricingError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "PricingError";
    this.statusCode = statusCode;
  }
}

// Calculate tile coverage for one box.
export function getBoxCoverage(product) {
  if (product.productType && product.productType !== "TILE") return 0;
  const areaPerPiece =
    (product.w / 304.8) * (product.h / 304.8);

  return Number(
    (areaPerPiece * product.pcsPerBox).toFixed(2)
  );
}

// Calculate price per box.
export function getBoxPrice(product) {
  if (product.productType && product.productType !== "TILE") {
    const unitPrice = Number(product.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw new PricingError(`Invalid unit price for ${product.name}.`);
    }
    return Number(unitPrice.toFixed(2));
  }
  const coverage = getBoxCoverage(product);

  return Number(
    (coverage * product.pricePerSqft).toFixed(2)
  );
}

// Convert rupees to paise for accurate monetary arithmetic.
function toPaise(amount) {
  return Math.round(amount * 100);
}

// Convert paise back to rupees.
function toRupees(paise) {
  return Number((paise / 100).toFixed(2));
}

/**
 * Calculate authoritative pricing for an entire order.
 *
 * db:
 *   Prisma client or transaction client.
 *
 * requestedItems:
 *   [{ productId: "tile-id", boxes: 100 }]
 *
 * negotiationEligible:
 *   true only when the backend has authorized
 *   the chatbot negotiation discount.
 */
export async function calculateOrderPricing(
  db,
  requestedItems,
  { negotiationEligible = false, customerId = null } = {}
) {
  if (!Array.isArray(requestedItems) || !requestedItems.length) {
    throw new PricingError("Your order contains no products.");
  }

  // Combine ordinary duplicate products, but keep custom photo tiles separate
  // because each line may carry a different customer-owned image.
  const quantities = new Map();
  for (const item of requestedItems) {
    const productId = String(item.productId || "").trim();
    const boxes = Number(item.boxes);
    if (!productId || !Number.isInteger(boxes) || boxes <= 0 || boxes >= 10000) {
      throw new PricingError("Invalid product or quantity.");
    }
    const customUploadId = String(item.customization?.customTileUploadId || "").trim();
    const key = customUploadId ? `${productId}::${customUploadId}` : productId;
    const existing = quantities.get(key);
    const combined = (existing?.boxes || 0) + boxes;
    if (combined >= 10000) throw new PricingError("Maximum quantity per product is 9,999.");
    quantities.set(key, { productId, boxes: combined, customization: item.customization || null });
  }

  const productIds = [...new Set([...quantities.values()].map((entry) => entry.productId))];

  // Fetch authoritative product data from the database.
  const products = await db.product.findMany({
    where: {
      id: { in: productIds },
    },
  });

  const productMap = new Map(
    products.map((product) => [product.id, product])
  );

  if (productMap.size !== productIds.length) {
    throw new PricingError(
      "One or more selected products could not be found."
    );
  }

  const items = [];
  let totalBoxes = 0;
  let subtotalPaise = 0;

  for (const { productId, boxes, customization: suppliedCustomization } of quantities.values()) {
    const product = productMap.get(productId);

    let customization = suppliedCustomization || null;
    if (product.productType === "CUSTOM_TILE") {
      const uploadId = String(customization?.customTileUploadId || "").trim();
      if (!customerId || !uploadId || !db.customTileUpload) {
        throw new PricingError("Please upload a photo for your custom tile before checkout.");
      }
      const upload = await db.customTileUpload.findFirst({
        where: { id: uploadId, customerId },
        select: { id: true, fileName: true, mimeType: true },
      });
      if (!upload) {
        throw new PricingError("The custom tile photo is missing or does not belong to your account.");
      }
      customization = { customTileUploadId: upload.id, fileName: upload.fileName, mimeType: upload.mimeType };
    }

    // BranchInventory is the authoritative stock source; branch assignment
    // below validates the complete order against onHand - reserved.

    const pricePerBox = getBoxPrice(product);

    if (
      !Number.isFinite(pricePerBox) ||
      pricePerBox <= 0
    ) {
      throw new PricingError(
        `Invalid price for ${product.name}.`
      );
    }

    const lineTotalPaise =
      toPaise(pricePerBox) * boxes;

    const lineTotal = toRupees(lineTotalPaise);

    subtotalPaise += lineTotalPaise;
    if ((product.productType || "TILE") === "TILE") totalBoxes += boxes;

    items.push({
      productId: product.id,
      productName: product.name,
      quantity: boxes,
      pricePerBox,
      lineTotal,
      boxCoverageSqft: getBoxCoverage(product),
      unitLabel: product.unitLabel || "box",
      productType: product.productType || "TILE",
      customization,
      product,
    });
  }

  // Determine the discount.
  // Bulk discounts always take priority over negotiation.
  let discountType = "NONE";
  let discountRate = 0;

  if (totalBoxes >= 300 && totalBoxes <= 500) {
    discountType = "BULK_10";
    discountRate = 0.10;
  } else if (totalBoxes > 500) {
    discountType = "BULK_15";
    discountRate = 0.15;
  } else if (negotiationEligible) {
    discountType = "NEGOTIATION_1";
    discountRate = 0.01;
  }

  const discountPaise = Math.round(
    subtotalPaise * discountRate
  );

  const totalPaise = subtotalPaise - discountPaise;

  return {
    items,
    totalBoxes,

    subtotalAmount: toRupees(subtotalPaise),
    discountType,
    discountRate,
    discountAmount: toRupees(discountPaise),
    totalAmount: toRupees(totalPaise),

    currency: "INR",
  };
}
