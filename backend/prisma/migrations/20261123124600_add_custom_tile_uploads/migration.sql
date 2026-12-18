ALTER TABLE "OrderItem" ADD COLUMN "customization" JSONB;

CREATE TABLE "CustomTileUpload" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "storageKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomTileUpload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomTileUpload_storageKey_key" ON "CustomTileUpload"("storageKey");
CREATE INDEX "CustomTileUpload_customerId_createdAt_idx" ON "CustomTileUpload"("customerId", "createdAt");
ALTER TABLE "CustomTileUpload" ADD CONSTRAINT "CustomTileUpload_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
