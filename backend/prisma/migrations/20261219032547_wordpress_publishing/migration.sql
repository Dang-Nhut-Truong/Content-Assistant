-- CreateTable
CREATE TABLE "WordPressSite" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordEnc" TEXT NOT NULL,
    "authMode" TEXT,
    "wpUserName" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WordPressSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WordPressPublication" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "postId" TEXT,
    "sourceUrl" TEXT,
    "wpPostId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WordPressPublication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WordPressSite_url_key" ON "WordPressSite"("url");

-- CreateIndex
CREATE INDEX "WordPressPublication_postId_idx" ON "WordPressPublication"("postId");

-- CreateIndex
CREATE INDEX "WordPressPublication_createdAt_idx" ON "WordPressPublication"("createdAt");

-- AddForeignKey
ALTER TABLE "WordPressPublication" ADD CONSTRAINT "WordPressPublication_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "WordPressSite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WordPressPublication" ADD CONSTRAINT "WordPressPublication_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
