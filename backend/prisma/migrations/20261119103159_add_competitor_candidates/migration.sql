-- CreateEnum
CREATE TYPE "CandidateStatus" AS ENUM ('NEEDS_REVIEW', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "CompetitorCandidate" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "retailer" TEXT,
    "title" TEXT,
    "productUrl" TEXT,
    "imageUrl" TEXT,
    "displayedPrice" TEXT,
    "extractedPrice" DOUBLE PRECISION,
    "providerProductId" TEXT,
    "category" TEXT,
    "w" INTEGER,
    "h" INTEGER,
    "material" TEXT,
    "finish" TEXT,
    "color" TEXT,
    "pattern" TEXT,
    "priceUnit" TEXT,
    "tilesPerBox" INTEGER,
    "boxAreaSqft" DOUBLE PRECISION,
    "normalizedPricePerSqft" DOUBLE PRECISION,
    "matchType" "MatchType",
    "status" "CandidateStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "reviewNotes" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompetitorCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompetitorCandidate_productId_status_idx" ON "CompetitorCandidate"("productId", "status");

-- CreateIndex
CREATE INDEX "CompetitorCandidate_status_createdAt_idx" ON "CompetitorCandidate"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CompetitorCandidate_retailer_idx" ON "CompetitorCandidate"("retailer");

-- CreateIndex
CREATE UNIQUE INDEX "CompetitorCandidate_productId_providerProductId_key" ON "CompetitorCandidate"("productId", "providerProductId");

-- AddForeignKey
ALTER TABLE "CompetitorCandidate" ADD CONSTRAINT "CompetitorCandidate_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
