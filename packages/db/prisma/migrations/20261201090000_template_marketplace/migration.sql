-- Template marketplace: a price on published videos, a count of library saves, and the saves themselves.
ALTER TABLE "GalleryItem" ADD COLUMN "priceCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GalleryItem" ADD COLUMN "gets" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "TemplateSave" (
    "userId" TEXT NOT NULL,
    "galleryItemId" TEXT NOT NULL,
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "creatorCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TemplateSave_pkey" PRIMARY KEY ("userId","galleryItemId")
);
CREATE INDEX "TemplateSave_galleryItemId_idx" ON "TemplateSave"("galleryItemId");
ALTER TABLE "TemplateSave" ADD CONSTRAINT "TemplateSave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TemplateSave" ADD CONSTRAINT "TemplateSave_galleryItemId_fkey" FOREIGN KEY ("galleryItemId") REFERENCES "GalleryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
