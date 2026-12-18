import { estimateBoxesPrice } from "./pricing.service.js";

// Read-only quotation estimate. The existing quotation acceptance and checkout
// endpoints remain the only paths that create/accept formal quotations.
export async function createQuotationEstimate({ productId, boxes, customerId }) {
  return estimateBoxesPrice(productId, boxes, customerId);
}
