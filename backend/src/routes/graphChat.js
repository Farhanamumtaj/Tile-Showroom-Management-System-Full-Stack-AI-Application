import { Router } from "express";
import { createHash } from "node:crypto";
import { requireAuth } from "../auth.js";
import { getCustomerByEmail } from "../services/ai/order.service.js";
import { runTileShowroomGraph } from "../graph/index.js";

const router = Router();
const rateHits = new Map();
setInterval(() => rateHits.clear(), 60_000).unref();
const LANGUAGES = ["English", "தமிழ் (Tamil)", "हिन्दी (Hindi)", "తెలుగు (Telugu)", "മലയാളം (Malayalam)", "ಕನ್ನಡ (Kannada)"];

router.post("/message", requireAuth, async (req, res) => {
  const hitCount = (rateHits.get(req.ip) || 0) + 1;
  rateHits.set(req.ip, hitCount);
  if (hitCount > 30) return res.status(429).json({ error: "Too many chat messages. Please wait a minute." });
  const messages = req.body?.messages;
  const language = req.body?.language || "English";
  const clientThreadId = typeof req.body?.threadId === "string" ? req.body.threadId.trim() : "";
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 50 || !messages.every((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string" && m.content.trim() && m.content.length <= 3000)) {
    return res.status(400).json({ error: "Invalid conversation messages." });
  }
  if (!LANGUAGES.includes(language)) return res.status(400).json({ error: "Unsupported language selection." });
  if (!clientThreadId || clientThreadId.length > 128) return res.status(400).json({ error: "A valid conversation thread ID is required." });
  const latest = [...messages].reverse().find((m) => m.role === "user");
  if (!latest) return res.status(400).json({ error: "Please enter a message." });
  try {
    const customer = await getCustomerByEmail(req.user.email);
    if (!customer) return res.status(401).json({ error: "Customer account could not be verified. Please sign in again." });
    // Bind checkpoint threads to the authenticated account; a client cannot
    // read or continue another customer's graph state by guessing a thread ID.
    const threadId = createHash("sha256").update(`${req.user.email.toLowerCase()}:${clientThreadId}`).digest("hex");
    const result = await runTileShowroomGraph({ messages, customerId: customer.id, threadId, language });
    const reply = String(result.reply || "I couldn't complete that request. Please try again.")
      .replace(/\[\[[a-z0-9_-]+\]\]/gi, "").trim();
    return res.json({ reply, suggested: Array.isArray(result.suggested) ? result.suggested : [], calc: result.calc || null, orderPreview: result.orderPreview || null, route: result.route });
  } catch (error) {
    console.error("LangGraph chat failed:", error?.stack || error?.message || error);
    return res.status(502).json({ error: error?.message || "The tile assistant is temporarily unavailable." });
  }
});

export default router;
