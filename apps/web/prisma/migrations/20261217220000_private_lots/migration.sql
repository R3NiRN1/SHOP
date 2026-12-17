CREATE TABLE "GrowerLot" (
 "id" TEXT PRIMARY KEY, "growerId" TEXT NOT NULL REFERENCES "Grower"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "label" TEXT NOT NULL, "harvestYear" INTEGER NOT NULL, "region" TEXT NOT NULL, "pack" TEXT NOT NULL,
 "notes" TEXT NOT NULL, "version" INTEGER NOT NULL DEFAULT 1, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "GrowerLot_growerId_label_harvestYear_pack_key" ON "GrowerLot"("growerId","label","harvestYear","pack");
CREATE TABLE "LotAudit" ("id" TEXT PRIMARY KEY, "actor" TEXT NOT NULL, "lotId" TEXT NOT NULL,
 "action" TEXT NOT NULL, "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "LotAudit_lotId_idx" ON "LotAudit"("lotId");
