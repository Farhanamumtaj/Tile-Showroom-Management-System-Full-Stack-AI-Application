
import { Router } from "express";
import { client, MODEL } from "../ai.js";
import {
  catalog,
  plan,
  parseArea,
  getProduct,
  summary,
} from "../tiles.js";
import {
  searchTiles,
  checkStock,
  calculateBoxPrice,
  prepareOrderIntent,
} from "../tools/tileTools.js";
import { requireAuth } from "../auth.js";
import prisma from "../lib/prisma.js";
import negotiations from "./negotiations.js";

const router = Router();

const SUPPORTED_LANGUAGES = [
  "English",
  "தமிழ் (Tamil)",
  "हिन्दी (Hindi)",
  "తెలుగు (Telugu)",
  "മലയാളം (Malayalam)",
  "ಕನ್ನಡ (Kannada)",
];

const hits = new Map();

setInterval(() => hits.clear(), 60000).unref();

router.use((req, res, next) => {
  const n = (hits.get(req.ip) || 0) + 1;
  hits.set(req.ip, n);

  if (n > 20) {
    return res.status(429).json({
      error: "Too many messages. Please wait a minute.",
    });
  }

  next();
});

router.use("/negotiations", negotiations);

/* ------------------------------------------------------------------ */
/* CATALOG                                                             */
/* ------------------------------------------------------------------ */

const CATALOG = catalog
  .map(
    (p) =>
      `${p.id} | ${p.name} | ${p.sizeLabel} | Rs ${p.pricePerSqft}/sqft | ${p.finish} | use: ${p.use.join(",")} | style: ${p.styles.join(",")} | coolness ${p.cool}/5 | ${p.desc}`,
  )
  .join("\n");

/* ------------------------------------------------------------------ */
/* SYSTEM PROMPT                                                       */
/* ------------------------------------------------------------------ */

