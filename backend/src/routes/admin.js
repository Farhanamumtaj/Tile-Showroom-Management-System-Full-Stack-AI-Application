
import { Router } from "express";
import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma.js";
import { requireAuth, requireAdmin } from "../auth.js";
import { getVendorQuotes } from "../vendors.js";
import { sendTransactionalEmail } from "../services/emailService.js";

const router = Router();

// Owner dashboard: live business metrics from PostgreSQL.
router.get("/dashboard/summary", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const [orders, revenue, products, inventory, recentOrders, topItems] = await Promise.all([
      prisma.order.count(),
      prisma.order.aggregate({ _sum: { totalAmount: true }, where: { status: { in: ["PAID", "PROCESSING", "DISPATCHED", "DELIVERED", "COMPLETED"] } } }),
      prisma.product.count(),
      prisma.product.findMany({ select: { id: true, name: true, stock: true } }),
      prisma.order.findMany({ take: 8, orderBy: { createdAt: "desc" }, include: { customer: true, items: { include: { product: true } } } }),
      prisma.orderItem.groupBy({ by: ["productId"], _sum: { quantity: true }, orderBy: { _sum: { quantity: "desc" } }, take: 5 }),
    ]);
    const statuses = await prisma.order.groupBy({ by: ["status"], _count: { _all: true } });
    const lowStock = inventory.filter((p) => Number(p.stock || 0) <= 10).length;
    const topProductIds = topItems.map((x) => x.productId);
    const topProducts = await prisma.product.findMany({ where: { id: { in: topProductIds } }, select: { id: true, name: true } });
    res.json({ totalOrders: orders, revenue: Number(revenue._sum.totalAmount || 0), productCount: products, lowStock, stockUnits: inventory.reduce((n, p) => n + Number(p.stock || 0), 0), statuses: statuses.map((s) => ({ status: s.status, count: s._count._all })), topProducts: topItems.map((x) => ({ name: topProducts.find((p) => p.id === x.productId)?.name || "Product", boxes: x._sum.quantity || 0 })), recentOrders: recentOrders.map((o) => ({ id: o.id, customer: o.customer?.name || o.customer?.email || "Customer", amount: o.totalAmount, status: o.status, createdAt: o.createdAt, items: o.items.length })) });
  } catch (error) {
    console.error("Dashboard summary failed:", error);
    res.status(500).json({ error: "Unable to load dashboard analytics" });
  }
});

// ==========================================
// SHARED HELPERS
// ==========================================

function createInvoiceNumber(orderId) {
  return `INV-${orderId}`;
}

function calculateLineTotal(quantity, pricePerBox) {
  return Number((quantity * pricePerBox).toFixed(2));
}

function formatOrderItem(item) {
  return {
    productId: item.productId,
    name: item.product?.name || "Product unavailable",
    category: item.product?.category || "-",
    size: item.product
      ? `${item.product.w} x ${item.product.h} mm`
      : "-",
    quantity: item.quantity,
    boxes: item.quantity,
    unitLabel: item.product?.unitLabel || "box",
    productType: item.product?.productType || "TILE",
    customization: item.customization || null,
    pricePerBox: item.pricePerBox,
    lineTotal: calculateLineTotal(
      item.quantity,
      item.pricePerBox
    ),
  };
}

// ==========================================
// 1. GET ALL CUSTOMER ORDERS
// ==========================================

router.get("/orders", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { status } = req.query;
    const where = {};

    if (status && status !== "ALL") {
      where.status = String(status);
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        items: {
          include: {
            product: true,
          },
        },
        payment: true,
        invoice: true,
        quotation: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return res.json({
      success: true,
      count: orders.length,
      orders: orders.map((order) => ({
        id: order.id,
        customer: order.customer,

        items: order.items.map(formatOrderItem),

        subtotalAmount: order.subtotalAmount,
        discountAmount: order.discountAmount,
        discountRate: order.discountRate,
        discountType: order.discountType,
        totalBoxes: order.totalBoxes,
        totalAmount: order.totalAmount,

        payment: {
          status: order.payment?.status || "NOT_INITIATED",
          amount: order.payment?.amount || 0,
          razorpayPaymentId:
            order.payment?.razorpayPaymentId || null,
        },

        orderStatus: order.status,
        deliveryAddress: order.deliveryAddress,
        notes: order.notes,

        selectedVendor: order.selectedVendor,
        procurementStatus: order.procurementStatus,

        deliveredAt: order.deliveredAt,
        createdAt: order.createdAt,

        documents: {
          quotation: Boolean(order.quotation),
          paymentProof: order.payment?.status === "PAID",
          invoice: Boolean(order.invoice),
          purchaseOrder:
            order.procurementStatus === "PO_PLACED" &&
            Boolean(order.selectedVendor),
        },

        invoice: order.invoice
          ? {
              id: order.invoice.id,
              invoiceNo: order.invoice.invoiceNo,
              invoiceDate: order.invoice.invoiceDate,
              amount: order.invoice.amount,
            }
          : null,
      })),
    });
  } catch (error) {
    console.error("Admin order fetch failed:", error);

    return res.status(500).json({
      error: "Unable to fetch customer orders.",
    });
  }
});

