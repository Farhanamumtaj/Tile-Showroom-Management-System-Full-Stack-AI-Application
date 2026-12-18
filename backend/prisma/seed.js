import "dotenv/config";
import prisma from "../src/lib/prisma.js";
import products from "../src/data/products.js";

async function main() {
  for (const p of products) {
    const data = {
      name: p.name,
      category: p.category,
      w: p.w,
      h: p.h,
      pcsPerBox: p.pcsPerBox,
      pricePerSqft: p.pricePerSqft,
      finish: p.finish,
      uses: p.use,
      styles: p.styles,
      cool: p.cool,
      color: p.color,
      pattern: p.pattern,
      stock: p.stock,
      description: p.desc,
    };

    await prisma.product.upsert({
      where: { id: p.id },
      update: data,
      create: {
        id: p.id,
        ...data,
      },
    });
  }

  console.log(`${products.length} tile products added successfully!`);
}

main()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
