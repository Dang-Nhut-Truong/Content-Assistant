-- AlterTable
ALTER TABLE "GeneratedVideo" ADD COLUMN     "auto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "runId" TEXT;

-- CreateTable
CREATE TABLE "VideoRun" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "message" TEXT,
    "made" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VideoRun_status_idx" ON "VideoRun"("status");

-- CreateIndex
CREATE INDEX "GeneratedVideo_auto_status_idx" ON "GeneratedVideo"("auto", "status");