// ==========================================
// 2. VENDOR COMPARISON FOR AN ORDER
// ==========================================

router.post(
  "/orders/:id/compare",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      if (!order.items.length) {
        return res.status(400).json({
          error: "Order has no products.",
        });
      }

      const items = order.items.map((item) => ({
        product: item.product,
        boxes: item.quantity,
      }));

      const quotes = getVendorQuotes(items);

      const minimumTotal = Math.min(
        ...quotes.map((q) => q.total)
      );

      const ranked = quotes
        .map((q) => ({
          ...q,
          score:
            (q.total / (minimumTotal || 1)) * 70 +
            q.vendor.deliveryDays * 2 -
            q.vendor.rating * 3,
        }))
        .sort((a, b) => {
          if (a.fullyAvailable !== b.fullyAvailable) {
            return a.fullyAvailable ? -1 : 1;
          }

          return a.score - b.score;
        });

      const top3 = ranked.slice(0, 3).map((q, index) => ({
        vendorId: q.vendor.id,
        name: q.vendor.name,
        rank: index + 1,
        total: q.total,
        margin: Number(
          (order.totalAmount - q.total).toFixed(2)
        ),
        deliveryDays: q.vendor.deliveryDays,
        rating: q.vendor.rating,
        credit: q.vendor.credit,
        fullyAvailable: q.fullyAvailable,
        shortItems: q.shortItems,
        lines: q.lines,
        reason: q.fullyAvailable
          ? "Can supply the complete order. Ranked using estimated price, delivery and rating."
          : "Some products are unavailable. Check stock before selecting.",
      }));

      return res.json({
        success: true,
        source: "rules",
        summary:
          "Supplier comparison using estimated prices, stock, delivery and ratings.",
        top3,
        disclaimer:
          "These are simulated supplier quotes, not verified live supplier prices or stock.",
      });
    } catch (error) {
      console.error("Vendor comparison failed:", error);

      return res.status(500).json({
        error: "Unable to compare vendors.",
      });
    }
  }
);

// ==========================================
// 3. AI PROCUREMENT AGENT
// ==========================================

