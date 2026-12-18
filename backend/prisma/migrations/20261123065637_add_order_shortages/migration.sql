-- CreateTable
CREATE TABLE "OrderShortage" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "requestedQuantity" INTEGER NOT NULL,
    "availableQuantity" INTEGER NOT NULL,
    "shortageQuantity" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderShortage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderShortage_branchId_status_idx" ON "OrderShortage"("branchId", "status");

-- CreateIndex
CREATE INDEX "OrderShortage_productId_status_idx" ON "OrderShortage"("productId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OrderShortage_orderId_productId_key" ON "OrderShortage"("orderId", "productId");

-- AddForeignKey
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderShortage" ADD CONSTRAINT "OrderShortage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
