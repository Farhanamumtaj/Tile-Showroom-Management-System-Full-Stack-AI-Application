
import prisma from "../lib/prisma.js";
import { calculateOrderPricing } from "../services/pricingService.js";

function getBoxCoverage(product) {
  const areaPerPiece =
    (product.w / 304.8) * (product.h / 304.8);

  return Number(
    (areaPerPiece * product.pcsPerBox).toFixed(2)
  );
}

function getBoxPrice(product) {
  return Number(
    (getBoxCoverage(product) * product.pricePerSqft).toFixed(2)
  );
}

// Tool 1: Search products
export async function searchTiles({
  style,
  room,
  maxPrice,
  coolOnly,
}) {
  const where = {};

  if (style) {
    where.styles = { has: style.toLowerCase() };
  }

  if (room) {
    where.uses = { has: room.toLowerCase() };
  }

  if (maxPrice !== undefined && maxPrice !== null) {
    where.pricePerSqft = {
      lte: Number(maxPrice),
    };
  }

  if (coolOnly) {
    where.cool = { gte: 4 };
  }

  const products = await prisma.product.findMany({
    where,
    take: 10,
  });

  return products.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    styles: p.styles,
    uses: p.uses,
    finish: p.finish,
    pricePerSqft: p.pricePerSqft,
    boxCoverageSqft: getBoxCoverage(p),
    pricePerBox: getBoxPrice(p),
    stock: p.stock,
    description: p.description,
  }));
}

// Tool 2: Check stock
export async function checkStock({
  productId,
  quantity,
}) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
  });

  if (!product) {
    return {
      available: false,
      message: "Product not found.",
    };
  }

  const qty = Number(quantity);

  if (!Number.isInteger(qty) || qty <= 0 || qty > 9999) {
    return {
      available: false,
      message: "Please enter a quantity between 1 and 9,999 boxes.",
    };
  }

  return {
    available: product.stock >= qty,
    productId: product.id,
    productName: product.name,
    requestedBoxes: qty,
    availableBoxes: product.stock,
  };
}

// Tool 3: Calculate price
export async function calculateBoxPrice({
  productId,
  quantity,
}) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
  });

  if (!product) {
    return { error: "Product not found." };
  }

  const qty = Number(quantity);

  if (!Number.isInteger(qty) || qty <= 0 || qty > 9999) {
    return {
      error: "Please enter a quantity between 1 and 9,999 boxes.",
    };
  }

  const coverage = getBoxCoverage(product);
  const price = getBoxPrice(product);

  return {
    productId: product.id,
    productName: product.name,
    quantity: qty,
    coveragePerBox: coverage,
    totalCoverage: Number((coverage * qty).toFixed(2)),
    pricePerBox: price,
    totalPrice: Number((price * qty).toFixed(2)),
    currency: "INR",
  };
}

// Tool 4: Prepare an order preview.
// The intent stores the undiscounted subtotal for compatibility
// with the order-confirmation validation in orders.js.
// Discount values are calculated by the shared pricing service.
export async function prepareOrderIntent({
  customerId,
  productId,
  quantity,
}) {
  const boxes = Number(quantity);

  if (
    !customerId ||
    typeof productId !== "string" ||
    !productId.trim() ||
    !Number.isInteger(boxes) ||
    boxes <= 0 ||
    boxes > 9999
  ) {
    return {
      error: "Please enter a valid product and a quantity between 1 and 9,999 boxes.",
    };
  }

  const product = await prisma.product.findUnique({
    where: { id: productId.trim() },
  });

  if (!product) {
    return { error: "Tile product not found." };
  }

  // Do not gate a preview on legacy Product.stock. BranchInventory is the
  // stock source of truth. The authenticated order-confirmation transaction
  // assigns a branch and either reserves the complete order or records an
  // unpaid PENDING_STOCK shortage without reserving partial stock.

  // Use the shared backend pricing service.
  // This applies automatic bulk discounts consistently.
  const pricing = await calculateOrderPricing(
    prisma,
    [{ productId: product.id, boxes }]
  );

  const item = pricing.items[0];

  // Expire old unconfirmed previews for this customer.
  await prisma.chatOrderIntent.updateMany({
    where: {
      customerId,
      status: "AWAITING_CONFIRMATION",
    },
    data: {
      status: "EXPIRED",
    },
  });

  // Store the original subtotal. orders.js uses this value
  // to validate the intent before creating the final order.
  const intent = await prisma.chatOrderIntent.create({
    data: {
      customerId,
      productId: product.id,
      quantity: boxes,
      totalAmount: pricing.subtotalAmount,
      status: "AWAITING_CONFIRMATION",
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    },
  });

  return {
    intentId: intent.id,
    productId: product.id,
    productName: product.name,
    quantity: boxes,
    boxCoverageSqft: item.boxCoverageSqft,
    pricePerBox: item.pricePerBox,

    // Pricing breakdown from the shared pricing service.
    subtotalAmount: pricing.subtotalAmount,
    discountType: pricing.discountType,
    discountRate: pricing.discountRate,
    discountAmount: pricing.discountAmount,
    totalAmount: pricing.totalAmount,

    currency: "INR",
    status: intent.status,
    expiresAt: intent.expiresAt,
    message: "Order preview created. Customer confirmation is required.",
  };
}
