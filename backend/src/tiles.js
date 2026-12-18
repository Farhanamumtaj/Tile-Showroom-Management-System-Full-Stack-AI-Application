import products from './data/products.js';
const MM2_PER_SQFT = 304.8 * 304.8;

export const enrich = (p) => {
  const sqftPerPiece = +((p.w * p.h) / MM2_PER_SQFT).toFixed(3);
  const sqftPerBox = +(sqftPerPiece * p.pcsPerBox).toFixed(2);
  return { ...p, sizeLabel: `${p.w} x ${p.h} mm`, sqftPerPiece, sqftPerBox, pricePerBox: Math.round(p.pricePerSqft * sqftPerBox) };
};
export const catalog = products.map(enrich);
export const getProduct = (id) => catalog.find((p) => p.id === id);

export const summary = (p) => ({ id: p.id, name: p.name, size: p.sizeLabel, finish: p.finish, pricePerSqft: p.pricePerSqft, pcsPerBox: p.pcsPerBox, sqftPerBox: p.sqftPerBox, pricePerBox: p.pricePerBox, coolRating: p.cool, styles: p.styles, use: p.use, color: p.color, pattern: p.pattern, note: p.desc });

export function search({ style, use, cooling, max_price_per_sqft } = {}) {
  let r = catalog.filter((p) => (!style || p.styles.includes(style)) && (!use || p.use.includes(use)) && (!max_price_per_sqft || p.pricePerSqft <= max_price_per_sqft));
  if (cooling) r = r.filter((p) => p.cool >= 4).sort((a, b) => b.cool - a.cool);
  return r.slice(0, 5).map(summary);
}

export function calculate(productId, areaSqft, wastagePct = 10) {
  const p = getProduct(productId);
  const area = Number(areaSqft);
  if (!p) return { error: 'Unknown product_id' };
  if (!(area > 0 && area < 100000)) return { error: 'Invalid area' };
  const w = Math.min(Math.max(Number(wastagePct) || 10, 5), 25);
  const pieces = Math.ceil((area * (1 + w / 100)) / p.sqftPerPiece);
  const boxes = Math.ceil(pieces / p.pcsPerBox);
  return { productId: p.id, name: p.name, areaSqft: area, wastagePct: w, piecesNeeded: pieces, boxes, pcsPerBox: p.pcsPerBox, coverageSqft: +(boxes * p.sqftPerBox).toFixed(1), estimatedCost: boxes * p.pricePerBox };
}

// ---- Area parsing and quantity planning: all done in plain JS, never by the LLM ----
const SQFT_PER_SQM = 10.7639;
const isMetre = (u = '') => /^(m|mtr|meters?|metres?)$/.test(u);
export function parseArea(text = '') {
  const s = String(text).toLowerCase().replace(/[×*]/g, 'x').replace(/,/g, '');
  // "10 x 12 ft", "10ft by 12ft", "3m x 4m", also several rooms: "10x12 + 8x9 ft"
  const dims = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(ft|feet|foot|mtr|meters?|metres?|m)?\s*(?:x|by)\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|mtr|meters?|metres?|m)?/g)];
  let total = 0;
  if (dims.length) {
    for (const d of dims) total += Number(d[1]) * Number(d[3]) * (isMetre(d[2] || d[4]) ? SQFT_PER_SQM : 1);
  } else {
    const m = s.match(/(\d+(?:\.\d+)?)\s*(sq\.?\s*ft|sqft|square\s*f(?:ee|oo)t|sq\.?\s*(?:m|mtr|meters?|metres?)|sqm|square\s*(?:m|meters?|metres?)|m2|m\u00b2)?/);
    if (!m) return null;
    const u = m[2] || '';
    total = Number(m[1]) * (u && !/ft|f(ee|oo)t/.test(u) ? SQFT_PER_SQM : 1);
  }
  return total > 0 && total <= 50000 ? +total.toFixed(1) : null;
}

export function plan(productId, areaText, layout) {
  const area = parseArea(areaText);
  if (!area) return { error: 'area' };
  const r = calculate(productId, area, /diag|pattern|herring/i.test(layout || '') ? 15 : 10);
  return r.error ? r : { ...r, layout: /diag|pattern|herring/i.test(layout || '') ? 'diagonal' : 'straight' };
}
