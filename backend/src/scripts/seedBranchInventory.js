
import prisma from "../lib/prisma.js";

async function seedBranchInventory() {
  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Create the Main Branch if it does not exist.
      const mainBranch = await tx.branch.upsert({
        where: {
          code: "MAIN",
        },
        update: {},
        create: {
          name: "Main Branch",
          code: "MAIN",
          address: "Goodshed Street",
          city: "Madurai",
          state: "Tamil Nadu",
          country: "India",
          isActive: true,
        },
      });

      // 2. Fetch existing products.
      const products = await tx.product.findMany({
        select: {
          id: true,
          name: true,
          stock: true,
        },
      });

      // 3. Find inventory records already created for this branch.
      const existingInventory = await tx.branchInventory.findMany({
        where: {
          branchId: mainBranch.id,
        },
        select: {
          productId: true,
        },
      });

      const existingProductIds = new Set(
        existingInventory.map((item) => item.productId)
      );

      // 4. Prepare inventory only for products not yet migrated.
      const newInventory = products
        .filter((product) => !existingProductIds.has(product.id))
        .map((product) => ({
          branchId: mainBranch.id,
          productId: product.id,
          onHand: product.stock,
          reserved: 0,
        }));

      if (newInventory.length > 0) {
        await tx.branchInventory.createMany({
          data: newInventory,
          skipDuplicates: true,
        });
      }

      // 5. Record opening stock movements.
      const openingMovements = newInventory
        .filter((item) => item.onHand > 0)
        .map((item) => ({
          branchId: item.branchId,
          productId: item.productId,
          movementType: "OPENING_BALANCE",
          quantity: item.onHand,
          referenceType: "INITIAL_MIGRATION",
          notes: "Opening stock migrated from Product.stock",
        }));

      if (openingMovements.length > 0) {
        await tx.stockMovement.createMany({
          data: openingMovements,
        });
      }

      return {
        branchName: mainBranch.name,
        totalProducts: products.length,
        inventoryCreated: newInventory.length,
        openingMovementsCreated: openingMovements.length,
      };
    });

    console.log("\nBranch inventory initialization completed!");
    console.log(result);
  } catch (error) {
    console.error("Branch inventory initialization failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

seedBranchInventory();
