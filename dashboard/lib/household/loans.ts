import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/household/audit";
import { type Dec, type Num, round2, sum, ZERO } from "@/lib/household/money";

/**
 * Money you've lent to people, such as a friend or relative, in AED or PKR, and what they've
 * paid back. What's still owed is always worked out from the repayments, never typed in.
 */

type Fail = { ok: false; error: string; status: number };

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const amount = (what: string) => z.string().trim().regex(/^\d+(\.\d{1,2})?$/, `Enter the ${what} as a number, like 25000`).refine((v) => Number(v) > 0, `The ${what} must be more than zero`);
const date = (what: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `Enter the ${what}`);

export const LoanInputSchema = z.object({
  borrower: z.string().trim().min(1, "Enter who owes you").max(120),
  phone: z.string().trim().max(40).default(""),
  currency: z.enum(["AED", "PKR"]).default("PKR"),
  amount: amount("amount"),
  lentOn: date("date you lent it"),
  dueOn: z.preprocess(blank, date("date it's due").optional()),
  reason: z.string().trim().max(200).default(""),
  notes: z.string().trim().max(1000).default(""),
});
export type LoanInput = z.infer<typeof LoanInputSchema>;

export const RepaymentInputSchema = z.object({
  paidOn: date("date it was paid"),
  amount: amount("amount repaid"),
  note: z.string().trim().max(200).default(""),
});
export type RepaymentInput = z.infer<typeof RepaymentInputSchema>;

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** What's been repaid and what's left on a loan. A written-off loan has nothing left to collect. */
export function loanBalance(loan: { amount: Num; writtenOffAt?: Date | null }, repayments: { amount: Num }[]) {
  const total = round2(loan.amount);
  const repaid = round2(sum(repayments.map((r) => r.amount)));
  const left = total.minus(repaid);
  const outstanding = loan.writtenOffAt || left.lte(0) ? ZERO : left;
  const status: "OPEN" | "REPAID" | "WRITTEN_OFF" = left.lte(0) ? "REPAID" : loan.writtenOffAt ? "WRITTEN_OFF" : "OPEN";
  return { total, repaid, outstanding, writtenOff: loan.writtenOffAt && left.gt(0) ? left : ZERO, status };
}

/** Open loans past their due date. */
export const isOverdue = (loan: { dueOn: Date | null }, status: string, today = new Date()) =>
  status === "OPEN" && loan.dueOn !== null && loan.dueOn.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());

export async function listLoans() {
  return db().loan.findMany({
    where: { deletedAt: null },
    include: { repayments: { orderBy: { paidOn: "asc" } } },
    orderBy: [{ lentOn: "desc" }, { createdAt: "desc" }],
  });
}

export async function getLoan(id: string) {
  return db().loan.findFirst({ where: { id, deletedAt: null }, include: { repayments: { orderBy: { paidOn: "asc" } } } });
}

/** Totals still owed, by currency, and how many people owe you. */
export function owedTotals(loans: { borrower: string; amount: Dec; currency: string; writtenOffAt: Date | null; repayments: { amount: Dec }[] }[]) {
  const open = loans.map((l) => ({ l, b: loanBalance(l, l.repayments) })).filter(({ b }) => b.outstanding.gt(0));
  const inCurrency = (c: string) => round2(sum(open.filter(({ l }) => l.currency === c).map(({ b }) => b.outstanding)));
  return { aed: inCurrency("AED"), pkr: inCurrency("PKR"), people: new Set(open.map(({ l }) => l.borrower.trim().toLowerCase())).size, open: open.length };
}

function loanData(input: LoanInput) {
  return {
    borrower: input.borrower,
    phone: input.phone,
    currency: input.currency,
    amount: round2(input.amount),
    lentOn: day(input.lentOn),
    dueOn: input.dueOn ? day(input.dueOn) : null,
    reason: input.reason,
    notes: input.notes,
  };
}

export async function createLoan(input: LoanInput, fileId?: string): Promise<{ ok: true; id: string }> {
  const loan = await db().$transaction(async (tx) => {
    const created = await tx.loan.create({ data: { ...loanData(input), fileId: fileId ?? null } });
    await audit(tx, { entity: "Loan", entityId: created.id, action: "create", after: created });
    return created;
  });
  return { ok: true, id: loan.id };
}

