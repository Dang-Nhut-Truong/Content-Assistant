-- AlterTable
ALTER TABLE "CollectJob" ADD COLUMN     "geminiQueue" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ContentImage" ADD COLUMN     "geminiQueued" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "ContentImage_geminiQueued_idx" ON "ContentImage"("geminiQueued");

