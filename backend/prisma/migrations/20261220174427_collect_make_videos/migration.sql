-- AlterTable
ALTER TABLE "CollectJob" ADD COLUMN     "makeVideos" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "VideoRun" ADD COLUMN     "collectJobId" TEXT;
