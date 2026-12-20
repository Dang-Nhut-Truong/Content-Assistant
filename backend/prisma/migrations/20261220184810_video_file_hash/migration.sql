-- AlterTable
ALTER TABLE "GeneratedVideo" ADD COLUMN     "fileHash" TEXT;

-- CreateIndex
CREATE INDEX "GeneratedVideo_fileHash_idx" ON "GeneratedVideo"("fileHash");
