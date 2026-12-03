-- One account per person: each account's email in one form (aliases count as the same email), where accounts are used
-- from (hashed device ids, fingerprints and networks), and the sign ups refused. New column and tables only.

ALTER TABLE "User" ADD COLUMN "emailKey" TEXT;
UPDATE "User" SET "emailKey" = CASE
  WHEN split_part(lower(trim("email")), '@', 2) IN ('gmail.com', 'googlemail.com')
    THEN replace(regexp_replace(split_part(lower(trim("email")), '@', 1), '\+.*$', ''), '.', '') || '@gmail.com'
  ELSE regexp_replace(split_part(lower(trim("email")), '@', 1), '\+.*$', '') || '@' || split_part(lower(trim("email")), '@', 2)
END WHERE "email" <> '';
CREATE INDEX "User_emailKey_idx" ON "User"("emailKey");

CREATE TABLE "DeviceSignal" (
    "kind" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeviceSignal_pkey" PRIMARY KEY ("kind","hash","userId")
);
CREATE INDEX "DeviceSignal_kind_hash_lastAt_idx" ON "DeviceSignal"("kind", "hash", "lastAt");
CREATE INDEX "DeviceSignal_userId_idx" ON "DeviceSignal"("userId");
ALTER TABLE "DeviceSignal" ADD CONSTRAINT "DeviceSignal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BlockedSignup" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "matchedUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "allowedAt" TIMESTAMP(3),
    "allowedBy" TEXT,
    CONSTRAINT "BlockedSignup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BlockedSignup_emailKey_createdAt_idx" ON "BlockedSignup"("emailKey", "createdAt");
CREATE INDEX "BlockedSignup_createdAt_idx" ON "BlockedSignup"("createdAt");
