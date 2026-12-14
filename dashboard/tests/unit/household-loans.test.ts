import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PORT = 5557;

let server: PGLiteSocketServer;
let pg: PGlite;
let db: typeof import("@/lib/db").db;
let loans: typeof import("@/lib/household/loans");

const lend = (overrides: Partial<import("@/lib/household/loans").LoanInput> = {}) =>
  loans.createLoan({ borrower: "Imran", phone: "", currency: "PKR", amount: "50000", lentOn: "2026-10-01", reason: "Wedding", notes: "", ...overrides });

beforeAll(async () => {
  pg = await PGlite.create();
  const dirs = readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const dir of dirs) await pg.exec(readFileSync(`prisma/migrations/${dir}/migration.sql`, "utf8"));
  server = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1", maxConnections: 20 });
  await server.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres?sslmode=disable`;
  ({ db } = await import("@/lib/db"));
  loans = await import("@/lib/household/loans");
});

afterAll(async () => {
  await db().$disconnect();
  await server.stop();
  await pg.close();
});

beforeEach(async () => {
  await pg.exec('TRUNCATE "household"."LoanRepayment", "household"."Loan", "household"."HouseholdAuditLog" CASCADE');
});

describe("money owed to you", () => {
  it("works out what's left from the repayments, and won't take more than is owed", async () => {
    const { id } = await lend();
    expect(await loans.addRepayment(id, { paidOn: "2026-11-01", amount: "20000", note: "cash" })).toMatchObject({ ok: true });
    expect(await loans.addRepayment(id, { paidOn: "2026-11-15", amount: "40000", note: "" })).toMatchObject({ ok: false, status: 400, error: expect.stringContaining("30000.00 PKR") });
    expect(await loans.addRepayment(id, { paidOn: "2026-09-01", amount: "100", note: "" })).toMatchObject({ ok: false, error: expect.stringContaining("before") });

    const loan = (await loans.getLoan(id))!;
    expect(loans.loanBalance(loan, loan.repayments)).toMatchObject({ status: "OPEN" });
    expect(loans.loanBalance(loan, loan.repayments).outstanding.toFixed(2)).toBe("30000.00");

    expect((await loans.addRepayment(id, { paidOn: "2026-12-01", amount: "30000", note: "" })).ok).toBe(true);
    const done = (await loans.getLoan(id))!;
    expect(loans.loanBalance(done, done.repayments).status).toBe("REPAID");
  });

  it("adds up what each currency is owed, and counts each person once", async () => {
    const a = await lend();
    await lend({ amount: "10000" });
    await lend({ borrower: "Bilal", currency: "AED", amount: "2000" });
    await loans.addRepayment(a.id, { paidOn: "2026-11-01", amount: "5000", note: "" });
    const totals = loans.owedTotals(await loans.listLoans());
    expect(totals.pkr.toFixed(2)).toBe("55000.00");
    expect(totals.aed.toFixed(2)).toBe("2000.00");
    expect(totals.people).toBe(2);
  });

  it("writes off what's left, stops counting it, and can undo that", async () => {
    const { id } = await lend();
    await loans.addRepayment(id, { paidOn: "2026-11-01", amount: "10000", note: "" });
    expect(await loans.writeOffLoan(id)).toEqual({ ok: true });
    let loan = (await loans.getLoan(id))!;
    expect(loans.loanBalance(loan, loan.repayments)).toMatchObject({ status: "WRITTEN_OFF" });
    expect(loans.loanBalance(loan, loan.repayments).writtenOff.toFixed(2)).toBe("40000.00");
    expect(loans.owedTotals(await loans.listLoans()).pkr.toFixed(2)).toBe("0.00");
    expect(await loans.addRepayment(id, { paidOn: "2026-11-02", amount: "100", note: "" })).toMatchObject({ ok: false, status: 409 });

    expect(await loans.writeOffLoan(id, true)).toEqual({ ok: true });
    loan = (await loans.getLoan(id))!;
    expect(loans.loanBalance(loan, loan.repayments).outstanding.toFixed(2)).toBe("40000.00");
  });

  it("marks a loan paid off with a final payment, lets go of the rest, and can undo that", async () => {
    const { id } = await lend();
    await loans.addRepayment(id, { paidOn: "2026-11-01", amount: "10000", note: "" });
    expect(await loans.payOffLoan(id, { paidOn: "2026-12-01", amount: "50000", note: "" })).toMatchObject({ ok: false, status: 400 });
    expect(await loans.payOffLoan(id, { paidOn: "2026-12-01", amount: "35000", note: "settled" })).toEqual({ ok: true });
    let loan = (await loans.getLoan(id))!;
    let balance = loans.loanBalance(loan, loan.repayments);
    expect(balance.status).toBe("PAID_OFF");
    expect(balance.repaid.toFixed(2)).toBe("45000.00");
    expect(balance.letGo.toFixed(2)).toBe("5000.00");
    expect(balance.outstanding.toFixed(2)).toBe("0.00");
    expect(loans.owedTotals(await loans.listLoans()).pkr.toFixed(2)).toBe("0.00");
    expect(await loans.addRepayment(id, { paidOn: "2026-12-02", amount: "100", note: "" })).toMatchObject({ ok: false, status: 409 });
    expect(await loans.writeOffLoan(id)).toMatchObject({ ok: false, status: 409 });

    expect(await loans.undoPayOff(id)).toEqual({ ok: true });
    loan = (await loans.getLoan(id))!;
    balance = loans.loanBalance(loan, loan.repayments);
    expect(balance.status).toBe("OPEN");
    expect(balance.outstanding.toFixed(2)).toBe("40000.00");

    // Paying off in full, then removing that final payment, reopens it too.
    await loans.payOffLoan(id, { paidOn: "2026-12-01", amount: "40000", note: "" });
    loan = (await loans.getLoan(id))!;
    expect(loans.loanBalance(loan, loan.repayments).status).toBe("REPAID");
    const final = loan.repayments.find((r) => r.payoff)!;
    expect(await loans.removeRepayment(final.id)).toEqual({ ok: true });
    loan = (await loans.getLoan(id))!;
    expect(loan.paidOffAt).toBeNull();
    expect(loans.loanBalance(loan, loan.repayments).status).toBe("OPEN");
  });

  it("won't lower the amount below what's been repaid, and logs every change", async () => {
    const { id } = await lend();
    const repayment = await loans.addRepayment(id, { paidOn: "2026-11-01", amount: "20000", note: "" });
    expect(await loans.updateLoan(id, { borrower: "Imran", phone: "", currency: "PKR", amount: "15000", lentOn: "2026-10-01", reason: "", notes: "" })).toMatchObject({ ok: false, status: 400 });
    if (!repayment.ok) throw new Error(repayment.error);
    expect(await loans.removeRepayment(repayment.id)).toEqual({ ok: true });
    expect(await loans.removeLoan(id)).toEqual({ ok: true });
    expect(await loans.listLoans()).toHaveLength(0);
    const actions = (await db().householdAuditLog.findMany({ orderBy: { at: "asc" } })).map((l) => `${l.entity}:${l.action}`);
    expect(actions).toEqual(["Loan:create", "LoanRepayment:create", "LoanRepayment:delete", "Loan:delete"]);
  });

  it("flags open loans past their agreed date", () => {
    const today = new Date("2026-12-05T10:00:00Z");
    expect(loans.isOverdue({ dueOn: new Date("2026-12-04T00:00:00Z") }, "OPEN", today)).toBe(true);
    expect(loans.isOverdue({ dueOn: new Date("2026-12-05T00:00:00Z") }, "OPEN", today)).toBe(false);
    expect(loans.isOverdue({ dueOn: new Date("2026-12-04T00:00:00Z") }, "REPAID", today)).toBe(false);
    expect(loans.isOverdue({ dueOn: null }, "OPEN", today)).toBe(false);
  });
});
