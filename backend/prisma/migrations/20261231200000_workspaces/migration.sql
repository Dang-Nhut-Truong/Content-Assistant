-- CreateTable
CREATE TABLE "Workspace" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);

-- The existing data belongs to the first workspace; admin2 gets its own
INSERT INTO "Workspace" ("id", "name") VALUES ('ws_main', 'Main workspace'), ('ws_admin2', 'Workspace 2');

-- DropIndex
DROP INDEX "ContentPost_postUrl_key";

-- DropIndex
DROP INDEX "FacebookPage_assetId_key";

-- DropIndex
DROP INDEX "PromptTemplate_name_key";

-- DropIndex
DROP INDEX "Source_url_key";

-- DropIndex
DROP INDEX "WordPressSite_url_key";

-- AlterTable
ALTER TABLE "AppSetting" DROP CONSTRAINT "AppSetting_pkey",
ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main',
ADD CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("workspaceId", "key");

-- AlterTable
ALTER TABLE "Article" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "CollectJob" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "ContentImage" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "ContentPackage" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "ContentPost" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "FacebookPage" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "FacebookSchedule" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "GeneratedVideo" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "PromptTemplate" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "Source" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "Translation" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "User" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "VideoRun" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "WordPressPublication" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "WordPressSite" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';

-- AlterTable
ALTER TABLE "WorkflowHistory" ADD COLUMN "workspaceId" TEXT NOT NULL DEFAULT 'ws_main';


-- CreateIndex
CREATE INDEX "AppSetting_workspaceId_idx" ON "AppSetting"("workspaceId");

-- CreateIndex
CREATE INDEX "Article_workspaceId_idx" ON "Article"("workspaceId");

-- CreateIndex
CREATE INDEX "CollectJob_workspaceId_idx" ON "CollectJob"("workspaceId");

-- CreateIndex
CREATE INDEX "ContentImage_workspaceId_idx" ON "ContentImage"("workspaceId");

-- CreateIndex
CREATE INDEX "ContentPackage_workspaceId_idx" ON "ContentPackage"("workspaceId");

-- CreateIndex
CREATE INDEX "ContentPost_workspaceId_idx" ON "ContentPost"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPost_workspaceId_postUrl_key" ON "ContentPost"("workspaceId", "postUrl");

-- CreateIndex
CREATE INDEX "FacebookPage_workspaceId_idx" ON "FacebookPage"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "FacebookPage_workspaceId_assetId_key" ON "FacebookPage"("workspaceId", "assetId");

-- CreateIndex
CREATE INDEX "FacebookSchedule_workspaceId_idx" ON "FacebookSchedule"("workspaceId");

-- CreateIndex
CREATE INDEX "GeneratedVideo_workspaceId_idx" ON "GeneratedVideo"("workspaceId");

-- CreateIndex
CREATE INDEX "PromptTemplate_workspaceId_idx" ON "PromptTemplate"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "PromptTemplate_workspaceId_name_key" ON "PromptTemplate"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "Source_workspaceId_idx" ON "Source"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Source_workspaceId_url_key" ON "Source"("workspaceId", "url");

-- CreateIndex
CREATE INDEX "Translation_workspaceId_idx" ON "Translation"("workspaceId");

-- CreateIndex
CREATE INDEX "VideoRun_workspaceId_idx" ON "VideoRun"("workspaceId");

-- CreateIndex
CREATE INDEX "WordPressPublication_workspaceId_idx" ON "WordPressPublication"("workspaceId");

-- CreateIndex
CREATE INDEX "WordPressSite_workspaceId_idx" ON "WordPressSite"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "WordPressSite_workspaceId_url_key" ON "WordPressSite"("workspaceId", "url");

-- CreateIndex
CREATE INDEX "WorkflowHistory_workspaceId_idx" ON "WorkflowHistory"("workspaceId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Source" ADD CONSTRAINT "Source_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPost" ADD CONSTRAINT "ContentPost_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentImage" ADD CONSTRAINT "ContentImage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Translation" ADD CONSTRAINT "Translation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptTemplate" ADD CONSTRAINT "PromptTemplate_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedVideo" ADD CONSTRAINT "GeneratedVideo_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Article" ADD CONSTRAINT "Article_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPackage" ADD CONSTRAINT "ContentPackage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowHistory" ADD CONSTRAINT "WorkflowHistory_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CollectJob" ADD CONSTRAINT "CollectJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WordPressSite" ADD CONSTRAINT "WordPressSite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WordPressPublication" ADD CONSTRAINT "WordPressPublication_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoRun" ADD CONSTRAINT "VideoRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacebookPage" ADD CONSTRAINT "FacebookPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacebookSchedule" ADD CONSTRAINT "FacebookSchedule_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppSetting" ADD CONSTRAINT "AppSetting_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- admin2 works in its own workspace
UPDATE "User" SET "workspaceId" = 'ws_admin2' WHERE "email" = 'admin2';

-- Its video prompt templates start as a copy of the main ones
INSERT INTO "PromptTemplate" ("id", "name", "description", "category", "prompt", "isDefault", "usageCount", "createdAt", "updatedAt", "workspaceId")
SELECT 'c' || substr(md5(random()::text || "id"), 1, 24), "name", "description", "category", "prompt", "isDefault", 0, now(), now(), 'ws_admin2' FROM "PromptTemplate" WHERE "workspaceId" = 'ws_main';

-- Default '' = no workspace: the foreign key refuses a row that does not name its workspace
ALTER TABLE "AppSetting" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "Article" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "CollectJob" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "ContentImage" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "ContentPackage" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "ContentPost" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "FacebookPage" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "FacebookSchedule" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "GeneratedVideo" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "PromptTemplate" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "Source" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "Translation" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "User" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "VideoRun" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "WordPressPublication" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "WordPressSite" ALTER COLUMN "workspaceId" SET DEFAULT '';
ALTER TABLE "WorkflowHistory" ALTER COLUMN "workspaceId" SET DEFAULT '';
