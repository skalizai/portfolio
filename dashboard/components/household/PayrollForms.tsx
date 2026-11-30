"use client";

import { FileText, Mail, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

const FIELD = "mt-1 h-11 w-full rounded-xl border border-line-strong bg-bg px-3 text-sm text-txt";
const OUTLINE = "border border-line-strong";

async function send(path: string, method: string, body?: unknown): Promise<string | null> {
  const response = await fetch(path, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }).catch(() => null);
  if (response?.ok) return null;
  const data = await response?.json().catch(() => null);
  return data?.error ?? "Couldn't save that. Please try again.";
}

export type PayableEmployee = { id: string; fullName: string; role: string; onLeave: boolean; basic: string };

export function RunPayrollForm({ defaultMonth, employees }: { defaultMonth: string; employees: PayableEmployee[] }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState(() => new Set(employees.map((e) => e.id)));
  const [month, setMonth] = useState(defaultMonth);
  const [test, setTest] = useState(false);
  const allChosen = chosen.size === employees.length;
  const chosenIds = employees.filter((e) => chosen.has(e.id)).map((e) => e.id);
  const previewUrl = `/api/household/payroll/report/preview?month=${encodeURIComponent(month)}&ids=${chosenIds.join(",")}`;

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen.size === 0) {
      setMessage("Choose at least one employee.");
      return;
    }
    setBusy(true);
    setMessage("Preparing…");
    const error = await send("/api/household/payroll", "POST", { month, employeeIds: chosenIds, test });
    setBusy(false);
    if (error) {
      setMessage(error);
      return;
    }
    router.push(`/household/payroll/${month}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <label className="block text-sm">
        Month
        <input className={FIELD} type="month" name="month" required value={month} onChange={(e) => setMonth(e.target.value)} />
      </label>

      <fieldset className="basis-full">
        <legend className="text-sm">Employees</legend>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-dim">
            {chosen.size} of {employees.length} chosen
          </p>
          {employees.length > 1 && (
            <Button type="button" variant="ghost" className="h-9 px-3 text-sm" onClick={() => setChosen(allChosen ? new Set() : new Set(employees.map((e) => e.id)))}>
              {allChosen ? "Clear all" : "Choose all"}
            </Button>
          )}
        </div>
        {employees.length ? (
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line-strong bg-bg">
            {employees.map((employee) => (
              <li key={employee.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={chosen.has(employee.id)} onChange={() => toggle(employee.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{employee.fullName}</span>
                    <span className="text-dim">
                      {employee.role ? ` · ${employee.role}` : ""}
                      {employee.onLeave ? " · On leave" : ""}
                    </span>
                  </span>
                  <span className="font-mono text-dim">{employee.basic}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-dim">There are no active staff to pay. Add an employee first.</p>
        )}
      </fieldset>

      <label className="flex basis-full cursor-pointer items-start gap-3 rounded-xl border border-line-strong bg-bg px-3 py-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--brand)]" checked={test} onChange={(e) => setTest(e.target.checked)} />
        <span>
          <span className="font-medium">Test run</span>
          <span className="block text-dim">
            Runs the month so you can add overtime, unpaid days and deductions and check the report, marked TEST RUN. It can&apos;t be approved or paid. Afterwards, delete it or make it the real run.
          </span>
        </span>
      </label>

      <Button type="submit" className="h-11" disabled={busy || chosen.size === 0}>
        {test ? "Start test run" : "Run payroll"}
        {employees.length > 0 && !allChosen ? ` for ${chosen.size}` : ""}
      </Button>
      {month && chosen.size > 0 ? (
        <Button asChild variant="ghost" className={`h-11 ${OUTLINE}`}>
          <a href={previewUrl} target="_blank" rel="noopener">
            <FileText aria-hidden className="size-4" /> Preview report
          </a>
        </Button>
      ) : (
        <Button type="button" variant="ghost" className={`h-11 ${OUTLINE}`} disabled>
          <FileText aria-hidden className="size-4" /> Preview report
        </Button>
      )}
      <p className="basis-full text-sm text-dim">Preview report opens the PDF for the ticked staff in a new tab without running anything, so you can check it first.</p>
      <p role="status" className="basis-full text-sm">
        {message}
      </p>
    </form>
  );
}

export function RunActions({ runId, status, test = false }: { runId: string; status: "DRAFT" | "APPROVED" | "PAID"; test?: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function act(action: string, body?: unknown) {
    setBusy(true);
    setMessage("Saving…");
    const error = await send(`/api/household/payroll/${runId}/${action}`, "POST", body ?? {});
    setBusy(false);
    setMessage(error ?? "");
    if (!error) router.refresh();
  }

  async function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await act("pay", Object.fromEntries(new FormData(event.currentTarget).entries()));
  }

  function reopen() {
    const reason = window.prompt("Why are you reopening this payroll? This is kept in the log.");
    if (reason === null) return;
    void act("reopen", { reason });
  }

  return (
    <div className="space-y-3">
      {status === "DRAFT" && test && (
        <Button
          type="button"
          className="h-11"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Make this test run the real payroll for this month? Everything in it is kept, and you can then approve it.")) void act("make-real");
          }}
        >
          Make this the real run
        </Button>
      )}
      {status === "DRAFT" && !test && (
        <Button type="button" className="h-11" disabled={busy} onClick={() => act("approve")}>
          Approve payroll
        </Button>
      )}
      {status === "APPROVED" && (
        <form onSubmit={pay} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <label className="block text-sm">
            Paid on
            <input className={FIELD} type="date" name="paidAt" required defaultValue={new Date().toISOString().slice(0, 10)} />
          </label>
          <label className="block text-sm">
            Paid by
            <select className={FIELD} name="method" defaultValue="Cash">
              <option>Cash</option>
              <option>Bank transfer</option>
              <option>Mixed</option>
            </select>
          </label>
          <label className="block text-sm">
            Reference <span className="text-dim">(optional)</span>
            <input className={FIELD} name="reference" maxLength={100} />
          </label>
          <Button type="submit" className="h-11" disabled={busy}>
            Mark as paid
          </Button>
        </form>
      )}
      {status !== "DRAFT" && (
        <Button type="button" variant="ghost" className={`h-11 ${OUTLINE}`} disabled={busy} onClick={reopen}>
          Reopen to make changes
        </Button>
      )}
      <p role="status" className="min-h-5 text-sm">
        {message}
      </p>
    </div>
  );
}

type Row = { kind?: string; label: string; amount: string };

export function PayrollLineEditor({
  lineId,
  employeeName,
  initial,
}: {
  lineId: string;
  employeeName: string;
  initial: { earnings: Row[]; unpaidDays: string; otherDeductions: Row[] };
}) {
  const router = useRouter();
  const [earnings, setEarnings] = useState(initial.earnings);
  const [unpaidDays, setUnpaidDays] = useState(initial.unpaidDays);
  const [others, setOthers] = useState(initial.otherDeductions);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("Saving…");
    const error = await send(`/api/household/payroll/lines/${lineId}`, "PUT", {
      earnings: earnings.map((e) => ({ kind: e.kind ?? "OTHER", label: e.label, amount: e.amount })),
      unpaidDays: unpaidDays || "0",
      otherDeductions: others.map((d) => ({ label: d.label, amount: d.amount })),
    });
    setBusy(false);
    setMessage(error ?? "Saved.");
    if (!error) router.refresh();
  }

  async function remove() {
    if (!window.confirm(`Take ${employeeName} out of this month's payroll?`)) return;
    const error = await send(`/api/household/payroll/lines/${lineId}`, "DELETE");
    setMessage(error ?? "");
    if (!error) router.refresh();
  }

  return (
    <form onSubmit={save} className="mt-4 space-y-4 border-t border-line pt-4">
      <fieldset>
        <legend className="text-sm font-semibold">Extra earnings this month</legend>
        <ul className="mt-2 space-y-2">
          {earnings.map((row, index) => (
            <li key={index} className="grid grid-cols-[8rem_1fr_7rem_auto] items-end gap-2">
              <label className="block text-sm">
                <span className="sr-only">Earning {index + 1} type for {employeeName}</span>
                <select
                  className={FIELD}
                  value={row.kind ?? "OTHER"}
                  onChange={(e) => {
                    const kind = e.target.value;
                    const defaults: Record<string, string> = { OVERTIME: "Overtime", BONUS: "Bonus", EID_GIFT: "Eid gift", OTHER: "" };
                    setEarnings(earnings.map((r, i) => (i === index ? { ...r, kind, label: r.label && !Object.values(defaults).includes(r.label) ? r.label : defaults[kind]! } : r)));
                  }}
                >
                  <option value="OVERTIME">Overtime</option>
                  <option value="BONUS">Bonus</option>
                  <option value="EID_GIFT">Eid gift</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="sr-only">Earning {index + 1} description for {employeeName}</span>
                <input className={FIELD} value={row.label} required maxLength={80} onChange={(e) => setEarnings(earnings.map((r, i) => (i === index ? { ...r, label: e.target.value } : r)))} />
              </label>
              <label className="block text-sm">
                <span className="sr-only">Earning {index + 1} amount in PKR for {employeeName}</span>
                <input className={FIELD} value={row.amount} required inputMode="decimal" placeholder="PKR" onChange={(e) => setEarnings(earnings.map((r, i) => (i === index ? { ...r, amount: e.target.value } : r)))} />
              </label>
              <Button type="button" variant="ghost" className="h-11 w-11" aria-label={`Remove earning ${index + 1} for ${employeeName}`} onClick={() => setEarnings(earnings.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="ghost" size="sm" className={`mt-2 ${OUTLINE}`} onClick={() => setEarnings([...earnings, { kind: "BONUS", label: "Bonus", amount: "" }])}>
          <Plus aria-hidden className="size-4" /> Add earning <span className="sr-only">for {employeeName}</span>
        </Button>
      </fieldset>

      <label className="block max-w-xs text-sm">
        Unpaid leave days <span className="sr-only">for {employeeName}</span>
        <input className={FIELD} value={unpaidDays} inputMode="decimal" onChange={(e) => setUnpaidDays(e.target.value)} />
        <span className="mt-1 block text-xs text-dim">Deducted at basic ÷ 30 a day. Half days are allowed.</span>
      </label>

      <fieldset>
        <legend className="text-sm font-semibold">Other deductions</legend>
        <ul className="mt-2 space-y-2">
          {others.map((row, index) => (
            <li key={index} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
              <label className="block text-sm">
                <span className="sr-only">Deduction {index + 1} description for {employeeName}</span>
                <input className={FIELD} value={row.label} required maxLength={80} placeholder="e.g. Phone bill" onChange={(e) => setOthers(others.map((r, i) => (i === index ? { ...r, label: e.target.value } : r)))} />
              </label>
              <label className="block text-sm">
                <span className="sr-only">Deduction {index + 1} amount in PKR for {employeeName}</span>
                <input className={FIELD} value={row.amount} required inputMode="decimal" placeholder="PKR" onChange={(e) => setOthers(others.map((r, i) => (i === index ? { ...r, amount: e.target.value } : r)))} />
              </label>
              <Button type="button" variant="ghost" className="h-11 w-11" aria-label={`Remove deduction ${index + 1} for ${employeeName}`} onClick={() => setOthers(others.filter((_, i) => i !== index))}>
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="ghost" size="sm" className={`mt-2 ${OUTLINE}`} onClick={() => setOthers([...others, { label: "", amount: "" }])}>
          <Plus aria-hidden className="size-4" /> Add deduction <span className="sr-only">for {employeeName}</span>
        </Button>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="h-11" disabled={busy}>
          Save <span className="sr-only">{employeeName}&apos;s pay</span>
        </Button>
        <Button type="button" variant="ghost" className={`h-11 ${OUTLINE}`} onClick={remove}>
          Remove <span className="sr-only">{employeeName}</span> from this payroll
        </Button>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    </form>
  );
}

export function AddLineForm({ runId, employees }: { runId: string; employees: { id: string; name: string }[] }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  if (!employees.length) return null;
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const employeeId = String(new FormData(event.currentTarget).get("employeeId") ?? "");
        const error = await send(`/api/household/payroll/${runId}/lines`, "POST", { employeeId });
        setMessage(error ?? "");
        if (!error) router.refresh();
      }}
    >
      <label className="block text-sm">
        Add someone not included
        <select className={FIELD} name="employeeId">
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="ghost" className={`h-11 ${OUTLINE}`}>
        <Plus aria-hidden className="size-4" /> Add to payroll
      </Button>
      {message && (
        <p role="status" className="basis-full text-sm">
          {message}
        </p>
      )}
    </form>
  );
}

/** Emails this month's payroll report, with the PDF attached, to the address you sign in with. */
export function EmailReportButton({ month }: { month: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendReport() {
    setBusy(true);
    setMessage("Sending…");
    const response = await fetch("/api/household/payroll/report/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ month }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setBusy(false);
    setMessage(response?.ok ? `Report sent to ${data?.to ?? "your email"}.` : (data?.error ?? "Couldn't send the report. Please try again."));
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" className={`h-11 ${OUTLINE}`} onClick={sendReport} disabled={busy}>
        <Mail aria-hidden className="size-4" /> Email report
      </Button>
      <p role="status" className="text-sm text-dim">
        {message}
      </p>
    </div>
  );
}
