-- Things the family owns: a home, a car, a watch, with an estimated value in AED or PKR.

CREATE TABLE "household"."Asset" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "currency" TEXT NOT NULL DEFAULT 'AED',
    "value" DECIMAL(18,2),
    "purchasePrice" DECIMAL(18,2),
    "purchaseDate" DATE,
    "location" TEXT NOT NULL DEFAULT '',
    "ownerId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Asset_ownerId_idx" ON "household"."Asset"("ownerId");
ALTER TABLE "household"."Asset" ADD CONSTRAINT "Asset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "household"."FamilyMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same backstop as the other household tables: no access through the Supabase REST API.
ALTER TABLE "household"."Asset" ENABLE ROW LEVEL SECURITY;
