import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const PORT = 5550;

let server: PGLiteSocketServer;
let pg: PGlite;
let db: typeof import("@/lib/db").db;
let payroll: typeof import("@/lib/household/payroll");
let advances: typeof import("@/lib/household/advances");

async function addEmployee(name: string, basic: string, status: "ACTIVE" | "ON_LEAVE" | "LEFT" = "ACTIVE") {
  return db().employee.create({ data: { fullName: name, role: "Maid", joiningDate: new Date("2024-01-01T00:00:00Z"), basicSalary: basic, status, allowances: { create: [{ name: "Food", amount: "3000" }] } } });
}

beforeAll(async () => {
  pg = await PGlite.create();
  const dirs = readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const dir of dirs) await pg.exec(readFileSync(`prisma/migrations/${dir}/migration.sql`, "utf8"));
  server = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1", maxConnections: 20 });
  await server.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres?sslmode=disable`;
  ({ db } = await import("@/lib/db"));
  payroll = await import("@/lib/household/payroll");
  advances = await import("@/lib/household/advances");
});

afterAll(async () => {
  await db().$disconnect();
  await server.stop();
  await pg.close();
});

beforeEach(async () => {
  await pg.exec('TRUNCATE "household"."Payslip", "household"."PayrollLine", "household"."PayrollRun", "household"."AdvanceInstallment", "household"."Advance", "household"."EmployeeAllowance", "household"."Employee", "household"."HouseholdAuditLog" CASCADE');
});

describe("payroll runs", () => {
  it("prepares active staff with allowances and this month's advance installment deducted", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    await addEmployee("Aslam", "40000", "ON_LEAVE");
    await addEmployee("Gone", "30000", "LEFT");
    const advance = await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "20000", reason: "Medical", plan: "FIXED_MONTHLY", perMonth: "5000" });
    expect(advance.ok).toBe(true);

    const run = await payroll.prepareRun("2026-11");
    expect(run.ok).toBe(true);
    const prepared = (await payroll.getRun("2026-11"))!;
    expect(prepared.lines.map((l) => l.employee.fullName)).toEqual(["Aslam", "Shazia"]);
    const line = prepared.lines.find((l) => l.employee.fullName === "Shazia")!;
    expect(line.gross.toFixed(2)).toBe("38000.00");
    expect(line.totalDeductions.toFixed(2)).toBe("5000.00");
    expect(line.net.toFixed(2)).toBe("33000.00");
    expect(prepared.totalNet.toFixed(2)).toBe("76000.00");
  });

  it("runs only for the chosen staff when some are picked", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    await addEmployee("Aslam", "40000");
    expect((await payroll.listPayableEmployees()).map((e) => e.fullName)).toEqual(["Aslam", "Shazia"]);

    expect(await payroll.prepareRun("2026-11", { employeeIds: [] })).toMatchObject({ ok: false, status: 400, error: "Choose at least one employee." });
    expect(await payroll.prepareRun("2026-11", { employeeIds: [shazia.id, "missing"] })).toMatchObject({ ok: false, status: 400 });
    expect(await payroll.getRun("2026-11")).toBeNull();

    expect((await payroll.prepareRun("2026-11", { employeeIds: [shazia.id] })).ok).toBe(true);
    const run = (await payroll.getRun("2026-11"))!;
    expect(run.lines.map((l) => l.employee.fullName)).toEqual(["Shazia"]);
    expect(run.totalNet.toFixed(2)).toBe("38000.00");
  });

  it("allows only one run per month", async () => {
    await addEmployee("Shazia", "35000");
    expect((await payroll.prepareRun("2026-11")).ok).toBe(true);
    expect(await payroll.prepareRun("2026-11")).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already exists") });
    expect(await payroll.prepareRun("2026-13")).toMatchObject({ ok: false, status: 400 });
  });

  it("works out unpaid leave and extra lines, and recomputes the totals", async () => {
    await addEmployee("Shazia", "36000");
    await payroll.prepareRun("2026-11");
    const line = (await payroll.getRun("2026-11"))!.lines[0]!;
    const saved = await payroll.updateLine(line.id, {
      earnings: [{ kind: "EID_GIFT", label: "Eid gift", amount: "5000" }],
      unpaidDays: "2",
      otherDeductions: [{ label: "Phone bill", amount: "800" }],
    });
    expect(saved.ok).toBe(true);
    const run = (await payroll.getRun("2026-11"))!;
    // 36,000 + 3,000 + 5,000 = 44,000; unpaid 2 x 1,200 = 2,400; plus 800.
    expect(run.lines[0]!.gross.toFixed(2)).toBe("44000.00");
    expect(run.lines[0]!.totalDeductions.toFixed(2)).toBe("3200.00");
    expect(run.totalNet.toFixed(2)).toBe("40800.00");
  });

  it("locks approved and paid runs, and reopening unlocks them with a logged reason", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "10000", reason: "", plan: "ONE_TIME" });
    await payroll.prepareRun("2026-11");
    const run = (await payroll.getRun("2026-11"))!;
    const lineId = run.lines[0]!.id;

    expect((await payroll.approveRun(run.id)).ok).toBe(true);
    expect(await payroll.updateLine(lineId, { earnings: [], unpaidDays: "1", otherDeductions: [] })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("locked") });
    expect(await payroll.removeLine(lineId)).toMatchObject({ ok: false, status: 409 });
    const installment = await db().advanceInstallment.findFirstOrThrow();
    expect(await advances.changeInstallment(installment.id, "0", "skip")).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Reopen") });

    expect((await payroll.payRun(run.id, { paidAt: "2026-11-28", method: "Cash", reference: "" })).ok).toBe(true);
    expect(await db().advanceInstallment.findFirstOrThrow()).toMatchObject({ status: "PAID", payrollLineId: lineId });
    expect((await db().advance.findFirstOrThrow()).status).toBe("CLOSED");
    const payslip = await db().payslip.findFirstOrThrow();
    expect(payslip.snapshot).toMatchObject({ currency: "PKR", net: "28000.00", advanceOutstanding: "0.00", deductions: [{ label: "Advance repayment", amount: "10000.00" }] });
    expect(await payroll.updateLine(lineId, { earnings: [], unpaidDays: "0", otherDeductions: [] })).toMatchObject({ ok: false, status: 409 });

    expect(await payroll.reopenRun(run.id, "")).toMatchObject({ ok: false, status: 400 });
    expect((await payroll.reopenRun(run.id, "Forgot the Eid gift")).ok).toBe(true);
    expect(await db().advanceInstallment.findFirstOrThrow()).toMatchObject({ status: "DUE", payrollLineId: null });
    expect((await db().advance.findFirstOrThrow()).status).toBe("OPEN");
    expect(await db().payslip.count()).toBe(0);
    expect((await payroll.updateLine(lineId, { earnings: [{ kind: "EID_GIFT", label: "Eid gift", amount: "2000" }], unpaidDays: "0", otherDeductions: [] })).ok).toBe(true);

    const log = await db().householdAuditLog.findMany({ where: { entity: "PayrollRun" }, orderBy: { at: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["create", "approve", "pay", "reopen"]);
    expect(log.at(-1)!.after).toMatchObject({ reason: "Forgot the Eid gift" });
  });

  it("deletes a draft so the month can be run again, but not an approved or paid run until it's reopened", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "10000", reason: "Medical", plan: "FIXED_MONTHLY", perMonth: "5000" });
    const run = await payroll.prepareRun("2026-11");
    if (!run.ok) throw new Error(run.error);

    expect(await payroll.deleteRun(run.id)).toEqual({ ok: true });
    expect(await payroll.getRun("2026-11")).toBeNull();
    expect(await db().payrollLine.count()).toBe(0);
    expect(await db().advanceInstallment.count({ where: { status: "DUE" } })).toBe(2);
    expect(await db().householdAuditLog.count({ where: { entity: "PayrollRun", action: "delete" } })).toBe(1);
    expect(await payroll.deleteRun(run.id)).toMatchObject({ ok: false, status: 404 });

    const again = await payroll.prepareRun("2026-11");
    if (!again.ok) throw new Error(again.error);
    await payroll.approveRun(again.id);
    await payroll.payRun(again.id, { paidAt: "2026-11-28", method: "Cash", reference: "" });
    expect(await payroll.deleteRun(again.id)).toMatchObject({ ok: false, status: 409 });
    expect(await db().payslip.count()).toBe(1);

    await payroll.reopenRun(again.id, "Paid the wrong month");
    expect(await payroll.deleteRun(again.id)).toEqual({ ok: true });
    expect(await db().advanceInstallment.count({ where: { status: "DUE" } })).toBe(2);
    expect(await db().payslip.count()).toBe(0);
  });

  it("caps an advance at the pay, but won't approve when typed-in deductions exceed it", async () => {
    const shazia = await addEmployee("Shazia", "10000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "50000", reason: "", plan: "ONE_TIME" });
    await payroll.prepareRun("2026-11");
    const run = (await payroll.getRun("2026-11"))!;
    expect(run.lines[0]!.net.toFixed(2)).toBe("0.00");
    expect(run.lines[0]!.totalDeductions.toFixed(2)).toBe("13000.00");

    await payroll.updateLine(run.lines[0]!.id, { earnings: [], unpaidDays: "0", otherDeductions: [{ label: "Broken phone", amount: "20000" }] });
    expect(await payroll.approveRun(run.id)).toMatchObject({ ok: false, error: expect.stringContaining("more than their pay") });
  });
});

describe("advances and the draft payroll", () => {
  it("skipping a month in a draft run updates it straight away, and moves the repayment to the end", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "10000", reason: "", plan: "FIXED_MONTHLY", perMonth: "5000" });
    await payroll.prepareRun("2026-11");
    const november = await db().advanceInstallment.findFirstOrThrow({ where: { month: "2026-11" } });

    expect((await advances.changeInstallment(november.id, "0", "Short month")).ok).toBe(true);
    const run = (await payroll.getRun("2026-11"))!;
    expect(run.lines[0]!.net.toFixed(2)).toBe("38000.00");
    const schedule = await db().advanceInstallment.findMany({ orderBy: { month: "asc" } });
    expect(schedule.map((i) => `${i.month} ${i.amount.toFixed(2)} ${i.status}`)).toEqual(["2026-11 5000.00 SKIPPED", "2026-12 5000.00 DUE", "2027-01 5000.00 DUE"]);
    expect(schedule[0]!.note).toBe("Short month");
  });

  it("only removes an advance nothing has been repaid on", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    const created = await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "10000", reason: "", plan: "ONE_TIME" });
    expect(created.ok && (await advances.removeAdvance(created.id)).ok).toBe(true);
    expect(await advances.listAdvances()).toEqual([]);
    expect(await db().householdAuditLog.count({ where: { entity: "Advance", action: "delete" } })).toBe(1);
  });
});

describe("changing an advance's monthly amount", () => {
  it("re-plans what's due, leaves an approved month alone and updates draft payroll", async () => {
    const shazia = await addEmployee("Shazia", "35000");
    const created = await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-01", amount: "20000", reason: "Solar plates", plan: "FIXED_MONTHLY", perMonth: "2000", startMonth: "2026-11" });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    await payroll.prepareRun("2026-11");
    const nov = (await payroll.getRun("2026-11"))!;
    expect((await payroll.approveRun(nov.id)).ok).toBe(true);
    await payroll.prepareRun("2026-12");

    const changed = await advances.changeMonthlyAmount(created.id, "5000", "2026-12");
    expect(changed).toEqual({ ok: true });
    const installments = await db().advanceInstallment.findMany({ where: { advanceId: created.id }, orderBy: { month: "asc" } });
    expect(installments.map((i) => `${i.month} ${i.amount.toFixed(0)}`)).toEqual(["2026-11 2000", "2026-12 5000", "2027-01 5000", "2027-02 5000", "2027-03 3000"]);
    const dec = (await payroll.getRun("2026-12"))!;
    expect(dec.lines[0]!.totalDeductions.toFixed(0)).toBe("5000");
    expect(await db().householdAuditLog.count({ where: { entityId: created.id, action: "change-monthly-amount" } })).toBe(1);

    expect(await advances.changeMonthlyAmount(created.id, "5000", "2026-11")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("payroll report", () => {
  beforeEach(async () => {
    await pg.exec('TRUNCATE "household"."FamilyMember" CASCADE');
    process.env.AUTH_ALLOWED_EMAIL = "owner@example.com";
  });

  async function prepared() {
    await db().familyMember.create({ data: { fullName: "Sohail Test", relationship: "SELF" } });
    await db().familyMember.create({ data: { fullName: "Wife Test", relationship: "WIFE" } });
    const shazia = await addEmployee("Shazia", "35000");
    await addEmployee("Aslam", "40000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "20000", reason: "Medical", plan: "FIXED_MONTHLY", perMonth: "5000" });
    const run = await payroll.prepareRun("2026-11");
    if (!run.ok) throw new Error(run.error);
    return run.id;
  }

  it("names you and your wife, lists every deduction, and shows what's still owed after this month", async () => {
    const report = await import("@/lib/household/payrollReport");
    await prepared();
    const draft = (await report.buildPayrollReport("2026-11"))!;
    expect(draft).toMatchObject({ owner: "Sohail Test", wife: "Wife Test", status: "Draft" });
    const shazia = draft.rows.find((r) => r.name === "Shazia")!;
    expect(shazia.deductions).toEqual([{ label: "Advance repayment (Medical)", amount: "5000.00" }]);
    expect(shazia).toMatchObject({ net: "33000.00", advancePending: "15000.00", paidBy: "Cash" });
    expect(draft.rows.find((r) => r.name === "Aslam")!.advancePending).toBe("0.00");
    expect(draft.totals).toMatchObject({ net: "76000.00", cash: "76000.00", advancePending: "15000.00" });
    expect(await report.buildPayrollReport("2026-10")).toBeNull();
  });

  it("doesn't take this month's repayment off twice once payroll is paid", async () => {
    const report = await import("@/lib/household/payrollReport");
    const runId = await prepared();
    await payroll.approveRun(runId);
    await payroll.payRun(runId, { paidAt: "2026-11-28", method: "Cash", reference: "" });
    const paid = (await report.buildPayrollReport("2026-11"))!;
    expect(paid.status).toBe("Paid");
    expect(paid.payment).toMatchObject({ date: "2026-11-28", method: "Cash" });
    expect(paid.rows.find((r) => r.name === "Shazia")!.advancePending).toBe("15000.00");
  });

  it("renders a PDF and emails it to your sign-in address", async () => {
    const report = await import("@/lib/household/payrollReport");
    const { renderPayrollReportPdf } = await import("@/lib/household/payrollReportPdf");
    await prepared();
    const pdf = await renderPayrollReportPdf((await report.buildPayrollReport("2026-11"))!);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");

    const sent: import("@/lib/household/payrollReport").ReportEmail[] = [];
    const result = await report.emailPayrollReport("2026-11", async (email) => {
      sent.push(email);
      return true;
    });
    expect(result).toEqual({ ok: true, to: "owner@example.com" });
    expect(sent[0]!.attachment.filename).toBe("Payroll report 2026-11.pdf");
    expect(sent[0]!.subject).toContain("November 2026");
    expect(sent[0]!.text).toContain("Cash to be handed out by Wife Test.");
    expect(sent[0]!.text).toContain("advance still pending Rs 15,000");

    expect(await report.emailPayrollReport("2026-11", null)).toMatchObject({ ok: false, status: 503 });
    expect(await report.emailPayrollReport("2026-11", async () => false)).toMatchObject({ ok: false, status: 502 });
  });
});

describe("payroll report preview", () => {
  beforeEach(async () => {
    await pg.exec('TRUNCATE "household"."FamilyMember" CASCADE');
  });

  it("shows a month before it's run, for only the ticked staff, and saves nothing", async () => {
    const { buildPreviewReport } = await import("@/lib/household/payrollReport");
    await db().familyMember.create({ data: { fullName: "Wife Test", relationship: "WIFE" } });
    const shazia = await addEmployee("Shazia", "35000");
    await addEmployee("Aslam", "40000");
    await advances.createAdvance({ employeeId: shazia.id, date: "2026-11-05", amount: "20000", reason: "Medical", plan: "FIXED_MONTHLY", perMonth: "5000" });

    const everyone = await buildPreviewReport("2026-11");
    expect(everyone.status).toBe("Preview");
    expect(everyone.wife).toBe("Wife Test");
    expect(everyone.rows.map((r) => r.name)).toEqual(["Aslam", "Shazia"]);
    expect(everyone.totals.net).toBe("76000.00");

    const onlyShazia = await buildPreviewReport("2026-11", [shazia.id]);
    expect(onlyShazia.rows).toHaveLength(1);
    expect(onlyShazia.rows[0]).toMatchObject({ net: "33000.00", deductions: [{ label: "Advance repayment (Medical)", amount: "5000.00" }], advancePending: "15000.00" });

    // Matches what running payroll for real then gives.
    await payroll.prepareRun("2026-11", { employeeIds: [shazia.id] });
    const { buildPayrollReport } = await import("@/lib/household/payrollReport");
    const real = (await buildPayrollReport("2026-11"))!;
    expect(real.rows).toEqual(onlyShazia.rows);
    expect(await db().payrollRun.count()).toBe(1);
  });
});

describe("test runs and your signature", () => {
  // A 1x1 transparent PNG.
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

  beforeEach(async () => {
    await pg.exec('TRUNCATE "household"."FamilyMember", "household"."HouseholdSettings", "household"."StoredFile" CASCADE');
  });

  it("can't approve a test run until it's made the real run", async () => {
    await addEmployee("Shazia", "35000");
    const run = await payroll.prepareRun("2026-11", { test: true });
    if (!run.ok) throw new Error(run.error);
    expect(await payroll.approveRun(run.id)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("test run") });

    const { buildPayrollReport, payrollReportEmailText } = await import("@/lib/household/payrollReport");
    const report = (await buildPayrollReport("2026-11"))!;
    expect(report.status).toBe("Test run");
    expect(payrollReportEmailText(report).subject).toMatch(/^TEST RUN · /);

    expect(await payroll.makeRunReal(run.id)).toEqual({ ok: true });
    expect(await payroll.makeRunReal(run.id)).toMatchObject({ ok: false, status: 409 });
    expect((await payroll.approveRun(run.id)).ok).toBe(true);
    expect((await buildPayrollReport("2026-11"))!.status).toBe("Approved");
  });

  it("puts your saved signature on the report", async () => {
    const settings = await import("@/lib/household/settings");
    const { buildPreviewReport } = await import("@/lib/household/payrollReport");
    const { renderPayrollReportPdf } = await import("@/lib/household/payrollReportPdf");
    await addEmployee("Shazia", "35000");
    expect((await buildPreviewReport("2026-11")).signature).toBeNull();

    expect(await settings.saveSignature(new File([new Uint8Array(PNG)], "sig.webp", { type: "image/webp" }))).toMatchObject({ ok: false });
    const saved = await settings.saveSignature(new File([new Uint8Array(PNG)], "signature.png", { type: "image/png" }));
    expect(saved.ok).toBe(true);
    const report = await buildPreviewReport("2026-11");
    expect(report.signature).toMatch(/^data:image\/png;base64,/);
    const pdf = await renderPayrollReportPdf(report);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");

    // Replacing it keeps only the new file; removing it clears the report.
    await settings.saveSignature(new File([new Uint8Array(PNG)], "signature.png", { type: "image/png" }));
    expect(await db().storedFile.count()).toBe(1);
    await settings.removeSignature();
    expect(await db().storedFile.count()).toBe(0);
    expect((await buildPreviewReport("2026-11")).signature).toBeNull();
  });
});

describe("cleaning a signature photo", () => {
  it("removes the paper, keeps the ink and crops to it", async () => {
    const { cleanSignature } = await import("@/lib/household/signature");
    // 10x10 pale-blue paper with a dark blue 2x3 stroke at (4,3).
    const width = 10, height = 10;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) pixels.set([240, 245, 252, 255], i * 4);
    for (let y = 3; y < 6; y++) for (let x = 4; x < 6; x++) pixels.set([40, 90, 180, 255], (y * width + x) * 4);
    const out = cleanSignature(pixels, width, height)!;
    expect(out.width).toBeLessThan(width);
    expect(out.height).toBeLessThan(height);
    const alphas = Array.from({ length: out.width * out.height }, (_, i) => out.pixels[i * 4 + 3]);
    expect(alphas.filter((a) => a === 255)).toHaveLength(6);
    expect(alphas.filter((a) => a === 0).length).toBe(alphas.length - 6);
    // Plain paper has no signature in it.
    const blank = new Uint8ClampedArray(width * height * 4).fill(250);
    expect(cleanSignature(blank, width, height)).toBeNull();
  });
});

describe("repayments larger than the pay", () => {
  it("never pays below zero, and carries what doesn't fit to next month", async () => {
    const mazhar = await db().employee.create({ data: { fullName: "Mazhar", role: "Driver", joiningDate: new Date("2024-01-01T00:00:00Z"), basicSalary: "28000" } });
    await addEmployee("Shazia", "35000");
    await advances.createAdvance({ employeeId: mazhar.id, date: "2026-11-01", amount: "20000", reason: "For Engagement", plan: "ONE_TIME" });
    await advances.createAdvance({ employeeId: mazhar.id, date: "2026-11-01", amount: "28000", reason: "Marriage Advance", plan: "ONE_TIME" });
    const due = await db().advanceInstallment.findMany({ where: { advance: { employeeId: mazhar.id } } });
    const month = due[0]!.month;

    const run = await payroll.prepareRun(month);
    if (!run.ok) throw new Error(run.error);
    const prepared = (await payroll.getRun(month))!;
    const line = prepared.lines.find((l) => l.employee.fullName === "Mazhar")!;
    expect(line.net.toFixed(2)).toBe("0.00");
    expect(line.totalDeductions.toFixed(2)).toBe("28000.00");
    expect(prepared.totalNet.toFixed(2)).toBe("38000.00");
    const labels = (line.deductions as { label: string; amount: string }[]).map((d) => `${d.label}=${d.amount}`);
    expect(labels).toHaveLength(2);
    expect(labels.join(" | ")).toContain("rest next month");

    const { buildPayrollReport } = await import("@/lib/household/payrollReport");
    expect((await buildPayrollReport(month))!.rows.find((r) => r.name === "Mazhar")!.advancePending).toBe("20000.00");

    expect((await payroll.approveRun(run.id)).ok).toBe(true);
    expect((await payroll.payRun(run.id, { paidAt: `${month}-28`, method: "Cash", reference: "" })).ok).toBe(true);

    const after = await db().advanceInstallment.findMany({ where: { advance: { employeeId: mazhar.id } }, orderBy: [{ month: "asc" }, { status: "asc" }] });
    const paid = after.filter((i) => i.status === "PAID");
    const next = after.filter((i) => i.status === "DUE");
    expect(paid.reduce((t, i) => t + Number(i.amount), 0)).toBe(28000);
    expect(next.reduce((t, i) => t + Number(i.amount), 0)).toBe(20000);
    expect(new Set(next.map((i) => i.month))).toEqual(new Set([(await import("@/lib/household/money")).addMonths(month, 1)]));
    // Nothing is lost: what's repaid plus what's still due is everything he borrowed.
    expect(after.reduce((t, i) => t + Number(i.amount), 0)).toBe(48000);
  });
});
