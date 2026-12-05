-- Money you've lent to people, and what they've paid back.

CREATE TABLE "household"."Loan" (
    "id" TEXT NOT NULL,
    "borrower" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'PKR',
    "amount" DECIMAL(18,2) NOT NULL,
    "lentOn" DATE NOT NULL,
    "dueOn" DATE,
    "reason" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "fileId" TEXT,
    "writtenOffAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Loan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "household"."LoanRepayment" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "paidOn" DATE NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoanRepayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LoanRepayment_loanId_idx" ON "household"."LoanRepayment"("loanId");
ALTER TABLE "household"."LoanRepayment" ADD CONSTRAINT "LoanRepayment_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "household"."Loan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same backstop as the other household tables: no access through the Supabase REST API.
ALTER TABLE "household"."Loan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "household"."LoanRepayment" ENABLE ROW LEVEL SECURITY;
