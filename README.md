# Suman Trading Company — Tile Showroom

This project keeps the existing Next.js 14 frontend, Express API, PostgreSQL database, Prisma schema, Google sign-in, cart/checkout, quotation and Razorpay flows. The customer-facing AI chatbot is now orchestrated by **LangGraph.js**. MCP has been removed from the runtime and dependencies.

## Architecture

```text
Next.js Chatbot
      |
      v
Express /api/chat/graph/message
      |
      v
LangGraph Supervisor (PostgreSQL checkpoints)
      |--- Design Consultant Agent
      |--- Quantity & Budget Estimator Agent
      |--- Order Management Agent
      `--- Customer Supply / Procurement Status Agent
                 |
                 v
      Direct backend service modules
      (product, inventory, pricing, quotation, order, procurement)
                 |
                 v
          Prisma / PostgreSQL
```

The agents do not issue arbitrary SQL. All database access goes through backend services. Calculations, prices, stock checks, discount rules, checkout, payments and owner approvals remain deterministic backend operations.

## Setup

1. Install Node.js 20+ (Node 24 is supported by the existing project).
2. Copy `backend/.env.example` to `backend/.env` and configure `DATABASE_URL`, `JWT_SECRET`, `GOOGLE_CLIENT_ID` and `GROQ_API_KEY`.
3. Copy `frontend/.env.local.example` to `frontend/.env.local` and set the API URL and Google client ID.
4. Backend: `cd backend`, then run `npm install` (this installs LangGraph and refreshes the lockfile), `npx prisma generate`, and `npm run dev`.
5. Frontend: in another terminal, `cd frontend`, run `npm install`, then `npm run dev`.
6. Open `http://localhost:3000`.

The backend starts on `http://localhost:4000`. Check `GET /api/health`; it reports `orchestration: langgraph` and `mcp: false`.

## LangGraph endpoint

`POST /api/chat/graph/message` (JWT required)

Request body:

```json
{
  "messages": [
    { "role": "user", "content": "Suggest tiles for my bathroom" }
  ],
  "language": "English",
  "threadId": "client-generated-conversation-id"
}
```

The server binds the checkpoint thread to the authenticated customer's email using a SHA-256 digest. The client-provided thread ID cannot be used to access another customer's checkpoint. The graph stores conversation state using the PostgreSQL checkpointer.

## Nine implementation phases included

1. **Audit / migration baseline:** the existing Groq client, product catalogue, stock, pricing, quotations, orders and checkout are retained; MCP-only orchestration is removed.
2. **LangGraph setup:** LangGraph.js, LangChain core and PostgreSQL checkpoint dependencies are added (LangGraph 1.x line); the graph is initialized during backend startup.
3. **Service extraction:** AI-facing product, inventory, pricing, quotation, order and procurement service modules provide direct Prisma-backed operations.
4. **Shared state:** messages, customer ID, language, route, response, product suggestions and calculation result are graph state; checkpoints persist in PostgreSQL and are scoped to the signed-in customer.
5. **Four agents:** Design Consultant, Quantity & Budget Estimator, Order Management, and customer-safe Supply/Procurement Status agents are implemented as separate graph nodes.
6. **Supervisor routing:** the supervisor classifies each latest message and routes to one specialist node; deterministic keyword fallback is used if intent classification fails.
7. **Frontend integration:** the existing chatbot UI now calls the LangGraph endpoint and sends a per-chat thread ID. Existing quotation/cart/checkout interactions remain in place.
8. **Safety and business rules:** customer data is scoped to the authenticated account; prices and quantities are calculated by backend code; branch stock uses `onHand - reserved`; agents cannot approve procurement, place POs, receive goods, reserve stock or modify inventory.
9. **Testing / MCP retirement:** syntax-check script and health endpoint are included; MCP server/client/host files, startup process, route, documentation and SDK dependency are removed. Run the verification steps below before production use.

## Important business boundaries