router.post(
  "/procurement-agent",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { orderId, priority } = req.body;
      const message = typeof req.body.message === "string" ? req.body.message : "";
      const PRIORITIES = ["balanced", "fastest", "best_price", "high_rating", "highest_profit"];

      if (!orderId || (!message.trim() && !PRIORITIES.includes(priority))) {
        return res.status(400).json({
          error: "Select an order and a priority (or type an instruction).",
        });
      }

      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      if (!order.items.length) {
        return res.status(400).json({
          error: "Order has no products.",
        });
      }

      const items = order.items.map((item) => ({
        product: item.product,
        boxes: item.quantity,
      }));

      const quotes = getVendorQuotes(items);
      const available = quotes.filter((q) => q.fullyAvailable);

      if (!available.length) {
        return res.status(400).json({
          error: "No vendor can supply the complete order.",
          vendors: quotes.map((q) => ({
            vendorId: q.vendor.id,
            name: q.vendor.name,
            total: q.total,
            fullyAvailable: q.fullyAvailable,
            shortItems: q.shortItems,
          })),
        });
      }

      const instruction = message.toLowerCase();
      let strategy = "best_value";

      if (PRIORITIES.includes(priority)) {
        // Priority picked from the dropdown wins over free-text keywords.
        strategy = {
          balanced: "best_value",
          fastest: "fastest",
          best_price: "cheapest",
          high_rating: "high_rating",
          highest_profit: "highest_profit",
        }[priority];
      } else if (
        instruction.includes("rating") ||
        instruction.includes("reliable") ||
        instruction.includes("trusted")
      ) {
        strategy = "high_rating";
      } else if (
        instruction.includes("fast") ||
        instruction.includes("quick") ||
        instruction.includes("earliest")
      ) {
        strategy = "fastest";
      } else if (
        instruction.includes("profit") ||
        instruction.includes("margin") ||
        instruction.includes("earn")
      ) {
        strategy = "highest_profit";
      } else if (
        instruction.includes("cheap") ||
        instruction.includes("lowest price") ||
        instruction.includes("lowest cost")
      ) {
        strategy = "cheapest";
      }

      const minimumTotal = Math.min(
        ...available.map((q) => q.total)
      );

      const ranked = [...available].sort((a, b) => {
        if (strategy === "high_rating") {
          return (
            b.vendor.rating - a.vendor.rating ||
            a.vendor.deliveryDays - b.vendor.deliveryDays ||
            a.total - b.total
          );
        }

        if (strategy === "fastest") {
          return (
            a.vendor.deliveryDays - b.vendor.deliveryDays ||
            a.total - b.total
          );
        }

        if (
          strategy === "highest_profit" ||
          strategy === "cheapest"
        ) {
          return a.total - b.total;
        }

        const scoreA =
          (a.total / (minimumTotal || 1)) * 70 +
          a.vendor.deliveryDays * 2 -
          a.vendor.rating * 3;

        const scoreB =
          (b.total / (minimumTotal || 1)) * 70 +
          b.vendor.deliveryDays * 2 -
          b.vendor.rating * 3;

        return scoreA - scoreB;
      });

      const recommendation = ranked[0];

      const vendors = quotes
        .map((q) => ({
          vendorId: q.vendor.id,
          name: q.vendor.name,
          total: q.total,
          margin: Number(
            (order.totalAmount - q.total).toFixed(2)
          ),
          deliveryDays: q.vendor.deliveryDays,
          rating: q.vendor.rating,
          credit: q.vendor.credit,
          fullyAvailable: q.fullyAvailable,
          shortItems: q.shortItems,
        }))
        .sort((a, b) => a.total - b.total);

      return res.json({
        success: true,
        strategy,

        message:
          strategy === "fastest"
            ? "Recommended the fastest fully available vendor."
            : strategy === "high_rating"
              ? "Recommended the highest-rated fully available vendor."
            : strategy === "highest_profit"
              ? "Recommended the vendor with the highest estimated profit."
              : strategy === "cheapest"
                ? "Recommended the lowest-cost fully available vendor."
                : "Recommended the best-value fully available vendor.",

        recommendation: {
          vendorId: recommendation.vendor.id,
          name: recommendation.vendor.name,
          total: recommendation.total,
          margin: Number(
            (order.totalAmount - recommendation.total).toFixed(2)
          ),
          deliveryDays: recommendation.vendor.deliveryDays,
          rating: recommendation.vendor.rating,
          credit: recommendation.vendor.credit,
        },

        vendors,
        requiresConfirmation: true,

        disclaimer:
          "Vendor prices and availability are simulated estimates, not verified live supplier quotes.",
      });
    } catch (error) {
      console.error("Procurement agent failed:", error);

      return res.status(500).json({
        error:
          "Procurement agent could not process your instruction.",
      });
    }
  }
);

// ==========================================
// 4. SELECT VENDOR FOR AN ORDER
// ==========================================

router.post(
  "/orders/:id/select-vendor",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { vendorId } = req.body;

      if (!vendorId) {
        return res.status(400).json({
          error: "Vendor ID is required.",
        });
      }

      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      // Do not silently replace a vendor after placing a PO.
      if (order.procurementStatus !== "NOT_ORDERED") {
        return res.status(409).json({
          error:
            "Vendor cannot be changed after the purchase order process has started.",
        });
      }

      const items = order.items.map((item) => ({
        product: item.product,
        boxes: item.quantity,
      }));

      const quotes = getVendorQuotes(items);

      const selected = quotes.find(
        (q) => q.vendor.id === vendorId
      );

      if (!selected) {
        return res.status(404).json({
          error: "Vendor not found.",
        });
      }

      if (!selected.fullyAvailable) {
        return res.status(400).json({
          error:
            "This vendor cannot supply the complete order.",
          shortItems: selected.shortItems,
        });
      }

      const vendorSnapshot = {
        vendorId: selected.vendor.id,
        name: selected.vendor.name,
        total: selected.total,
        rating: selected.vendor.rating,
        deliveryDays: selected.vendor.deliveryDays,
        credit: selected.vendor.credit,
        lines: selected.lines,
        selectedAt: new Date().toISOString(),
      };

      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: {
          selectedVendor: vendorSnapshot,
          procurementStatus: "NOT_ORDERED",
        },
      });

      return res.json({
        success: true,
        message: "Vendor selected successfully.",
        order: {
          id: updatedOrder.id,
          selectedVendor: updatedOrder.selectedVendor,
          procurementStatus: updatedOrder.procurementStatus,
        },
      });
    } catch (error) {
      console.error("Vendor selection failed:", error);

      return res.status(500).json({
        error: "Unable to save selected vendor.",
      });
    }
  }
);

