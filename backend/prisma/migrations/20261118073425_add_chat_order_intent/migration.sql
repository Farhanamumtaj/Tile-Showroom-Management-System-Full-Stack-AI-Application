-- CreateTable
CREATE TABLE "ChatOrderIntent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AWAITING_CONFIRMATION',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatOrderIntent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChatOrderIntent_customerId_status_idx" ON "ChatOrderIntent"("customerId", "status");

-- AddForeignKey
ALTER TABLE "ChatOrderIntent" ADD CONSTRAINT "ChatOrderIntent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatOrderIntent" ADD CONSTRAINT "ChatOrderIntent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
