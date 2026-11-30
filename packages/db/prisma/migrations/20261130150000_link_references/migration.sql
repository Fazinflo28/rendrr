-- A reference brought in from a YouTube, TikTok or Instagram link: the link, and when it is deleted for good.
ALTER TABLE "Video" ADD COLUMN "linkUrl" TEXT;
ALTER TABLE "Video" ADD COLUMN "linkExpiresAt" TIMESTAMP(3);
CREATE INDEX "Video_linkExpiresAt_idx" ON "Video"("linkExpiresAt");
