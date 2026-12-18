import prisma from "../../lib/prisma.js";

export async function getBranchAvailability(productId) {
  const rows = await prisma.branchInventory.findMany({
    where: { productId, branch: { isActive: true } },
    include: { branch: { select: { id: true, name: true, code: true, city: true, pincode: true } }, product: { select: { id: true, name: true } } },
    orderBy: { branch: { name: "asc" } },
  });
  return rows.map((row) => ({
    productId: row.productId, productName: row.product.name,
    branchId: row.branchId, branchName: row.branch.name, branchCode: row.branch.code,
    city: row.branch.city, pincode: row.branch.pincode,
    onHand: row.onHand, reserved: row.reserved, available: Math.max(0, row.onHand - row.reserved),
  }));
}

export async function getActiveBranches() {
  return prisma.branch.findMany({ where: { isActive: true }, select: { id: true, name: true, code: true, city: true, pincode: true }, orderBy: { name: "asc" } });
}
