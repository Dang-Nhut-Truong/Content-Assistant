-- DropForeignKey
ALTER TABLE "ImageRemake" DROP CONSTRAINT "ImageRemake_imageId_fkey";

-- DropForeignKey
ALTER TABLE "ImageRemake" DROP CONSTRAINT "ImageRemake_postId_fkey";

-- AlterTable
ALTER TABLE "CollectJob" DROP COLUMN "remakeImages";

-- AlterTable
ALTER TABLE "VideoRun" DROP COLUMN "images";

-- DropTable
DROP TABLE "ImageRemake";

