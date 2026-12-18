import { Router } from "express";
import nodemailer from "nodemailer";
import prisma from "../lib/prisma.js";
import { requireAuth, requireAdmin } from "../auth.js";
import { askGroq } from "../agents/groq.js";

const router = Router();
router.use(requireAuth, requireAdmin);

router.post("/draft", async (req, res) => {
  try {
    const campaign = String(req.body?.campaign || "").trim();
    const context = String(req.body?.context || "").trim();
    if (!campaign) return res.status(400).json({ error: "Describe the campaign or approved offer first." });
    const prompt = `You write persuasive but truthful promotional email for Suman Trading Company, a tile showroom in Madurai. Rewrite ONLY the campaign information supplied by the owner into an engaging email. Never invent a discount, price, deadline, product availability, free gift, eligibility rule, or claim. If no offer amount/terms are provided, do not add any. Return exactly two sections: SUBJECT: and BODY:. Include a clear call to action to browse the collection. Campaign supplied by owner: ${campaign}. Additional approved details: ${context || "None"}.`;
    const draft = await askGroq(prompt, [{ role: "user", content: `Create the campaign email from these owner-approved details only. Campaign: ${campaign}. Additional approved details: ${context || "None"}.` }], 0.35);
    res.json({ draft, campaign });
  } catch (error) { console.error("Marketing draft failed:", error); res.status(500).json({ error: "Could not generate the campaign draft." }); }
});

router.post("/send", async (req, res) => {
  try {
    const subject = String(req.body?.subject || "").trim();
    const body = String(req.body?.body || "").trim();
    if (!subject || !body) return res.status(400).json({ error: "A subject and email body are required." });
    const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) return res.status(503).json({ error: `SMTP is not configured. Missing: ${missing.join(", ")}` });
    const recipients = await prisma.customer.findMany({ where: { marketingOptIn: true }, select: { email: true, name: true } });
    if (!recipients.length) return res.json({ sent: 0, message: "No customers have opted in to promotional emails." });
    const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT), secure: String(process.env.SMTP_SECURE || "false") === "true", auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
    let sent = 0; const failed = [];
    for (const recipient of recipients) {
      try {
        await transporter.sendMail({ from: process.env.SMTP_FROM, to: recipient.email, subject, text: body.replaceAll("{{name}}", recipient.name || "there"), html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6">${body.replaceAll("{{name}}", recipient.name || "there").replace(/[&<>\"]/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])).replace(/\n/g,"<br>")}</div>` });
        sent++;
      } catch (error) { failed.push(recipient.email); console.error("Campaign email failed for", recipient.email, error.message); }
    }
    res.json({ sent, failed: failed.length, message: `Delivered to ${sent} opted-in customers.${failed.length ? ` ${failed.length} delivery attempts failed.` : ""}` });
  } catch (error) { console.error("Marketing send failed:", error); res.status(500).json({ error: "Unable to send campaign emails." }); }
});
export default router;
