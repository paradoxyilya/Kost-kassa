-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('SUPERADMIN');

-- CreateEnum
CREATE TYPE "OrganizationStatus" AS ENUM ('ACTIVE', 'PENDING', 'BLOCKED');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusChangedAt" TIMESTAMP(3),
ADD COLUMN     "statusReason" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "blockReason" TEXT,
ADD COLUMN     "blockedAt" TIMESTAMP(3),
ADD COLUMN     "platformRole" "PlatformRole";

-- CreateTable
CREATE TABLE "AdminAuditLog" (
    "id" UUID NOT NULL,
    "adminId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "orgRef" UUID,
    "changes" JSONB,
    "reason" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedById" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "OkedCode" (
    "code" VARCHAR(6) NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "OkedCode_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "AdminAuditLog_createdAt_idx" ON "AdminAuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AdminAuditLog_targetType_targetId_idx" ON "AdminAuditLog"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "AdminAuditLog_orgRef_createdAt_idx" ON "AdminAuditLog"("orgRef", "createdAt");

-- CreateIndex
CREATE INDEX "OkedCode_name_idx" ON "OkedCode"("name");

-- AddForeignKey
ALTER TABLE "AdminAuditLog" ADD CONSTRAINT "AdminAuditLog_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Стартовый набор ОКЭД (розница, общепит, услуги). Полный классификатор пополняется в админ-панели.
INSERT INTO "OkedCode" ("code", "name") VALUES
  ('47111', 'Розничная торговля в неспециализированных магазинах преимущественно продуктами питания, напитками и табачными изделиями (торговая площадь менее 2000 м²)'),
  ('47191', 'Прочая розничная торговля в неспециализированных магазинах (торговая площадь менее 2000 м²)'),
  ('47210', 'Розничная торговля фруктами и овощами в специализированных магазинах'),
  ('47221', 'Розничная торговля мясом и мясными продуктами в специализированных магазинах'),
  ('47240', 'Розничная торговля хлебобулочными, мучными и сахаристыми кондитерскими изделиями в специализированных магазинах'),
  ('47250', 'Розничная торговля напитками в специализированных магазинах'),
  ('47410', 'Розничная торговля компьютерами, периферийным оборудованием и программным обеспечением в специализированных магазинах'),
  ('47420', 'Розничная торговля телекоммуникационным оборудованием в специализированных магазинах'),
  ('47710', 'Розничная торговля одеждой в специализированных магазинах'),
  ('47721', 'Розничная торговля обувью в специализированных магазинах'),
  ('47730', 'Розничная торговля фармацевтическими товарами в специализированных магазинах'),
  ('47750', 'Розничная торговля косметическими товарами и туалетными принадлежностями в специализированных магазинах'),
  ('47910', 'Розничная торговля по почте или через сеть Интернет'),
  ('46900', 'Неспециализированная оптовая торговля'),
  ('56101', 'Деятельность ресторанов и услуги по доставке продуктов питания'),
  ('56300', 'Обслуживание напитками'),
  ('95120', 'Ремонт коммуникационного оборудования'),
  ('95210', 'Ремонт бытовой электроники'),
  ('96020', 'Предоставление услуг парикмахерскими и салонами красоты')
ON CONFLICT ("code") DO NOTHING;
