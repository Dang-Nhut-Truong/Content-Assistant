-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'EDITOR');

-- CreateEnum
CREATE TYPE "WorkflowStatus" AS ENUM ('NEW', 'COLLECTED', 'CAPTION_TRANSLATION_PENDING', 'CAPTION_TRANSLATED', 'VIDEO_PENDING', 'VIDEO_READY', 'ARTICLE_PENDING', 'ARTICLE_TRANSLATED', 'ARTICLE_APPROVED', 'PACKAGE_READY', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "TranslationKind" AS ENUM ('CAPTION', 'ARTICLE');

-- CreateEnum
CREATE TYPE "TranslationStatus" AS ENUM ('DRAFT', 'APPROVED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "CaptionStatus" AS ENUM ('NONE', 'PENDING', 'TRANSLATED', 'APPROVED', 'FAILED');

-- CreateEnum
CREATE TYPE "VideoStatus" AS ENUM ('PENDING', 'GENERATING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "ArticleStatus" AS ENUM ('DRAFT', 'TRANSLATING', 'TRANSLATED', 'APPROVED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "UsagePermission" AS ENUM ('UNKNOWN', 'PERMITTED', 'SUMMARY_ONLY', 'OWN_CONTENT', 'NOT_PERMITTED');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('DRAFT', 'READY', 'COMPLETED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Source" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentPost" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT,
    "postUrl" TEXT,
    "originalCaption" TEXT NOT NULL,
    "originalLanguage" TEXT NOT NULL DEFAULT 'en',
    "articleUrl" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "collectionMethod" TEXT NOT NULL DEFAULT 'manual',
    "status" "WorkflowStatus" NOT NULL DEFAULT 'NEW',
    "lastError" TEXT,
    "captionStatus" "CaptionStatus" NOT NULL DEFAULT 'NONE',
    "finalCaption" TEXT,
    "captionApprovedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentImage" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Translation" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "articleId" TEXT,
    "kind" "TranslationKind" NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "TranslationStatus" NOT NULL DEFAULT 'DRAFT',
    "sourceLanguage" TEXT NOT NULL,
    "targetLanguage" TEXT NOT NULL DEFAULT 'fi-FI',
    "mode" TEXT NOT NULL DEFAULT 'translate',
    "instructions" TEXT,
    "originalTitle" TEXT,
    "originalText" TEXT NOT NULL,
    "translatedTitle" TEXT,
    "translatedText" TEXT,
    "editedText" TEXT,
    "editedTitle" TEXT,
    "seoTitle" TEXT,
    "metaDescription" TEXT,
    "slug" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "error" TEXT,
    "durationMs" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Translation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'general',
    "prompt" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeneratedVideo" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "imageId" TEXT,
    "templateId" TEXT,
    "prompt" TEXT NOT NULL,
    "status" "VideoStatus" NOT NULL DEFAULT 'PENDING',
    "tool" TEXT NOT NULL DEFAULT 'google-flow',
    "originalName" TEXT,
    "storagePath" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "durationSec" DOUBLE PRECISION,
    "width" INTEGER,
    "height" INTEGER,
    "notes" TEXT,
    "error" TEXT,
    "isSelected" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeneratedVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Article" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "originalUrl" TEXT,
    "originalTitle" TEXT,
    "originalContent" TEXT,
    "sourceName" TEXT,
    "usagePermission" "UsagePermission" NOT NULL DEFAULT 'UNKNOWN',
    "finnishTitle" TEXT,
    "finnishContent" TEXT,
    "seoTitle" TEXT,
    "metaDescription" TEXT,
    "slug" TEXT,
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attribution" TEXT,
    "featuredImageId" TEXT,
    "status" "ArticleStatus" NOT NULL DEFAULT 'DRAFT',
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Article_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentPackage" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "videoId" TEXT,
    "captionFi" TEXT,
    "articleTitleFi" TEXT,
    "articleContentFi" TEXT,
    "facebookPostUrl" TEXT,
    "articleUrl" TEXT,
    "translationStatus" TEXT NOT NULL,
    "videoStatus" TEXT NOT NULL,
    "articleStatus" TEXT NOT NULL,
    "status" "PackageStatus" NOT NULL DEFAULT 'DRAFT',
    "completedAt" TIMESTAMP(3),
    "lastExportedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowHistory" (
    "id" TEXT NOT NULL,
    "postId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "action" TEXT NOT NULL,
    "fromStatus" "WorkflowStatus",
    "toStatus" "WorkflowStatus",
    "message" TEXT,
    "metadata" JSONB,
    "success" BOOLEAN NOT NULL DEFAULT true,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Source_url_key" ON "Source"("url");

-- CreateIndex
CREATE INDEX "Source_isActive_idx" ON "Source"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPost_postUrl_key" ON "ContentPost"("postUrl");

-- CreateIndex
CREATE INDEX "ContentPost_status_idx" ON "ContentPost"("status");

-- CreateIndex
CREATE INDEX "ContentPost_sourceId_idx" ON "ContentPost"("sourceId");

-- CreateIndex
CREATE INDEX "ContentPost_collectedAt_idx" ON "ContentPost"("collectedAt");

-- CreateIndex
CREATE INDEX "ContentPost_createdAt_idx" ON "ContentPost"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentImage_storagePath_key" ON "ContentImage"("storagePath");

-- CreateIndex
CREATE INDEX "ContentImage_postId_idx" ON "ContentImage"("postId");

-- CreateIndex
CREATE INDEX "Translation_postId_kind_idx" ON "Translation"("postId", "kind");

-- CreateIndex
CREATE INDEX "Translation_status_idx" ON "Translation"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Translation_postId_kind_version_key" ON "Translation"("postId", "kind", "version");

-- CreateIndex
CREATE UNIQUE INDEX "PromptTemplate_name_key" ON "PromptTemplate"("name");

-- CreateIndex
CREATE UNIQUE INDEX "GeneratedVideo_storagePath_key" ON "GeneratedVideo"("storagePath");

-- CreateIndex
CREATE INDEX "GeneratedVideo_postId_idx" ON "GeneratedVideo"("postId");

-- CreateIndex
CREATE INDEX "GeneratedVideo_status_idx" ON "GeneratedVideo"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Article_postId_key" ON "Article"("postId");

-- CreateIndex
CREATE INDEX "Article_status_idx" ON "Article"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPackage_postId_key" ON "ContentPackage"("postId");

-- CreateIndex
CREATE INDEX "ContentPackage_status_idx" ON "ContentPackage"("status");

-- CreateIndex
CREATE INDEX "WorkflowHistory_postId_idx" ON "WorkflowHistory"("postId");

-- CreateIndex
CREATE INDEX "WorkflowHistory_createdAt_idx" ON "WorkflowHistory"("createdAt");

-- CreateIndex
CREATE INDEX "WorkflowHistory_entityType_idx" ON "WorkflowHistory"("entityType");

-- AddForeignKey
ALTER TABLE "ContentPost" ADD CONSTRAINT "ContentPost_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPost" ADD CONSTRAINT "ContentPost_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentImage" ADD CONSTRAINT "ContentImage_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Translation" ADD CONSTRAINT "Translation_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Translation" ADD CONSTRAINT "Translation_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedVideo" ADD CONSTRAINT "GeneratedVideo_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedVideo" ADD CONSTRAINT "GeneratedVideo_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "ContentImage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedVideo" ADD CONSTRAINT "GeneratedVideo_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "PromptTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_featuredImageId_fkey" FOREIGN KEY ("featuredImageId") REFERENCES "ContentImage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPackage" ADD CONSTRAINT "ContentPackage_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPackage" ADD CONSTRAINT "ContentPackage_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "GeneratedVideo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowHistory" ADD CONSTRAINT "WorkflowHistory_postId_fkey" FOREIGN KEY ("postId") REFERENCES "ContentPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowHistory" ADD CONSTRAINT "WorkflowHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
