-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('WAITING', 'OPEN', 'CLOSED');

-- AlterEnum
ALTER TYPE "AssistantRole" ADD VALUE 'OPERATOR';

-- AlterTable
ALTER TABLE "AssistantConversation" ADD COLUMN     "operatorId" UUID,
ADD COLUMN     "operatorSeenAt" TIMESTAMP(3),
ADD COLUMN     "supportClosedAt" TIMESTAMP(3),
ADD COLUMN     "supportRequestedAt" TIMESTAMP(3),
ADD COLUMN     "supportStatus" "SupportStatus",
ADD COLUMN     "userSeenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AssistantMessage" ADD COLUMN     "authorId" UUID,
ADD COLUMN     "support" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "AssistantConversation_supportStatus_updatedAt_idx" ON "AssistantConversation"("supportStatus", "updatedAt");
