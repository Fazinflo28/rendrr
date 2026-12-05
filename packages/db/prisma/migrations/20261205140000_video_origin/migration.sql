-- Where an uploaded video came from (Google Photos, Dropbox, a link), so library folders can show their sources.
ALTER TABLE "Video" ADD COLUMN "origin" TEXT;
