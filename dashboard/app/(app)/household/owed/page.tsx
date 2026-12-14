import { MessageCircle, Paperclip, Pencil } from "lucide-react";
import Link from "next/link";
import { LoanForm, PayOffForm, RepaymentForm, WriteOffButton } from "@/components/household/LoanForms";
import { RemoveButton } from "@/components/household/RemoveButton";
import { Button } from "@/components/ui/button";
import { isOverdue, listLoans, loanBalance, owedTotals } from "@/lib/household/loans";
import { type Dec, formatAed, formatPkr, sum, ZERO } from "@/lib/household/money";
import { whatsappLink, whatsappNumber } from "@/lib/household/whatsapp";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const money = (currency: string, amount: Dec) => (currency === "AED" ? formatAed(amount) : formatPkr(amount));
const STATUS = { OPEN: "Owed", REPAID: "Paid off", PAID_OFF: "Paid off", WRITTEN_OFF: "Written off" } as const;
const isPaidOff = (status: string) => status === "REPAID" || status === "PAID_OFF";

/** "Rs 50,000 + AED 1,000": a total per currency, for rows that may mix both. */
function inEachCurrency(rows: { loan: { currency: string }; amount: Dec }[]) {
  return (["PKR", "AED"] as const)
    .map((c) => ({ c, total: sum(rows.filter((r) => r.loan.currency === c).map((r) => r.amount)) }))
    .filter(({ total }) => total.gt(0))
    .map(({ c, total }) => money(c, total))
    .join(" + ");
}

