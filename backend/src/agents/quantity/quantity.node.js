import { askGroq, latestUserMessage, safeHistory } from "../groq.js";
import prisma from "../../lib/prisma.js";
import { estimateArea, estimateBoxesPrice } from "../../services/ai/pricing.service.js";
import { getBoxCoverage, getBoxPrice } from "../../services/pricingService.js";

async function resolveSelectedProduct(messages) {
  const text = messages.map((m) => m.content || "").join(" ").toLowerCase();
  const ids = [...text.matchAll(/\[\[([a-z0-9_-]+)\]\]/gi)].map((m) => m[1]);
  if (ids.length) {
    const p = await prisma.product.findUnique({ where: { id: ids.at(-1) } });
    if (p) return p;
  }
  const products = await prisma.product.findMany({ take: 100 });
  return products.find((p) => text.includes(p.name.toLowerCase())) || null;
}

function toSuggested(p) {
  const sqftPerBox = getBoxCoverage(p);
  return { id: p.id, name: p.name, size: `${p.w} x ${p.h} mm`, finish: p.finish, pricePerSqft: p.pricePerSqft,
    pcsPerBox: p.pcsPerBox, sqftPerBox, pricePerBox: Math.round(getBoxPrice(p)), coolRating: p.cool,
    styles: p.styles, use: p.uses, color: p.color, pattern: p.pattern, note: p.description };
}

export async function quantityNode(state) {
  const message = latestUserMessage(state.messages);
  const product = await resolveSelectedProduct(state.messages);
  if (!product) {
    const reply = await askGroq("You are a concise tile quantity estimator. Ask the customer to select a tile from the recommendations or provide its exact product name/ID, then give the room area. Reply in the customer's language. Do not guess a product or calculate without one.", safeHistory(state.messages));
    return { reply, suggested: [] };
  }
  const looksLikeArea = /\d\s*(?:x|by)\s*\d|sq\.?\s*ft|sqft|square\s+feet|sq\.?\s*m|sqm|m²|square\s+met(?:re|er)s?/i.test(message);
  const areaResult = looksLikeArea ? await estimateArea(product.id, message, 10) : { error: "No explicit area provided." };
  if (!areaResult.error) {
    const calc = { productId: areaResult.productId, name: areaResult.name, areaSqft: areaResult.areaSqft,
      wastagePct: areaResult.wastagePct, piecesNeeded: areaResult.piecesNeeded, boxes: areaResult.boxes,
      pcsPerBox: areaResult.pcsPerBox, coverageSqft: areaResult.coverageSqft, estimatedCost: areaResult.estimatedCost,
      layout: "straight" };
    const reply = await askGroq(
      `You are a tile quantity estimator. The application has already calculated the exact estimate. Explain it briefly in the customer's language. Do not change the numbers. Mention this is an estimate and final quantity should be checked with the installer.`,
      [...safeHistory(state.messages), { role: "user", content: `Verified calculation: ${JSON.stringify(calc)}. Explain this result.` }],
    );
    return { reply, calc, suggested: [toSuggested(product)] };
  }
  const boxMatch = message.match(/\b(\d{1,4})\s*(?:boxes|box)\b/i);
  if (boxMatch) {
    const estimate = await estimateBoxesPrice(product.id, Number(boxMatch[1]), state.customerId);
    if (!estimate.error) {
      const reply = await askGroq("Explain this verified tile box price estimate in the customer's language. Preserve every number exactly. Say that final discounts and stock are verified during checkout.",
        [...safeHistory(state.messages), { role: "user", content: JSON.stringify(estimate) }]);
      return { reply, suggested: [toSuggested(product)] };
    }
  }
  const reply = await askGroq("You are a tile quantity estimator. Ask the customer for the room area in square feet or dimensions such as 10 x 12 ft. Do not invent an estimate.", safeHistory(state.messages));
  return { reply, suggested: [toSuggested(product)] };
}
