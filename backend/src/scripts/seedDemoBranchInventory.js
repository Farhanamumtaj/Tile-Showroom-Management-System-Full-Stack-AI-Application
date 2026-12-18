import prisma from "../lib/prisma.js";

// DEMO ONLY: sets every active demo branch's catalog inventory to the same
// opening quantity so branch-specific sales and low-stock alerts can be tested.
// This intentionally resets existing demo on-hand quantities for all catalog
// products (tiles and accessories) to 100 at each of the three demo branches.
const OPENING_STOCK_PER_BRANCH = 100;
const DEMO_BRANCH_CODES = ["MAIN", "KKN", "OTH"];

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const branches = await tx.branch.findMany({
      where: { code: { in: DEMO_BRANCH_CODES }, isActive: true },
      orderBy: { code: "asc" },
    });

    const missing = DEMO_BRANCH_CODES.filter(
      (code) => !branches.some((branch) => branch.code === code),
    );
    if (missing.length) {
      throw new Error(`Configure demo branches before seeding stock. Missing: ${missing.join(", ")}`);
    }

    const activeReservations = await tx.stockReservation.count({
      where: { branchId: { in: branches.map((branch) => branch.id) }, status: "ACTIVE" },
    });
    if (activeReservations > 0) {
      throw new Error("Cannot reset demo stock while active reservations exist. Complete or release those reservations first.");
    }

    const products = await tx.product.findMany({
      select: { id: true, name: true, productType: true },
    });

    let updated = 0;
    for (const branch of branches) {
      for (const product of products) {
        const existing = await tx.branchInventory.findUnique({
          where: { branchId_productId: { branchId: branch.id, productId: product.id } },
        });

        const previousOnHand = existing?.onHand ?? 0;
        await tx.branchInventory.upsert({
          where: { branchId_productId: { branchId: branch.id, productId: product.id } },
          create: { branchId: branch.id, productId: product.id, onHand: OPENING_STOCK_PER_BRANCH, reserved: 0 },
          update: { onHand: OPENING_STOCK_PER_BRANCH, reserved: 0 },
        });

        const delta = OPENING_STOCK_PER_BRANCH - previousOnHand;
        if (delta !== 0) {
          await tx.stockMovement.create({
            data: {
              branchId: branch.id,
              productId: product.id,
              movementType: "DEMO_STOCK_RESET",
              quantity: delta,
              referenceType: "DEMO_SEED",
              notes: `Demo inventory set to ${OPENING_STOCK_PER_BRANCH} units for branch stock-alert testing.`,
            },
          });
        }
        updated += 1;
      }
    }

    return {
      branches: branches.map((branch) => branch.code),
      catalogProducts: products.length,
      inventoryRowsSet: updated,
      openingStockPerProductPerBranch: OPENING_STOCK_PER_BRANCH,
    };
  });

  console.log("Demo branch stock seeded successfully:");
  console.log(result);
}

main()
  .catch((error) => {
    console.error("Demo branch stock seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