- `BranchInventory.onHand - BranchInventory.reserved` is the authoritative branch availability value; the legacy `Product.stock` field is not used by the new supply agent.
- Bulk discount thresholds and the existing pricing service remain unchanged. The model never calculates or overrides a price.
- The B2C supply agent can explain branch availability and the signed-in customer's own shortage status only. It cannot reveal vendor quotes or internal PO information.
- Owner-only procurement approval, PO placement, goods receipt and inventory mutation remain in the authenticated admin workflow (including the existing admin replenishment endpoints). The B2C Procurement Agent cannot perform those actions or reveal supplier quotes.
- The Order Agent may create a short-lived order preview only when the customer clearly asks to buy/order and the exact product plus box quantity (or area) are known. The customer must explicitly accept it. The existing confirmation endpoint then assigns a branch: it reserves the complete order only when stock is available; otherwise it records `PENDING_STOCK` and does not reserve partial stock or create a payment.
- A shortage must not be treated as a paid/confirmed order or cause stock reservation. Existing order/checkout services remain the source of truth for those transitions.

## Verification checklist

- `cd backend && npm install`
- `npx prisma generate`
- `npm run check`
- Start the backend and confirm `/api/health` returns `{ "ok": true, "orchestration": "langgraph", "mcp": false }`.
- Start the frontend and test design recommendations, area estimates, box-price estimates, order status and stock availability while signed in.
- Verify that a customer cannot see another customer's order records and that B2C messages cannot trigger owner procurement actions.

## Environment files

Secrets are intentionally not included. Use `.env.example` and `.env.local.example`; never commit real `.env` or `.env.local` files.


## December 2026 feature update

The LangGraph supervisor now routes across six specialised agents: Tile Design, Quantity & Budget, Order Management, Procurement, Customer Support, and Marketing. Customer support is designed for order-help, return/refund intake and complaint escalation; the agent must not invent statuses or claim that a refund was issued. Marketing supports campaign drafting and routing; actual email/WhatsApp/SMS delivery requires a provider integration, verified recipient consent and opt-out enforcement.

### Owner workspace
- `/admin` — database-backed business overview and sales/order/stock metrics.
- `/admin/orders` — separates orders requiring admin handling from processed orders and displays the selected vendor and current process.
- `/admin/procurement` — existing procurement/order operations workspace retained from the previous owner page.
- `/admin/support` — support workflow overview.
- `/admin/marketing` — campaign draft workspace.

### Room visualisation
- `/visualize` — customer room-photo upload and catalogue-tile preview. The Next.js page calls the separate Python visualisation service in `ai-visualizer/` for SegFormer floor segmentation, perspective-aware tile texture mapping, lighting/shadow transfer and image compositing.
- Start the Python service separately; setup instructions are in `ai-visualizer/README.md`. Configure `NEXT_PUBLIC_VISUALIZER_API_URL=http://localhost:8001` in `frontend/.env.local` and restart Next.js.
- The first Python service startup downloads the SegFormer checkpoint from Hugging Face. The service defaults to the B3 model; B0 can be selected for lower-memory development machines.
- The current Product schema stores tile colour and pattern but not a real tile photograph. The frontend therefore creates a sample texture from the catalogue attributes. Add a product texture-image field and upload the real product texture to obtain product-accurate previews.
- This is a 2D perspective-correct photo visualiser, not a full 3D reconstruction or Three.js/WebXR AR/VR scene. The existing Groq-based `/api/visualization/analyze-room` endpoint and chatbot photo-preview flow remain available and have not been removed.
python -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8001

### Important integration boundaries
Refund execution, persistent support tickets, automated campaign delivery, customer marketing consent management, advanced room segmentation and realistic perspective mapping require the separately configured Python model service and production authentication/rate limiting before they can be treated as production-ready. No external message is sent and no refund is issued by this update.

## Latest owner, customer, marketing and room-visualisation updates

### Owner and customer navigation
- Owner sign-in routes to `/admin`; the storefront home route also redirects signed-in owners to the dashboard unless they explicitly open `/?view=collection#collection`.
- The owner header is intentionally limited to Collection, the account photo and Sign out. Owner-only pages share a persistent navigation bar for Overview, Orders received, Stock procurement, Customer support and Marketing agent.
- The owner workspace does not show the customer cart, chatbot or room visualiser controls.
- Customer carts are stored under an account-specific localStorage key. Signing out clears that account's cart and resets the in-memory cart.

