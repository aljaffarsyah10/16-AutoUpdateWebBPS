-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'OPERATOR',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "IgPost" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "igPostId" TEXT NOT NULL,
    "shortcode" TEXT NOT NULL,
    "permalink" TEXT NOT NULL,
    "captionRaw" TEXT NOT NULL DEFAULT '',
    "mediaType" TEXT NOT NULL,
    "mediaCount" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" DATETIME NOT NULL,
    "fetchStatus" TEXT NOT NULL DEFAULT 'DISCOVERED',
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "IgMediaFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "igPostId" TEXT NOT NULL,
    "slideIndex" INTEGER NOT NULL DEFAULT 1,
    "fileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IgMediaFile_igPostId_fkey" FOREIGN KEY ("igPostId") REFERENCES "IgPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BpsPublishJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "igPostId" TEXT NOT NULL,
    "editedTitle" TEXT NOT NULL,
    "editedContent" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Berita',
    "uploadStatus" TEXT NOT NULL DEFAULT 'READY_FOR_REVIEW',
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "bpsPostId" TEXT,
    "bpsPublishedUrl" TEXT,
    "errorMessage" TEXT,
    "errorScreenshotPath" TEXT,
    "approvedById" TEXT,
    "publishedToBpsAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BpsPublishJob_igPostId_fkey" FOREIGN KEY ("igPostId") REFERENCES "IgPost" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BpsPublishJob_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stage" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadataJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "isEncrypted" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "IgPost_igPostId_key" ON "IgPost"("igPostId");

-- CreateIndex
CREATE UNIQUE INDEX "IgPost_shortcode_key" ON "IgPost"("shortcode");

-- CreateIndex
CREATE UNIQUE INDEX "IgMediaFile_igPostId_slideIndex_key" ON "IgMediaFile"("igPostId", "slideIndex");

-- CreateIndex
CREATE UNIQUE INDEX "BpsPublishJob_igPostId_key" ON "BpsPublishJob"("igPostId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemSetting_key_key" ON "SystemSetting"("key");
