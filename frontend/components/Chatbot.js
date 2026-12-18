"use client";

import { useEffect, useRef, useState } from "react";
import { api, inr } from "../lib/api";
import { useApp } from "../app/providers";
import ReactMarkdown from "react-markdown";
import RoomRenderPreview from "./RoomRenderPreview";

const VISUALIZER_API = process.env.NEXT_PUBLIC_VISUALIZER_API_URL || "http://localhost:8001";

function createTileTexture(tile) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (!ctx) return reject(new Error("Could not prepare the selected tile texture."));
    const color = tile?.color || "#b8b8b8";
    const pattern = String(tile?.pattern || "plain").toLowerCase();
    ctx.fillStyle = color; ctx.fillRect(0, 0, 512, 512);
    const light = "rgba(255,255,255,.22)", dark = "rgba(0,0,0,.16)";
    if (pattern === "checker") {
      const size = 128;
      for (let y = 0; y < 512; y += size) for (let x = 0; x < 512; x += size) {
        ctx.fillStyle = ((x / size + y / size) % 2 === 0) ? light : dark;
        ctx.fillRect(x, y, size, size);
      }
    } else if (pattern === "marble") {
      ctx.strokeStyle = light; ctx.lineWidth = 5;
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(-40, i * 100 + 30); ctx.bezierCurveTo(130, i * 100 - 50, 270, i * 100 + 100, 560, i * 100 - 25); ctx.stroke(); }
    } else if (pattern === "speck") {
      for (let i = 0; i < 700; i++) { ctx.fillStyle = i % 2 ? light : dark; const x = Math.random() * 512, y = Math.random() * 512; ctx.beginPath(); ctx.arc(x, y, 1 + Math.random() * 2, 0, Math.PI * 2); ctx.fill(); }
    } else if (pattern === "floral" || pattern === "hex") {
      ctx.strokeStyle = dark; ctx.lineWidth = 4;
      for (let y = 64; y < 512; y += 128) for (let x = 64; x < 512; x += 128) {
        if (pattern === "hex") { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i, px = x + 38 * Math.cos(a), py = y + 38 * Math.sin(a); if (!i) ctx.moveTo(px, py); else ctx.lineTo(px, py); } ctx.closePath(); ctx.stroke(); }
        else { for (let i = 0; i < 8; i++) { const a = Math.PI * 2 * i / 8; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * 19, y + Math.sin(a) * 19, 12, 22, a, 0, Math.PI * 2); ctx.stroke(); } }
      }
    } else if (pattern === "plank" || pattern === "brick") {
      ctx.strokeStyle = dark; ctx.lineWidth = 5;
      for (let y = 0; y <= 512; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke(); }
      for (let x = 0; x <= 512; x += 128) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
      ctx.strokeStyle = light; for (let y = 20; y < 512; y += 42) { ctx.beginPath(); ctx.moveTo(8, y); ctx.bezierCurveTo(150, y - 8, 320, y + 8, 504, y - 3); ctx.stroke(); }
    }
    ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 508, 508);
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create tile texture.")), "image/png");
  });
}

async function visualizerError(response) {
  try { const data = await response.json(); return data.detail || data.error || "Room visualisation failed."; }
  catch { return "The Python visualiser is unavailable. Check that it is running on port 8001."; }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error("Could not read the generated preview.")); reader.readAsDataURL(blob); });
}

const LANGS = [
  "English",
  "தமிழ் (Tamil)",
  "हिन्दी (Hindi)",
  "తెలుగు (Telugu)",
  "മലയാളം (Malayalam)",
  "ಕನ್ನಡ (Kannada)",
];

const GREET = [
  "Hello! I am the Suman Trading tile advisor. Tell me which room you are tiling and the look you want.",
  "வணக்கம்! நான் சுமன் ட்ரேடிங் டைல் ஆலோசகர். எந்த அறைக்கு, எந்த பாணியில் டைல் வேண்டும் என்று சொல்லுங்கள்.",
  "नमस्ते! मैं सुमन ट्रेडिंग का टाइल सलाहकार हूँ। बताइए कौन सा कमरा और कैसा लुक चाहिए।",
  "నమస్కారం! నేను సుమన్ ట్రేడింగ్ టైల్ సలహాదారుని. ఏ గదికి, ఏ శైలి కావాలో చెప్పండి.",
  "നമസ്കാരം! ഞാൻ സുമൻ ട്രേഡിംഗിന്റെ ടൈൽ ഉപദേശകനാണ്. ഏത് മുറി, ഏത് ശൈലി വേണം എന്ന് പറയൂ.",
  "ನಮಸ್ಕಾರ! ನಾನು ಸುಮನ್ ಟ್ರೇಡಿಂಗ್ ಟೈಲ್ ಸಲಹೆಗಾರ. ಯಾವ ಕೋಣೆ, ಯಾವ ಶೈಲಿ ಬೇಕು ಎಂದು ಹೇಳಿ.",
];

