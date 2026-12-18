
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, inr } from "../../../lib/api";
import { useApp } from "../../providers";

async function loadPdfLibraries() {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  return { jsPDF, autoTable };
}

function formatDate(value) {
  if (!value) return "-";

  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatAddress(address) {
  if (!address) return "Not provided";

  if (typeof address === "string") return address;

  return [
    address.name,
    address.line,
    address.address,
    address.city,
    address.state,
    address.pincode,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

function addCompanyHeader(doc, title) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text("SUMAN TRADING", 14, 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(title.toUpperCase(), 14, 28);

  doc.setDrawColor(180);
  doc.line(14, 32, 196, 32);
}

// ==========================================
// SHARED PURCHASE ORDER PDF GENERATOR
// ==========================================

async function generatePurchaseOrderPdf(po) {
  if (!po) {
    throw new Error("Purchase order details were not returned.");
  }

  const { jsPDF, autoTable } = await loadPdfLibraries();
  const doc = new jsPDF();

  addCompanyHeader(doc, "Purchase Order");

  doc.setFontSize(10);
  doc.text(`PO Number: ${po.poNumber || "-"}`, 14, 42);
  doc.text(`Date: ${formatDate(po.date)}`, 14, 49);
  doc.text(`Customer Order ID: ${po.customerOrderId || "-"}`, 14, 56);
  doc.text(`Destination Branch: ${po.branch?.name || "-"}`, 14, 63);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Vendor Details", 14, 74);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Name: ${po.vendor?.name || "-"}`, 14, 82);
  doc.text(`Rating: ${po.vendor?.rating ?? "-"}`, 14, 89);
  doc.text(`Credit Terms: ${po.vendor?.credit || "-"}`, 14, 96);
  doc.text(
    `Expected Delivery: ${po.vendor?.deliveryDays ?? "-"} days`,
    14,
    103
  );

  autoTable(doc, {
    startY: 112,
    head: [["Product", "Boxes", "Cost / Box", "Line Total"]],
    body: (po.items || []).map((item) => [
      item.name || "-",
      item.boxes ?? 0,
      `Rs. ${(item.costPerBox)}`,
      `Rs. ${(item.lineTotal)}`,
    ]),
    theme: "grid",
    styles: { fontSize: 9 },
  });

  let finalY = doc.lastAutoTable.finalY + 10;

  if (finalY > 265) {
    doc.addPage();
    finalY = 25;
  }

  doc.setFontSize(12);
  doc.text(
    `Total Procurement Cost: Rs. ${(po.total)}`,
    14,
    finalY
  );

  doc.setFontSize(10);
  doc.text(
    `Procurement Status: ${po.procurementStatus || "-"}`,
    14,
    finalY + 8
  );

  doc.save(`${po.poNumber || "Purchase-Order"}.pdf`);
}

// ==========================================
// SHARED INVOICE PDF GENERATOR
// ==========================================

async function generateInvoicePdf(invoice) {
  if (!invoice?.invoiceNo || !invoice.orderId) {
    throw new Error("Complete invoice details were not returned.");
  }

  const { jsPDF, autoTable } = await loadPdfLibraries();
  const doc = new jsPDF();

  addCompanyHeader(doc, "Tax Invoice");

  doc.setFontSize(10);
  doc.text(`Invoice Number: ${invoice.invoiceNo}`, 14, 42);
  doc.text(`Invoice Date: ${formatDate(invoice.invoiceDate)}`, 14, 49);
  doc.text(`Order ID: ${invoice.orderId}`, 14, 56);
  doc.text(`Order Date: ${formatDate(invoice.orderDate)}`, 14, 63);
  doc.text(`Delivery Date: ${formatDate(invoice.deliveredAt)}`, 14, 70);

  doc.setFont("helvetica", "bold");
  doc.text("Customer Details", 14, 83);

  doc.setFont("helvetica", "normal");
  doc.text(`Name: ${invoice.customer?.name || "-"}`, 14, 91);
  doc.text(`Email: ${invoice.customer?.email || "-"}`, 14, 98);
  doc.text(`Phone: ${invoice.customer?.phone || "-"}`, 14, 105);

  const addressLines = doc.splitTextToSize(
    `Delivery Address: ${formatAddress(
      invoice.customer?.deliveryAddress
    )}`,
    180
  );

  doc.text(addressLines, 14, 112);

  const tableStartY = 119 + addressLines.length * 5;

  autoTable(doc, {
    startY: tableStartY,
    head: [["Product", "Size", "Boxes", "Price / Box", "Line Total"]],
    body: (invoice.items || []).map((item) => [
      item.name || "-",
      item.size || "-",
      item.boxes ?? 0,
      inr(item.pricePerBox),
      inr(item.lineTotal),
    ]),
    theme: "grid",
    styles: { fontSize: 8 },
    columnStyles: {
      0: { cellWidth: 48 },
      1: { cellWidth: 30 },
    },
  });

  let finalY = doc.lastAutoTable.finalY + 12;

  if (finalY > 235) {
    doc.addPage();
    finalY = 25;
  }

  doc.setFontSize(10);
  doc.text(`Total Boxes: ${invoice.totalBoxes ?? 0}`, 14, finalY);

  doc.text(
    `Subtotal: ${inr(invoice.subtotalAmount)}`,
    14,
    finalY + 9
  );

  doc.text(
    `Discount (${(
      Number(invoice.discountRate || 0) * 100
    ).toFixed(0)}% - ${invoice.discountType || "NONE"}): ${inr(
      invoice.discountAmount
    )}`,
    14,
    finalY + 18
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(
    `Final Amount: ${inr(invoice.totalAmount)}`,
    14,
    finalY + 31
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);

  doc.text(
    `Payment Status: ${invoice.payment?.status || "-"}`,
    14,
    finalY + 42
  );

  doc.text(
    `Payment Reference: ${
      invoice.payment?.razorpayPaymentId || "-"
    }`,
    14,
    finalY + 49
  );

  doc.text(
    "Thank you for choosing Suman Trading.",
    14,
    finalY + 65
  );

  doc.save(`${invoice.invoiceNo}.pdf`);
}

export default function Admin() {
  const { user, token, ready } = useApp();

  const [orders, setOrders] = useState([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const [agentMessage, setAgentMessage] = useState("");
  const [agentResult, setAgentResult] = useState(null);
  const [agentOrderId, setAgentOrderId] = useState("");
  const [agentPriority, setAgentPriority] = useState("balanced");
  const [stockAlerts, setStockAlerts] = useState([]);
  const [stockVendorSelections, setStockVendorSelections] = useState({});
  const [stockLoading, setStockLoading] = useState(false);
  const [stockDisclaimer, setStockDisclaimer] = useState("");

  useEffect(() => {
    if (ready && user?.admin && token) {
      api("/api/admin/orders", { token })
        .then((data) => {
          setOrders(Array.isArray(data.orders) ? data.orders : []);
        })
        .catch((e) => setErr(e.message));
      loadStockHealth();
    }
  }, [ready, user, token]);

  async function loadStockHealth() {
    if (!token) return;
    setStockLoading(true);
    try {
      const data = await api("/api/admin/inventory-health", { token });
      setStockAlerts(Array.isArray(data.alerts) ? data.alerts : []);
      setStockDisclaimer(data.disclaimer || "");
      setStockVendorSelections((previous) => {
        const next = { ...previous };
        for (const alert of data.alerts || []) {
          const key = `${alert.branchId}:${alert.productId}`;
          if (!next[key] && alert.recommendedVendor?.vendorId) {
            next[key] = alert.recommendedVendor.vendorId;
          }
        }
        return next;
      });
    } catch (e) {
      setErr(e.message);
    } finally {
      setStockLoading(false);
    }
  }

  async function placeStockReplenishment(alert) {
    const key = `${alert.branchId}:${alert.productId}`;
    const vendorId = stockVendorSelections[key] || alert.recommendedVendor?.vendorId;
    if (!vendorId) {
      setErr("Choose a supplier before placing the replenishment PO.");
      return;
    }
    setBusy(`stock-po-${key}`);
    setErr("");
    try {
      const data = await api("/api/admin/inventory-replenishment/place-po", {
        method: "POST",
        token,
        body: {
          branchId: alert.branchId,
          productId: alert.productId,
          quantity: alert.reorderQuantity,
          vendorId,
        },
      });
      await generatePurchaseOrderPdf(data.purchaseOrder);
      await loadStockHealth();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // COMPARE VENDORS
  // ==========================================

  async function compare(id) {
    setBusy(`compare-${id}`);
    setErr("");

    try {
      const data = await api(`/api/admin/orders/${id}/compare`, {
        method: "POST",
        token,
      });

      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? { ...order, vendorAnalysis: data }
            : order
        )
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // AI PROCUREMENT ASSISTANT
  // ==========================================

  async function runProcurementAgent() {
    if (!agentOrderId) {
      setErr("Please select a customer order.");
      return;
    }

    setBusy("agent");
    setErr("");
    setAgentResult(null);

    try {
      const data = await api("/api/admin/procurement-agent", {
        method: "POST",
        token,
        body: {
          orderId: agentOrderId,
          priority: agentPriority,
          message: agentMessage,
        },
      });

      setAgentResult(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // SELECT VENDOR
  // ==========================================

  async function choose(id, vendorId) {
    setBusy(`vendor-${id}`);
    setErr("");

    try {
      const data = await api(`/api/admin/orders/${id}/select-vendor`, {
        method: "POST",
        token,
        body: { vendorId },
      });

      const saved = data.order;

      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? {
                ...order,
                selectedVendor: saved.selectedVendor,
                procurementStatus: saved.procurementStatus,
              }
            : order
        )
      );

      return true;
    } catch (e) {
      setErr(e.message);
      return false;
    } finally {
      setBusy("");
    }
  }

  async function selectRecommendedVendor() {
    if (!agentResult?.recommendation?.vendorId || !agentOrderId) {
      setErr("No vendor recommendation is available.");
      return;
    }

    const vendorId = agentResult.recommendation.vendorId;
    const success = await choose(agentOrderId, vendorId);

    if (success) {
      setAgentResult((previous) => ({
        ...previous,
        selectedVendorId: vendorId,
      }));
    }
  }

  async function selectAgentVendor(vendorId) {
    if (!agentOrderId) return;

    const success = await choose(agentOrderId, vendorId);

    if (success) {
      setAgentResult((previous) => ({
        ...previous,
        selectedVendorId: vendorId,
      }));
    }
  }

  // ==========================================
  // UPDATE PROCUREMENT STATUS
  // ==========================================

  async function updateProcurementStatus(id, status) {
    setBusy(`procurement-${id}`);
    setErr("");

    try {
      const data = await api(
        `/api/admin/orders/${id}/procurement-status`,
        {
          method: "PATCH",
          token,
          body: { status },
        }
      );

      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? {
                ...order,
                procurementStatus: data.procurementStatus,
                documents: {
                  ...order.documents,
                  purchaseOrder:
                    data.procurementStatus === "PO_PLACED" &&
                    Boolean(order.selectedVendor),
                },
              }
            : order
        )
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // GENERATE PURCHASE ORDER PDF
  // ==========================================

  async function generatePurchaseOrder(id) {
    const data = await api(
      `/api/admin/orders/${id}/purchase-order`,
      { token }
    );

    if (!data.purchaseOrder) {
      throw new Error("Purchase order details were not returned.");
    }

    await generatePurchaseOrderPdf(data.purchaseOrder);
  }

  // ==========================================
  // CONFIRM PO PLACEMENT, THEN DOWNLOAD
  // ==========================================

  async function confirmAndDownloadPurchaseOrder(id) {
    setBusy(`placing-po-${id}`);
    setErr("");

    try {
      const data = await api(
        `/api/admin/orders/${id}/procurement-status`,
        {
          method: "PATCH",
          token,
          body: { status: "PO_PLACED" },
        }
      );

      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? {
                ...order,
                procurementStatus: data.procurementStatus,
                documents: {
                  ...order.documents,
                  purchaseOrder: true,
                },
              }
            : order
        )
      );

      // Download only after the backend confirms PO_PLACED.
      await generatePurchaseOrder(id);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // FETCH AND DOWNLOAD INVOICE
  // ==========================================

  async function downloadInvoice(id) {
    setBusy(`invoice-${id}`);
    setErr("");

    try {
      const data = await api(
        `/api/admin/orders/${id}/invoice`,
        { token }
      );

      if (!data.invoice) {
        throw new Error("Invoice details were not returned.");
      }

      await generateInvoicePdf(data.invoice);

      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? {
                ...order,
                documents: {
                  ...order.documents,
                  invoice: true,
                },
              }
            : order
        )
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // MARK DELIVERED AND AUTOMATICALLY DOWNLOAD
  // ==========================================

  async function markDeliveredAndDownloadInvoice(id) {
    setBusy(`delivery-${id}`);
    setErr("");

    try {
      // Step 1: Ask backend to confirm delivery.
      // Backend verifies payment, creates the invoice and
      // updates the order status in one transaction.
      const result = await api(
        `/api/admin/orders/${id}/delivery-status`,
        {
          method: "PATCH",
          token,
          body: { status: "DELIVERED" },
        }
      );

      if (!result.success || result.status !== "DELIVERED") {
        throw new Error(
          "The backend did not confirm successful delivery."
        );
      }

      // Update the dashboard immediately after backend success.
      setOrders((previous) =>
        previous.map((order) =>
          order.id === id
            ? {
                ...order,
                orderStatus: result.status,
                deliveredAt: result.deliveredAt,
                documents: {
                  ...order.documents,
                  invoice: Boolean(result.invoice),
                },
              }
            : order
        )
      );

      // Step 2: Fetch the database-backed invoice details.
      const invoiceData = await api(
        `/api/admin/orders/${id}/invoice`,
        { token }
      );

      if (!invoiceData.invoice) {
        throw new Error(
          "Delivery was saved, but invoice details could not be retrieved. Please use Download Invoice to try again."
        );
      }

      // Step 3: Generate the PDF.
      await generateInvoicePdf(invoiceData.invoice);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  // ==========================================
  // AUTHENTICATION / ACCESS
  // ==========================================

  if (!ready) return null;

  if (!user?.admin) {
    return (
      <div className="wrap narrow sec">
        <h1 className="h1">Owner desk</h1>
        <p className="lead">
          Sign in with an owner Gmail ID to view orders.
        </p>
        <Link className="btn" href="/login">
          Sign in
        </Link>
      </div>
    );
  }

  // ==========================================
  // ADMIN DASHBOARD
  // ==========================================

  return (
    <div className="wrap sec">
      <h1 className="h1">Owner desk</h1>

      {/* PROACTIVE STOCKOUT PREVENTION */}
      <section className="panel mb">
        <div className="row">
          <div>
            <h2>Branch stock alerts</h2>
            <p className="muted sm">
              Alerts trigger when available tile stock is 15 boxes or less, or when the branch's last 30-day sales exceed available stock.
            </p>
          </div>
          <button className="btn sm" disabled={stockLoading} onClick={loadStockHealth}>
            {stockLoading ? "Refreshing..." : "Refresh stock"}
          </button>
        </div>

        {stockAlerts.length === 0 ? (
          <p className="muted mt">{stockLoading ? "Checking branch inventory and sales..." : "No branch tile stock alerts right now."}</p>
        ) : (
          stockAlerts.map((alert) => {
            const key = `${alert.branchId}:${alert.productId}`;
            const selectedVendorId = stockVendorSelections[key] || alert.recommendedVendor?.vendorId || "";
            const selectedVendor = (alert.vendors || []).find((vendor) => vendor.vendorId === selectedVendorId);
            return (
              <div className="panel mt" key={key}>
                <div className="row">
                  <div>
                    <b>{alert.productName}</b>
                    <p className="muted sm">{alert.branchName} ({alert.branchCode}) · {alert.category}</p>
                  </div>
                  <span className="tag">Low stock</span>
                </div>
                <div className="three mt">
                  <div><span className="muted sm">Available</span><h3>{alert.available} boxes</h3></div>
                  <div><span className="muted sm">Sales · last 30 days</span><h3>{alert.salesLast30Days} boxes</h3></div>
                  <div><span className="muted sm">Reorder quantity</span><h3>{alert.reorderQuantity} boxes</h3></div>
                </div>
                {alert.reasons?.map((reason) => <p className="muted sm" key={reason}>• {reason}</p>)}

                {alert.recommendedVendor && (
                  <div className="mt">
                    <p><b>Agent's top recommendation:</b> {alert.recommendedVendor.name}</p>
                    <p className="muted sm">
                      Estimated cost {inr(alert.recommendedVendor.estimatedCost)} · {alert.recommendedVendor.deliveryDays} day(s) · {alert.recommendedVendor.fullyAvailable ? "Estimated stock available" : "Estimated stock is insufficient"}
                    </p>
                  </div>
                )}

                <label className="mt">Choose supplier (you can override the recommendation)</label>
                <select
                  value={selectedVendorId}
                  onChange={(event) => setStockVendorSelections((previous) => ({ ...previous, [key]: event.target.value }))}
                >
                  <option value="">Select a supplier</option>
                  {(alert.vendors || []).map((vendor) => (
                    <option key={vendor.vendorId} value={vendor.vendorId} disabled={!vendor.fullyAvailable}>
                      {vendor.name} — {inr(vendor.estimatedCost)} — {vendor.deliveryDays} day(s) {vendor.fullyAvailable ? "" : `(only ${vendor.availableQuantity} estimated)`}
                    </option>
                  ))}
                </select>
                {selectedVendor && (
                  <p className="muted sm mt">
                    Selected: {selectedVendor.name} · {inr(selectedVendor.estimatedCost)} · {selectedVendor.deliveryDays} day(s)
                  </p>
                )}
                <button
                  className="btn mt"
                  disabled={!selectedVendor?.fullyAvailable || busy === `stock-po-${key}`}
                  onClick={() => placeStockReplenishment(alert)}
                >
                  {busy === `stock-po-${key}` ? "Creating PO and downloading..." : "Place replenishment PO & download"}
                </button>
              </div>
            );
          })
        )}
        <p className="muted sm mt">{stockDisclaimer || "Supplier price, stock and delivery estimates must be confirmed directly with the supplier."}</p>
      </section>

      {/* AI PROCUREMENT ASSISTANT */}
      <section className="panel mb">
        <div className="row">
          <div>
            <h2>AI Procurement Assistant</h2>
            <p className="muted sm">
              Compare vendors and get procurement recommendations.
            </p>
          </div>
          <span className="tag">Owner AI Agent</span>
        </div>

        <div className="panel mt">
          <p>
            <b>Assistant:</b> Hello! I can help you compare vendors,
            find the fastest delivery and evaluate estimated profit.
          </p>
        </div>

        <label className="mt">Select customer order</label>
        <select
          value={agentOrderId}
          onChange={(e) => {
            setAgentOrderId(e.target.value);
            setAgentResult(null);
          }}
        >
          <option value="">Select an order</option>
          {orders.map((order) => (
            <option key={order.id} value={order.id}>
              {order.customer?.name || "Customer"} - {order.id}
            </option>
          ))}
        </select>

        <label className="mt">Priority</label>
        <select
          value={agentPriority}
          onChange={(e) => {
            setAgentPriority(e.target.value);
            setAgentResult(null);
          }}
        >
          <option value="balanced">Balanced (best value)</option>
          <option value="fastest">Fast delivery</option>
          <option value="best_price">Best price</option>
          <option value="high_rating">High rating</option>
          <option value="highest_profit">Highest profit</option>
        </select>

        <label className="mt">Extra instruction (optional)</label>
        <textarea
          rows={3}
          value={agentMessage}
          onChange={(e) => setAgentMessage(e.target.value)}
          placeholder="Example: Choose the vendor who delivers fastest..."
        />

        <button
          className="btn mt"
          disabled={busy === "agent"}
          onClick={runProcurementAgent}
        >
          {busy === "agent" ? "Analyzing vendors..." : "Send instruction"}
        </button>

        {agentResult && (
          <div className="mt">
            <h3>Procurement Analysis</h3>
            <p>{agentResult.message}</p>

            <div className="panel">
              <h3>Recommended Vendor</h3>
              <h2>{agentResult.recommendation?.name}</h2>
              <p>
                Estimated cost:{" "}
                {inr(agentResult.recommendation?.total || 0)}
              </p>
              <p>
                Estimated profit:{" "}
                {inr(agentResult.recommendation?.margin || 0)}
              </p>
              <p>
                Delivery: {agentResult.recommendation?.deliveryDays} days
              </p>
              <p>Rating: {agentResult.recommendation?.rating}</p>

              <p className="muted sm">
                This is a recommendation, not an order placed with the supplier.
              </p>

              <button
                className="btn"
                disabled={
                  busy === `vendor-${agentOrderId}` ||
                  Boolean(agentResult.selectedVendorId)
                }
                onClick={selectRecommendedVendor}
              >
                {agentResult.selectedVendorId
                  ? "Vendor Selected"
                  : "Select Recommended Vendor"}
              </button>

              {agentResult.selectedVendorId && (
                <div className="mt">
                  <p className="muted sm">
                    Vendor selection saved. You can now place the purchase order.
                  </p>

                  <button
                    className="btn"
                    disabled={busy === `placing-po-${agentOrderId}`}
                    onClick={() =>
                      confirmAndDownloadPurchaseOrder(agentOrderId)
                    }
                  >
                    {busy === `placing-po-${agentOrderId}`
                      ? "Placing Purchase Order..."
                      : "Confirm & Place Purchase Order"}
                  </button>
                </div>
              )}
            </div>

            <h3 className="mt">All Vendor Comparisons</h3>

            {(agentResult.vendors || []).map((vendor) => (
              <div className="panel mb" key={vendor.vendorId}>
                <div className="row">
                  <b>{vendor.name}</b>
                  <span className="tag">
                    {vendor.fullyAvailable ? "Full stock" : "Short stock"}
                  </span>
                </div>

                <p>Estimated cost: {inr(vendor.total)}</p>
                <p>Estimated profit: {inr(vendor.margin)}</p>
                <p>Delivery: {vendor.deliveryDays} days</p>
                <p>Rating: {vendor.rating}</p>
                <p>Credit: {vendor.credit}</p>

                {vendor.fullyAvailable && (
                  <button
                    className="btn sm mt"
                    disabled={Boolean(agentResult.selectedVendorId)}
                    onClick={() => selectAgentVendor(vendor.vendorId)}
                  >
                    Select this vendor
                  </button>
                )}
              </div>
            ))}

            <p className="muted sm">{agentResult.disclaimer}</p>
          </div>
        )}
      </section>

      {err && <p className="err">{err}</p>}

      {orders.length === 0 && (
        <p className="lead">No customer orders yet.</p>
      )}

      {orders.map((order) => (
        <section key={order.id} className="panel mb">
          {/* ORDER HEADER */}
          <div className="row">
            <div>
              <b>{order.id}</b>
              <span className="muted">
                {order.customer?.name || "Customer"} (
                {order.customer?.email || "-"}),{" "}
                {order.customer?.phone || "-"}
              </span>
            </div>

            <span className="tag">{order.orderStatus}</span>
          </div>

          <div className="muted sm">
            {formatAddress(order.deliveryAddress)}
            {order.notes && ` | Note: ${order.notes}`}
          </div>

          {/* CUSTOMER ORDER ITEMS */}
          <div className="items">
            {(order.items || []).map((item, itemIndex) => (
              <div key={`${item.productId}-${item.customization?.customTileUploadId || itemIndex}`} className="row sm">
                <span>
                  {item.name}, {item.productType === "TILE" ? `${item.size} × ${item.boxes} boxes` : `${item.boxes} ${item.unitLabel || "units"}`}
                  {item.customization?.fileName ? ` · Customer photo: ${item.customization.fileName}` : ""}
                </span>
                <span>{inr(item.lineTotal)}</span>
              </div>
            ))}
          </div>

          {/* CUSTOMER PRICING BREAKDOWN */}
          <div className="panel mt">
            <h3>Customer Order Summary</h3>

            <div className="row">
              <span>Total boxes</span>
              <b>{order.totalBoxes}</b>
            </div>

            <div className="row">
              <span>Subtotal</span>
              <span>{inr(order.subtotalAmount)}</span>
            </div>

            <div className="row">
              <span>
                Discount ({(
                  Number(order.discountRate || 0) * 100
                ).toFixed(0)}%)
                {order.discountType && ` - ${order.discountType}`}
              </span>
              <span>- {inr(order.discountAmount || 0)}</span>
            </div>

            <div className="row">
              <b>Customer total</b>
              <b>{inr(order.totalAmount)}</b>
            </div>

            <p className="muted sm">
              Payment: {order.payment?.status || "NOT_INITIATED"}
            </p>
          </div>

          {/* PROCUREMENT */}
          <div className="mt">
            <h3>Vendor Procurement</h3>

            {order.selectedVendor ? (
              <>
                <p>
                  Selected vendor: <b>{order.selectedVendor.name}</b>
                </p>

                <p>
                  Estimated procurement cost:{" "}
                  {inr(order.selectedVendor.total)}
                </p>

                <p>
                  Estimated margin:{" "}
                  {inr(order.totalAmount - order.selectedVendor.total)}
                </p>

                <label className="mt">Procurement status</label>

                <select
                  value={order.procurementStatus || "NOT_ORDERED"}
                  disabled={busy === `procurement-${order.id}`}
                  onChange={(e) =>
                    updateProcurementStatus(order.id, e.target.value)
                  }
                >
                  <option value="NOT_ORDERED">Not ordered</option>
                  <option value="PO_PLACED">Purchase order placed</option>
                  <option value="VENDOR_CONFIRMED">Vendor confirmed</option>
                  <option value="DISPATCHED">Dispatched</option>
                  <option value="RECEIVED">Received</option>
                </select>

                {order.procurementStatus === "NOT_ORDERED" && (
                  <button
                    className="btn mt"
                    disabled={busy === `placing-po-${order.id}`}
                    onClick={() =>
                      confirmAndDownloadPurchaseOrder(order.id)
                    }
                  >
                    {busy === `placing-po-${order.id}`
                      ? "Placing Purchase Order..."
                      : "Confirm & Place Purchase Order"}
                  </button>
                )}

                {order.procurementStatus === "PO_PLACED" && (
                  <button
                    className="btn mt"
                    disabled={busy === `po-${order.id}`}
                    onClick={async () => {
                      setBusy(`po-${order.id}`);
                      setErr("");

                      try {
                        await generatePurchaseOrder(order.id);
                      } catch (e) {
                        setErr(e.message);
                      } finally {
                        setBusy("");
                      }
                    }}
                  >
                    {busy === `po-${order.id}`
                      ? "Generating..."
                      : "Download Purchase Order"}
                  </button>
                )}

                {order.procurementStatus !== "NOT_ORDERED" &&
                  order.procurementStatus !== "PO_PLACED" && (
                    <button
                      className="btn mt"
                      disabled={busy === `po-${order.id}`}
                      onClick={async () => {
                        setBusy(`po-${order.id}`);
                        setErr("");

                        try {
                          await generatePurchaseOrder(order.id);
                        } catch (e) {
                          setErr(e.message);
                        } finally {
                          setBusy("");
                        }
                      }}
                    >
                      {busy === `po-${order.id}`
                        ? "Generating..."
                        : "Download Purchase Order"}
                    </button>
                  )}
              </>
            ) : (
              <button
                className="btn"
                disabled={busy === `compare-${order.id}`}
                onClick={() => compare(order.id)}
              >
                {busy === `compare-${order.id}`
                  ? "Comparing vendors..."
                  : order.vendorAnalysis
                    ? "Compare again"
                    : "Compare vendors"}
              </button>
            )}

            {order.vendorAnalysis && !order.selectedVendor && (
              <div className="vend">
                {order.vendorAnalysis.summary && (
                  <p className="lead sm">
                    {order.vendorAnalysis.summary}
                  </p>
                )}

                <p className="muted sm">
                  {order.vendorAnalysis.source === "ai"
                    ? "Ranked by the AI procurement analyst."
                    : "Ranked by the built-in scoring rules."}
                </p>

                <div className="three">
                  {(order.vendorAnalysis.top3 || []).map((vendor) => (
                    <div
                      key={vendor.vendorId}
                      className={`vcard ${
                        vendor.rank === 1 ? "best" : ""
                      }`}
                    >
                      <div className="row">
                        <b>
                          {vendor.rank === 1
                            ? "Best value"
                            : `Option ${vendor.rank}`}
                        </b>

                        <span className="tag">
                          {vendor.fullyAvailable
                            ? "Full stock"
                            : "Short stock"}
                        </span>
                      </div>

                      <h3>{vendor.name}</h3>
                      <div className="price">{inr(vendor.total)}</div>

                      <p className="muted sm">
                        Margin {inr(vendor.margin)} |{" "}
                        {vendor.deliveryDays} day delivery | rated{" "}
                        {vendor.rating} | credit: {vendor.credit}
                      </p>

                      <p className="sm">{vendor.reason}</p>

                      {vendor.shortItems?.length > 0 && (
                        <p className="err sm">
                          Cannot fully supply:{" "}
                          {vendor.shortItems.join(", ")}
                        </p>
                      )}

                      {vendor.fullyAvailable && (
                        <button
                          className="btn sm"
                          disabled={busy === `vendor-${order.id}`}
                          onClick={() => choose(order.id, vendor.vendorId)}
                        >
                          {busy === `vendor-${order.id}`
                            ? "Saving..."
                            : "Choose this vendor"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* CUSTOMER DELIVERY AND INVOICE */}
          <div className="panel mt">
            <h3>Customer Delivery</h3>

            <p className="muted sm">
              Delivery status: {order.orderStatus}
            </p>

            {order.deliveredAt && (
              <p className="muted sm">
                Delivered on: {formatDate(order.deliveredAt)}
              </p>
            )}

            {order.orderStatus === "PAID" &&
              order.payment?.status === "PAID" && (
                <button
                  className="btn mt"
                  disabled={busy === `delivery-${order.id}`}
                  onClick={() =>
                    markDeliveredAndDownloadInvoice(order.id)
                  }
                >
                  {busy === `delivery-${order.id}`
                    ? "Confirming delivery..."
                    : "Mark Delivered & Download Invoice"}
                </button>
              )}

            {order.orderStatus === "DELIVERED" && (
              <button
                className="btn mt"
                disabled={busy === `invoice-${order.id}`}
                onClick={() => downloadInvoice(order.id)}
              >
                {busy === `invoice-${order.id}`
                  ? "Downloading Invoice..."
                  : "Download Invoice"}
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
