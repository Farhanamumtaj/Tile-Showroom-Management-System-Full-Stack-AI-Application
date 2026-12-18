import nodemailer from "nodemailer";
import prisma from "../lib/prisma.js";

function transporter() {
  const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"];
  if (required.some((key) => !process.env[key])) return null;
  return nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT), secure: String(process.env.SMTP_SECURE || "false") === "true", auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
}
export async function sendTransactionalEmail(customerId, subject, text) {
  try {
    const [customer, mailer] = await Promise.all([prisma.customer.findUnique({ where: { id: customerId }, select: { email: true, name: true, transactionalEmailEnabled: true } }), Promise.resolve(transporter())]);
    if (!customer?.transactionalEmailEnabled || !mailer) return { sent: false, reason: "SMTP_NOT_CONFIGURED_OR_DISABLED" };
    await mailer.sendMail({ from: process.env.SMTP_FROM, to: customer.email, subject, text: text.replaceAll("{{name}}", customer.name || "Customer") });
    return { sent: true };
  } catch (error) { console.error("Transactional email delivery failed:", error.message); return { sent: false, reason: "DELIVERY_FAILED" }; }
}
