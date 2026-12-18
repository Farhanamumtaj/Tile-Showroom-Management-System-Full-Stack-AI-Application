
// MOCK vendor price book.
// These are simulated supplier quotes, not live market prices.

export const VENDORS = [
  { id: 'v1', name: 'Kajaria Distributor, Madurai', rating: 4.6, deliveryDays: 1, credit: '15 days', pf: 0.80, stock: 60 },
  { id: 'v2', name: 'Johnson Tiles Dealer, Chennai', rating: 4.4, deliveryDays: 4, credit: '30 days', pf: 0.74, stock: 150 },
  { id: 'v3', name: 'Somany Wholesale, Coimbatore', rating: 4.5, deliveryDays: 3, credit: '21 days', pf: 0.77, stock: 100 },
  { id: 'v4', name: 'Morbi Direct, Gujarat', rating: 4.1, deliveryDays: 7, credit: 'Advance', pf: 0.66, stock: 400 },
  { id: 'v5', name: 'Sri Murugan Tile Mart, Trichy', rating: 4.2, deliveryDays: 2, credit: '10 days', pf: 0.79, stock: 45 },
  { id: 'v6', name: 'Athangudi Artisans Co-op, Karaikudi', rating: 4.8, deliveryDays: 2, credit: '30% advance', pf: 0.85, stock: 80 },
];

const hash = (s) =>
  [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

// Receives actual PostgreSQL product records.
export function getVendorQuotes(items) {
  return VENDORS.map((v) => {
    const lines = items.map((it) => {
      const p = it.product;

      const x = hash(v.id + p.id);

      const heritageOnly =
        v.id === 'v6' && p.category !== 'Heritage';

      const stockBoxes = heritageOnly
        ? 0
        : Math.round(v.stock * (0.2 + (x % 80) / 100));

      // Accessories use their configured unitPrice. Tile products use the
      // area-based per-box calculation. Never calculate adhesive/grout cost
      // from tile dimensions or pricePerSqft.
      const baseUnitCost = p.productType && p.productType !== "TILE"
        ? Number(p.unitPrice ?? 0)
        : Number(p.pricePerSqft) * Math.round(
            ((p.w * p.h * p.pcsPerBox) / (304.8 * 304.8)) * 100
          ) / 100;
      const pricePerBox = Math.round(
        baseUnitCost * v.pf * (0.95 + (x % 11) / 100)
      );

      return {
        productId: p.id,
        name: p.name,
        boxes: it.boxes,
        costPerBox: pricePerBox,
        stockBoxes,
        available: stockBoxes >= it.boxes,
        lineTotal: pricePerBox * it.boxes,
      };
    });

    const shortItems = lines
      .filter((l) => !l.available)
      .map((l) => l.name);

    return {
      vendor: v,
      lines,
      total: lines.reduce((s, l) => s + l.lineTotal, 0),
      shortItems,
      fullyAvailable: shortItems.length === 0,
    };
  });
}
