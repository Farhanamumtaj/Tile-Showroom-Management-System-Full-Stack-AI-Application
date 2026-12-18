import "dotenv/config";
import express from "express";
import cors from "cors";
import auth from "./routes/auth.js";
import chat from "./routes/chat.js";
import graphChat from "./routes/graphChat.js";
import orders from "./routes/orders.js";
import admin from "./routes/admin.js";
import marketing from "./routes/marketing.js";
import visualization from "./routes/visualization.js";
import prisma from "./lib/prisma.js";
import { initializeLangGraph, closeLangGraph } from "./graph/index.js";

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:3000" }));
app.use(express.json({ limit: "7mb" }));
app.get("/api/health", (_, res) => res.json({ ok: true, orchestration: "langgraph", mcp: false }));

app.get("/api/products", async (_, res) => {
  try {
    const products = await prisma.product.findMany();
    res.json(products.map((p) => ({
      ...p, use: p.uses, desc: p.description, productType: p.productType || "TILE",
      unitLabel: p.unitLabel || "box", unitPrice: p.unitPrice,
      recommendationTags: p.recommendationTags || [], compatibleCategories: p.compatibleCategories || [],
      sizeLabel: `${p.w} x ${p.h} mm`,
      sqftPerPiece: Number(((p.w * p.h) / (304.8 * 304.8)).toFixed(3)),
      sqftPerBox: Number((((p.w * p.h) / (304.8 * 304.8)) * p.pcsPerBox).toFixed(2)),
      pricePerBox: p.productType && p.productType !== "TILE" ? Number(p.unitPrice || 0) : Math.round(p.pricePerSqft * ((p.w * p.h * p.pcsPerBox) / (304.8 * 304.8))),
    })));
  } catch (error) {
    console.error("Product fetch failed:", error);
    res.status(500).json({ error: "Unable to fetch products" });
  }
});

app.use("/api/auth", auth);
app.use("/api/chat/graph", graphChat);
app.use("/api/chat", chat);
app.use("/api/orders", orders);
app.use("/api/admin", admin);
app.use("/api/admin/marketing", marketing);
app.use("/api/visualization", visualization);

const port = Number(process.env.PORT || 4000);
let httpServer;
let shuttingDown = false;

async function startApplication() {
  try {
    await prisma.$connect();
    console.log("PostgreSQL connected successfully.");
    await initializeLangGraph();
    console.log("LangGraph initialized with PostgreSQL checkpointing.");
    httpServer = app.listen(port, () => {
      console.log(`Suman Trading API listening on :${port}`);
      console.log("AI orchestration: LangGraph Supervisor + 6 specialised agents; MCP is disabled.");
    });
  } catch (error) {
    console.error("Tile Showroom startup failed:", error?.stack || error?.message || error);
    await closeLangGraph().catch(() => {});
    await prisma.$disconnect().catch(() => {});
    process.exitCode = 1;
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received; shutting down Tile Showroom...`);
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  await closeLangGraph().catch((error) => console.error("LangGraph shutdown warning:", error.message));
  await prisma.$disconnect().catch(() => {});
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
await startApplication();
