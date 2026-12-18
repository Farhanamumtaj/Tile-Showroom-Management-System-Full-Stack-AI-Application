import { askGroq, latestUserMessage } from "../groq.js";

const ROUTES = ["design", "quantity", "order", "procurement", "support", "marketing", "general"];

function fallbackRoute(message) {
  const m = message.toLowerCase();
  if (/shortage|procure|vendor|supplier|restock|replenish|stock arrival|not available|pending stock/.test(m)) return "procurement";
  if (/refund|return|damaged|complaint|customer support|help with my order|wrong item|broken tile/.test(m)) return "support";
  if (/abandoned cart|marketing|campaign|email offer|whatsapp offer|promotional|special offer|back in stock alert/.test(m)) return "marketing";
  if (/order status|track|tracking|my order|payment status|invoice|delivery status/.test(m)) return "order";
  if (/\b(?:buy|purchase|order|place an order|place my order|i want to order|i need \d+ boxes|i want \d+ boxes)\b/.test(m)) return "order";
  if (/how many|quantity|boxes|box|sq ?ft|square feet|area|estimate|calculate|cost|total price|budget/.test(m)) return "quantity";
  if (/tile|bathroom|kitchen|floor|wall|design|colour|color|finish|style|recommend|suggest/.test(m)) return "design";
  return "general";
}

export async function supervisorNode(state) {
  const message = latestUserMessage(state.messages);
  let route = fallbackRoute(message);
  try {
    const raw = await askGroq(
      `Classify the customer's latest message for a tile showroom assistant. Return ONLY JSON: {"route":"design|quantity|order|procurement|support|marketing|general"}. Routes: design=tile discovery/style/room recommendations; quantity=area, box count, pricing, estimate; order=explicit intent to buy/order/place an order OR existing customer order, quotation, payment, invoice or delivery status; explicit purchase intent takes precedence over a box-count calculation; procurement=availability shortage, replenishment or supply issue; support=refund, return, complaint, damaged item or after-sales help; marketing=campaign, offer, abandoned cart or promotional communication; general=greeting or unrelated simple question. Prefer the most specific route.`,
      [{ role: "user", content: message }], 0,
    );
    const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || "{}");
    if (ROUTES.includes(parsed.route)) route = parsed.route;
  } catch { /* deterministic routing remains available if classification fails */ }
  return { route };
}
