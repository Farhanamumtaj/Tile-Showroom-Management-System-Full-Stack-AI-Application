
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api";
import { useApp } from "../providers";

export default function Orders() {
  const { token, ready } = useApp();

  const [orders, setOrders] = useState(null);
  const [err, setErr] = useState("");
  const [downloading, setDownloading] = useState("");

  useEffect(() => {
    if (ready && token) {
      api("/api/orders/mine", { token })
        .then(setOrders)
        .catch((e) => setErr(e.message));
    }
  }, [ready, token]);

  async function loadPdfLibraries() {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    return { jsPDF, autoTable };
  }

  function savePdf(doc, filename) {
    const safeName = String(filename || "document")
      .replace(/[^a-zA-Z0-9-_]/g, "_");

    doc.save(`${safeName}.pdf`);
  }

  function addWrappedText(doc, text, x, y, maxWidth = 180) {
    const lines = doc.splitTextToSize(String(text || "-"), maxWidth);
    doc.text(lines, x, y);
    return y + lines.length * 5;
  }

  function addCompanyHeader(doc, documentTitle) {
    doc.setFontSize(20);
    doc.text("SUMAN TRADING", 14, 20);

    doc.setFontSize(14);
    doc.text(documentTitle, 14, 30);

    doc.setFontSize(9);
    doc.text("Tile Showroom", 14, 37);
  }

  async function downloadQuotation(quotationId) {
    try {
      setDownloading(`quotation-${quotationId}`);
      setErr("");

      const data = await api(
        `/api/orders/quotations/${quotationId}`,
        { token }
      );

      const quotation = data.quotation || data;
      const customer = data.customer || quotation.customer || {};
      const address =
        customer.deliveryAddress ||
        quotation.deliveryAddress ||
        {};

      const { jsPDF, autoTable } = await loadPdfLibraries();
      const doc = new jsPDF();

      addCompanyHeader(doc, "QUOTATION");

      doc.setFontSize(10);
      doc.text(
        `Quotation Number: ${quotation.quotationNo || quotation.id || "-"}`,
        14,
        48
      );
      doc.text(
        `Quotation Date: ${new Date(
          quotation.createdAt || Date.now()
        ).toLocaleDateString("en-IN")}`,
        14,
        55
      );

      if (quotation.expiresAt) {
        doc.text(
          `Valid Until: ${new Date(
            quotation.expiresAt
          ).toLocaleString("en-IN")}`,
          14,
          62
        );
      }

      doc.setFontSize(12);
      doc.text("Customer Details", 14, 76);

      doc.setFontSize(10);
      doc.text(`Name: ${customer.name || "-"}`, 14, 84);
      doc.text(`Email: ${customer.email || "-"}`, 14, 91);
      doc.text(
        `Phone: ${customer.phone || address.phone || "-"}`,
        14,
        98
      );

      let addressY = 105;
      addressY = addWrappedText(
        doc,
        `Address: ${address.line || "-"}`,
        14,
        addressY
      );

      addressY = addWrappedText(
        doc,
        `${address.city || ""} ${address.pincode || ""}`,
        14,
        addressY
      );

      const items = Array.isArray(quotation.items)
        ? quotation.items
        : [];

      autoTable(doc, {
        startY: Math.max(120, addressY + 5),
        head: [[
          "Product",
          "Size / Unit",
          "Quantity",
          "Unit Price",
          "Total"
        ]],
        body: items.map((item) => [
          item.productName || item.name || "-",
          item.productType === "TILE" ? (item.size || "-") : (item.unitLabel || "unit"),
          item.quantity ?? item.boxes ?? 0,
          `Rs. ${Number(item.pricePerBox || 0).toFixed(2)}`,
          `Rs. ${Number(item.lineTotal || 0).toFixed(2)}`
        ]),
        theme: "grid",
        styles: { fontSize: 8 },
        headStyles: { fontSize: 9 }
      });

      let y = doc.lastAutoTable.finalY + 12;

      if (y > 250) {
        doc.addPage();
        y = 20;
      }

      doc.setFontSize(10);
      doc.text(
        `Total Boxes: ${quotation.totalBoxes || 0}`,
        14,
        y
      );
      y += 8;

      doc.text(
        `Subtotal: Rs. ${Number(
          quotation.subtotalAmount || 0
        ).toFixed(2)}`,
        14,
        y
      );
      y += 8;

      doc.text(
        `Discount: ${quotation.discountType || "NONE"} (${(
          Number(quotation.discountRate || 0) * 100
        ).toFixed(0)}%)`,
        14,
        y
      );
      y += 8;

      doc.text(
        `Discount Amount: Rs. ${Number(
          quotation.discountAmount || 0
        ).toFixed(2)}`,
        14,
        y
      );
      y += 10;

      doc.setFontSize(13);
      doc.text(
        `Final Amount: Rs. ${Number(
          quotation.totalAmount || 0
        ).toFixed(2)}`,
        14,
        y
      );

      doc.setFontSize(9);
      doc.text(
        "This document is a quotation and is not a payment receipt or sales invoice.",
        14,
        Math.min(y + 15, 285)
      );

      savePdf(doc, quotation.quotationNo || `Quotation-${quotationId}`);
    } catch (e) {
      setErr(e.message || "Unable to download quotation.");
    } finally {
      setDownloading("");
    }
  }

  async function downloadPaymentProof(orderId) {
    try {
      setDownloading(`payment-${orderId}`);
      setErr("");

      const data = await api(
        `/api/orders/${orderId}/payment-proof`,
        { token }
      );

      // Backend response shape:
      // { paymentProof: {...}, customer: {...} }
      const proof = data.paymentProof || {};
      const customer = data.customer || {};

      if (!proof.verified || proof.paymentStatus !== "PAID") {
        throw new Error(
          "Payment has not been verified. Payment proof cannot be generated."
        );
      }

      const { jsPDF } = await loadPdfLibraries();
      const doc = new jsPDF();

      addCompanyHeader(doc, "PAYMENT PROOF");

      doc.setFontSize(10);

      let y = 48;

      const rows = [
        ["Order ID", proof.orderId || orderId],
        ["Quotation Number", proof.quotationNo || "-"],
        [
          "Order Date",
          proof.orderDate
            ? new Date(proof.orderDate).toLocaleString("en-IN")
            : "-"
        ],
        ["Customer Name", customer.name || "-"],
        ["Customer Email", customer.email || "-"],
        [
          "Payment Amount",
          `Rs. ${Number(proof.paymentAmount || 0).toFixed(2)}`
        ],
        ["Currency", proof.currency || "INR"],
        ["Payment Status", proof.paymentStatus || "-"],
        ["Razorpay Order ID", proof.razorpayOrderId || "-"],
        ["Razorpay Payment ID", proof.razorpayPaymentId || "-"],
        ["Payment Verified", proof.verified ? "YES" : "NO"]
      ];

      for (const [label, value] of rows) {
        doc.setFont(undefined, "bold");
        doc.text(`${label}:`, 14, y);

        doc.setFont(undefined, "normal");
        const lines = doc.splitTextToSize(String(value), 115);
        doc.text(lines, 65, y);

        y += Math.max(8, lines.length * 5);

        if (y > 270) {
          doc.addPage();
          y = 20;
        }
      }

      doc.setFontSize(9);
      doc.text(
        "This document confirms payment verification recorded by Suman Trading.",
        14,
        Math.min(y + 10, 285)
      );

      savePdf(doc, `Payment-Proof-${orderId}`);
    } catch (e) {
      setErr(e.message || "Unable to download payment proof.");
    } finally {
      setDownloading("");
    }
  }

  async function downloadInvoice(orderId) {
    try {
      setDownloading(`invoice-${orderId}`);
      setErr("");

      const invoice = await api(
        `/api/orders/${orderId}/invoice`,
        { token }
      );

      const { jsPDF, autoTable } = await loadPdfLibraries();
      const doc = new jsPDF();

      addCompanyHeader(doc, "SALES INVOICE");

      doc.setFontSize(10);
      doc.text(`Invoice Number: ${invoice.invoiceNo}`, 14, 48);
      doc.text(
        `Invoice Date: ${new Date(
          invoice.invoiceDate
        ).toLocaleDateString("en-IN")}`,
        14,
        55
      );
      doc.text(`Order ID: ${invoice.order.id}`, 14, 62);

      const address = invoice.order.address || {};

      doc.setFontSize(12);
      doc.text("Customer Details", 14, 76);

      doc.setFontSize(10);
      doc.text(`Name: ${invoice.order.userName || "-"}`, 14, 84);
      doc.text(`Email: ${invoice.order.userEmail || "-"}`, 14, 91);
      doc.text(`Phone: ${address.phone || "-"}`, 14, 98);

      let y = 105;
      y = addWrappedText(
        doc,
        `Address: ${address.line || "-"}`,
        14,
        y
      );
      y = addWrappedText(
        doc,
        `${address.city || ""} - ${address.pincode || ""}`,
        14,
        y
      );

      autoTable(doc, {
        startY: Math.max(120, y + 5),
        head: [[
          "Product",
          "Size / Unit",
          "Quantity",
          "Unit Price",
          "Total"
        ]],
        body: (invoice.order.items || []).map((item) => [
          item.name,
          item.productType === "TILE" ? item.size : (item.unitLabel || "unit"),
          item.boxes,
          `Rs. ${Number(item.pricePerBox || 0).toFixed(2)}`,
          `Rs. ${Number(item.lineTotal || 0).toFixed(2)}`
        ]),
        theme: "grid",
        styles: { fontSize: 8 },
        headStyles: { fontSize: 9 }
      });

      let finalY = doc.lastAutoTable.finalY + 12;

      if (finalY > 260) {
        doc.addPage();
        finalY = 20;
      }

      doc.setFontSize(12);
      doc.text(
        `Grand Total: Rs. ${Number(invoice.amount || 0).toFixed(2)}`,
        14,
        finalY
      );

      doc.setFontSize(10);
      doc.text("Payment Status: PAID", 14, finalY + 9);
      doc.text(
        `Razorpay Payment ID: ${
          invoice.payment?.razorpayPaymentId || "-"
        }`,
        14,
        finalY + 16
      );

      savePdf(doc, invoice.invoiceNo);
    } catch (e) {
      setErr(e.message || "Unable to download invoice.");
    } finally {
      setDownloading("");
    }
  }

  if (ready && !token) {
    return (
      <div className="wrap narrow sec">
        <h1 className="h1">My orders</h1>
        <p className="lead">Sign in to see your orders.</p>
        <Link className="btn" href="/login">
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="wrap narrow sec">
      <h1 className="h1">My orders</h1>

      {err && <p className="err">{err}</p>}

      {orders === null && !err && (
        <p className="muted">Loading your orders...</p>
      )}

      {orders?.length === 0 && (
        <p className="lead">
          No orders yet.{" "}
          <Link href="/#collection" className="u">
            Browse tiles
          </Link>
        </p>
      )}

      {orders?.map((o) => (
        <div key={o.id} className="panel mb">
          <div className="row">
            <b>{o.id}</b>
            <span className="tag">{o.status}</span>
          </div>

          <p className="muted sm">
            {new Date(o.createdAt).toLocaleDateString("en-IN", {
              dateStyle: "medium"
            })}
          </p>

          {(o.items || []).map((i) => (
            <div key={i.productId} className="row sm">
              <span>
                {i.name} × {i.boxes} boxes
              </span>
              <span>
                {`Rs. ${Number(i.lineTotal || 0).toFixed(2)}`}
              </span>
            </div>
          ))}

          <div className="row">
            <b>Total</b>
            <b>{`Rs. ${Number(o.total || 0).toFixed(2)}`}</b>
          </div>

          {o.discountAmount > 0 && (
            <div className="muted sm">
              Discount: {o.discountType} (
              {(Number(o.discountRate || 0) * 100).toFixed(0)}%) — Rs.{" "}
              {Number(o.discountAmount).toFixed(2)}
            </div>
          )}

          <div className="row mt" style={{ flexWrap: "wrap", gap: "8px" }}>
            {o.documents?.quotation && o.quotationId && (
              <button
                className="btn"
                disabled={Boolean(downloading)}
                onClick={() => downloadQuotation(o.quotationId)}
              >
                {downloading === `quotation-${o.quotationId}`
                  ? "Generating..."
                  : "Download Quotation PDF"}
              </button>
            )}

            {o.documents?.paymentProof && (
              <button
                className="btn"
                disabled={Boolean(downloading)}
                onClick={() => downloadPaymentProof(o.id)}
              >
                {downloading === `payment-${o.id}`
                  ? "Generating..."
                  : "Download Payment Proof"}
              </button>
            )}

            {o.documents?.invoice && o.status === "DELIVERED" && (
              <button
                className="btn"
                disabled={Boolean(downloading)}
                onClick={() => downloadInvoice(o.id)}
              >
                {downloading === `invoice-${o.id}`
                  ? "Generating..."
                  : "Download Invoice PDF"}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
