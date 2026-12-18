import { askGroq, latestUserMessage, safeHistory } from "../groq.js";
import prisma from "../../lib/prisma.js";
import { getCustomerSupplyStatus } from "../../services/ai/procurement.service.js";

async function resolveProduct(messages) {
  const text = messages.map((m) => m.content || "").join(" ").toLowerCase();
  const ids = [...text.matchAll(/\[\[([a-z0-9_-]+)\]\]/gi)].map((m) => m[1]);
  if (ids.length) { const p = await prisma.product.findUnique({ where: { id: ids.at(-1) } }); if (p) return p; }
  const products = await prisma.product.findMany({ take: 100 });
  return products.find((p) => text.includes(p.name.toLowerCase())) || null;
}

export async function procurementNode(state) {
  const product = await resolveProduct(state.messages);
  const status = await getCustomerSupplyStatus({ customerId: state.customerId, productId: product?.id });
  const availability = status.availability || [];
  const reply = await askGroq(
    `You are the customer-facing supply availability assistant for Suman Trading Company. Reply in the customer's language. Only report branch availability and the customer's own order shortage records supplied below. If availability is zero or insufficient, explain that the request may need procurement and that the showroom team must verify it. Do not reveal vendor names, purchase prices, internal PO details or other customers' data. Never promise a restock date. Never reserve or modify stock.`,
    [...safeHistory(state.messages), { role: "user", content: `Latest request: ${latestUserMessage(state.messages)}\nVerified supply status: ${JSON.stringify({ availability, pendingShortages: status.pendingShortages })}` }],
  );
  return { reply };
}