const T = [
  {
    head: (b, p) => `${b} boxes (${p} pieces)`,
    sub: (a, w) => `For ${a} sq ft plus ${w}% extra for cuts and breakage`,
    cover: (c, x) => `Covers ${c} sq ft, about ${x}`,
    add: (b) => `Add ${b} boxes to cart`,
    note: "Please confirm the final quantity with your mason.",
  },
  {
    head: (b, p) => `${b} பெட்டிகள் (${p} டைல்கள்)`,
    sub: (a, w) => `${a} சதுர அடிக்கு, வெட்டு மற்றும் உடைவுக்காக ${w}% கூடுதல்`,
    cover: (c, x) => `${c} சதுர அடி வரை மூடும், தோராயமாக ${x}`,
    add: (b) => `${b} பெட்டிகளை கார்ட்டில் சேர்`,
    note: "இறுதி அளவை உங்கள் மேஸ்திரியுடன் உறுதி செய்யுங்கள்.",
  },
  {
    head: (b, p) => `${b} बॉक्स (${p} टाइलें)`,
    sub: (a, w) =>
      `${a} वर्ग फुट के लिए, कटाई और टूट-फूट के लिए ${w}% अतिरिक्त`,
    cover: (c, x) => `${c} वर्ग फुट कवर होगा, लगभग ${x}`,
    add: (b) => `${b} बॉक्स कार्ट में जोड़ें`,
    note: "अंतिम मात्रा अपने मिस्त्री से जरूर पक्की करें।",
  },
  {
    head: (b, p) => `${b} బాక్సులు (${p} టైల్స్)`,
    sub: (a, w) =>
      `${a} చదరపు అడుగులకు, కటింగ్ మరియు విరిగిపోవడానికి ${w}% అదనం`,
    cover: (c, x) => `${c} చదరపు అడుగులు కవర్ అవుతుంది, సుమారు ${x}`,
    add: (b) => `${b} బాక్సులను కార్ట్‌కు జోడించండి`,
    note: "తుది పరిమాణాన్ని మీ మేస్త్రీతో నిర్ధారించుకోండి.",
  },
  {
    head: (b, p) => `${b} ബോക്സുകൾ (${p} ടൈലുകൾ)`,
    sub: (a, w) => `${a} ചതുരശ്ര അടിക്ക്, മുറിക്കലിനും പൊട്ടലിനും ${w}% അധികം`,
    cover: (c, x) => `${c} ചതുരശ്ര അടി മൂടും, ഏകദേശം ${x}`,
    add: (b) => `${b} ബോക്സുകൾ കാർട്ടിൽ ചേർക്കുക`,
    note: "അന്തിമ അളവ് നിങ്ങളുടെ മേസ്തിരിയുമായി ഉറപ്പാക്കുക.",
  },
  {
    head: (b, p) => `${b} ಬಾಕ್ಸ್‌ಗಳು (${p} ಟೈಲ್‌ಗಳು)`,
    sub: (a, w) =>
      `${a} ಚದರ ಅಡಿಗೆ, ಕತ್ತರಿಸುವಿಕೆ ಮತ್ತು ಒಡೆಯುವಿಕೆಗೆ ${w}% ಹೆಚ್ಚುವರಿ`,
    cover: (c, x) => `${c} ಚದರ ಅಡಿ ಆವರಿಸುತ್ತದೆ, ಸುಮಾರು ${x}`,
    add: (b) => `${b} ಬಾಕ್ಸ್‌ಗಳನ್ನು ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿ`,
    note: "ಅಂತಿಮ ಪ್ರಮಾಣವನ್ನು ನಿಮ್ಮ ಮೇಸ್ತ್ರಿಯೊಂದಿಗೆ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
];

const QUICK = [
  "Which tile gives a cooling effect?",
  "I want a traditional style tile",
  "Best tile for a bathroom floor",
  "How do I fix large vitrified tiles?",
];

/* ------------------------------------------------------------------ */
/* Message classification helpers                                      */
/* ------------------------------------------------------------------ */

// Detect natural customer requests for a better price.
const NEGOTIATION_EN =
  /\b(?:negotiate|negotiation|bargain|discount|offer|special offer|better price|best price|lower price|cheaper|too expensive|very expensive|quite expensive|price is high|price is too high|too costly|any chance of (?:a )?(?:discount|better price)|can (?:you|we|i) (?:get|have|reduce|lower|cut)|could (?:you|we) (?:reduce|lower|cut)|would you (?:reduce|lower)|is there (?:any )?(?:discount|offer)|(?:give|get|want|need|ask(?:ing)? for|any|some|extra|more|better)\s+(?:a\s+|an\s+|some\s+)?(?:discount|offer|deal)|(?:reduce|lower|cut)\s+(?:the\s+)?price|price\s+(?:reduction|cut)|match\s+(?:this\s+)?price)\b/i;

// Indic-language negotiation phrases.
const NEGOTIATION_INDIC =
  /தள்ளுபடி|விலையைக் குறை|விலையை குறை|குறைந்த விலை|छूट|कीमत कम|कम कीमत|తగ్గింపు|ధర తగ్గించ|ధర తగ్గింపు|കിഴിവ്|വില കുറയ്ക്ക|വിലക്കുറവ്|ರಿಯಾಯಿತಿ|ಬೆಲೆ ಕಡಿಮೆ/;

function isNegotiationRequest(message) {
  const m = String(message || "");
  return NEGOTIATION_EN.test(m) || NEGOTIATION_INDIC.test(m);
}

// Customer asks for a quotation for the items in their cart.
function isQuotationRequest(message) {
  return /\b(?:(?:get|generate|prepare|create|send|give)\s+(?:me\s+)?(?:a\s+|my\s+|the\s+)?(?:quotation|quote)|quotation for (?:my\s+)?cart|quote for (?:my\s+)?cart)\b/i.test(
    String(message || ""),
  );
}

function isGenericAffirmation(message) {
  return /^(?:yes|yeah|yep|yup|y|ok|okay|sure|fine|alright|correct|right|go ahead|proceed|continue|confirm|confirmed|accept|do it|yes\s+please)[.!?,\s]*$/i.test(
    String(message || "").trim(),
  );
}

function isQuotationAcceptance(message) {
  return /^(?:(?:i\s+)?(?:accept|confirm)\s+(?:the\s+|my\s+|this\s+)?quotation(?:\s+and\s+(?:pay|proceed))?|accept\s+(?:&|and)\s+pay)[.!?,\s]*$/i.test(
    String(message || "").trim(),
  );
}

function isFinalOrderConfirmation(message) {
  return /^(?:i\s+)?(?:confirm|place)\s+(?:the\s+|my\s+)?order[.!?,\s]*$/i.test(
    String(message || "").trim(),
  );
}

function isCancel(message) {
  return /^(?:cancel|stop|exit|never\s?mind)[.!?,\s]*$/i.test(
    String(message || "").trim(),
  );
}

/* ------------------------------------------------------------------ */
/* Backend pricing normalisation                                       */
/*                                                                      */
/* The backend pricingService.js is the only pricing authority.        */
/* The frontend displays the values returned by the backend.           */
/* ------------------------------------------------------------------ */

function getDeliveryCharge(obj) {
  return (
    Number(
      obj?.deliveryCharge ?? obj?.deliveryCharges ?? obj?.shippingAmount ?? 0,
    ) || 0
  );
}

// Normalise the response shape without recalculating any prices.
function normalizeQuotation(q) {
  if (!q) return q;

  const items = Array.isArray(q.items) ? q.items : [];

  const itemBoxes = items.reduce(
    (sum, item) => sum + (Number(item.quantity ?? item.boxes) || 0),
    0,
  );

  return {
    ...q,
    items,
    totalBoxes: Number(q.totalBoxes ?? itemBoxes),
    subtotalAmount: Number(q.subtotalAmount ?? 0),
    discountAmount: Number(q.discountAmount ?? 0),
    deliveryCharge: getDeliveryCharge(q),
    totalAmount: Number(q.totalAmount ?? 0),
  };
}

// Normalise a single-product order preview.
// All monetary values must come from the backend.
function normalizePreview(p) {
  if (!p?.intentId) return null;

  const quantity = Number(p.quantity);
  const pricePerBox = Number(p.pricePerBox);

  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  if (!Number.isFinite(pricePerBox) || pricePerBox < 0) return null;

  return {
    ...p,
    quantity,
    pricePerBox,
    subtotalAmount: Number(p.subtotalAmount ?? pricePerBox * quantity),
    discountAmount: Number(p.discountAmount ?? 0),
    deliveryCharge: getDeliveryCharge(p),
    totalAmount: Number(p.totalAmount ?? 0),
  };
}

function getDiscountLabel(discountType, discountRate) {
  const percentage = Number(discountRate || 0) * 100;

  switch (discountType) {
    case "BULK_10":
      return "10% automatic bulk discount";
    case "BULK_15":
      return "15% automatic bulk discount";
    case "NEGOTIATION_1":
      return "special price adjustment";
    default:
      return percentage > 0
        ? `${percentage.toFixed(0)}% discount`
        : "No discount";
  }
}

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return Number.isFinite(t) && t < Date.now();
}

/* ------------------------------------------------------------------ */
/* Razorpay + PDF helpers                                              */
/* ------------------------------------------------------------------ */

