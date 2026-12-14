-- Marking a loan as paid off: settled with a final payment, even if it was less than what was left.

ALTER TABLE "household"."Loan" ADD COLUMN "paidOffAt" TIMESTAMP(3);
ALTER TABLE "household"."LoanRepayment" ADD COLUMN "payoff" BOOLEAN NOT NULL DEFAULT false;