const SYSTEM = (lang) => `You are the tile advisor for Suman Trading Company, a tile showroom in Madurai, Tamil Nadu.

Be warm, brief and practical.

LANGUAGE:
Reply in the language of the customer's own typed message (Tamil, Hindi, Telugu, Malayalam, Kannada, English, or Tanglish).
If a message ends with [Reply in X], use X.
The customer's app language is ${lang}.

FORMAT:
Use plain text, short paragraphs and simple bullet points.
No Markdown tables.
You may use bold Markdown for product names.

CATALOG (the only tiles we sell):
Columns: id | name | size | price | finish | use | style | coolness | notes

${CATALOG}

HOW TO RECOMMEND:
- Understand the customer's real need from ANY wording and language.
- Consider room, style, coolness, grip, finish, size and budget.
- Pick the 2-3 best matching tiles.
- Explain briefly why each tile is suitable.
- Mention size and price per sq ft.
- Immediately after each recommended tile name, write its catalog ID in double square brackets.
Example: Athangudi Handmade Tile [[ath-200]]
- Use only actual catalog IDs.
- Never invent tiles, sizes or prices.
- If the need is unclear, ask ONE short question and still suggest likely options.
- If nothing fits well, say so honestly.

TILE SELECTION AND FOLLOW-UP:
1. When a user selects a tile, identify the exact product using its ID or name.
2. Remember the selected tile throughout the conversation.
3. Focus future answers on that selected tile.
4. Do not recommend unrelated tiles unless the user requests alternatives.
5. Ask one relevant follow-up question at a time.
6. Follow-up topics include durability, suitable rooms, water resistance, cooling, cleaning, installation, price and required quantity.
7. When a user selects a tile, ask a relevant follow-up question.

AGENT TOOLS:
You can use:
- search_tiles: Find products matching preferences.
- check_stock: Check live stock.
- calculate_box_price: Calculate box coverage and price.
- prepare_order: Prepare an order preview.

Rules:
- Use search_tiles when searching by customer preferences.
- Use check_stock for availability questions.
- Use calculate_box_price for specific box-price questions.
- Never invent stock or prices.
- Use exact product IDs.
- Never call prepare_order for general product enquiries, price enquiries, stock enquiries, or hypothetical questions.
- Only prepare an order when the customer clearly requests a purchase and product and quantity are known.
- "I need 5 boxes", "order 5 boxes", "I want 5 boxes" and equivalent clear purchase requests count as order requests.
- If product or quantity is unclear, ask only for the missing information.
- If the customer gives an area with a clear order or purchase request, the application calculates the required boxes.
- A question such as "How many boxes are needed for 200 sqft?" is a calculation enquiry, NOT an order request.
- Never ask whether to generate a preview when the customer explicitly asks to order.
- Generate the order summary immediately.
- A prepared preview is not a placed order.
- After a successful preview, show the product, quantity, price per box, subtotal, discount and final amount from the tool result.
- The customer must explicitly accept the displayed quotation before an actual order is created.
- Never claim payment is completed unless the backend confirms it.

QUANTITY:
The application performs all quantity calculations. Never calculate boxes or costs yourself.

For a normal tile enquiry, when the customer picks a tile, ask for the area in sq ft or length x width.

If the customer explicitly gives a box quantity and asks to buy or order, create the order preview directly. Do not ask for floor area first.

Once you know the tile and area, put this on its own line:

[[calc:TILE_ID|AREA|LAYOUT]]

AREA must be copied exactly as the customer wrote it.
Examples:
- 200 sqft
- 10 x 12 ft
- 3m x 4m

Never multiply, add or convert area yourself.

LAYOUT:
- diagonal if the customer wants diagonal or pattern laying.
- straight otherwise.

Never write box counts, piece counts, totals or calculated costs unless they come from a tool result.

COOLING:
Terracotta, Athangudi, Kota/sandstone-look and light matt tiles stay cooler.
Dark glossy tiles heat up.
For terraces suggest cool roof tiles.

LAYING KNOWLEDGE:
- Level, clean, cured base.
- Cement mortar for small ceramic/clay tiles.
- Polymer-modified adhesive (double-apply/back-butter) for vitrified, porcelain and large slabs.
- Soak terracotta and Athangudi before fixing, following manufacturer instructions.
- Joint spacers: 2-3 mm vitrified/porcelain, 3-5 mm handmade/terracotta.
- Allow 24-48 hours before grouting.
- Cure 3-7 days.
- Slope 1:100 in bathrooms, terraces and balconies.
- Expansion joints in large areas and doorways.
- Seal Athangudi and terracotta after laying, following manufacturer instructions.
- Keep spare tiles from the same batch.

DISCOUNTS:
- Below 300 total boxes: a 1% negotiation discount may be requested through the negotiation process.
- 300 to 500 total boxes: automatic 10% bulk discount.
- Above 500 total boxes: automatic 15% bulk discount.
- Bulk discounts replace the 1% negotiation discount; they do not stack.
- Count total boxes across all products.
- The backend is the source of truth for pricing and discounts.
- Do not initiate competitor comparisons during normal product enquiries.

ORDERING:
- Only prepare an order when the customer clearly requests a purchase.
- The exact product and quantity must be known.
- Use conversation history to understand the selected tile.
- Do not ask the customer to repeat the product after selecting it.
- Preparing a preview does not place an order or initiate payment.
- The customer must explicitly accept the displayed quotation.
- Payment is handled separately.
- Never treat a bare "yes" as final order confirmation.

Do not promise delivery dates. Say the team will confirm.`;

/* ------------------------------------------------------------------ */
/* AI TOOLS                                                            */
/* ------------------------------------------------------------------ */

const tools = [
  {
    type: "function",
    function: {
      name: "search_tiles",
      description: "Search the PostgreSQL tile catalog.",
      parameters: {
        type: "object",
        properties: {
          style: { type: "string" },
          room: { type: "string" },
          maxPrice: { type: "number" },
          coolOnly: { type: "boolean" },
        },
        required: [],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_stock",
      description: "Check availability of a requested box quantity.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "integer" },
        },
        required: ["productId", "quantity"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate_box_price",
      description: "Calculate box coverage and price.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "integer" },
        },
        required: ["productId", "quantity"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "prepare_order",
      description:
        "Prepare an order quotation after an explicit purchase request. Does not place an order.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string" },
          quantity: { type: "integer" },
        },
        required: ["productId", "quantity"],
        additionalProperties: false,
      },
    },
  },
];