// ==========================================
// 5. UPDATE PROCUREMENT STATUS
// ==========================================

router.patch(
  "/orders/:id/procurement-status",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { status } = req.body;

      const allowedStatuses = [
        "NOT_ORDERED",
        "PO_PLACED",
        "VENDOR_CONFIRMED",
        "DISPATCHED",
        "RECEIVED",
      ];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          error: "Invalid procurement status.",
        });
      }

      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      if (status !== "NOT_ORDERED" && !order.selectedVendor) {
        return res.status(400).json({
          error:
            "Please select a vendor before updating procurement status.",
        });
      }

      // Once a PO has been placed, do not silently move the
      // order back to a pre-PO state.
      if (
        order.procurementStatus !== "NOT_ORDERED" &&
        status === "NOT_ORDERED"
      ) {
        return res.status(409).json({
          error:
            "Procurement cannot be reset after the process has started.",
        });
      }

      // Placing a PO must create a durable database record. Merely changing
      // Order.procurementStatus would leave us without an auditable PO.
      if (status === "PO_PLACED") {
        if (!order.branchId) {
          return res.status(409).json({
            error: "This order has no assigned fulfilment branch. Assign a branch before procurement.",
          });
        }

        const selectedVendor = order.selectedVendor;
        if (!selectedVendor?.vendorId || !Array.isArray(selectedVendor.lines) || !selectedVendor.lines.length) {
          return res.status(409).json({
            error: "The selected vendor quotation is incomplete. Compare vendors and select a vendor again.",
          });
        }

        const poNumber = `PO-${order.id}`;
        const placedAt = new Date();

        const result = await prisma.$transaction(async (tx) => {
          const existingPo = await tx.purchaseOrder.findUnique({
            where: { poNumber },
            include: { vendor: true, branch: true, items: { include: { product: true } } },
          });

          if (existingPo) {
            if (order.procurementStatus !== "PO_PLACED") {
              await tx.order.update({
                where: { id: order.id },
                data: { procurementStatus: "PO_PLACED" },
              });
            }
            return existingPo;
          }

          const vendorCode = `SIM-${String(selectedVendor.vendorId)}`;
          const vendor = await tx.vendor.upsert({
            where: { code: vendorCode },
            update: {
              name: selectedVendor.name,
              rating: selectedVendor.rating ?? null,
              creditTerms: selectedVendor.credit ?? null,
              isActive: true,
            },
            create: {
              code: vendorCode,
              name: selectedVendor.name,
              rating: selectedVendor.rating ?? null,
              creditTerms: selectedVendor.credit ?? null,
              isActive: true,
            },
          });

          const poItems = selectedVendor.lines.map((line) => {
            const quantity = Number(line.boxes);
            const unitCost = Number(line.costPerBox);
            if (!line.productId || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
              throw new Error("Selected vendor quotation contains an invalid purchase line.");
            }
            return {
              productId: line.productId,
              quantity,
              unitCost,
            };
          });

          const po = await tx.purchaseOrder.create({
            data: {
              poNumber,
              branchId: order.branchId,
              vendorId: vendor.id,
              status: "PLACED",
              estimatedTotal: Number(selectedVendor.total || 0),
              approvedAt: placedAt,
              notes: `Created for customer order ${order.id}. Supplier quote is an estimate until confirmed by the vendor.`,
              items: { create: poItems },
            },
            include: { vendor: true, branch: true, items: { include: { product: true } } },
          });

          await tx.order.update({
            where: { id: order.id },
            data: { procurementStatus: "PO_PLACED" },
          });

          return po;
        });

        return res.json({
          success: true,
          message: "Purchase order created and saved. Download the generated PO to send it to the supplier.",
          procurementStatus: "PO_PLACED",
          purchaseOrder: {
            id: result.id,
            poNumber: result.poNumber,
            status: result.status,
          },
        });
      }

      if (status === "RECEIVED") {
        return res.status(409).json({
          error: "Do not mark stock as received from this status control. Use the goods-receipt workflow so branch inventory and stock movements are updated together.",
        });
      }

      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: { procurementStatus: status },
      });

      return res.json({
        success: true,
        message: "Procurement status updated successfully.",
        procurementStatus: updatedOrder.procurementStatus,
      });
    } catch (error) {
      console.error("Procurement status update failed:", error);

      return res.status(500).json({
        error: "Unable to update procurement status.",
      });
    }
  }
);

