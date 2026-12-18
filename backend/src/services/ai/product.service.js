import prisma from "../../lib/prisma.js";

const searchable = (p) => [p.id, p.name, p.category, p.description, p.finish, p.color, p.pattern, ...(p.styles || []), ...(p.uses || [])].join(" ").toLowerCase();

export async function searchProductsForDesign(message, limit = 12) {
  const products = await prisma.product.findMany({ take: 100, orderBy: { name: "asc" } });
  const terms = String(message || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const ignored = new Set(["tile", "tiles", "for", "the", "and", "with", "need", "want", "show", "suggest", "recommend", "please", "room", "my", "a", "an", "in", "to", "of"]);
  const keywords = terms.filter((t) => t.length > 2 && !ignored.has(t));
  const ranked = products.map((p) => {
    const haystack = searchable(p);
    const score = keywords.reduce((n, term) => n + (haystack.includes(term) ? (p.name.toLowerCase().includes(term) ? 3 : 1) : 0), 0);
    return { p, score };
  }).sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
  const matches = ranked.filter((x) => x.score > 0).slice(0, limit);
  return (matches.length ? matches : ranked.slice(0, Math.min(6, limit))).map(({ p }) => ({
    id: p.id, name: p.name, category: p.category, size: `${p.w} x ${p.h} mm`, finish: p.finish,
    uses: p.uses, styles: p.styles, color: p.color, pattern: p.pattern, cool: p.cool,
    pricePerSqft: p.pricePerSqft, piecesPerBox: p.pcsPerBox, description: p.description,
  }));
}

export async function getProductById(productId) {
  if (!productId) return null;
  return prisma.product.findUnique({ where: { id: productId } });
}
