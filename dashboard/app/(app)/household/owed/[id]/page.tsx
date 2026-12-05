import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LoanForm } from "@/components/household/LoanForms";
import { getLoan, listLoans } from "@/lib/household/loans";

export default async function EditLoanPage({ params }: { params: Promise<{ id: string }> }) {
  const loan = await getLoan((await params).id);
  if (!loan) notFound();
  const names = [...new Set((await listLoans()).map((l) => l.borrower.trim()))].sort();

  return (
    <>
      <Link href="/household/owed" className="inline-flex items-center gap-1 text-sm text-dim hover:text-txt">
        <ArrowLeft aria-hidden className="size-4" /> Money owed to you
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Edit {loan.borrower}&apos;s record</h1>
      <p className="mt-2 text-dim">Repayments are recorded and removed on the main page.</p>
      <div className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <LoanForm
          id={loan.id}
          names={names}
          initial={{
            borrower: loan.borrower,
            phone: loan.phone,
            currency: loan.currency === "AED" ? "AED" : "PKR",
            amount: loan.amount.toFixed(2),
            lentOn: loan.lentOn.toISOString().slice(0, 10),
            dueOn: loan.dueOn?.toISOString().slice(0, 10) ?? "",
            reason: loan.reason,
            notes: loan.notes,
          }}
        />
      </div>
    </>
  );
}
