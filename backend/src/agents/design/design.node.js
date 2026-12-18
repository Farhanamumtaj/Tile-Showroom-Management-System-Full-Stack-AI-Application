import { askGroq, latestUserMessage, safeHistory } from "../groq.js";
import { searchProductsForDesign } from "../../services/ai/product.service.js";
import { getBoxCoverage, getBoxPrice } from "../../services/pricingService.js";

export async function designNode(state) {
  const message = latestUserMessage(state.messages);
  const moreRequest = /\b(show me more|more options|other options|more alternatives)\b/i.test(message);
  const designQuery = moreRequest
    ? [...(state.messages || [])].reverse().find((m) => m.role === "user" && !/\b(show me more|more options|other options|more alternatives)\b/i.test(m.content || "") && !/i have selected|product id:/i.test(m.content || ""))?.content || message
    : message;
  const previouslyShown = new Set((state.messages || [])
    .filter((m) => m.role === "assistant")
    .flatMap((m) => [...String(m.content || "").matchAll(/\[\[([a-zA-Z0-9_-]+)\]\]/g)].map((x) => x[1])));
  for (const m of (state.messages || []).filter((x) => x.role === "assistant")) {
    const ids = String(m.content || "").match(/Previously suggested product IDs:([^\]]+)/i)?.[1] || "";
    ids.split(",").map((id) => id.trim()).filter(Boolean).forEach((id) => previouslyShown.add(id));
  }
  const allMatches = await searchProductsForDesign(designQuery, 30);
  const freshMatches = allMatches.filter((p) => !previouslyShown.has(p.id));
  const products = freshMatches.slice(0, 12);
  const suggested = products.slice(0, 4).map((p) => {
    const sqftPerPiece = (Number(p.size.split(" x ")[0]) / 304.8) * (Number(p.size.split(" x ")[1].split(" ")[0]) / 304.8);
    const productLike = { w: Number(p.size.split(" x ")[0]), h: Number(p.size.split(" x ")[1].split(" ")[0]), pcsPerBox: p.piecesPerBox, pricePerSqft: p.pricePerSqft };
    const sqftPerBox = getBoxCoverage(productLike);
    return { id: p.id, name: p.name, size: p.size, finish: p.finish, pricePerSqft: p.pricePerSqft,
      pcsPerBox: p.piecesPerBox, sqftPerBox, pricePerBox: Math.round(getBoxPrice(productLike)),
      coolRating: p.cool, styles: p.styles, use: p.uses, color: p.color, pattern: p.pattern, note: p.description };
  });
  const reply = await askGroq(
    `You are Suman Trading Company's helpful tile design consultant in Madurai. Reply in the language used by the customer; support English, Tamil, Hindi, Telugu, Malayalam, Kannada and Tanglish. Recommend only products from the supplied catalogue. Avoid products already marked in earlier assistant messages when alternatives remain. Do not invent prices, sizes, features or availability. Give at most 3 options, explain suitability briefly, and place the exact product marker [[PRODUCT_ID]] immediately after each recommended product name. Ask at most one follow-up question. Do not calculate quantities or claim stock availability.`,
    [...safeHistory(state.messages), { role: "user", content: `Latest request: ${designQuery}\nVerified catalogue: ${JSON.stringify(products)}` }],
  );
  return { reply, suggested };
}
