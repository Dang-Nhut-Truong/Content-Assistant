-- CreateTable
CREATE TABLE "FacebookSchedule" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "message" TEXT NOT NULL,
    "imageUrl" TEXT,
    "link" TEXT,
    "status" TEXT NOT NULL,
    "fbPostId" TEXT,
    "error" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FacebookSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FacebookSchedule_postId_idx" ON "FacebookSchedule"("postId");

-- CreateIndex
CREATE INDEX "FacebookSchedule_scheduledAt_idx" ON "FacebookSchedule"("scheduledAt");

-- AddForeignKey
ALTER TABLE "FacebookSchedule" ADD CONSTRAINT "FacebookSchedule_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
