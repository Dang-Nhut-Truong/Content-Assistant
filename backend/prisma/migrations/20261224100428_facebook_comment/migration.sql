-- AlterTable
ALTER TABLE "FacebookSchedule" ADD COLUMN     "commentAt" TIMESTAMP(3),
ADD COLUMN     "commentError" TEXT,
ADD COLUMN     "commentId" TEXT,
ADD COLUMN     "commentStatus" TEXT;

-- CreateIndex
CREATE INDEX "FacebookSchedule_commentStatus_idx" ON "FacebookSchedule"("commentStatus");
