import { Download } from "lucide-react";
import Link from "next/link";
import { RunPayrollForm } from "@/components/household/PayrollForms";
import { RemoveButton } from "@/components/household/RemoveButton";
import { Button } from "@/components/ui/button";
import { addMonths, formatPkr, isMonth, monthOf } from "@/lib/household/money";
import { listPayableEmployees, listRuns } from "@/lib/household/payroll";

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const STATUS_LABELS = { DRAFT: "Draft", APPROVED: "Approved", PAID: "Paid" } as const;

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const [runs, payable] = await Promise.all([listRuns(), listPayableEmployees()]);
  const employees = payable.map((e) => ({ id: e.id, fullName: e.fullName, role: e.role, onLeave: e.status === "ON_LEAVE", basic: formatPkr(e.basicSalary) }));
  // The first month from now that has no payroll yet, so the form starts on the one still to run.
  const taken = new Set(runs.map((r) => r.month));
  let nextMonth = monthOf(new Date());
  for (let i = 0; i < 36 && taken.has(nextMonth); i++) nextMonth = addMonths(nextMonth, 1);
  const asked = (await searchParams).month;
  // Sent here for a month that hasn't been run yet, such as from "November payroll isn't prepared yet".
  const pending = asked && isMonth(asked) && !runs.some((r) => r.month === asked) ? asked : null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Payroll</h1>
          <p className="mt-2 text-dim">Monthly pay for your household staff, in PKR. Each month goes Draft → Approved → Paid, and is locked once approved.</p>
        </div>
        {runs.length > 0 && (
          <Button asChild variant="ghost" className="h-11 border border-line-strong">
            <a href="/api/household/payroll/export" download>
              <Download aria-hidden className="size-4" /> Export history
            </a>
          </Button>
        )}
      </div>

      <section aria-labelledby="run" className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <h2 id="run" className="text-lg font-semibold">
          Run payroll
        </h2>
        {pending && (
          <p role="status" className="mt-2 rounded-xl border border-line-strong bg-bg/60 px-4 py-3 text-sm">
            {monthFormat.format(new Date(`${pending}-01T00:00:00Z`))} hasn&apos;t been prepared yet. Press Run payroll to create it.
          </p>
        )}
        <p className="mt-1 text-sm text-dim">Tick who to pay this month. Each one is filled in with their basic and allowances, and that month&apos;s advance repayments are deducted.</p>
        <div className="mt-4">
          {/* Keyed on the month, so the form starts afresh when a run is added or deleted. */}
          <RunPayrollForm key={pending ?? nextMonth} defaultMonth={pending ?? nextMonth} employees={employees} />
        </div>
      </section>

      <section aria-labelledby="history" className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <h2 id="history" className="text-lg font-semibold">
          History
        </h2>
        {runs.length ? (
          <div className="relative mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Payroll history table">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <thead className="text-dim">
                <tr className="border-b border-line">
                  <th scope="col" className="py-2 pr-3 font-medium">Month</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Staff</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Gross</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Deductions</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Net</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Paid on</th>
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-line">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <Link href={`/household/payroll/${r.month}`} className="underline">
                        {monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))}
                      </Link>
                    </th>
                    <td className="py-2 pr-3">{r.isTest ? "Test run" : STATUS_LABELS[r.status]}</td>
                    <td className="py-2 pr-3 text-right font-mono">{r._count.lines}</td>
                    <td className="py-2 pr-3 text-right font-mono">{formatPkr(r.totalGross)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{formatPkr(r.totalDeductions)}</td>
                    <td className="py-2 pr-3 text-right font-mono font-semibold">{formatPkr(r.totalNet)}</td>
                    <td className="py-2 pr-3">{r.paidAt ? dateFormat.format(r.paidAt) : "–"}</td>
                    <td className="py-2">
                      {r.status === "DRAFT" && (
                        <RemoveButton
                          path={`/api/household/payroll/${r.id}`}
                          verb="Delete"
                          label={`${monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))} payroll`}
                          question={`Delete the ${monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))} draft payroll? Any changes made to it are lost; advance repayments stay due.`}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-sm text-dim">No payroll yet. Run your first month above.</p>
        )}
      </section>
    </>
  );
}
