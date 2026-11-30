-- A payroll run can be a test run, to check the numbers and the report before the real one.
ALTER TABLE "household"."PayrollRun" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;

-- Your signature for payroll reports, kept as a stored file like the logo.
ALTER TABLE "household"."HouseholdSettings" ADD COLUMN "signatureFileId" TEXT;