// ==========================================
// 6. GET OFFICIAL PURCHASE ORDER DETAILS
// ==========================================

router.get(
  "/orders/:id/purchase-order",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          customer: true,
          items: {
            include: {
              product: true,
            },
          },
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      if (!order.selectedVendor) {
        return res.status(400).json({
          error: "Please select a vendor first.",
        });
      }

      if (order.procurementStatus !== "PO_PLACED") {
        return res.status(409).json({
          error:
            "The purchase order has not been placed yet. Confirm and place the PO first.",
        });
      }

      const savedPo = await prisma.purchaseOrder.findUnique({
        where: { poNumber: `PO-${order.id}` },
        include: {
          vendor: true,
          branch: true,
          items: { include: { product: true } },
        },
      });

      if (!savedPo) {
        return res.status(409).json({
          error: "The purchase order has not been saved in the database. Place the PO first.",
        });
      }

      const purchaseOrder = {
        id: savedPo.id,
        poNumber: savedPo.poNumber,
        date: savedPo.approvedAt || savedPo.createdAt,
        company: "Suman Trading",
        vendor: {
          id: savedPo.vendor.id,
          name: savedPo.vendor.name,
          rating: savedPo.vendor.rating,
          credit: savedPo.vendor.creditTerms,
          deliveryDays: order.selectedVendor?.deliveryDays,
        },
        branch: {
          name: savedPo.branch.name,
          address: savedPo.branch.address,
        },
        customerOrderId: order.id,
        items: savedPo.items.map((item) => ({
          productId: item.productId,
          name: item.product.name,
          boxes: item.quantity,
          costPerBox: Number(item.unitCost),
          lineTotal: Number(item.unitCost) * item.quantity,
        })),
        total: Number(savedPo.estimatedTotal),
        procurementStatus: order.procurementStatus,
        purchaseOrderStatus: savedPo.status,
      };

      return res.json({
        success: true,
        purchaseOrder,
      });
    } catch (error) {
      console.error("Purchase order fetch failed:", error);

      return res.status(500).json({
        error: "Unable to generate purchase order details.",
      });
    }
  }
);

// ==========================================
// 7. MARK CUSTOMER ORDER AS DELIVERED
// ==========================================

