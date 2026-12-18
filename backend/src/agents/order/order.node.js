import { askGroq, latestUserMessage, safeHistory } from "../groq.js";
import { getCustomerOrders } from "../../services/ai/order.service.js";
import { estimateArea } from "../../services/ai/pricing.service.js";
import { prepareOrderIntent } from "../../tools/tileTools.js";
import prisma from "../../lib/prisma.js";

async function resolveSelectedProduct(messages) {
  const text = messages.map((m) => m.content || "").join(" ").toLowerCase();
  const ids = [...text.matchAll(/\[\[([a-z0-9_-]+)\]\]/gi)].map((m) => m[1]);
  if (ids.length) {
    const product = await prisma.product.findUnique({ where: { id: ids.at(-1) } });
    if (product) return product;
  }
  const products = await prisma.product.findMany({ take: 100 });
  return products.find((p) => text.includes(p.name.toLowerCase())) || null;
}

function extractBoxes(message) {
  const match = String(message).match(/\b(\d{1,4})\s*(?:boxes|box)\b/i);
  return match ? Number(match[1]) : null;
}

function isPurchaseIntent(message) {
  return /\b(?:buy|purchase|order|place (?:an?|my|the)?\s*order|i want to buy|i need \d+ boxes|i want \d+ boxes|i need this tile|i want this tile)\b/i.test(String(message));
}

export async function orderNode(state) {
  const message = latestUserMessage(state.messages);
  if (isPurchaseIntent(message)) {
    const product = await resolveSelectedProduct(state.messages);
    if (!product) {
      return { reply: await askGroq("The customer wants to buy tiles but no exact catalogue product is selected. Ask them to select a tile recommendation or provide the exact tile name. Reply in their language. Ask only one question.", safeHistory(state.messages)) };
    }
    let boxes = extractBoxes(message);
    if (!boxes) {
      const area = await estimateArea(product.id, message, 10);
      if (!area.error) boxes = area.boxes;
    }
    if (!boxes) {
      return { reply: await askGroq("The customer wants to purchase a selected tile but the number of boxes or room area is missing. Ask for either box quantity or room area (sq ft / length x width). Reply in their language.", safeHistory(state.messages)) };
    }
    const preview = await prepareOrderIntent({ customerId: state.customerId, productId: product.id, quantity: boxes });
    if (preview.error) return { reply: preview.error };
    const reply = await askGroq(
      `You are the order assistant for Suman Trading Company. Tell the customer an order preview has been prepared and they must review it and explicitly accept it before the actual order is created. Preserve all monetary values and quantity exactly. Never say the order is placed or paid. Reply in the customer's language.`,
      [...safeHistory(state.messages), { role: "user", content: `Verified order preview: ${JSON.stringify(preview)}` }],
    );
    return { reply, orderPreview: preview };
  }

  const orders = await getCustomerOrders(state.customerId, 5);
  const reply = await askGroq(
    `You are Suman Trading Company's customer order assistant. Reply in the customer's language. Use only the verified order records supplied. If no orders exist, explain that no order record was found for this signed-in account. Never claim an order, payment, invoice or delivery action happened unless the records show it. For a new purchase, direct the customer to the existing quotation/cart confirmation flow; do not create or confirm an order yourself unless a clear purchase request and exact product and quantity are present.`,
    [...safeHistory(state.messages), { role: "user", content: `Latest request: ${message}\nVerified customer order records: ${JSON.stringify(orders)}` }],
  );
  return { reply };
}
