# Smart Cart Recommendations — Setup Notes

## What was added

- Chatbot **Get these together** appears only inside a chatbot quotation summary and only when at least one product was added through the chatbot. Storefront/manual cart entries do not trigger the chatbot recommendations.
- Cart lines track their source (`chatbot` or `manual`) independently, so adding a product through the chatbot does not convert an existing manual cart line into a chatbot line.
- Adding a recommended accessory or custom photo tile through the chatbot immediately creates a fresh backend-priced quotation containing the previous chatbot items plus the newly selected product. The previous quotation is superseded and cannot be accepted.
- The final accepted quotation snapshot includes product type, quantity unit, custom upload reference and line price; order creation carries those items forward.
- Recommendations are selected from database product metadata (`productType` and `compatibleCategories`). Customers can add accessories without being forced to buy them.
- Accessories use their own `unitPrice` and `unitLabel`; tile pricing continues to use the existing per-square-foot and per-box calculation.
- A custom photo tile option accepts JPEG, PNG, or WebP images up to 5 MB. The image is stored under `backend/private-uploads/custom-tiles`, which is not exposed as a public static directory. The order stores a private upload reference and filename.
- Chatbot quotation acceptance now assigns a demo branch using the delivery PIN (or verified geocoding when multiple/fallback branches must be compared), reserves the complete order when stock is sufficient, and otherwise records shortages without partial reservation.
- The demo stock seed initializes all catalog products at 100 units per demo branch; this is test data only and must not be used as production opening stock.
- The existing customer-facing layout is retained; only an additional cart section and small supporting styles were added.

## Apply the database changes

From `backend`:

```bash
npm install
npx prisma migrate deploy
npx prisma generate
npm run seed:complements
npm run seed:demo-stock
```

Then restart the backend. Run `seed:complements` first so the accessory catalog exists, then `seed:demo-stock` to set the demo inventory.

## Starter catalog prices

The seed script includes illustrative starter prices (tile adhesive ₹650/bag, grout ₹180/pack, spacers ₹90/pack, decorative border ₹120/piece, custom photo tile ₹850/piece). These are sample values, not verified supplier quotations. Update them to the showroom's approved selling prices before accepting real customer orders.

## Custom photo storage

- Uploads are private and are not served through `express.static`.
- Customer access is restricted to the upload owner; owner/admin access is allowed through the authenticated upload retrieval endpoint.
- The upload directory is excluded from Git tracking.
- The current implementation stores files on the backend filesystem. For multi-instance or production deployments, move this storage to durable private object storage and preserve the same authorization checks.
- Add a retention/deletion policy for abandoned uploads before production.

## Demo branch inventory for testing

The new `npm run seed:demo-stock` command sets every catalog product to **100 units** at each of the three active demo branches (`MAIN`, `KKN`, `OTH`). This gives each branch the same opening quantity so you can test branch-specific sales, reservations and low-stock alerts. It also initializes accessories to 100 units so chatbot add-ons can be tested without immediately creating accessory shortages.

**Demo-only reset warning:** this command intentionally resets the current `onHand` value for these demo branches to 100 and clears `reserved` to zero. It refuses to run while active stock reservations exist. Do not run it against real production inventory.

The stock alert threshold remains 15 available units (`onHand - reserved`). For example, starting from 100 units, placing an order for 85 units at a branch reserves 85 and reduces available stock to 15. That branch/product should then appear in the owner dashboard's low-stock alerts with vendor recommendations.

## Verification checklist

1. Run the migration and generate the Prisma client.
2. Run `npm run seed:complements`, then `npm run seed:demo-stock` in the backend.
3. Start the backend and frontend.
4. Confirm MAIN, KKN and OTH each have 100 units for the same tile products in branch inventory.
5. Place an order for 85 boxes of a tile at a branch's service PIN. Confirm 85 are reserved and available stock becomes 15 at that branch only.
6. Open the Owner Desk inventory-health section and confirm that branch/product shows a low-stock alert with ranked vendor estimates and alternative vendors.
7. Add a tile manually on the storefront, open chatbot and ask an unrelated question; confirm **Get these together** does not appear.
8. Add a tile to cart through the chatbot and request a quotation; confirm **Get these together** appears directly below the quotation summary.
9. Add an accessory through the chatbot; confirm a new quotation is generated with the accessory quantity, unit and line price. Confirm the previous quotation is no longer actionable.
10. Accept the final quotation and verify that the order carries all selected lines. If stock is insufficient, it remains pending replenishment and payment is blocked; otherwise stock is reserved at the assigned branch.

## Validation performed while preparing this archive

- Node.js syntax checks passed for backend source JavaScript files and the new seed script.
- Full dependency installation and Next.js/Prisma build validation could not be completed in this environment because `npm ci` timed out. Run the commands above locally and report any migration or build errors before production use.

## Quantity estimation note

Accessory quantities currently start at one unit and remain customer-adjustable. The catalog includes recommendation metadata, but no verified coverage/yield values were present in the supplied project. To avoid inventing adhesive or grout quantities, automatic coverage-based estimates are not enabled until the showroom supplies product-specific coverage data and installation assumptions.


## Proactive branch stock monitoring and replenishment

The owner dashboard includes a Branch stock alerts section for tile inventory. It flags a branch/product when available stock (`onHand - reserved`) is 15 boxes or less, or when that branch's paid/delivered sales during the last 30 days exceed its available stock. The suggested reorder quantity targets recent 30-day sales plus 15 boxes of safety stock.

For each alert, the procurement agent ranks simulated supplier estimates using estimated cost and delivery time, shows alternatives, and lets the admin choose a different supplier. The admin must explicitly place the replenishment PO; the saved PO is then downloaded as a PDF. Placing a PO does not increase branch inventory. Inventory must only increase through the goods-receipt workflow after the supplier physically delivers the goods.

**Important:** the current vendor catalogue contains simulated supplier prices, availability and delivery times. Connect real vendor feeds or record confirmed quotes before relying on the recommendation for real purchasing. The 30-day sales window and 15-box threshold are configuration constants in `backend/src/routes/admin.js` (`SALES_WINDOW_DAYS` and `LOW_STOCK_THRESHOLD`).