router.patch(
  "/orders/:id/delivery-status",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { status } = req.body;

      if (status !== "DELIVERED") {
        return res.status(400).json({
          error:
            "This endpoint currently supports only DELIVERED.",
        });
      }

      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          payment: true,
          invoice: true,
          customer: true,
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      // Idempotency: repeated delivery requests must not create
      // another invoice.
      if (order.status === "DELIVERED" && order.invoice) {
        return res.json({
          success: true,
          message: "This order has already been delivered.",
          orderId: order.id,
          status: order.status,
          deliveredAt: order.deliveredAt,
          invoice: {
            id: order.invoice.id,
            invoiceNo: order.invoice.invoiceNo,
            amount: order.invoice.amount,
            invoiceDate: order.invoice.invoiceDate,
          },
        });
      }

      if (
        order.payment?.status !== "PAID" ||
        order.status !== "PAID"
      ) {
        return res.status(400).json({
          error:
            "Only successfully paid orders can be marked as delivered.",
          orderStatus: order.status,
          paymentStatus: order.payment?.status || "NOT_INITIATED",
        });
      }

      const deliveryDate = new Date();

      // Create invoice and mark delivery in one transaction.
      const result = await prisma.$transaction(async (tx) => {
        const latestOrder = await tx.order.findUnique({
          where: { id: order.id },
          include: {
            payment: true,
            invoice: true,
          },
        });

        if (!latestOrder) {
          throw new Error("Order not found.");
        }

        if (latestOrder.invoice) {
          return {
            order: latestOrder,
            invoice: latestOrder.invoice,
          };
        }

        if (
          latestOrder.status !== "PAID" ||
          latestOrder.payment?.status !== "PAID"
        ) {
          throw new Error(
            "Order payment is no longer eligible for delivery."
          );
        }

        const invoice = await tx.invoice.create({
          data: {
            invoiceNo: createInvoiceNumber(latestOrder.id),
            orderId: latestOrder.id,
            amount: latestOrder.totalAmount,
            invoiceDate: deliveryDate,
          },
        });

        const updatedOrder = await tx.order.update({
          where: { id: latestOrder.id },
          data: {
            status: "DELIVERED",
            deliveredAt: deliveryDate,
          },
          include: {
            invoice: true,
          },
        });

        return {
          order: updatedOrder,
          invoice,
        };
      });

      void sendTransactionalEmail(order.customerId, `Your order has been delivered · ${result.order.id}`, `Hello {{name}},\n\nYour order ${result.order.id} has been marked as delivered. Your invoice ${result.invoice.invoiceNo} is ready in My Orders. Thank you for choosing Suman Trading Company.`);
      return res.json({
        success: true,
        message:
          "Order marked as delivered and invoice created successfully.",

        orderId: result.order.id,
        status: result.order.status,
        deliveredAt: result.order.deliveredAt,

        invoice: {
          id: result.invoice.id,
          invoiceNo: result.invoice.invoiceNo,
          amount: result.invoice.amount,
          invoiceDate: result.invoice.invoiceDate,
        },
      });
    } catch (error) {
      console.error("Order delivery update failed:", error);

      // If another request delivered the order at the same time,
      // return its already-created invoice instead of creating
      // a duplicate or reporting a misleading failure.
      if (error.code === "P2002") {
        try {
          const existing = await prisma.order.findUnique({
            where: { id: req.params.id },
            include: { invoice: true },
          });

          if (existing?.invoice) {
            return res.json({
              success: true,
              message: "Order has already been delivered.",
              orderId: existing.id,
              status: existing.status,
              deliveredAt: existing.deliveredAt,
              invoice: {
                id: existing.invoice.id,
                invoiceNo: existing.invoice.invoiceNo,
                amount: existing.invoice.amount,
                invoiceDate: existing.invoice.invoiceDate,
              },
            });
          }
        } catch (lookupError) {
          console.error(
            "Existing invoice lookup failed:",
            lookupError
          );
        }
      }

      return res.status(500).json({
        error:
          error.message || "Unable to mark order as delivered.",
      });
    }
  }
);

// ==========================================
// 8. GET INVOICE DATA FOR ADMIN PDF DOWNLOAD
// ==========================================

router.get(
  "/orders/:id/invoice",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const order = await prisma.order.findUnique({
        where: { id: req.params.id },
        include: {
          customer: true,
          items: {
            include: {
              product: true,
            },
          },
          payment: true,
          invoice: true,
        },
      });

      if (!order) {
        return res.status(404).json({
          error: "Order not found.",
        });
      }

      if (
        order.status !== "DELIVERED" ||
        !order.deliveredAt ||
        !order.invoice
      ) {
        return res.status(409).json({
          error:
            "Invoice is available only after successful delivery confirmation.",
        });
      }

      return res.json({
        success: true,

        invoice: {
          id: order.invoice.id,
          invoiceNo: order.invoice.invoiceNo,
          invoiceDate: order.invoice.invoiceDate,
          amount: order.invoice.amount,

          orderId: order.id,
          orderDate: order.createdAt,
          deliveredAt: order.deliveredAt,

          customer: {
            name: order.customer.name,
            email: order.customer.email,
            phone: order.customer.phone,
            deliveryAddress: order.deliveryAddress,
          },

          items: order.items.map(formatOrderItem),

          subtotalAmount: order.subtotalAmount,
          discountAmount: order.discountAmount,
          discountRate: order.discountRate,
          discountType: order.discountType,
          totalBoxes: order.totalBoxes,
          totalAmount: order.totalAmount,

          payment: {
            status: order.payment?.status || "NOT_INITIATED",
            razorpayPaymentId:
              order.payment?.razorpayPaymentId || null,
          },
        },
      });
    } catch (error) {
      console.error("Admin invoice fetch failed:", error);

      return res.status(500).json({
        error: "Unable to retrieve invoice details.",
      });
    }
  }
);


