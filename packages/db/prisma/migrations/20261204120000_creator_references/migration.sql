-- By creator videos: measured once, copied into a user's library as their reference (Recreate, or the id given to their AI).
ALTER TABLE "Video" ADD COLUMN "creatorRefId" TEXT;
CREATE INDEX "Video_userId_creatorRefId_idx" ON "Video"("userId", "creatorRefId");

CREATE TABLE "CreatorReference" (
    "id" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "videoId" TEXT NOT NULL,
    "ori" TEXT NOT NULL DEFAULT '9:16',
    "views" TEXT NOT NULL DEFAULT '',
    "recreates" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreatorReference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreatorReference_videoId_key" ON "CreatorReference"("videoId");
CREATE INDEX "CreatorReference_handle_idx" ON "CreatorReference"("handle");
ALTER TABLE "CreatorReference" ADD CONSTRAINT "CreatorReference_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
