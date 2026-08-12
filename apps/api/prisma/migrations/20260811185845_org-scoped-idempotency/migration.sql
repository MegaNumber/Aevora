-- DropIndex
DROP INDEX "Mission_idempotencyKey_key";

-- CreateIndex
CREATE UNIQUE INDEX "Mission_orgId_idempotencyKey_key" ON "Mission"("orgId", "idempotencyKey");

