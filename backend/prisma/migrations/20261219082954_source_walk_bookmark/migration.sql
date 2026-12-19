-- AlterTable
ALTER TABLE "Source" ADD COLUMN     "walkAt" TIMESTAMP(3),
ADD COLUMN     "walkDone" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "walkHead" TEXT,
ADD COLUMN     "walkTail" TEXT,
ADD COLUMN     "walkTailUrl" TEXT;
