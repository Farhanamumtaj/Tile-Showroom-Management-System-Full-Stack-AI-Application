/*
  Warnings:

  - You are about to drop the column `coveragePerBox` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `imageUrl` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `pricePerBox` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `size` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `stockBoxes` on the `Product` table. All the data in the column will be lost.
  - You are about to drop the column `style` on the `Product` table. All the data in the column will be lost.
  - Added the required column `color` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `cool` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `h` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pattern` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pcsPerBox` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `pricePerSqft` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Added the required column `w` to the `Product` table without a default value. This is not possible if the table is not empty.
  - Made the column `description` on table `Product` required. This step will fail if there are existing NULL values in that column.
  - Made the column `category` on table `Product` required. This step will fail if there are existing NULL values in that column.
  - Made the column `finish` on table `Product` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "Product" DROP COLUMN "coveragePerBox",
DROP COLUMN "imageUrl",
DROP COLUMN "pricePerBox",
DROP COLUMN "size",
DROP COLUMN "stockBoxes",
DROP COLUMN "style",
ADD COLUMN     "color" TEXT NOT NULL,
ADD COLUMN     "cool" INTEGER NOT NULL,
ADD COLUMN     "h" INTEGER NOT NULL,
ADD COLUMN     "pattern" TEXT NOT NULL,
ADD COLUMN     "pcsPerBox" INTEGER NOT NULL,
ADD COLUMN     "pricePerSqft" DOUBLE PRECISION NOT NULL,
ADD COLUMN     "stock" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "styles" TEXT[],
ADD COLUMN     "uses" TEXT[],
ADD COLUMN     "w" INTEGER NOT NULL,
ALTER COLUMN "description" SET NOT NULL,
ALTER COLUMN "category" SET NOT NULL,
ALTER COLUMN "finish" SET NOT NULL;
