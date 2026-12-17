BEGIN IMMEDIATE;
-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reversalOf" TEXT,
    "actor" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "policy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'posted',
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "entryId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CommandLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actor" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "due" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sent" DATETIME
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'active',
    "data" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "until" DATETIME
);

-- CreateTable
CREATE TABLE "SaleShare" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoice" TEXT NOT NULL,
    "member" TEXT NOT NULL,
    "game" TEXT,
    "original" BIGINT NOT NULL,
    "net" BIGINT NOT NULL,
    "rate" INTEGER NOT NULL,
    "reward" BIGINT NOT NULL,
    "policy" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PromoLot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner" TEXT NOT NULL,
    "face" BIGINT NOT NULL,
    "balance" BIGINT NOT NULL,
    "expires" DATETIME NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "PayRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "amount" BIGINT NOT NULL,
    "petty" BIGINT NOT NULL DEFAULT 0,
    "details" TEXT NOT NULL,
    "destination" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'IRT',
    "proof" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Evidence" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "owner" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "bytes" BLOB NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "serial" TEXT,
    "invoice" TEXT NOT NULL,
    "start" DATETIME NOT NULL,
    "cost" BIGINT NOT NULL,
    "residual" BIGINT NOT NULL,
    "life" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "disposed" DATETIME
);

-- CreateIndex
CREATE INDEX "JournalEntry_at_idx" ON "JournalEntry"("at");

-- CreateIndex
CREATE UNIQUE INDEX "JournalEntry_source_action_key" ON "JournalEntry"("source", "action");

-- CreateIndex
CREATE INDEX "JournalLine_account_idx" ON "JournalLine"("account");

-- CreateIndex
CREATE INDEX "Job_state_due_idx" ON "Job"("state", "due");

-- CreateIndex
CREATE INDEX "Document_kind_owner_at_idx" ON "Document"("kind", "owner", "at");

-- CreateIndex
CREATE INDEX "Document_kind_state_at_idx" ON "Document"("kind", "state", "at");

-- CreateIndex
CREATE INDEX "SaleShare_member_at_idx" ON "SaleShare"("member", "at");

-- CreateIndex
CREATE UNIQUE INDEX "SaleShare_invoice_member_key" ON "SaleShare"("invoice", "member");

-- CreateIndex
CREATE INDEX "PromoLot_owner_expires_idx" ON "PromoLot"("owner", "expires");

-- CreateIndex
CREATE UNIQUE INDEX "PayRequest_proof_key" ON "PayRequest"("proof");

-- CreateIndex
CREATE INDEX "PayRequest_owner_state_idx" ON "PayRequest"("owner", "state");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_digest_key" ON "Evidence"("digest");

-- CreateIndex
CREATE INDEX "Asset_invoice_idx" ON "Asset"("invoice");

CREATE TRIGGER journal_locked BEFORE UPDATE ON JournalEntry BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER journal_kept BEFORE DELETE ON JournalEntry BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER lines_locked BEFORE UPDATE ON JournalLine BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER lines_kept BEFORE DELETE ON JournalLine BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER audit_locked BEFORE UPDATE ON CommandLog WHEN OLD.result LIKE '{%' AND (NEW.result != OLD.result OR NEW.actor != OLD.actor OR NEW.action != OLD.action OR NEW.requestId != OLD.requestId OR NEW.hash != OLD.hash OR NEW.at != OLD.at OR NEW.id != OLD.id) BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER audit_kept BEFORE DELETE ON CommandLog BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER lines_sealed BEFORE INSERT ON JournalLine
WHEN EXISTS(SELECT 1 FROM JournalLine WHERE entryId=NEW.entryId GROUP BY entryId HAVING SUM(amount)=0)
BEGIN SELECT RAISE(ABORT,'sealed'); END;
COMMIT;
