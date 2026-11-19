-- CreateEnum
CREATE TYPE "TaxRegime" AS ENUM ('GENERAL', 'SIMPLIFIED', 'SELF_EMPLOYED', 'FARM');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "okedCode" TEXT,
ADD COLUMN     "taxRegime" "TaxRegime",
ADD COLUMN     "vatNumber" VARCHAR(7),
ADD COLUMN     "vatSeries" VARCHAR(5);

-- AlterTable
ALTER TABLE "OtpCode" ADD COLUMN     "payload" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "ntin" VARCHAR(13);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3);
