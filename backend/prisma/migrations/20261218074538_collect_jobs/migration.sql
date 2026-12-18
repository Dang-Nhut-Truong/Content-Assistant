-- CreateEnum
CREATE TYPE "CollectJobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "CollectJob" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "pageUrl" TEXT NOT NULL,
    "requested" INTEGER NOT NULL,
    "collected" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "autoTranslate" BOOLEAN NOT NULL DEFAULT true,
    "language" TEXT NOT NULL DEFAULT 'auto',
    "status" "CollectJobStatus" NOT NULL DEFAULT 'PENDING',
    "message" TEXT,
    "tokenHash" TEXT NOT NULL,
    "postIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollectJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CollectJob_createdAt_idx" ON "CollectJob"("createdAt");

-- CreateIndex
CREATE INDEX "CollectJob_status_idx" ON "CollectJob"("status");

-- AddForeignKey
ALTER TABLE "CollectJob" ADD CONSTRAINT "CollectJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE SET NULL ON UPDATE CASCADE;
