import { getBranchAvailability } from "./inventory.service.js";
import { getCustomerOrders } from "./order.service.js";

// B2C-safe procurement view: exposes availability and the customer's own
// shortage status only. Vendor selection, PO approval, receipt and stock
// mutation remain owner-only operations in the admin backend.
export async function getCustomerSupplyStatus({ customerId, productId }) {
  const [orders, availability] = await Promise.all([
    getCustomerOrders(customerId, 10),
    productId ? getBranchAvailability(productId) : Promise.resolve([]),
  ]);
  return {
    pendingShortages: orders.flatMap((order) => order.shortages.map((shortage) => ({ orderId: order.id, orderStatus: order.status, ...shortage }))),
    availability,
    ownerApprovalRequired: true,
  };
}