### Promotional and transactional email
- Customer promotional consent is stored in `Customer.marketingOptIn`; `null` means not yet asked, `true` means opted in and `false` means declined. The consent prompt is shown to customers on sign-in and never shown to owner accounts.
- Promotional campaigns can be drafted and sent from `/admin/marketing`. The send endpoint selects only customers with `marketingOptIn=true` and sends one individual email per recipient.
- SMTP configuration is documented in `backend/.env.example`. For Gmail, use a Google App Password (not the account password). Keep credentials only in the private backend `.env` file.
- Transactional email preference defaults to enabled for every customer (`transactionalEmailEnabled=true`) and is independent of promotional consent. Order-created, payment-confirmed and delivery-confirmed messages use SMTP when configured. Existing order status remains available in My Orders even if SMTP is not configured.
- Before running the backend after this update, install dependencies and apply the schema change: `cd backend && npm install && npx prisma db push && npx prisma generate`.

### AI room visualisation
- Chatbot tile selection now offers an in-chat room-photo upload; the selected image is sent to the configured Groq vision model to identify the visible floor quadrilateral. The browser then perspective-maps a tile pattern to that plane and shows the result in the chat. The standalone `/visualize` page uses the same analysis endpoint.
- Configure `GROQ_VISION_MODEL=meta-llama/llama-4-scout-17b-16e-instruct` (or another compatible Groq vision model available to your API key). Uploads are limited to JPG/PNG/WebP, 5 MB.
- This is an AI-assisted perspective preview, not a full 3D reconstruction: true room depth, occlusion, lighting, reflections and physically accurate grout shadows are not reconstructed. A production-grade photorealistic 3D experience needs a dedicated segmentation/depth/3D rendering or image-to-image service.

### Chat recommendation loop
- Previously suggested catalogue product IDs are retained in the conversation context. “Show more options” keeps the original room/design requirement and excludes products already shown when other matches exist.
- Selecting a tile exposes the in-chat room upload and quotation action. Quotation prices remain backend-calculated; the chatbot does not set prices.

### Validation notes
- Backend JavaScript syntax checks are included in `npm run check`.
- The frontend build and live SMTP/Groq vision delivery must be tested in an environment with dependencies, PostgreSQL, API credentials and SMTP credentials configured. Do not treat a successful syntax check as proof that external email or vision delivery is configured.

### Hybrid Three.js room and object studio (new)
- `/visualizer` is a separate interactive editor; the existing `/visualize` tile-floor preview and chatbot visualisation are preserved.
- Frontend: Next.js 14 + React Three Fiber + Drei + Three.js. It accepts one room photo, multiple object photos and self-contained GLB/GLTF models. Image objects are AI background-removed PNG planes in the 3D canvas; GLB/GLTF assets are real 3D models with transform controls.
- The Move / Rotate / Resize controls use Three.js TransformControls. Users can export the arrangement as a JSON layout file. The JSON stores transforms and source filenames, not the image/model bytes.
- AI scene recognition uses the existing authenticated Express `/api/visualization/analyze-scene` endpoint and the configured `GROQ_VISION_MODEL`. It describes the room and selected object and suggests a placement; it does not claim measurements or automatically move the object.
- AI object background removal uses the Python `/api/remove-background` endpoint with `rembg` (`u2netp`). This dependency is loaded lazily on first use. If the model cannot be installed/downloaded, uncheck background removal and use a transparent PNG or original image.
- Install frontend dependencies with `cd frontend && npm install`. This refreshes `package-lock.json` for the new Three.js dependencies. Do not use `npm ci` until that lockfile has been refreshed.
- Install Python requirements using the existing `ai-visualizer` virtual environment, then restart the Python service on port 8001. The first background-removal request downloads the `u2netp` model. Existing SegFormer floor segmentation remains available on the same service.
- Recommended upload limits in the editor: 2 MB per image for the AI scene-analysis request; 25 MB for a 3D model. Use a self-contained `.glb` when possible. A `.gltf` file with external texture/buffer references may not load when uploaded by itself.
- This is a 3D editor with a room photo used as a flat reference backdrop. 2D photo cutouts can be moved, rotated in-plane and resized; only GLB/GLTF assets provide actual 3D geometry and depth. Image-to-3D generation and live WebXR AR/VR are future integrations, not represented as already implemented.
