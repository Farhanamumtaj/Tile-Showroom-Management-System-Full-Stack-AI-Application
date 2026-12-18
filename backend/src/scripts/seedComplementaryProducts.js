import prisma from "../lib/prisma.js";

// Prices are illustrative starter catalog values. Update them from the showroom's
// approved supplier price list before accepting real orders.
const products = [
  {
    id: "accessory-tile-adhesive-20kg",
    name: "Tile Adhesive (20 kg)",
    category: "Tile accessories",
    description: "Cement-based tile adhesive for suitable tile installations. Confirm substrate and tile compatibility before use.",
    unitPrice: 650,
    unitLabel: "bag",
    productType: "ACCESSORY",
    recommendationTags: ["adhesive", "installation", "floor", "wall"],
    compatibleCategories: ["Heritage", "Vitrified", "Porcelain", "Ceramic", "Mosaic", "Cool tiles"],
    stock: 0,
  },
  {
    id: "accessory-tile-grout-1kg",
    name: "Tile Grout (1 kg)",
    category: "Tile accessories",
    description: "Grout for tile joints. Actual quantity depends on tile dimensions, joint width and installation conditions.",
    unitPrice: 180,
    unitLabel: "pack",
    productType: "ACCESSORY",
    recommendationTags: ["grout", "installation", "joint"],
    compatibleCategories: ["Heritage", "Vitrified", "Porcelain", "Ceramic", "Mosaic", "Cool tiles"],
    stock: 0,
  },
  {
    id: "accessory-tile-spacers-pack",
    name: "Tile Spacers Pack",
    category: "Tile accessories",
    description: "Tile spacers to help maintain consistent grout joints during installation.",
    unitPrice: 90,
    unitLabel: "pack",
    productType: "ACCESSORY",
    recommendationTags: ["spacers", "installation"],
    compatibleCategories: ["Heritage", "Vitrified", "Porcelain", "Ceramic", "Mosaic", "Cool tiles"],
    stock: 0,
  },
  {
    id: "accessory-decorative-border",
    name: "Decorative Border Tile",
    category: "Decorative",
    description: "Decorative border tile option for selected wall and floor designs. Check pattern and size compatibility before ordering.",
    unitPrice: 120,
    unitLabel: "piece",
    productType: "ACCESSORY",
    recommendationTags: ["decor", "border", "matching"],
    compatibleCategories: ["Heritage", "Vitrified", "Porcelain", "Ceramic", "Mosaic"],
    stock: 0,
  },
  {
    id: "custom-photo-tile",
    name: "Custom Photo Tile",
    category: "Custom tiles",
    description: "Personalized tile printed with a customer-provided photograph. Upload your image in the cart to attach it to this item.",
    unitPrice: 850,
    unitLabel: "piece",
    productType: "CUSTOM_TILE",
    recommendationTags: ["custom", "photo", "personalized", "decor"],
    compatibleCategories: ["Heritage", "Vitrified", "Porcelain", "Ceramic", "Mosaic", "Cool tiles"],
    stock: 0,
  },
];

for (const item of products) {
  await prisma.product.upsert({
    where: { id: item.id },
    update: item,
    create: {
      ...item,
      w: 1,
      h: 1,
      pcsPerBox: 1,
      pricePerSqft: 0,
      finish: "Accessory",
      uses: ["installation", "decor"],
      styles: ["practical"],
      cool: 1,
      color: "#d8dbd5",
      pattern: "plain",
      material: "Accessory",
    },
  });
}

const branches = await prisma.branch.findMany({ select: { id: true } });
for (const branch of branches) {
  for (const item of products) {
    await prisma.branchInventory.upsert({
      where: { branchId_productId: { branchId: branch.id, productId: item.id } },
      update: {},
      create: { branchId: branch.id, productId: item.id, onHand: 0, reserved: 0 },
    });
  }
}

console.log(`Seeded ${products.length} complementary products with zero opening branch stock.`);
await prisma.$disconnect();
