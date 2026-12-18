import prisma from "../../lib/prisma.js";

export async function getCustomerByEmail(email) {
  if (!email) return null;
  return prisma.customer.findUnique({ where: { email: String(email).toLowerCase() } });
}

export async function getCustomerOrders(customerId, limit = 5) {
  if (!customerId) return [];
  const orders = await prisma.order.findMany({
    where: { customerId }, take: limit, orderBy: { createdAt: "desc" },
    include: { branch: { select: { name: true, code: true } }, items: { include: { product: { select: { id: true, name: true } } } }, shortages: { select: { status: true, shortageQuantity: true, product: { select: { name: true } } } }, payment: { select: { status: true } } },
  });
  return orders.map((o) => ({
    id: o.id, status: o.status, totalAmount: o.totalAmount, createdAt: o.createdAt,
    branch: o.branch?.name || null, paymentStatus: o.payment?.status || null,
    items: o.items.map((i) => ({ product: i.product.name, quantity: i.quantity })),
    shortages: o.shortages.map((s) => ({ product: s.product.name, shortageQuantity: s.shortageQuantity, status: s.status })),
  }));
}