function loadRazorpay() {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

async function loadPdfLibraries() {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  return { jsPDF, autoTable };
}

function savePdf(doc, filename) {
  const safeName = String(filename || "document").replace(
    /[^a-zA-Z0-9-_]/g,
    "_",
  );

  doc.save(`${safeName}.pdf`);
}

// jsPDF's default fonts cannot draw the rupee symbol, so PDFs use "Rs.".
const rs = (n) => `Rs. ${Number(n || 0).toFixed(2)}`;

function addCompanyHeader(doc, title) {
  doc.setFontSize(20);
  doc.text("SUMAN TRADING", 14, 20);

  doc.setFontSize(14);
  doc.text(title, 14, 30);

  doc.setFontSize(9);
  doc.text("Tile Showroom", 14, 37);
}

function addWrappedText(doc, text, x, y, maxWidth = 180) {
  const lines = doc.splitTextToSize(String(text || "-"), maxWidth);
  doc.text(lines, x, y);

  return y + lines.length * 5;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const DETAIL_PROMPTS = {
  name: 'To deliver your order, may I have your full name? (Type "cancel" to stop.)',
  line: "Thank you. Please share your full delivery address (street, area and city).",
  pincode: "What is the 6-digit pincode of the delivery address?",
  phone: "Lastly, your 10-digit mobile number?",
};

const DETAIL_ORDER = ["name", "line", "pincode", "phone"];

const normalizePincode = (v) => v.replace(/\s/g, "");

const normalizePhone = (v) =>
  v.replace(/[\s+-]/g, "").replace(/^91(?=\d{10}$)/, "");

const DETAIL_CHECKS = {
  name: (v) => (v.length >= 2 ? "" : "Please enter your full name."),
  line: (v) =>
    v.length >= 5 ? "" : "Please enter your full delivery address.",
  pincode: (v) =>
    /^[1-9]\d{5}$/.test(normalizePincode(v)) ? "" : "Pincode must be 6 digits.",
  phone: (v) =>
    /^[6-9]\d{9}$/.test(normalizePhone(v))
      ? ""
      : "Please enter a valid 10-digit mobile number.",
};

export default function Chatbot() {
  const { addToCart, token, user, cart } = useApp();

  const [catalogProducts, setCatalogProducts] = useState([]);
  const [customPhotoFile, setCustomPhotoFile] = useState(null);
  const [customPhotoBusy, setCustomPhotoBusy] = useState(false);
  const [customPhotoError, setCustomPhotoError] = useState("");
  const [roomRenderBusy, setRoomRenderBusy] = useState(false);
  const [roomRenderError, setRoomRenderError] = useState("");
  const [roomUploadTile, setRoomUploadTile] = useState(null);
  const [open, setOpen] = useState(false);
  const [lang, setLang] = useState(0);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const end = useRef(null);
  const pendingRef = useRef(null);
  const finalRef = useRef(null);
  const busyRef = useRef(false);
  const msgsRef = useRef([]);
  const threadIdRef = useRef(null);
  if (!threadIdRef.current) {
    threadIdRef.current = globalThis.crypto?.randomUUID?.() || `chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  msgsRef.current = msgs;

  useEffect(() => {
    let active = true;
    api("/api/products")
      .then((items) => {
        if (active) setCatalogProducts(Array.isArray(items) ? items : []);
      })
      .catch((error) => console.error("Unable to load cart recommendations:", error));
    return () => { active = false; };
  }, []);

  // Only chatbot-originated cart entries can trigger this panel. Items added
  // from the storefront are intentionally ignored to avoid interrupting an
  // unrelated chatbot conversation.
  const chatbotCartItems = (cart || []).filter((item) => item.addedVia === "chatbot");
  const chatbotCartProducts = chatbotCartItems
    .map((item) => catalogProducts.find((product) => product.id === item.productId))
    .filter(Boolean);
  const chatbotCartCategories = [...new Set(
    chatbotCartProducts.flatMap((product) =>
      (product.productType || "TILE") === "TILE"
        ? [product.category]
        : (product.compatibleCategories || []),
    ).filter(Boolean),
  )];
  const cartProductIds = new Set((cart || []).map((item) => item.productId));
  const botCartRecommendations = chatbotCartCategories.length
    ? catalogProducts.filter((product) =>
        product.productType && product.productType !== "TILE" &&
        !cartProductIds.has(product.id) &&
        (product.compatibleCategories || []).some((category) => chatbotCartCategories.includes(category)),
      )
    : [];
  const recommendationImages = {
    "accessory-tile-adhesive-20kg": "/images/complementary/tile-adhesive.jpg",
    "accessory-tile-grout-1kg": "/images/complementary/tile-grout.jpg",
    "accessory-tile-spacers-pack": "/images/complementary/tile-spacers.jpg",
    "accessory-decorative-border": "/images/complementary/decorative-border.jpg",
    "custom-photo-tile": "/images/complementary/custom-photo-tile.jpg",
  };

  async function addBotCustomPhotoTile(product) {
    setCustomPhotoError("");
    if (!token) {
      setCustomPhotoError("Please sign in before adding a custom photo tile.");
      return;
    }
    if (!customPhotoFile) {
      setCustomPhotoError("Choose a photo for your custom tile first.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(customPhotoFile.type) || customPhotoFile.size > 5 * 1024 * 1024) {
      setCustomPhotoError("Choose a JPEG, PNG, or WebP image smaller than 5 MB.");
      return;
    }
    setCustomPhotoBusy(true);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
        reader.onerror = () => reject(new Error("Could not read the selected photo."));
        reader.readAsDataURL(customPhotoFile);
      });
      const result = await api("/api/orders/custom-tile-upload", {
        method: "POST", token,
        body: { fileName: customPhotoFile.name, mimeType: customPhotoFile.type, base64 },
      });
      const customization = {
        customTileUploadId: result.upload.id,
        fileName: result.upload.fileName,
      };
      const updatedItems = [
        ...chatbotCartItems.map((item) => ({
          productId: item.productId,
          boxes: Number(item.boxes),
          ...(item.customization ? { customization: item.customization } : {}),
        })),
        { productId: product.id, boxes: 1, customization },
      ];
      addToCart(product.id, 1, customization, "chatbot");
      setCustomPhotoFile(null);
      setMsgs((old) => old.map((m) => m.getTogetherGate ? { ...m, getTogetherGate: null } : m));
      await handleQuotationRequest(false, updatedItems);
    } catch (error) {
      setCustomPhotoError(error.message || "Unable to upload the custom tile photo.");
    } finally {
      setCustomPhotoBusy(false);
    }
  }

  useEffect(() => {
    if (!user || !token) {
      setOpen(false);
      setMsgs([]);
      setText("");
      pendingRef.current = null;
      finalRef.current = null;
    }
  }, [user, token]);

  function setBusyState(value) {
    busyRef.current = value;
    setBusy(value);
  }

  useEffect(() => {
    const f = () => setOpen(true);

    window.addEventListener("open-chat", f);
    return () => window.removeEventListener("open-chat", f);
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy, open]);

  /* ---------------- message helpers ---------------- */

  function pushMsg(message) {
    setMsgs((old) => [...old, message]);
  }

  // Local assistant message: never sent to the AI backend.
  function botSay(content, error = false, extra = {}) {
    pushMsg({ role: "assistant", content, error, local: true, ...extra });
  }

  function latestPreview() {
    return [...msgsRef.current].reverse().find((m) => m.orderPreview?.intentId)
      ?.orderPreview;
  }

  // The newest quotation the customer could still accept.
  function latestPendingQuotation() {
    const list = [...msgsRef.current].reverse();

    for (const m of list) {
      const n = m.negotiation;

      if (n && !n.accepted && !n.superseded && n.quotation?.id) {
        return {
          kind: "quotation",
          quotationId: n.quotation.id,
          expectedTotal: n.quotation.totalAmount,
          expiresAt: n.quotation.expiresAt,
        };
      }

      if (m.orderPreview?.intentId) {
        return {
          kind: "intent",
          intentId: m.orderPreview.intentId,
          expectedTotal: m.orderPreview.totalAmount,
          expiresAt: m.orderPreview.expiresAt,
        };
      }
    }

    return null;
  }

  /* ---------------- PDFs ---------------- */

  async function downloadQuotation(quotationId) {
    const data = await api(`/api/orders/quotations/${quotationId}`, { token });
    const formatRs = (amount) => {
      const value = Number(amount || 0);
      return `Rs. ${value.toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    };
    const quotation = normalizeQuotation(data.quotation || data);
    const customer = data.customer || quotation.customer || {};
    const address = customer.deliveryAddress || {};

    const { jsPDF, autoTable } = await loadPdfLibraries();
    const doc = new jsPDF();

    addCompanyHeader(doc, "QUOTATION");

    doc.setFontSize(10);
    doc.text(
      `Quotation Number: ${quotation.quotationNo || quotation.id || "-"}`,
      14,
      48,
    );

    doc.text(
      `Quotation Date: ${new Date(
        quotation.createdAt || Date.now(),
      ).toLocaleDateString("en-IN")}`,
      14,
      55,
    );

    if (quotation.expiresAt) {
      doc.text(
        `Valid Until: ${new Date(quotation.expiresAt).toLocaleString("en-IN")}`,
        14,
        62,
      );
    }

    doc.setFontSize(12);
    doc.text("Customer Details", 14, 76);

    doc.setFontSize(10);
    doc.text(`Name: ${customer.name || "-"}`, 14, 84);
    doc.text(`Email: ${customer.email || user?.email || "-"}`, 14, 91);
    doc.text(`Phone: ${customer.phone || address.phone || "-"}`, 14, 98);

    let y = 105;

    y = addWrappedText(doc, `Address: ${address.line || "-"}`, 14, y);
    y = addWrappedText(
      doc,
      `${address.city || ""} ${address.pincode || ""}`.trim() || "-",
      14,
      y,
    );

    const items = Array.isArray(quotation.items) ? quotation.items : [];

    autoTable(doc, {
      startY: Math.max(120, y + 5),
      head: [["Product", "Size / Unit", "Quantity", "Unit Price", "Total"]],
      body: items.map((item) => [
        item.productName || item.name || "-",
        item.productType === "TILE" ? (item.size || "-") : (item.unitLabel || "unit"),
        item.quantity ?? item.boxes ?? 0,
        rs(item.pricePerBox),
        rs(item.lineTotal),
      ]),
      theme: "grid",
      styles: { fontSize: 8 },
      headStyles: { fontSize: 9 },
    });

    let finalY = doc.lastAutoTable.finalY + 12;

    if (finalY > 235) {
      doc.addPage();
      finalY = 20;
    }

    doc.setFontSize(10);
    doc.text(`Total Boxes: ${quotation.totalBoxes || 0}`, 14, finalY);

    finalY += 8;
    doc.text(`Subtotal: ${rs(quotation.subtotalAmount)}`, 14, finalY);

    finalY += 8;
    doc.text(
      `Discount: ${getDiscountLabel(
        quotation.discountType,
        quotation.discountRate,
      )}`,
      14,
      finalY,
    );

    finalY += 8;
    doc.text(`Discount Amount: ${rs(quotation.discountAmount)}`, 14, finalY);

    if (quotation.deliveryCharge > 0) {
      finalY += 8;
      doc.text(`Delivery Charges: ${rs(quotation.deliveryCharge)}`, 14, finalY);
    }

    finalY += 10;
    doc.setFontSize(13);
    doc.text(`Grand Total: ${rs(quotation.totalAmount)}`, 14, finalY);

    doc.setFontSize(9);
    doc.text(
      "This document is a quotation and is not a payment receipt or sales invoice.",
      14,
      Math.min(finalY + 15, 285),
    );

    savePdf(doc, quotation.quotationNo || `Quotation-${quotationId}`);
  }

  async function downloadOrderPreviewQuotation(preview) {
    if (!preview?.intentId) {
      throw new Error("Quotation preview is unavailable.");
    }

    const { jsPDF } = await loadPdfLibraries();
    const doc = new jsPDF();

    addCompanyHeader(doc, "PRICE QUOTATION");

    doc.setFontSize(10);
    doc.text(`Quotation Reference: ${preview.intentId}`, 14, 48);
    doc.text(`Date: ${new Date().toLocaleDateString("en-IN")}`, 14, 56);

    doc.setFontSize(12);
    doc.text("Product Details", 14, 72);

    doc.setFontSize(10);

    const rows = [
      ["Product", preview.productName || "-"],
      ["Product ID", preview.productId || "-"],
      ["Tile Size", preview.size || "-"],
      ["Quantity", `${preview.quantity} boxes`],
      ["Price per Box", rs(preview.pricePerBox)],
      [`Total for ${preview.quantity} Boxes`, rs(preview.subtotalAmount)],
      [
        "Discount",
        `${getDiscountLabel(preview.discountType, preview.discountRate)} (- ${rs(
          preview.discountAmount,
        )})`,
      ],
    ];

    if (preview.deliveryCharge > 0) {
      rows.push(["Delivery Charges", rs(preview.deliveryCharge)]);
    }

    let y = 82;

    for (const [label, value] of rows) {
      doc.setFont("helvetica", "bold");
      doc.text(`${label}:`, 14, y);

      doc.setFont("helvetica", "normal");

      const lines = doc.splitTextToSize(String(value), 110);
      doc.text(lines, 75, y);

      y += Math.max(9, lines.length * 5);
    }

    y += 8;

    doc.setDrawColor(150);
    doc.line(14, y, 195, y);

    y += 12;

    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.text(`Grand Total: ${rs(preview.totalAmount)}`, 14, y);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
      "This is a quotation preview, not a payment receipt or confirmed sales invoice.",
      14,
      y + 15,
    );

    savePdf(doc, `Quotation-${preview.intentId}`);
  }

  async function downloadPaymentProof(orderId) {
    const data = await api(`/api/orders/${orderId}/payment-proof`, { token });

    const proof = data.paymentProof || data;
    const customer = data.customer || proof.customer || {};

    if (!proof.verified || proof.paymentStatus !== "PAID") {
      throw new Error("Payment proof is not yet verified.");
    }

    const { jsPDF } = await loadPdfLibraries();
    const doc = new jsPDF();

    addCompanyHeader(doc, "PAYMENT PROOF");

    doc.setFontSize(10);

    const rows = [
      ["Order ID", proof.orderId || orderId],
      ["Quotation Number", proof.quotationNo || "-"],
      [
        "Order Date",
        proof.orderDate
          ? new Date(proof.orderDate).toLocaleString("en-IN")
          : "-",
      ],
      ["Customer Name", customer.name || user?.name || "-"],
      ["Customer Email", customer.email || user?.email || "-"],
      ["Payment Amount", rs(proof.paymentAmount || proof.amount)],
      ["Currency", proof.currency || "INR"],
      ["Payment Status", proof.paymentStatus || "PAID"],
      ["Razorpay Order ID", proof.razorpayOrderId || "-"],
      ["Razorpay Payment ID", proof.razorpayPaymentId || "-"],
      ["Payment Verified", "YES"],
    ];

    let y = 48;

    for (const [label, value] of rows) {
      doc.setFont("helvetica", "bold");
      doc.text(`${label}:`, 14, y);

      doc.setFont("helvetica", "normal");

      const lines = doc.splitTextToSize(String(value), 115);
      doc.text(lines, 65, y);

      y += Math.max(8, lines.length * 5);

      if (y > 265) {
        doc.addPage();
        y = 20;
      }
    }

    doc.setFontSize(9);
    doc.text(
      "This document confirms payment verification recorded by Suman Trading.",
      14,
      Math.min(y + 10, 285),
    );

    savePdf(doc, `Payment-Proof-${orderId}`);
  }

  /* ---------------- negotiation / quotation ---------------- */

  async function handleQuotationRequest(negotiate, itemsOverride = null) {
    if (!token) {
      botSay("Please log in before requesting a quotation.", true);
      return;
    }

    // Chatbot-originated cart lines take priority over any stale single-item
    // preview. Manual storefront cart lines are intentionally excluded.
    const preview = latestPreview();

    const items = Array.isArray(itemsOverride)
      ? itemsOverride
      : chatbotCartItems.length > 0
        ? chatbotCartItems.map((item) => ({
            productId: item.productId,
            boxes: Number(item.boxes),
            ...(item.customization ? { customization: item.customization } : {}),
          }))
        : preview
          ? [{ productId: preview.productId, boxes: Number(preview.quantity) }]
          : [];

    const cartItems = items.filter(
      (item) =>
        item.productId && Number.isInteger(item.boxes) && item.boxes > 0,
    );

    if (!cartItems.length) {
      botSay(
        negotiate
          ? "I'd be happy to help with the price! First, add the tiles and quantities you want to your cart (or pick a tile and quantity with me). Then ask me again."
          : "To prepare a quotation, please add the tiles and quantities you want to your cart (or pick a tile and quantity with me) first.",
      );
      return;
    }

    setBusyState(true);

    try {
      const result = await api("/api/chat/negotiations", {
        method: "POST",
        token,
        body: { items: cartItems },
      });

      let quotation = result.quotation;

      if (!quotation?.id) {
        throw new Error("Quotation could not be prepared. Please try again.");
      }

      const totalBoxes =
        Number(quotation.totalBoxes) ||
        cartItems.reduce((sum, item) => sum + item.boxes, 0);

      let discountRequested = false;
      let message;

      if (totalBoxes >= 300) {
        // Bulk discount replaces the 1% negotiation discount.
        if (totalBoxes > 500) {
          message = `Your order contains ${totalBoxes} boxes and qualifies for the automatic 15% bulk discount. This replaces the standard price adjustment. Here is your quotation.`;
        } else {
          message = `Your order contains ${totalBoxes} boxes and qualifies for the automatic 10% bulk discount. This replaces the standard price adjustment. Here is your quotation.`;
        }
      } else if (!negotiate) {
        message = "Here is your quotation. Please review the details below.";
      } else if (quotation.discountType === "NEGOTIATION_1") {
        message =
          "I've already applied the available price adjustment. Here is your revised quotation.";
        discountRequested = true;
      } else if (!result.negotiationDiscountAvailable) {
        throw new Error(
          "The requested price adjustment could not be applied. Please contact Suman Trading for assistance.",
        );
      } else {
        // Automatically request the eligible 1% discount.
        // No additional customer confirmation is required.
        const discountResult = await api(
          `/api/chat/negotiations/${quotation.id}/request-discount`,
          { method: "POST", token },
        );

        quotation = discountResult.quotation || quotation;

        if (quotation.discountType !== "NEGOTIATION_1") {
          throw new Error(
            "The revised quotation was not updated with the price adjustment. Please try again.",
          );
        }

        discountRequested = true;

        message =
          discountResult.message ||
          "I've applied the available price adjustment. Here is your revised quotation.";
      }

      const normalized = normalizeQuotation(quotation);

      // Do not display a revised quotation if the backend did not return
      // a valid total amount.
      if (!Number.isFinite(Number(normalized.totalAmount))) {
        throw new Error("The quotation total is invalid. Please try again.");
      }

      setMsgs((old) => [
        ...old.map((m) => ({
          ...m,
          // A newer quotation replaces previous actionable quotations.
          orderPreview: null,
          negotiation: m.negotiation
            ? { ...m.negotiation, superseded: true }
            : m.negotiation,
        })),
        {
          role: "assistant",
          content: message,
          local: true,
          negotiation: {
            quotation: normalized,
            // Comparison is displayed only for an explicit negotiation request.
            comparison: negotiate ? result.comparison : null,
            discountRequested,
            accepted: false,
            superseded: false,
          },
        },
      ]);
    } catch (error) {
      botSay(error.message, true);
    } finally {
      setBusyState(false);
    }
  }

  /* ---------------- delivery details ---------------- */

  function startDetails(onDone) {
    pendingRef.current = { step: "name", data: {}, onDone };
    botSay(DETAIL_PROMPTS.name);
  }

  async function handleDetailAnswer(content) {
    const p = pendingRef.current;
    if (!p) return;

    const value = content.trim();

    setText("");

    if (isCancel(value)) {
      pendingRef.current = null;
      pushMsg({ role: "user", content: value, local: true });
      botSay(
        "No problem, I've stopped collecting delivery details. Nothing has been ordered.",
      );
      return;
    }

    pushMsg({ role: "user", content: value, local: true });

    const problem = DETAIL_CHECKS[p.step](value);

    if (problem) {
      botSay(`${problem} ${DETAIL_PROMPTS[p.step]}`, true);
      return;
    }

    p.data[p.step] =
      p.step === "pincode"
        ? normalizePincode(value)
        : p.step === "phone"
          ? normalizePhone(value)
          : value;

    const nextStep = DETAIL_ORDER[DETAIL_ORDER.indexOf(p.step) + 1];

    if (nextStep) {
      p.step = nextStep;
      botSay(DETAIL_PROMPTS[nextStep]);
      return;
    }

    pendingRef.current = null;
    setBusyState(true);

    try {
      await api("/api/orders/delivery-address", {
        method: "POST",
        token,
        body: p.data,
      });
    } catch (e) {
      setBusyState(false);
      botSay(
        `${e.message} Please tap Accept Quotation again to re-enter your delivery details.`,
        true,
      );
      return;
    }

    setBusyState(false);
    p.onDone();
  }

  /* ---------------- acceptance -> details -> final confirmation -> order ---------------- */

  // Step 1: customer explicitly accepts the quotation.
  function beginAcceptance(target) {
    if (busyRef.current || pendingRef.current || !target) return;

    if (!token) {
      botSay("Please log in before accepting a quotation.", true);
      return;
    }

    if (finalRef.current) {
      botSay(
        'You have already accepted this quotation. Please tap **Confirm Order** or type "confirm order" to continue, or type "cancel" to stop.',
      );
      return;
    }

    if (isExpired(target.expiresAt)) {
      botSay(
        "This quotation has expired. Please ask me to prepare a new quotation.",
        true,
      );
      return;
    }

    // Show complementary products after quotation acceptance, before collecting
    // delivery details. This is scoped to chatbot-originated cart items only.
    if (chatbotCartItems.length > 0 && botCartRecommendations.length > 0) {
      pushMsg({
        role: "assistant",
        local: true,
        content: "Your quotation is accepted. Before I collect your delivery details, would you like to add any of these compatible products? You can add products or skip this step.",
        getTogetherGate: target,
      });
      return;
    }

    startDetails(() => askFinalConfirmation(target));
  }

  function continueAfterGetTogether(target) {
    if (!target || busyRef.current || pendingRef.current) return;
    setMsgs((old) => old.map((m) =>
      m.getTogetherGate ? { ...m, getTogetherGate: null } : m,
    ));
    startDetails(() => askFinalConfirmation(target));
  }

  function askFinalConfirmation(target) {
    finalRef.current = target;

    pushMsg({
      role: "assistant",
      local: true,
      content:
        'Thank you, your delivery details are saved. Please review the quotation above. Tap **Confirm Order** or type "confirm order" to create your order. Type "cancel" to stop.',
      finalConfirm: target,
    });
  }

  // Step 3: final confirmation -> order creation.
  async function executeFinal(target) {
    if (!target || busyRef.current || !finalRef.current) return;

    finalRef.current = null;

    setMsgs((old) =>
      old.map((m) => (m.finalConfirm ? { ...m, finalConfirm: null } : m)),
    );

    if (target.kind === "quotation") {
      await acceptQuotationNow(target);
    } else {
      await confirmOrderNow(target);
    }
  }

  async function finishOrder(order, quotationId, expectedTotal) {
    let pdfNote = "You can find your quotation PDF later in My Orders.";

    if (quotationId) {
      try {
        await downloadQuotation(quotationId);
        pdfNote =
          "Your quotation PDF has been downloaded. You can also access it later from My Orders.";
      } catch (pdfError) {
        console.error("Order created, but quotation PDF failed:", pdfError);
        pdfNote =
          "The automatic quotation PDF download could not be completed. You can get it later from My Orders.";
      }
    }

    const amountText = Number.isFinite(Number(expectedTotal))
      ? ` for ${inr(Number(expectedTotal))}`
      : "";

    if (order.status === "PENDING_STOCK") {
      const branchText = order.branchName ? ` at ${order.branchName}` : "";
      setMsgs((old) => [
        ...old,
        {
          role: "assistant",
          local: true,
          content: `Your order **${order.id}** has been accepted${amountText}, but stock is currently insufficient${branchText}. The order is pending replenishment. You will be able to pay after the full quantity is received and reserved. ${pdfNote}`,
        },
      ]);
      return;
    }

    const branchText = order.branchName ? ` Stock is reserved at ${order.branchName}.` : "";
    setMsgs((old) => [
      ...old,
      {
        role: "assistant",
        local: true,
        content: `Your order **${order.id}** has been created${amountText}.${branchText} ${pdfNote}`,
      },
      {
        role: "assistant",
        local: true,
        content:
          "Click below to pay securely with Razorpay. Your order is confirmed once payment succeeds.",
        pay: {
          orderId: order.id,
          info: order,
          expectedTotal: Number(expectedTotal),
          paid: false,
        },
      },
    ]);
  }

  async function acceptQuotationNow(target) {
    if (busyRef.current || !target?.quotationId) return;

    setBusyState(true);

    try {
      const result = await api(
        `/api/chat/negotiations/${target.quotationId}/accept`,
        { method: "POST", token },
      );

      const order = result.order;

      if (!order?.id) {
        throw new Error("Your order could not be created. Please try again.");
      }

      setMsgs((old) =>
        old.map((m) =>
          m.negotiation?.quotation?.id === target.quotationId
            ? { ...m, negotiation: { ...m.negotiation, accepted: true } }
            : m,
        ),
      );

      await finishOrder(order, target.quotationId, target.expectedTotal);
    } catch (error) {
      botSay(error.message, true);
    } finally {
      setBusyState(false);
    }
  }

  async function confirmOrderNow(target) {
    if (busyRef.current || !target?.intentId) return;

    setBusyState(true);

    try {
      const order = await api("/api/orders/confirm-chat-order", {
        method: "POST",
        token,
        body: { intentId: target.intentId },
      });

      if (!order?.id) {
        throw new Error("Your order could not be created. Please try again.");
      }

      setMsgs((old) =>
        old.map((m) =>
          m.orderPreview?.intentId === target.intentId
            ? { ...m, orderPreview: null }
            : m,
        ),
      );

      await finishOrder(order, order.quotationId, target.expectedTotal);
    } catch (error) {
      botSay(error.message, true);
    } finally {
      setBusyState(false);
    }
  }

  /* ---------------- payment ---------------- */

  async function startPayment(orderId, orderInfo = {}, expectedTotal) {
    const loaded = await loadRazorpay();

    if (!loaded) {
      throw new Error("Unable to load Razorpay. Please try again.");
    }

    const payment = await api(`/api/orders/${orderId}/payment`, {
      method: "POST",
      token,
    });

    const amount = Number(payment?.amount);

    if (
      !payment?.keyId ||
      !payment?.razorpayOrderId ||
      !Number.isFinite(amount)
    ) {
      throw new Error("Payment could not be initialised. Please try again.");
    }

    if (payment.currency && payment.currency !== "INR") {
      throw new Error("Unexpected payment currency. Payment was not started.");
    }

    // The amount charged must equal the quotation total the customer accepted.
    if (
      Number.isFinite(expectedTotal) &&
      Math.abs(Math.round(expectedTotal * 100) - amount) > 1
    ) {
      throw new Error(
        `The payment amount (${inr(amount / 100)}) does not match your quotation (${inr(
          expectedTotal,
        )}). Payment was not started. Please contact Suman Trading.`,
      );
    }

    let finished = false;

    const options = {
      key: payment.keyId,
      amount: payment.amount,
      currency: payment.currency || "INR",
      name: "Suman Trading",
      description: "Tile order payment",
      order_id: payment.razorpayOrderId,

      handler: async function (response) {
        finished = true;
        setBusyState(true);

        try {
          const verification = await api("/api/orders/verify-payment", {
            method: "POST",
            token,
            body: {
              localOrderId: orderId,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            },
          });

          if (!verification.success) {
            throw new Error("Payment verification was unsuccessful.");
          }

          setMsgs((old) => [
            ...old.map((m) =>
              m.pay?.orderId === orderId
                ? { ...m, pay: { ...m.pay, paid: true } }
                : m,
            ),
            {
              role: "assistant",
              local: true,
              content: `Payment successful! Your order **${orderId}** has been confirmed. Thank you for shopping with Suman Trading!`,
            },
          ]);

          try {
            await downloadPaymentProof(orderId);
            botSay(
              "Your Payment Proof PDF has been downloaded. You can also access it later from My Orders.",
            );
          } catch (pdfError) {
            console.error(
              "Payment succeeded, but proof download failed:",
              pdfError,
            );
            botSay(
              "Your payment is verified successfully, but the automatic Payment Proof PDF download could not be completed. You can download it later from My Orders.",
            );
          }
        } catch (error) {
          botSay(
            `Payment verification failed: ${error.message}. Please contact Suman Trading before attempting another payment.`,
            true,
          );
        } finally {
          setBusyState(false);
        }
      },

      prefill: {
        name: orderInfo.userName || user?.name || "",
        email: orderInfo.userEmail || user?.email || "",
      },

      theme: { color: "#8b5e3c" },

      modal: {
        ondismiss: () => {
          if (finished) return;

          setBusyState(false);
          botSay(
            "Payment window closed. Your order is still awaiting payment. You can try again with the button above or from your orders page.",
          );
        },
      },
    };

    const razorpay = new window.Razorpay(options);

    razorpay.on("payment.failed", function (response) {
      botSay(
        response.error?.description || "Payment failed. Please try again.",
        true,
      );
    });

    razorpay.open();
  }

  async function payNow(orderId) {
    const pay = [...msgsRef.current]
      .reverse()
      .find((m) => m.pay?.orderId === orderId && !m.pay.paid)?.pay;

    if (!pay || !pay.orderId || busyRef.current) return;

    setBusyState(true);

    try {
      await startPayment(pay.orderId, pay.info, pay.expectedTotal);
    } catch (error) {
      setBusyState(false);
      botSay(error.message, true);
    }
  }

  /* ---------------- sending messages ---------------- */

  async function send(content, quick = false) {
    const trimmed = String(content || "").trim();

    if (!trimmed || busyRef.current) return;

    // 1) Delivery details are being collected.
    if (pendingRef.current) {
      await handleDetailAnswer(trimmed);
      return;
    }

    setText("");

    const localUser = () =>
      pushMsg({ role: "user", content: trimmed, quick, local: true });

    // 2) Quotation accepted, waiting for final order confirmation.
    if (finalRef.current) {
      if (isCancel(trimmed)) {
        finalRef.current = null;

        setMsgs((old) => [
          ...old.map((m) =>
            m.finalConfirm ? { ...m, finalConfirm: null } : m,
          ),
          { role: "user", content: trimmed, local: true },
          {
            role: "assistant",
            local: true,
            content: "Okay, I've stopped here. Nothing has been ordered.",
          },
        ]);

        return;
      }

      if (isFinalOrderConfirmation(trimmed)) {
        localUser();
        await executeFinal(finalRef.current);
        return;
      }

      if (isGenericAffirmation(trimmed)) {
        localUser();

        botSay(
          'To avoid accidental orders, please tap **Confirm Order** or type "confirm order". Nothing has been ordered yet.',
        );

        return;
      }
    }

    const pending = latestPendingQuotation();

    // 3) Explicit quotation acceptance.
    if (isQuotationAcceptance(trimmed)) {
      localUser();

      if (pending) {
        beginAcceptance(pending);
      } else {
        botSay(
          "There is no quotation waiting to be accepted. Tell me the tile and quantity and I'll prepare one.",
        );
      }

      return;
    }

    // 4) "Confirm order" without an accepted quotation.
    if (isFinalOrderConfirmation(trimmed)) {
      localUser();

      botSay(
        pending
          ? 'Please accept the quotation first by tapping **Accept Quotation** or typing "accept quotation". Nothing has been ordered yet.'
          : "There is no quotation to confirm yet. Tell me the tile and quantity and I'll prepare one.",
      );

      return;
    }

    // 5) A bare "yes / ok / sure" never accepts a quotation or creates an order.
    if (pending && isGenericAffirmation(trimmed)) {
      localUser();

      botSay(
        'To accept the quotation, please tap **Accept Quotation** or type "accept quotation". Nothing has been ordered yet.',
      );

      return;
    }

    // 6) Negotiation / quotation requests typed by the customer.
    if (isNegotiationRequest(trimmed)) {
      localUser();
      await handleQuotationRequest(true);
      return;
    }

    if (isQuotationRequest(trimmed)) {
      localUser();
      await handleQuotationRequest(false);
      return;
    }

    // 7) Normal advisor conversation.
    const userMsg = { role: "user", content: trimmed, quick };
    const next = [...msgsRef.current, userMsg];

    setMsgs(next);
    setBusyState(true);

    try {
      const d = await api("/api/chat/graph/message", {
        method: "POST",
        token,
        body: {
          // Local flow messages (addresses, phone numbers, payments)
          // are never sent to the AI.
          messages: next
            .filter((m) => !m.local && !m.error)
            .map(({ role, content, quick, calc }) => ({
              role,
              content: calc
                ? `${content}\n[Estimate shown to customer: ${calc.boxes} boxes of ${calc.name} for ${calc.areaSqft} sq ft]`
                : content,
              quick,
            })),
          language: LANGS[lang],
          threadId: threadIdRef.current,
        },
      });

      const preview = d.orderPreview?.intentId
        ? normalizePreview(d.orderPreview)
        : null;

      setMsgs((old) => [
        ...(preview
          ? old.map((m) => (m.orderPreview ? { ...m, orderPreview: null } : m))
          : old),
        {
          role: "assistant",
          content: `${d.reply}${d.suggested?.length ? `\n[Previously suggested product IDs:${d.suggested.map((p) => p.id).join(",")}]` : ""}`,
          suggested: d.suggested,
          calc: d.calc,
          orderPreview: preview,
        },
      ]);

      if (d.orderPreview?.intentId && !preview) {
        botSay(
          "I couldn't prepare a valid quotation for that selection. Please tell me the tile and number of boxes again.",
          true,
        );
      }
    } catch (e) {
      botSay(e.message, true);
    } finally {
      setBusyState(false);
    }
  }

  async function analyseRoomInChat(file, tile) {
    setRoomRenderError("");
    if (!file) return;
    if (!token) { setRoomRenderError("Please sign in before using room visualisation."); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) { setRoomRenderError("Choose a JPG, PNG or WebP room photo smaller than 8 MB."); return; }
    setRoomRenderBusy(true);
    try {
      // Use the project's Python floor-segmentation and perspective-rendering service.
      // One upload triggers both operations; no separate detection/preview controls are shown.
      const segmentForm = new FormData();
      segmentForm.append("room_image", file);
      const segmentResponse = await fetch(`${VISUALIZER_API}/api/segment`, { method: "POST", body: segmentForm });
      if (!segmentResponse.ok) throw new Error(await visualizerError(segmentResponse));
      const segmentResult = await segmentResponse.json();
      if (!segmentResult?.mask) throw new Error("The floor could not be detected. Please upload a clearer photo showing the floor and wall boundary.");

      const tileBlob = await createTileTexture(tile);
      const applyForm = new FormData();
      applyForm.append("room_image", file);
      applyForm.append("tile_image", tileBlob, `${tile.id || "selected"}-tile.png`);
      applyForm.append("mask", segmentResult.mask);
      applyForm.append("pattern", "grid");
      applyForm.append("tile_scale", "1.0");
      const applyResponse = await fetch(`${VISUALIZER_API}/api/apply`, { method: "POST", body: applyForm });
      if (!applyResponse.ok) throw new Error(await visualizerError(applyResponse));
      const previewDataUrl = await blobToDataUrl(await applyResponse.blob());
      setMsgs((old) => [...old, {
        role: "assistant", local: true,
        content: `Here is your room preview with ${tile.name}. The original room photo is preserved while the selected tile texture is mapped onto the detected floor.`,
        roomPreview: { imageData: previewDataUrl, tile },
      }]);
    } catch (error) {
      setRoomRenderError(error.message || "Unable to generate the room visualisation.");
    } finally { setRoomRenderBusy(false); }
  }

  function selectTile(s) {
    // Keep the selection as one chat event. Do not send a second synthetic
    // user message to the LLM, which previously caused duplicate confirmations
    // and an unsolicited benefits/follow-up response.
    const selectedMessage = {
      role: "assistant",
      contextOnly: true,
      selectedTile: s,
      content: `Customer selected ${s.name} (product ID: ${s.id}, size: ${s.size}, price: ${inr(s.pricePerSqft)} per sq ft). Treat this as the current selected tile when answering later questions. Do not ask the customer to select it again.`,
    };
    const updatedMessages = [...msgsRef.current.filter((m) => !m.selectedTile), selectedMessage];
    msgsRef.current = updatedMessages;
    setMsgs(updatedMessages);
    setRoomRenderError("");
  }

  /* ---------------- render ---------------- */

  if (user?.admin) return null;
  return (
    <>
      {!open && (
        <button className="chat-fab" onClick={() => setOpen(true)}>
          Ask the tile advisor
        </button>
      )}

      {open && (
        <section className="chat" aria-label="Tile advisor chat">
          <div className="chat-h">
            <div>
              <strong>Tile advisor</strong>
              <small>Answers in your language</small>
            </div>

            <select
              value={lang}
              onChange={(e) => setLang(Number(e.target.value))}
              aria-label="Language"
            >
              {LANGS.map((l, i) => (
                <option key={l} value={i}>
                  {l}
                </option>
              ))}
            </select>

            <button
              className="x"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
            >
              ×
            </button>
          </div>

          <div className="chat-b">
            <div className="bubble bot">{GREET[lang]}</div>

            {msgs.length === 0 && (
              <div className="chips">
                {QUICK.map((q) => (
                  <button key={q} onClick={() => send(q, true)}>
                    {q}
                  </button>
                ))}
              </div>
            )}

            {msgs.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                {!m.contextOnly && <div
                  className={`bubble ${
                    m.role === "user" ? "me" : "bot"
                  } ${m.error ? "bad" : ""}`}
                >
                  {m.role === "assistant" && !m.error ? (
                    <ReactMarkdown
                      components={{
                        p: ({ children }) => <p>{children}</p>,
                        strong: ({ children }) => <strong>{children}</strong>,
                        em: ({ children }) => <em>{children}</em>,
                        ul: ({ children }) => <ul>{children}</ul>,
                        ol: ({ children }) => <ol>{children}</ol>,
                        li: ({ children }) => <li>{children}</li>,
                      }}
                    >
                      {String(m.content || "").replace(/\n\[Previously suggested product IDs:[^\]]*\]/g, "")}
                    </ReactMarkdown>
                  ) : (
                    m.content
                  )}
                </div>}

                {m.negotiation &&
                  (() => {
                    const n = m.negotiation;
                    const q = n.quotation;
                    const items = Array.isArray(q.items) ? q.items : [];
                    const products = n.comparison?.products || [];

                    return (
                      <div className="calc order-preview">
                        {products.length > 0 && (
                          <>
                            <h3>Competitor Comparison</h3>

                            {products.map((product) => (
                              <div key={product.productId}>
                                <hr />
                                <strong>{product.productName}</strong>

                                <p>
                                  Suman Trading:{" "}
                                  {inr(product.sumanPricePerSqft)} / sq ft
                                </p>

                                {(product.competitors || []).map((company) => (
                                  <p key={company.company}>
                                    {company.company}:{" "}
                                    {inr(company.pricePerSqft)} / sq ft
                                  </p>
                                ))}
                              </div>
                            ))}

                            <hr />
                          </>
                        )}

                        <h3>Quotation Summary</h3>

                        {items.map((item, idx) => (
                          <p key={`${item.productId || idx}-${idx}`}>
                            {item.productName || item.name || "Tile"} ×{" "}
                            {item.quantity ?? item.boxes} {item.unitLabel || "boxes"}:{" "}
                            {inr(Number(item.lineTotal || 0))}
                          </p>
                        ))}

                        <p>
                          Total boxes: <strong>{q.totalBoxes}</strong>
                        </p>

                        <p>Subtotal: {inr(q.subtotalAmount)}</p>

                        <p>
                          Discount:{" "}
                          {getDiscountLabel(q.discountType, q.discountRate)}
                        </p>

                        <p>Discount amount: {inr(q.discountAmount)}</p>

                        {q.deliveryCharge > 0 && (
                          <p>Delivery charges: {inr(q.deliveryCharge)}</p>
                        )}

                        <h3>Grand total: {inr(q.totalAmount)}</h3>

                        {q.expiresAt && (
                          <p className="muted sm">
                            Quotation expires:{" "}
                            {new Date(q.expiresAt).toLocaleString()}
                          </p>
                        )}

                        {q.totalBoxes >= 300 && (
                          <p className="muted sm">
                            Your order qualifies for an automatic bulk discount.
                            Bulk pricing replaces the standard price adjustment.
                          </p>
                        )}



                        <button
                          className="btn sm"
                          disabled={busy || n.accepted || n.superseded}
                          onClick={() =>
                            beginAcceptance({
                              kind: "quotation",
                              quotationId: q.id,
                              expectedTotal: q.totalAmount,
                              expiresAt: q.expiresAt,
                            })
                          }
                        >
                          {n.accepted
                            ? "Quotation Accepted"
                            : n.superseded
                              ? "Replaced by a newer quotation"
                              : busy
                                ? "Processing..."
                                : "Accept Quotation & Pay"}
                        </button>
                      </div>
                    );
                  })()}

                {m.suggested?.length > 0 && (
                  <div className="sugg">
                    {m.suggested.map((s) => (
                      <div className="sg" key={s.id}>
                        <i style={{ background: s.color }} />

                        <span>
                          <b>{s.name}</b>

                          <small>
                            {s.size}, {inr(s.pricePerSqft)} / sq ft
                          </small>

                          <button
                            className="btn sm"
                            disabled={busy}
                            onClick={() => selectTile(s)}
                          >
                            Select this tile
                          </button>
                        </span>
                      </div>
                    ))}
                    <button className="btn line sm" disabled={busy} onClick={() => send("Show me more suitable tile options. Do not repeat products you have already suggested.")}>Show more options</button>
                  </div>
                )}

                {m.selectedTile && (
                  <div className="calc">
                    <b>{m.selectedTile.name}</b>
                    <div className="muted sm">{m.selectedTile.size} · {inr(m.selectedTile.pricePerSqft)} / sq ft</div>
                    <button className="btn sm" style={{marginTop:10}} disabled={roomRenderBusy} onClick={() => { setRoomUploadTile(m.selectedTile); setRoomRenderError(""); }}>
                      {roomRenderBusy ? 'Generating room preview…' : 'Upload room photo & visualise'}
                    </button>
                    {roomRenderError&&<p className="err">{roomRenderError}</p>}
                    <p className="muted sm">Upload one room photo. Floor detection and tile preview happen automatically.</p>
                    <div className="cta" style={{marginTop:10,flexWrap:'wrap'}}>
                      <button className="btn line sm" onClick={() => send(`Prepare a quotation for ${m.selectedTile.name}. Ask me for the required area or number of boxes.`)}>Generate quotation</button>
                      <button className="btn line sm" onClick={() => send("Show me more suitable tile options. Do not repeat products you have already suggested.")}>Show more options</button>
                    </div>
                  </div>
                )}

                {m.roomPreview && <RoomRenderPreview imageData={m.roomPreview.imageData} tile={m.roomPreview.tile} />}

                {m.calc &&
                  (() => {
                    const t = T[lang];
                    const c = m.calc;

                    return (
                      <div className="calc">
                        <b>{t.head(c.boxes, c.piecesNeeded)}</b>

                        <div>{c.name}</div>

                        <div className="muted sm">
                          {t.sub(c.areaSqft, c.wastagePct)}
                        </div>

                        <div className="muted sm">
                          {t.cover(c.coverageSqft, inr(c.estimatedCost))}
                        </div>

                        <button
                          className="btn sm"
                          onClick={() => addToCart(c.productId, c.boxes, null, "chatbot")}
                        >
                          {t.add(c.boxes)}
                        </button>

                        <div className="muted sm">{t.note}</div>
                      </div>
                    );
                  })()}

                {m.getTogetherGate && (
                  <div className="calc order-preview">
                    <section className="panel mt" aria-label="Complementary products">
                      <h3>Get these together</h3>
                      <p className="muted sm">These products are compatible with the items you added through the chatbot. Add any products you need, or continue without them.</p>
                      <div className="recommendation-list">
                        {botCartRecommendations.map((product) => (
                          <div className="line recommendation-item" key={product.id}>
                            <img
                              className="recommendation-image"
                              src={recommendationImages[product.id] || "/images/complementary/tile-adhesive.jpg"}
                              alt={product.name}
                              loading="lazy"
                            />
                            <div className="grow">
                              <b>{product.name}</b>
                              <div className="muted sm">{product.description || product.desc}</div>
                              <div className="muted sm">{inr(product.pricePerBox ?? product.unitPrice ?? 0)} per {product.unitLabel || "unit"}</div>
                              {product.productType === "CUSTOM_TILE" && (
                                <div className="custom-photo-control">
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    onChange={(event) => {
                                      setCustomPhotoFile(event.target.files?.[0] || null);
                                      setCustomPhotoError("");
                                    }}
                                  />
                                  <p className="muted sm">JPEG, PNG or WebP · maximum 5 MB</p>
                                  {customPhotoError && <p className="err">{customPhotoError}</p>}
                                </div>
                              )}
                            </div>
                            {product.productType === "CUSTOM_TILE" ? (
                              <button className="btn sm" type="button"
                                disabled={customPhotoBusy || !customPhotoFile || busy}
                                onClick={() => addBotCustomPhotoTile(product)}>
                                {customPhotoBusy ? "Uploading…" : "Add photo tile & update quotation"}
                              </button>
                            ) : (
                              <button className="btn sm" type="button" disabled={busy}
                                onClick={async () => {
                                  const updatedItems = [
                                    ...chatbotCartItems.map((item) => ({
                                      productId: item.productId,
                                      boxes: Number(item.boxes),
                                      ...(item.customization ? { customization: item.customization } : {}),
                                    })),
                                    { productId: product.id, boxes: 1 },
                                  ];
                                  addToCart(product.id, 1, null, "chatbot");
                                  setMsgs((old) => old.map((m) => m.getTogetherGate ? { ...m, getTogetherGate: null } : m));
                                  await handleQuotationRequest(false, updatedItems);
                                }}>
                                Add & regenerate quotation
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                    <button className="btn sm" type="button" disabled={busy}
                      onClick={() => continueAfterGetTogether(m.getTogetherGate)}>
                      Continue to delivery details
                    </button>
                  </div>
                )}

                {m.orderPreview?.intentId && (
                  <div className="calc order-preview">
                    <h3>Order Summary</h3>

                    <p>
                      <strong>Product:</strong> {m.orderPreview.productName}
                    </p>

                    <p>
                      <strong>Quantity:</strong> {m.orderPreview.quantity} boxes
                    </p>

                    <p>
                      <strong>Price per box:</strong>{" "}
                      {inr(m.orderPreview.pricePerBox)}
                    </p>

                    <p>
                      <strong>
                        Total price for {m.orderPreview.quantity} boxes:
                      </strong>{" "}
                      {inr(m.orderPreview.subtotalAmount)}
                    </p>

                    {m.orderPreview.discountAmount > 0 && (
                      <>
                        <p>
                          <strong>Discount:</strong>{" "}
                          {getDiscountLabel(
                            m.orderPreview.discountType,
                            m.orderPreview.discountRate,
                          )}
                        </p>

                        <p>
                          <strong>Discount amount:</strong> -{" "}
                          {inr(m.orderPreview.discountAmount)}
                        </p>
                      </>
                    )}

                    {m.orderPreview.deliveryCharge > 0 && (
                      <p>
                        <strong>Delivery charges:</strong>{" "}
                        {inr(m.orderPreview.deliveryCharge)}
                      </p>
                    )}

                    <hr />

                    <h3>
                      Final payable amount: {inr(m.orderPreview.totalAmount)}
                    </h3>

                    <button
                      className="btn sm"
                      disabled={busy}
                      onClick={async () => {
                        setBusyState(true);

                        try {
                          await downloadOrderPreviewQuotation(m.orderPreview);
                        } catch (error) {
                          botSay(error.message, true);
                        } finally {
                          setBusyState(false);
                        }
                      }}
                    >
                      Download Quotation PDF
                    </button>

                    <button
                      className="btn sm"
                      disabled={busy}
                      onClick={() =>
                        beginAcceptance({
                          kind: "intent",
                          intentId: m.orderPreview.intentId,
                          expectedTotal: m.orderPreview.totalAmount,
                          expiresAt: m.orderPreview.expiresAt,
                        })
                      }
                    >
                      {busy
                        ? "Processing..."
                        : "Accept Quotation & Continue to Checkout"}
                    </button>
                  </div>
                )}

                {m.finalConfirm && (
                  <button
                    className="btn sm"
                    disabled={busy}
                    onClick={() => executeFinal(m.finalConfirm)}
                    style={{ marginTop: "8px" }}
                  >
                    {busy ? "Processing..." : "Confirm Order"}
                  </button>
                )}

                {m.pay && !m.pay.paid && (
                  <button
                    className="btn sm"
                    disabled={busy}
                    onClick={() => payNow(m.pay.orderId)}
                    style={{ marginTop: "8px" }}
                  >
                    Proceed to payment
                  </button>
                )}
              </div>
            ))}

            {busy && <div className="bubble bot dots">Processing...</div>}

            <div ref={end} />
          </div>

          <form
            className="chat-f"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type in any language"
              maxLength={500}
            />

            <button className="btn sm" disabled={busy || !text.trim()}>
              Send
            </button>
          </form>

          {roomUploadTile && (
            <div className="chat-upload-backdrop" role="presentation" onClick={() => !roomRenderBusy && setRoomUploadTile(null)}>
              <div className="chat-upload-dialog" role="dialog" aria-modal="true" aria-labelledby="room-upload-title" onClick={(event) => event.stopPropagation()}>
                <button className="chat-upload-close" type="button" aria-label="Close" disabled={roomRenderBusy} onClick={() => setRoomUploadTile(null)}>×</button>
                <h3 id="room-upload-title">Visualise {roomUploadTile.name}</h3>
                <p className="muted sm">Choose a clear photo showing the room floor. We will detect the floor and apply your selected tile automatically.</p>
                <label className="btn sm" style={{display:"inline-block",marginTop:12,cursor:roomRenderBusy?"wait":"pointer"}}>
                  {roomRenderBusy ? "Generating preview…" : "Choose room photo"}
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={roomRenderBusy} style={{display:"none"}} onChange={(event) => { const file=event.target.files?.[0]; event.target.value=""; if(file){ setRoomUploadTile(null); analyseRoomInChat(file, roomUploadTile); } }} />
                </label>
                <p className="muted sm">JPG, PNG or WebP · Maximum 8 MB</p>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
