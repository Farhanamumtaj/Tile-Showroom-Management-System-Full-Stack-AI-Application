
import prisma from "../lib/prisma.js";

const demoBranches = [
  {
    code: "MAIN",
    name: "Main Branch",
    address: "Goodshed Street, Simmakkal",
    city: "Madurai",
    state: "Tamil Nadu",
    country: "India",
    pincode: "625001",
    servicePincodes: ["625001"],
    latitude: 9.9236,
    longitude: 78.1137,
    isActive: true,
  },
  {
    code: "KKN",
    name: "KK Nagar Branch",
    address: "KK Nagar",
    city: "Madurai",
    state: "Tamil Nadu",
    country: "India",
    pincode: "625020",
    servicePincodes: ["625020"],
    latitude: 9.9353,
    longitude: 78.1443,
    isActive: true,
  },
  {
    code: "OTH",
    name: "Othakadai Branch",
    address: "Othakadai",
    city: "Madurai",
    state: "Tamil Nadu",
    country: "India",
    pincode: "625107",
    servicePincodes: ["625107"],
    latitude: 9.9580,
    longitude: 78.1886,
    isActive: true,
  },
];

async function main() {
  await prisma.$transaction(async (tx) => {
    const products = await tx.product.findMany({
      select: { id: true },
    });

    for (const branchData of demoBranches) {
      const branch = await tx.branch.upsert({
        where: { code: branchData.code },

        create: branchData,

        update: {
          name: branchData.name,
          address: branchData.address,
          city: branchData.city,
          state: branchData.state,
          country: branchData.country,
          pincode: branchData.pincode,
          servicePincodes: branchData.servicePincodes,
          latitude: branchData.latitude,
          longitude: branchData.longitude,
          isActive: branchData.isActive,
        },
      });

      await tx.branchInventory.createMany({
        data: products.map((product) => ({
          branchId: branch.id,
          productId: product.id,
          onHand: 0,
          reserved: 0,
        })),
        skipDuplicates: true,
      });

      console.log(
        `Configured ${branch.name} (${branch.code})`
      );
    }
  });

  console.log("All demo branches configured successfully.");
}

main()
  .catch((error) => {
    console.error("Branch configuration failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
