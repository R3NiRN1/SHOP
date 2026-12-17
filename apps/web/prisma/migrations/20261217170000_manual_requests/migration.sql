CREATE TABLE "ManualRequest" (
  "id" TEXT PRIMARY KEY,
  "snapshot" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "RequestProduct" (
  "requestId" TEXT NOT NULL REFERENCES "ManualRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "varietyId" TEXT NOT NULL REFERENCES "Variety"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY ("requestId","varietyId")
);
CREATE INDEX "RequestProduct_varietyId_idx" ON "RequestProduct"("varietyId");