/* ------------------------------------------------------------------ */
/* ORDER INTENT                                                        */
/* ------------------------------------------------------------------ */

function hasExplicitOrderIntent(message) {
  const text = String(message || "").toLowerCase().trim();

  const englishIntent =
    /\b(?:order|buy|purchase)\s+(?:\d+\s+)?(?:boxes?|box|tiles?)?\b|\b(?:i\s+)?(?:need|want|would like)\s+\d+\s+boxes?\b|\b(?:i\s+)?(?:need|want|would like)\s+(?:to\s+)?(?:buy|purchase|order)\b|\b(?:please\s+)?(?:place|make)\s+(?:an?\s+)?order\b|\b(?:i\s+)?(?:need|want|would like)\s+to\s+order\b|\b(?:i\s+)?(?:need|want|would like)\s+(?:some\s+)?tiles?\s+(?:for|covering)\s+\d+(?:\.\d+)?\s*(?:sq\.?\s*ft|sqft|square\s*feet|square\s*foot)\b|\b(?:i\s+)?(?:need|want|would like)\s+\d+(?:\.\d+)?\s*(?:sq\.?\s*ft|sqft|square\s*feet|square\s*foot)\s+of\s+tiles?\b/i;

  const otherLanguageIntent =
    /வாங்க வேண்டும்|வாங்க விரும்புகிறேன்|ஆர்டர் செய்ய|खरीदना है|खरीदना चाहता|खरीदना चाहती|ऑर्डर करना है|కొనాలి|ఆర్డర్ చేయాలి|వస్తువు కావాలి|వാങ്ങണം|ഓർഡർ ചെയ്യണം|ಖರೀದಿಸಬೇಕು|ಆರ್ಡರ್ ಮಾಡಬೇಕು/i;

  return englishIntent.test(text) || otherLanguageIntent.test(text);
}

/*
 * An area alone is not enough to create an order.
 * The customer must also express purchase intent.
 */
function isAreaOrderRequest(message) {
  const text = String(message || "");

  const hasArea = Boolean(parseArea(text));
  const hasPurchaseIntent = hasExplicitOrderIntent(text);

  return hasArea && hasPurchaseIntent;
}

/* ------------------------------------------------------------------ */
/* SELECTED PRODUCT                                                    */
/* ------------------------------------------------------------------ */

/*
 * Only customer messages are considered.
 *
 * This prevents a tile mentioned only in an assistant recommendation
 * from accidentally becoming the customer's selected product.
 */
