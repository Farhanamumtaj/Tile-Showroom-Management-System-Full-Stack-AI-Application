-- CreateEnum
CREATE TYPE "MatchType" AS ENUM ('EXACT', 'SIMILAR');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "material" TEXT;

-- CreateTable
CREATE TABLE "CompetitorOffer" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "retailer" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "productUrl" TEXT NOT NULL,
    "imageUrl" TEXT,
    "category" TEXT,
    "w" INTEGER,
    "h" INTEGER,
    "material" TEXT,
    "finish" TEXT,
    "color" TEXT,
    "pattern" TEXT,
    "pricePerSqft" DOUBLE PRECISION NOT NULL,
    "matchType" "MatchType" NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompetitorOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompetitorOffer_productId_matchType_idx" ON "CompetitorOffer"("productId", "matchType");

-- CreateIndex
CREATE INDEX "CompetitorOffer_retailer_idx" ON "CompetitorOffer"("retailer");

-- AddForeignKey
ALTER TABLE "CompetitorOffer" ADD CONSTRAINT "CompetitorOffer_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
