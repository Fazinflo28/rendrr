-- Style files saved from the user's own edits (save_style_file), listed in Assets > Style files.
CREATE TABLE "EditStyle" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "sourceProjectId" TEXT,
    "sourceVersion" INTEGER,
    "code" TEXT NOT NULL,
    "recipe" JSONB NOT NULL,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EditStyle_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EditStyle_userId_createdAt_idx" ON "EditStyle"("userId", "createdAt");
ALTER TABLE "EditStyle" ADD CONSTRAINT "EditStyle_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