function findSelectedProductId(messages) {
  const userMessages = messages.filter(
    (message) => message.role === "user",
  );

  for (let i = userMessages.length - 1; i >= 0; i--) {
    const content = String(userMessages[i]?.content || "");

    // Explicit product ID sent by the frontend.
    const selectedId = content.match(
      /Product\s*ID\s*:\s*([a-z0-9-]+)/i,
    );

    if (selectedId && getProduct(selectedId[1])) {
      return selectedId[1];
    }

    // Calculation marker.
    const calcId = content.match(
      /\[\[calc:([a-z0-9-]+)/i,
    );

    if (calcId && getProduct(calcId[1])) {
      return calcId[1];
    }

    // Explicit catalog marker.
    const markerIds = [
      ...content.matchAll(/\[\[([a-z0-9-]+)\]\]/gi),
    ];

    for (let j = markerIds.length - 1; j >= 0; j--) {
      if (getProduct(markerIds[j][1])) {
        return markerIds[j][1];
      }
    }

    // Fallback to matching a catalog product name in the user's message.
    const lower = content.toLowerCase();

    const matchedProduct = [...catalog]
      .sort((a, b) => b.name.length - a.name.length)
      .find((product) =>
        lower.includes(product.name.toLowerCase()),
      );

    if (matchedProduct) {
      return matchedProduct.id;
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* QUANTITY EXTRACTION                                                 */
/* ------------------------------------------------------------------ */

function extractOrderQuantity(message) {
  const text = String(message || "");

  const patterns = [
    /\b(\d{1,4})\s*(?:boxes?|box)\b/i,
    /(\d{1,4})\s*(?:பெட்டிகள்|பெட்டி)/i,
    /(\d{1,4})\s*(?:बॉक्स|डिब्बे)/i,
    /(\d{1,4})\s*(?:బాక్సులు|బాక్స్)/i,
    /(\d{1,4})\s*(?:ബോക്സുകൾ|ബോക്സ്)/i,
    /(\d{1,4})\s*(?:ಬಾಕ್ಸ್‌ಗಳು|ಬಾಕ್ಸ್)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);

    if (!match) continue;

    const quantity = Number(match[1]);

    if (
      Number.isInteger(quantity) &&
      quantity > 0 &&
      quantity <= 9999
    ) {
      return quantity;
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* AREA ORDER                                                          */
/* ------------------------------------------------------------------ */

/*
 * IMPORTANT:
 * This function receives the original purchase request, not necessarily
 * the latest message. This allows an affirmative reply to a preview
 * question to retain the original area information.
 */
function getAreaOrderRequest(orderRequestMessage, selectedProductId) {
  if (!orderRequestMessage || !selectedProductId) {
    return null;
  }

  if (!isAreaOrderRequest(orderRequestMessage)) {
    return null;
  }

  const quantityPlan = plan(
    selectedProductId,
    orderRequestMessage,
    "straight",
  );

  if (
    quantityPlan.error ||
    !Number.isInteger(quantityPlan.boxes) ||
    quantityPlan.boxes <= 0
  ) {
    return null;
  }

  return {
    productId: selectedProductId,
    quantity: quantityPlan.boxes,
    areaSqft: quantityPlan.areaSqft,
  };
}

/* ------------------------------------------------------------------ */
/* PREVIEW CONFIRMATION HELPERS                                        */
/* ------------------------------------------------------------------ */

function isAffirmative(message) {
  return /^(?:yes|yeah|yep|sure|okay|ok|go ahead|proceed|do it|confirm|ஆம்|சரி|ಹೌದು|అవును|हाँ|ठीक है|അതെ|ശരി)[.!,\s]*$/i.test(
    String(message || "").trim(),
  );
}

function isPreviewGenerationQuestion(message) {
  return /(?:generate|create|prepare|make).{0,50}(?:order\s+)?preview|go ahead.{0,50}preview|ready to create.{0,50}preview|shall i.{0,50}preview|would you like me to.{0,50}preview/i.test(
    String(message || ""),
  );
}

/*
 * A bare "yes" is accepted only as a response to an assistant asking
 * whether to generate a quotation preview after an explicit purchase
 * request.
 *
 * This does NOT accept the final order or initiate payment.
 */
function getOrderRequestMessage(messages) {
  const latestUserIndex = messages
    .map((message, index) => ({ message, index }))
    .filter(({ message }) => message.role === "user")
    .at(-1)?.index;

  if (latestUserIndex === undefined) {
    return null;
  }

  const latestUserMessage = messages[latestUserIndex].content;

  if (hasExplicitOrderIntent(latestUserMessage)) {
    return latestUserMessage;
  }

  if (!isAffirmative(latestUserMessage)) {
    return null;
  }

  let previousUserIndex = -1;

  for (let i = latestUserIndex - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      previousUserIndex = i;
      break;
    }
  }

  if (previousUserIndex === -1) {
    return null;
  }

  const previousUserMessage = messages[previousUserIndex].content;

  if (!hasExplicitOrderIntent(previousUserMessage)) {
    return null;
  }

  const assistantMessagesBetween = messages
    .slice(previousUserIndex + 1, latestUserIndex)
    .filter((message) => message.role === "assistant");

  const lastAssistantMessage =
    assistantMessagesBetween.at(-1)?.content || "";

  if (!isPreviewGenerationQuestion(lastAssistantMessage)) {
    return null;
  }

  return previousUserMessage;
}

/* ------------------------------------------------------------------ */
/* VALIDATION                                                          */
/* ------------------------------------------------------------------ */

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return false;
  }

  if (messages.length > 50) {
    return false;
  }

  return messages.every(
    (message) =>
      message &&
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string" &&
      message.content.trim().length > 0 &&
      message.content.length <= 2000,
  );
}

/* ------------------------------------------------------------------ */
/* CHAT ROUTE                                                          */
/* ------------------------------------------------------------------ */

router.post("/", requireAuth, async (req, res) => {
  if (!client) {
    return res.status(503).json({
      error: "Chat is not configured. Add GROQ_API_KEY on the server.",
    });
  }

  const { messages, language = "English" } = req.body || {};

  if (!validateMessages(messages)) {
    return res.status(400).json({
      error: "Invalid conversation messages.",
    });
  }

  if (!SUPPORTED_LANGUAGES.includes(language)) {
    return res.status(400).json({
      error: "Unsupported language selection.",
    });
  }

  const latestUserMessage = [...messages]
    .reverse()
    .find((message) => message.role === "user")?.content;

  if (!latestUserMessage?.trim()) {
    return res.status(400).json({
      error: "Please enter a message.",
    });
  }

  // Resolve the selected tile from customer messages only.
  const selectedProductId = findSelectedProductId(messages);

  // Identify the latest explicit purchase request.
  const orderRequestMessage = getOrderRequestMessage(messages);

  // Extract box quantity from the original purchase request.
  const requestedQuantity = orderRequestMessage
    ? extractOrderQuantity(orderRequestMessage)
    : null;

  // Area-based orders must also originate from an explicit purchase request.
  const areaOrderRequest = getAreaOrderRequest(
    orderRequestMessage,
    selectedProductId,
  );

  // Explicit box quantity takes priority over area-based quantity.
  const shouldPrepareBoxOrder = Boolean(
    orderRequestMessage &&
      selectedProductId &&
      requestedQuantity,
  );

  const shouldPrepareAreaOrder = Boolean(
    areaOrderRequest &&
      !shouldPrepareBoxOrder,
  );

  const shouldPrepareOrder =
    shouldPrepareBoxOrder || shouldPrepareAreaOrder;

  const msgs = [
    {
      role: "system",
      content: SYSTEM(language),
    },
    ...messages.slice(-10).map((m) => ({
      role: m.role,
      content:
        m.content +
        (m.quick ? `\n[Reply in ${language}]` : ""),
    })),
  ];

  let orderPreview = null;

  const toolFunctions = {
    search_tiles: searchTiles,
    check_stock: checkStock,
    calculate_box_price: calculateBoxPrice,

    prepare_order: async () => {
      if (orderPreview) {
        return {
          ...orderPreview,
          duplicate: true,
          message: "The quotation preview has already been generated.",
        };
      }

      if (!shouldPrepareOrder) {
        return {
          error:
            "The customer has not made a clear purchase request, or the product or quantity is missing. Ask only for the missing information.",
        };
      }

      const customer = await prisma.customer.findUnique({
        where: { email: req.user.email },
      });

      if (!customer) {
        return {
          error: "Customer account not found.",
        };
      }

      const productId = shouldPrepareAreaOrder
        ? areaOrderRequest.productId
        : selectedProductId;

      const quantity = shouldPrepareAreaOrder
        ? areaOrderRequest.quantity
        : requestedQuantity;

      const result = await prepareOrderIntent({
        customerId: customer.id,
        productId,
        quantity,
      });

      if (result?.intentId) {
        orderPreview = result;
      }

      return result;
    },
  };

  try {
    /*
     * DIRECT ORDER PATH
     *
     * When a clear purchase request contains a known product and
     * quantity, the backend prepares the quotation directly.
     *
     * The AI model does not decide whether to create the preview.
     */
    if (shouldPrepareOrder) {
      const customer = await prisma.customer.findUnique({
        where: { email: req.user.email },
      });

      if (!customer) {
        return res.status(404).json({
          error: "Customer account not found.",
        });
      }

      const productId = shouldPrepareAreaOrder
        ? areaOrderRequest.productId
        : selectedProductId;

      const quantity = shouldPrepareAreaOrder
        ? areaOrderRequest.quantity
        : requestedQuantity;

      if (
        !productId ||
        !Number.isInteger(quantity) ||
        quantity <= 0 ||
        quantity > 9999
      ) {
        return res.status(400).json({
          error: "Invalid product or box quantity.",
        });
      }

      const preview = await prepareOrderIntent({
        customerId: customer.id,
        productId,
        quantity,
      });

      if (preview.error) {
        return res.json({
          reply: preview.error,
          suggested: [],
          calc: null,
          orderPreview: null,
        });
      }

      const product = getProduct(productId);

      return res.json({
        reply:
          "Here is your order quotation. Please review the quantity, pricing and total amount.",
        suggested: product ? [summary(product)] : [],
        calc: null,
        orderPreview: preview,
      });
    }

    /* -------------------------------------------------------------- */
    /* NORMAL AI CHAT PATH                                             */
    /* -------------------------------------------------------------- */

    const agentMessages = [...msgs];

    let reply = "";
    let iterations = 0;

    while (iterations < 5) {
      iterations++;

      const response = await client.chat.completions.create({
        model: MODEL,
        max_tokens: 800,
        messages: agentMessages,
        tools,
        tool_choice: iterations === 5 ? "none" : "auto",
        ...(MODEL.includes("gpt-oss")
          ? { reasoning_effort: "low" }
          : {}),
      });

      const assistantMessage = response.choices[0].message;

      if (!assistantMessage.tool_calls?.length) {
        reply = assistantMessage.content || "";
        break;
      }

      agentMessages.push(assistantMessage);

      for (const toolCall of assistantMessage.tool_calls) {
        const functionName = toolCall.function.name;

        try {
          const toolFunction = toolFunctions[functionName];

          if (!toolFunction) {
            throw new Error("Unknown tool requested.");
          }

          const args = JSON.parse(
            toolCall.function.arguments || "{}",
          );

          const result = await toolFunction(args);

          agentMessages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(result),
          });

          if (
            functionName === "prepare_order" &&
            result?.intentId
          ) {
            orderPreview = result;
          }
        } catch (error) {
          console.error("Tool execution error:", error);

          agentMessages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify({
              error: "Unable to execute this request.",
            }),
          });
        }
      }
    }

    if (!reply) {
      reply = "I couldn't complete that request. Please try again.";
    }

    const suggested = new Map();
    let calc = null;
    let areaFailed = false;

    /* -------------------------------------------------------------- */
    /* CALCULATION MARKER                                             */
    /* -------------------------------------------------------------- */

    const cm = reply.match(
      /\[\[calc:([a-z0-9-]+)\|([^\]|]+)(?:\|([a-z]+))?\]\]/i,
    );

    if (cm) {
      const result = plan(
        cm[1],
        cm[2].trim(),
        cm[3] || "straight",
      );

      if (!result.error) {
        calc = result;

        const product = getProduct(result.productId);

        if (product) {
          suggested.set(product.id, summary(product));
        }
      } else if (result.error === "area") {
        areaFailed = true;
      }
    }

    /* -------------------------------------------------------------- */
    /* TILE ID MARKERS                                                */
    /* -------------------------------------------------------------- */

    const tileMatches = [
      ...reply.matchAll(/\[\[([a-z0-9-]+)\]\]/gi),
    ];

    for (const match of tileMatches) {
      const product = getProduct(match[1]);

      if (product) {
        suggested.set(product.id, summary(product));
      }
    }

    /* -------------------------------------------------------------- */
    /* PRODUCT NAME FALLBACK                                          */
    /* -------------------------------------------------------------- */

    for (const product of catalog) {
      if (
        reply.toLowerCase().includes(product.name.toLowerCase())
      ) {
        suggested.set(product.id, summary(product));
      }
    }

    /* -------------------------------------------------------------- */
    /* REMOVE INTERNAL MARKERS                                        */
    /* -------------------------------------------------------------- */

    reply = reply
      .replace(/\[\[calc:[^\]]+\]\]/gi, "")
      .replace(/\[\[[a-z0-9-]+\]\]/gi, "")
      .trim();

    if (areaFailed) {
      reply +=
        "\n\nI could not read the area. Please give it as sq ft, or length x width in feet or metres (for example 10 x 12 ft).";
    }

    return res.json({
      reply,
      suggested: [...suggested.values()].slice(0, 4),
      calc,
      orderPreview,
    });
  } catch (e) {
    console.error("CHAT ERROR:", e.status, e.message);

    return res.status(e.status === 429 ? 429 : 500).json({
      error:
        e.status === 429
          ? "The advisor is busy right now. Please try again in a minute."
          : "The advisor is unavailable right now.",
    });
  }
});

export default router;
