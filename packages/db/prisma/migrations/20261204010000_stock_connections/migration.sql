-- Stock footage and AI video services a user connected with their own key (encrypted). New table only.
CREATE TABLE "StockConnection" (
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockConnection_pkey" PRIMARY KEY ("userId","provider")
);
ALTER TABLE "StockConnection" ADD CONSTRAINT "StockConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
