-- AlterTable
ALTER TABLE "ContentImage" ADD COLUMN     "dhash" TEXT;

-- AlterTable
ALTER TABLE "ContentPost" ADD COLUMN     "captionHash" TEXT;

-- CreateIndex
CREATE INDEX "ContentImage_dhash_idx" ON "ContentImage"("dhash");

-- CreateIndex
CREATE INDEX "ContentPost_captionHash_idx" ON "ContentPost"("captionHash");
