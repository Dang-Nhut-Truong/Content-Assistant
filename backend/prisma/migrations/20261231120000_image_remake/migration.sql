-- AlterTable
ALTER TABLE "ContentImage" ADD COLUMN     "remadeAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VideoRun" ADD COLUMN     "images" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ImageRemake" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "status" "VideoStatus" NOT NULL DEFAULT 'PENDING',
    "runId" TEXT,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImageRemake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImageRemake_status_idx" ON "ImageRemake"("status");

-- CreateIndex
CREATE INDEX "ImageRemake_postId_idx" ON "ImageRemake"("postId");

-- AddForeignKey
ALTER TABLE "ImageRemake" ADD CONSTRAINT "ImageRemake_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImageRemake" ADD CONSTRAINT "ImageRemake_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "ContentImage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

