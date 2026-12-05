"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

const FIELD = "mt-1 h-11 w-full rounded-xl border border-line-strong bg-bg px-3 text-sm text-txt";
const FILE = "mt-1 block w-full text-sm file:mr-3 file:h-11 file:rounded-xl file:border file:border-line-strong file:bg-surface-2 file:px-3 file:text-txt";
const OUTLINE = "border border-line-strong";

export type LoanValues = { borrower: string; phone: string; currency: "AED" | "PKR"; amount: string; lentOn: string; dueOn: string; reason: string; notes: string };

async function errorOf(response: Response | null) {
  const body = await response?.json().catch(() => null);
  return body?.error ?? "Couldn't save that. Please try again.";
}

/** Records money you've lent, or edits the record. */
export function LoanForm({ id, initial, names }: { id?: string; initial: LoanValues; names: string[] }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("Saving…");
    const response = await fetch(id ? `/api/household/loans/${id}` : "/api/household/loans", { method: id ? "PUT" : "POST", body: new FormData(form) }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      setMessage(await errorOf(response));
      return;
    }
    if (id) {
      router.push("/household/owed");
      router.refresh();
      return;
    }
    setMessage("Saved.");
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-sm">
          Who owes you
          <input className={FIELD} name="borrower" required maxLength={120} list="loan-names" placeholder="e.g. Cousin Imran" defaultValue={initial.borrower} />
          <datalist id="loan-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <label className="block text-sm">
          Their phone <span className="text-dim">(optional)</span>
          <input className={FIELD} name="phone" type="tel" maxLength={40} placeholder="e.g. 0300-1234567" defaultValue={initial.phone} />
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <label className="block text-sm">
            Amount lent
            <input className={FIELD} name="amount" required inputMode="decimal" placeholder="e.g. 50000" defaultValue={initial.amount} />
          </label>
          <label className="block text-sm">
            Currency
            <select className={FIELD} name="currency" defaultValue={initial.currency}>
              <option value="PKR">PKR</option>
              <option value="AED">AED</option>
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Date lent
          <input className={FIELD} type="date" name="lentOn" required defaultValue={initial.lentOn} />
        </label>
        <label className="block text-sm">
          To be paid back by <span className="text-dim">(optional)</span>
          <input className={FIELD} type="date" name="dueOn" defaultValue={initial.dueOn} />
        </label>
        <label className="block text-sm">
          What for <span className="text-dim">(optional)</span>
          <input className={FIELD} name="reason" maxLength={200} placeholder="e.g. Wedding, hospital bill" defaultValue={initial.reason} />
        </label>
        <label className="block text-sm sm:col-span-2">
          Notes <span className="text-dim">(optional)</span>
          <input className={FIELD} name="notes" maxLength={1000} placeholder="e.g. paid in cash at home, witness" defaultValue={initial.notes} />
        </label>
        <label className="block text-sm">
          Receipt or note {id ? "(replaces the current one)" : "(optional)"}
          <input className={FILE} type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="h-11 rounded-xl px-6" disabled={busy}>
          {id ? "Save changes" : "Save"}
        </Button>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    </form>
  );
}

/** Records money paid back, defaulting to today and to everything still owed. */
export function RepaymentForm({ loanId, outstanding, currency, borrower }: { loanId: string; outstanding: string; currency: string; borrower: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("Saving…");
    const response = await fetch(`/api/household/loans/${loanId}/repayments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form).entries())),
    }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      setMessage(await errorOf(response));
      return;
    }
    setMessage("Repayment recorded.");
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={submit} aria-label={`Record a repayment from ${borrower}`} className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr_auto] sm:items-end">
      <label className="block text-sm">
        Paid back ({currency})
        <input className={FIELD} name="amount" required inputMode="decimal" defaultValue={outstanding} />
      </label>
      <label className="block text-sm">
        On
        <input className={FIELD} type="date" name="paidOn" required defaultValue={today} />
      </label>
      <label className="block text-sm">
        Note <span className="text-dim">(optional)</span>
        <input className={FIELD} name="note" maxLength={200} placeholder="e.g. cash, bank transfer" />
      </label>
      <Button type="submit" className="h-11" disabled={busy}>
        Record repayment
      </Button>
      {message && (
        <p role="status" className="text-sm sm:col-span-4">
          {message}
        </p>
      )}
    </form>
  );
}

/** Stops counting what's left as owed, or counts it again. */
export function WriteOffButton({ loanId, writtenOff, borrower }: { loanId: string; writtenOff: boolean; borrower: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");

  async function act() {
    const question = writtenOff
      ? `Count what ${borrower} still owes again?`
      : `Write off what ${borrower} still owes? It stops counting in what you're owed, but the record and repayments are kept, and you can undo this.`;
    if (!window.confirm(question)) return;
    const response = await fetch(`/api/household/loans/${loanId}/write-off`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ undo: writtenOff }),
    }).catch(() => null);
    if (!response?.ok) {
      setMessage(await errorOf(response));
      return;
    }
    router.refresh();
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" size="sm" className={OUTLINE} onClick={act}>
        {writtenOff ? "Undo write-off" : "Write off"}
      </Button>
      {message && (
        <span role="status" className="text-xs">
          {message}
        </span>
      )}
    </span>
  );
}