// ==========================================
// PROACTIVE BRANCH STOCK HEALTH + REPLENISHMENT
// ==========================================

const LOW_STOCK_THRESHOLD = 15;
const SALES_WINDOW_DAYS = 30;

router.get("/inventory-health", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const since = new Date(Date.now() - SALES_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const [inventoryRows, salesOrders] = await Promise.all([
      prisma.branchInventory.findMany({
        where: { branch: { isActive: true }, product: { productType: "TILE" } },
        include: { branch: true, product: true },
        orderBy: [{ branch: { name: "asc" } }, { product: { name: "asc" } }],
      }),
      prisma.order.findMany({
        where: {
          branchId: { not: null },
          OR: [
            { payment: { is: { status: "PAID" } } },
            { deliveredAt: { not: null } },
          ],
        },
        select: {
          branchId: true,
          createdAt: true,
          deliveredAt: true,
          items: { select: { productId: true, quantity: true } },
        },
      }),
    ]);

    const salesAllTime = new Map();
    const sales30Days = new Map();
    for (const order of salesOrders) {
      if (!order.branchId) continue;
      const saleDate = order.deliveredAt || order.createdAt;
      for (const item of order.items) {
        const key = `${order.branchId}:${item.productId}`;
        salesAllTime.set(key, (salesAllTime.get(key) || 0) + item.quantity);
        if (saleDate >= since) {
          sales30Days.set(key, (sales30Days.get(key) || 0) + item.quantity);
        }
      }
    }

    const alerts = inventoryRows.map((row) => {
      const key = `${row.branchId}:${row.productId}`;
      const available = Math.max(0, row.onHand - row.reserved);
      const soldAllTime = salesAllTime.get(key) || 0;
      const sold30Days = sales30Days.get(key) || 0;
      const lowByThreshold = available <= LOW_STOCK_THRESHOLD;
      const lowByDemand = sold30Days > available;
      const lowStock = lowByThreshold || lowByDemand;
      // Replenish enough for the recent 30-day demand plus 15 boxes of safety stock.
      const targetStock = Math.max(LOW_STOCK_THRESHOLD, sold30Days + LOW_STOCK_THRESHOLD);
      const reorderQuantity = lowStock ? Math.max(1, targetStock - available) : 0;
      return {
        branchId: row.branchId,
        branchName: row.branch.name,
        branchCode: row.branch.code,
        productId: row.productId,
        productName: row.product.name,
        category: row.product.category,
        onHand: row.onHand,
        reserved: row.reserved,
        available,
        unitLabel: row.product.unitLabel || "box",
        salesLast30Days: sold30Days,
        salesAllTime: soldAllTime,
        threshold: LOW_STOCK_THRESHOLD,
        targetStock,
        reorderQuantity,
        lowStock,
        reasons: [
          ...(lowByThreshold ? [`Available stock is at or below ${LOW_STOCK_THRESHOLD} boxes`] : []),
          ...(lowByDemand ? [`30-day sales (${sold30Days}) exceed available stock (${available})`] : []),
        ],
      };
    }).filter((row) => row.lowStock);

    const withVendors = alerts.map((alert) => {
      const inventoryRow = inventoryRows.find((row) => row.branchId === alert.branchId && row.productId === alert.productId);
      const quotes = getVendorQuotes([{ product: inventoryRow.product, boxes: alert.reorderQuantity }]);
      const availableQuotes = quotes.filter((quote) => quote.fullyAvailable);
      const lowestCost = Math.min(...(availableQuotes.map((quote) => quote.total).length ? availableQuotes.map((quote) => quote.total) : [0]));
      const ranked = [...quotes].sort((a, b) => {
        if (a.fullyAvailable !== b.fullyAvailable) return a.fullyAvailable ? -1 : 1;
        if (!a.fullyAvailable) return a.total - b.total || a.vendor.deliveryDays - b.vendor.deliveryDays;
        const scoreA = (a.total / (lowestCost || 1)) * 65 + a.vendor.deliveryDays * 5;
        const scoreB = (b.total / (lowestCost || 1)) * 65 + b.vendor.deliveryDays * 5;
        return scoreA - scoreB;
      });
      return {
        ...alert,
        recommendedVendor: ranked[0] ? {
          vendorId: ranked[0].vendor.id,
          name: ranked[0].vendor.name,
          estimatedCost: ranked[0].total,
          deliveryDays: ranked[0].vendor.deliveryDays,
          rating: ranked[0].vendor.rating,
          fullyAvailable: ranked[0].fullyAvailable,
        } : null,
        vendors: ranked.map((quote) => ({
          vendorId: quote.vendor.id,
          name: quote.vendor.name,
          estimatedCost: quote.total,
          deliveryDays: quote.vendor.deliveryDays,
          rating: quote.vendor.rating,
          credit: quote.vendor.credit,
          fullyAvailable: quote.fullyAvailable,
          availableQuantity: quote.lines[0]?.stockBoxes || 0,
        })),
      };
    });

    return res.json({
      success: true,
      threshold: LOW_STOCK_THRESHOLD,
      salesWindowDays: SALES_WINDOW_DAYS,
      alerts: withVendors,
      disclaimer: "Supplier prices, stock and delivery estimates are simulated. Confirm a live quote and delivery date with the supplier before sending the PO.",
    });
  } catch (error) {
    console.error("Inventory health report failed:", error);
    return res.status(500).json({ error: "Unable to calculate branch stock health." });
  }
});