export default async function MoneyOwedPage() {
  const loans = await listLoans();
  const rows = loans.map((loan) => {
    const balance = loanBalance(loan, loan.repayments);
    return { loan, balance, overdue: isOverdue(loan, balance.status) };
  });
  const open = rows.filter((r) => r.balance.status === "OPEN").sort((a, b) => Number(b.overdue) - Number(a.overdue));
  const paidOff = rows.filter((r) => isPaidOff(r.balance.status));
  const writtenOff = rows.filter((r) => r.balance.status === "WRITTEN_OFF");
  const paidOffTotal = inEachCurrency(paidOff.map((r) => ({ loan: r.loan, amount: r.balance.repaid })));
  const writtenOffTotal = inEachCurrency(writtenOff.map((r) => ({ loan: r.loan, amount: r.balance.writtenOff })));
  const totals = owedTotals(loans);

  // What each person still owes, across all their loans, in each currency.
  const byPerson = new Map<string, { name: string; pkr: Dec | null; aed: Dec | null }>();
  for (const { loan, balance } of open) {
    const key = loan.borrower.trim().toLowerCase();
    const entry = byPerson.get(key) ?? { name: loan.borrower.trim(), pkr: null, aed: null };
    if (loan.currency === "AED") entry.aed = (entry.aed ?? ZERO).plus(balance.outstanding);
    else entry.pkr = (entry.pkr ?? ZERO).plus(balance.outstanding);
    byPerson.set(key, entry);
  }
  const names = [...new Set(loans.map((l) => l.borrower.trim()))].sort();

  return (
    <>
      <h1 className="text-3xl font-semibold">Money owed to you</h1>
      <p className="mt-2 text-dim">Money you&apos;ve lent to friends or relatives, and what they&apos;ve paid back. What&apos;s still owed is worked out from the repayments you record.</p>

      <dl className="mt-6 grid gap-3 sm:grid-cols-4">
        {[
          ["Still owed in PKR", formatPkr(totals.pkr)],
          ["Still owed in AED", formatAed(totals.aed)],
          ["People who owe you", String(totals.people)],
          ["Past the date agreed", String(open.filter((r) => r.overdue).length)],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col rounded-[1.25rem] border border-line bg-surface p-4">
            <dt className="text-sm text-dim">{label}</dt>
            <dd className="order-first font-mono text-lg font-semibold break-all">{value}</dd>
          </div>
        ))}
      </dl>

      {byPerson.size > 0 && (
        <section aria-labelledby="by-person" className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
          <h2 id="by-person" className="text-lg font-semibold">
            Who owes what
          </h2>
          <ul className="mt-3 divide-y divide-line">
            {[...byPerson.values()]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <li key={p.name} className="flex flex-wrap justify-between gap-3 py-2 text-sm">
                  <span className="font-medium break-words">{p.name}</span>
                  <span className="font-mono">{[p.pkr ? formatPkr(p.pkr) : null, p.aed ? formatAed(p.aed) : null].filter(Boolean).join(" + ")}</span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="new-loan" className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <h2 id="new-loan" className="text-lg font-semibold">
          Record money you lent
        </h2>
        <div className="mt-4">
          <LoanForm names={names} initial={{ borrower: "", phone: "", currency: "PKR", amount: "", lentOn: new Date().toISOString().slice(0, 10), dueOn: "", reason: "", notes: "" }} />
        </div>
      </section>

      <section aria-labelledby="open-loans" className="mt-6">
        <h2 id="open-loans" className="text-lg font-semibold">
          Still owed
        </h2>
        {open.length ? (
          <ul className="mt-3 space-y-3">
            {open.map(({ loan, balance, overdue }) => (
              <LoanCard key={loan.id} loan={loan} balance={balance} overdue={overdue} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 rounded-[1.5rem] border border-line bg-surface p-5 text-dim">Nobody owes you anything right now.</p>
        )}
      </section>

      {paidOff.length > 0 && (
        <section aria-labelledby="paid-off-loans" className="mt-6">
          <h2 id="paid-off-loans" className="text-lg font-semibold">
            Paid off
          </h2>
          <p className="text-sm text-dim">
            {paidOffTotal} paid back across {paidOff.length} {paidOff.length === 1 ? "loan" : "loans"}.
          </p>
          <ul className="mt-3 space-y-3">
            {paidOff.map(({ loan, balance }) => (
              <LoanCard key={loan.id} loan={loan} balance={balance} overdue={false} />
            ))}
          </ul>
        </section>
      )}

      {writtenOff.length > 0 && (
        <section aria-labelledby="written-off-loans" className="mt-6">
          <h2 id="written-off-loans" className="text-lg font-semibold">
            Written off
          </h2>
          <p className="text-sm text-dim">
            {writtenOffTotal} written off across {writtenOff.length} {writtenOff.length === 1 ? "loan" : "loans"}.
          </p>
          <ul className="mt-3 space-y-3">
            {writtenOff.map(({ loan, balance }) => (
              <LoanCard key={loan.id} loan={loan} balance={balance} overdue={false} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

type LoanRow = Awaited<ReturnType<typeof listLoans>>[number];

function LoanCard({ loan, balance, overdue }: { loan: LoanRow; balance: ReturnType<typeof loanBalance>; overdue: boolean }) {
  const percent = balance.total.gt(0) ? Math.min(100, Math.round(Number(balance.repaid.dividedBy(balance.total).times(100)))) : 0;
  const number = whatsappNumber(loan.phone);
  const settledOn = [...loan.repayments].reverse().find((r) => r.payoff)?.paidOn ?? loan.repayments.at(-1)?.paidOn;
  const reminder = `Assalam o Alaikum ${loan.borrower}, a gentle reminder about the ${money(loan.currency, balance.total)} from ${dateFormat.format(loan.lentOn)}${loan.reason ? ` (${loan.reason})` : ""}. ${money(loan.currency, balance.outstanding)} is still to be returned.`;

  return (
    <li className="rounded-[1.25rem] border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold break-words">
            {loan.borrower}
            <span className="ml-2 rounded-full border border-line-strong px-2 py-0.5 text-xs font-normal">{overdue ? "Past the date agreed" : STATUS[balance.status]}</span>
          </p>
          <p className="text-sm text-dim">
            {[`Lent ${money(loan.currency, balance.total)} on ${dateFormat.format(loan.lentOn)}`, loan.reason || null, loan.dueOn ? `to be paid back by ${dateFormat.format(loan.dueOn)}` : null, loan.phone || null].filter(Boolean).join(" · ")}
          </p>
          {loan.notes && <p className="mt-1 text-sm break-words">{loan.notes}</p>}
        </div>
        <p className="text-right">
          <span className="block font-mono text-xl font-semibold">
            {money(loan.currency, balance.status === "WRITTEN_OFF" ? balance.writtenOff : isPaidOff(balance.status) ? balance.repaid : balance.outstanding)}
          </span>
          <span className="block text-sm text-dim">
            {balance.status === "OPEN" ? "still owed" : balance.status === "WRITTEN_OFF" ? "written off" : `paid off${settledOn ? ` on ${dateFormat.format(settledOn)}` : ""}`}
          </span>
          {balance.letGo.gt(0) && <span className="block text-sm text-dim">{money(loan.currency, balance.letGo)} let go when settled</span>}
        </p>
      </div>

      <div className="mt-3" aria-hidden>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <p className="mt-1 text-sm text-dim">
        {money(loan.currency, balance.repaid)} repaid of {money(loan.currency, balance.total)} ({percent}%)
      </p>

      {loan.repayments.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm">Repayments ({loan.repayments.length})</summary>
          <ul className="mt-2 divide-y divide-line text-sm">
            {loan.repayments.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  {dateFormat.format(r.paidOn)}
                  {r.payoff ? <span className="text-dim"> · final payment (paid off)</span> : null}
                  {r.note ? <span className="text-dim"> · {r.note}</span> : null}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-mono">{money(loan.currency, r.amount)}</span>
                  <RemoveButton path={`/api/household/loans/repayments/${r.id}`} label={`the ${dateFormat.format(r.paidOn)} repayment`} question={`Remove the repayment of ${money(loan.currency, r.amount)} on ${dateFormat.format(r.paidOn)}? What's owed goes back up by that much${r.payoff ? " and the loan is no longer paid off" : ""}.`} />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {balance.status === "OPEN" && (
        <div className="mt-4 border-t border-line pt-4">
          <RepaymentForm loanId={loan.id} outstanding={balance.outstanding.toFixed(2)} currency={loan.currency} borrower={loan.borrower} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {balance.status === "OPEN" && loan.phone && (
          <Button asChild variant="ghost" size="sm" className="border border-line-strong">
            <a href={whatsappLink(number, reminder)} target="_blank" rel="noopener">
              <MessageCircle aria-hidden className="size-4" /> Remind on WhatsApp <span className="sr-only">{loan.borrower}</span>
            </a>
          </Button>
        )}
        {loan.fileId && (
          <Button asChild variant="ghost" size="sm" className="border border-line-strong">
            <a href={`/api/household/files/${loan.fileId}`} target="_blank" rel="noreferrer">
              <Paperclip aria-hidden className="size-4" /> Receipt <span className="sr-only">for {loan.borrower}</span>
            </a>
          </Button>
        )}
        <Button asChild variant="ghost" size="sm" className="border border-line-strong">
          <Link href={`/household/owed/${loan.id}`}>
            <Pencil aria-hidden className="size-4" /> Edit <span className="sr-only">{loan.borrower}&apos;s record</span>
          </Link>
        </Button>
        {(balance.status === "OPEN" || loan.paidOffAt) && (
          <PayOffForm loanId={loan.id} outstanding={balance.outstanding.toFixed(2)} currency={loan.currency} borrower={loan.borrower} paidOff={Boolean(loan.paidOffAt)} />
        )}
        {(balance.status === "OPEN" || balance.status === "WRITTEN_OFF") && <WriteOffButton loanId={loan.id} writtenOff={balance.status === "WRITTEN_OFF"} borrower={loan.borrower} />}
        <RemoveButton path={`/api/household/loans/${loan.id}`} label={`${loan.borrower}'s record`} verb="Delete" question={`Delete this record of ${money(loan.currency, balance.total)} lent to ${loan.borrower}? Use this only for a mistake; to stop collecting, write it off instead.`} />
      </div>
    </li>
  );
}

