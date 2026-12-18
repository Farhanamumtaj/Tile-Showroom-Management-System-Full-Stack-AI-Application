import prisma from "../../lib/prisma.js";
import { getBoxCoverage, getBoxPrice, calculateOrderPricing } from "../pricingService.js";
import { parseArea } from "../../tiles.js";

export async function estimateArea(productId, areaText, wastagePct = 10) {
  const product = await prisma.product.findUnique({ where: { id: productId } });
  if (!product) return { error: "Product not found." };
  if ((product.productType || "TILE") !== "TILE") return { error: "Area-based tile estimation is only available for tile products." };
  const areaSqft = parseArea(areaText);
  if (!areaSqft) return { error: "I couldn't understand the area. Please enter it as 10 x 12 ft or 120 sq ft." };
  const wastage = Math.min(25, Math.max(5, Number(wastagePct) || 10));
  const sqftPerPiece = (product.w / 304.8) * (product.h / 304.8);
  const sqftPerBox = getBoxCoverage(product);
  const piecesNeeded = Math.ceil((areaSqft * (1 + wastage / 100)) / sqftPerPiece);
  const boxes = Math.ceil(piecesNeeded / product.pcsPerBox);
  const pricePerBox = getBoxPrice(product);
  return {
    productId: product.id, name: product.name, areaSqft, wastagePct: wastage,
    piecesNeeded, boxes, pcsPerBox: product.pcsPerBox,
    coverageSqft: Number((boxes * sqftPerBox).toFixed(2)),
    pricePerBox, estimatedCost: Number((boxes * pricePerBox).toFixed(2)),
    sqftPerBox, currency: "INR",
  };
}

export async function estimateBoxesPrice(productId, boxes, customerId = null) {
  const count = Number(boxes);
  if (!Number.isInteger(count) || count < 1 || count > 9999) return { error: "Enter a box quantity between 1 and 9,999." };
  try {
    const pricing = await calculateOrderPricing(prisma, [{ productId, boxes: count }], { customerId });
    const item = pricing.items[0];
    return {
      productId, productName: item.productName, boxes: count,
      coveragePerBoxSqft: item.boxCoverageSqft,
      totalCoverageSqft: Number((item.boxCoverageSqft * count).toFixed(2)),
      pricePerBox: item.pricePerBox, ...pricing,
      items: pricing.items.map(({ product, ...safe }) => safe),
    };
  } catch (error) { return { error: error.message || "Unable to calculate price." }; }
}