export async function updateLoan(id: string, input: LoanInput, fileId?: string): Promise<{ ok: true } | Fail> {
  return db().$transaction(async (tx) => {
    const before = await tx.loan.findFirst({ where: { id, deletedAt: null }, include: { repayments: true } });
    if (!before) return { ok: false as const, error: "That record doesn't exist.", status: 404 };
    const repaid = sum(before.repayments.map((r) => r.amount));
    if (round2(input.amount).lt(repaid)) return { ok: false as const, error: `They've already repaid ${repaid.toFixed(2)}, so the amount can't be less than that.`, status: 400 };
    const after = await tx.loan.update({ where: { id }, data: { ...loanData(input), ...(fileId ? { fileId } : {}) } });
    await audit(tx, { entity: "Loan", entityId: id, action: "update", before, after });
    return { ok: true as const };
  });
}

/** Hides a record entered by mistake; the audit log keeps what it was. */
export async function removeLoan(id: string): Promise<{ ok: true } | Fail> {
  return db().$transaction(async (tx) => {
    const before = await tx.loan.findFirst({ where: { id, deletedAt: null } });
    if (!before) return { ok: false as const, error: "That record doesn't exist.", status: 404 };
    const after = await tx.loan.update({ where: { id }, data: { deletedAt: new Date() } });
    await audit(tx, { entity: "Loan", entityId: id, action: "delete", before, after });
    return { ok: true as const };
  });
}

/** Records money paid back. It can't be more than what's still owed. */
export async function addRepayment(loanId: string, input: RepaymentInput): Promise<{ ok: true; id: string } | Fail> {
  return db().$transaction(async (tx) => {
    const loan = await tx.loan.findFirst({ where: { id: loanId, deletedAt: null }, include: { repayments: true } });
    if (!loan) return { ok: false as const, error: "That record doesn't exist.", status: 404 };
    if (loan.writtenOffAt) return { ok: false as const, error: "This was written off. Take back the write-off first to record a repayment.", status: 409 };
    const { outstanding } = loanBalance(loan, loan.repayments);
    if (round2(input.amount).gt(outstanding)) return { ok: false as const, error: `Only ${outstanding.toFixed(2)} ${loan.currency} is still owed.`, status: 400 };
    if (day(input.paidOn) < loan.lentOn) return { ok: false as const, error: "A repayment can't be dated before the money was lent.", status: 400 };
    const repayment = await tx.loanRepayment.create({ data: { loanId, paidOn: day(input.paidOn), amount: round2(input.amount), note: input.note } });
    await audit(tx, { entity: "LoanRepayment", entityId: repayment.id, action: "create", after: repayment });
    return { ok: true as const, id: repayment.id };
  });
}

export async function removeRepayment(id: string): Promise<{ ok: true } | Fail> {
  return db().$transaction(async (tx) => {
    const before = await tx.loanRepayment.findUnique({ where: { id } });
    if (!before) return { ok: false as const, error: "That repayment doesn't exist.", status: 404 };
    await tx.loanRepayment.delete({ where: { id } });
    await audit(tx, { entity: "LoanRepayment", entityId: id, action: "delete", before });
    return { ok: true as const };
  });
}

/** Stops counting what's left as owed (or, with `undo`, counts it again). Repayments are kept. */
export async function writeOffLoan(id: string, undo = false): Promise<{ ok: true } | Fail> {
  return db().$transaction(async (tx) => {
    const before = await tx.loan.findFirst({ where: { id, deletedAt: null }, include: { repayments: true } });
    if (!before) return { ok: false as const, error: "That record doesn't exist.", status: 404 };
    if (!undo && loanBalance(before, before.repayments).outstanding.lte(0)) return { ok: false as const, error: "Nothing is left to write off.", status: 409 };
    const after = await tx.loan.update({ where: { id }, data: { writtenOffAt: undo ? null : new Date() } });
    await audit(tx, { entity: "Loan", entityId: id, action: undo ? "undo-write-off" : "write-off", before, after });
    return { ok: true as const };
  });
}
