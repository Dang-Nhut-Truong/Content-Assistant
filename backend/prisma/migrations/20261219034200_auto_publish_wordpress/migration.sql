-- AlterTable
ALTER TABLE "CollectJob" ADD COLUMN     "wpSiteId" TEXT;

-- AlterTable
ALTER TABLE "ContentPost" ADD COLUMN     "wpError" TEXT,
ADD COLUMN     "wpLink" TEXT,
ADD COLUMN     "wpStatus" TEXT;
