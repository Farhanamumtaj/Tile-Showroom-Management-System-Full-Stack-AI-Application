-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "procurementStatus" TEXT NOT NULL DEFAULT 'NOT_ORDERED',
ADD COLUMN     "selectedVendor" JSONB;