router.post("/inventory-replenishment/place-po", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { branchId, productId, quantity, vendorId } = req.body || {};
    const parsedQuantity = Number(quantity);
    if (!branchId || !productId || !vendorId || !Number.isInteger(parsedQuantity) || parsedQuantity <= 0) {
      return res.status(400).json({ error: "Branch, product, vendor and a positive whole-number quantity are required." });
    }

    const [branch, product] = await Promise.all([
      prisma.branch.findFirst({ where: { id: branchId, isActive: true } }),
      prisma.product.findUnique({ where: { id: productId } }),
    ]);
    if (!branch || !product) return res.status(404).json({ error: "Branch or product not found." });

    const quotes = getVendorQuotes([{ product, boxes: parsedQuantity }]);
    const selected = quotes.find((quote) => quote.vendor.id === vendorId);
    if (!selected) return res.status(404).json({ error: "Vendor not found." });
    if (!selected.fullyAvailable) {
      return res.status(409).json({ error: "This vendor's estimated stock cannot cover the requested replenishment quantity. Choose another vendor or revise the quantity.", availableQuantity: selected.lines[0]?.stockBoxes || 0 });
    }

    const vendor = selected.vendor;
    const poNumber = `PO-STOCK-${Date.now()}-${randomUUID().slice(0, 6).toUpperCase()}`;
    const po = await prisma.$transaction(async (tx) => {
      const savedVendor = await tx.vendor.upsert({
        where: { code: `SIM-${vendor.id}` },
        update: { name: vendor.name, rating: vendor.rating, creditTerms: vendor.credit, isActive: true },
        create: { code: `SIM-${vendor.id}`, name: vendor.name, rating: vendor.rating, creditTerms: vendor.credit, isActive: true },
      });
      return tx.purchaseOrder.create({
        data: {
          poNumber,
          branchId,
          vendorId: savedVendor.id,
          status: "PLACED",
          estimatedTotal: selected.total,
          approvedAt: new Date(),
          notes: `Proactive stock replenishment for ${product.name}. Supplier availability and pricing are estimates pending vendor confirmation.`,
          items: { create: [{ productId, quantity: parsedQuantity, unitCost: selected.lines[0].costPerBox }] },
        },
        include: { branch: true, vendor: true, items: { include: { product: true } } },
      });
    });

    return res.status(201).json({
      success: true,
      message: "Stock replenishment purchase order created.",
      purchaseOrder: {
        id: po.id,
        poNumber: po.poNumber,
        date: po.approvedAt || po.createdAt,
        company: "SUMAN TRADING",
        vendor: { name: po.vendor.name, rating: po.vendor.rating, credit: po.vendor.creditTerms, deliveryDays: vendor.deliveryDays },
        branch: { name: po.branch.name, address: po.branch.address },
        items: po.items.map((item) => ({ productId: item.productId, name: item.product.name, boxes: item.quantity, costPerBox: Number(item.unitCost), lineTotal: item.quantity * Number(item.unitCost) })),
        total: Number(po.estimatedTotal),
        procurementStatus: po.status,
      },
    });
  } catch (error) {
    console.error("Stock replenishment PO creation failed:", error);
    return res.status(500).json({ error: "Unable to create stock replenishment purchase order." });
  }
});

export default router;
