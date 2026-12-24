-- Rows of failed Make sends are not schedules
DELETE FROM "FacebookSchedule" WHERE "status" <> 'SENT';
-- DropIndex
DROP INDEX "FacebookSchedule_commentStatus_idx";

-- DropIndex
DROP INDEX "FacebookSchedule_scheduledAt_idx";

-- AlterTable
ALTER TABLE "FacebookSchedule" DROP COLUMN "commentAt",
DROP COLUMN "commentError",
DROP COLUMN "commentId",
DROP COLUMN "commentStatus",
DROP COLUMN "error",
DROP COLUMN "fbPostId",
DROP COLUMN "imageUrl",
DROP COLUMN "videoUrl",
ADD COLUMN     "pageId" TEXT,
ALTER COLUMN "status" SET DEFAULT 'SENT';

-- CreateTable
CREATE TABLE "FacebookPage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "account" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FacebookPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FacebookPage_assetId_key" ON "FacebookPage"("assetId");

-- CreateIndex
CREATE INDEX "FacebookSchedule_pageId_scheduledAt_idx" ON "FacebookSchedule"("pageId", "scheduledAt");

-- AddForeignKey
ALTER TABLE "FacebookSchedule" ADD CONSTRAINT "FacebookSchedule_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "FacebookPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

