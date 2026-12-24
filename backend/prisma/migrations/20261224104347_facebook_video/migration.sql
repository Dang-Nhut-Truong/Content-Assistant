-- AlterTable
ALTER TABLE "FacebookSchedule" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'photo',
ADD COLUMN     "videoUrl" TEXT;
