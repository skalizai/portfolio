import { db } from "@/lib/db";
import { type Dec, round2, sum, ZERO } from "@/lib/household/money";
import { advanceBalance, computeLine, type Deduction, type Earning } from "@/lib/household/payroll-calc";
import { periodLabel, rupees } from "@/lib/household/payslip";
import { primaryEmail } from "@/lib/security/email";

type Amount = { label: string; amount: string };

export type PayrollReportRow = {
  name: string;
  role: string;
  paidBy: "Cash" | "Bank transfer";
  earnings: Amount[];
  deductions: Amount[];
  gross: string;
  totalDeductions: string;
  net: string;
  /** What's still owed on advances once this month's repayment is taken. */
  advancePending: string;
};

/** One month's payroll as a report to hand out salaries from, with everyone's pay, deductions and what they still owe. */
export type PayrollReport = {
  month: string;
  /** Preview is a month not run yet, worked out from current pay. Test run is a practice run. */
  status: "Preview" | "Test run" | "Draft" | "Approved" | "Paid";
  household: { name: string; address: string };
  /** You, and your wife, who hands out the cash. Empty when they aren't in Family. */
  owner: string;
  wife: string;
  /** Your signature as a data URL, printed above "Checked by". Null when none is set up. */
  signature: string | null;
  payment: { date: string; method: string; reference: string } | null;
  generatedAt: string;
  rows: PayrollReportRow[];
  totals: { gross: string; deductions: string; net: string; advancePending: string; cash: string; bank: string };
};

const STATUS = { DRAFT: "Draft", APPROVED: "Approved", PAID: "Paid" } as const;

export async function buildPayrollReport(month: string, now = new Date()): Promise<PayrollReport | null> {
  const run = await db().payrollRun.findUnique({
    where: { month },
    include: { lines: { include: { employee: { select: { id: true, fullName: true, role: true, paymentMethod: true } } }, orderBy: { employee: { fullName: "asc" } } } },
  });
  if (!run) return null;

  const [heading, owed] = await Promise.all([reportHeading(), owedByEmployee(run.lines.map((l) => l.employeeId))]);

  const rows = run.lines.map((line) => {
    const deductions = line.deductions as Deduction[];
    // A paid run has already marked this month's repayment as paid; otherwise take it off here.
    const thisMonth = run.status === "PAID" ? ZERO : sum(deductions.filter((d) => d.kind === "ADVANCE").map((d) => d.amount));
    return reportRow({
      employee: line.employee,
      earnings: [
        { label: "Basic salary", amount: line.basic.toFixed(2) },
        ...(line.allowances as { name: string; amount: string }[]).map((a) => ({ label: a.name, amount: a.amount })),
        ...(line.earnings as Earning[]).map((e) => ({ label: e.label, amount: e.amount })),
      ],
      deductions,
      gross: line.gross,
      totalDeductions: line.totalDeductions,
      net: line.net,
      pending: (owed.get(line.employeeId) ?? ZERO).minus(thisMonth),
    });
  });

  return {
    month,
    status: run.isTest ? "Test run" : STATUS[run.status],
    ...heading,
    payment: run.status === "PAID" && run.paidAt ? { date: run.paidAt.toISOString().slice(0, 10), method: run.paidMethod, reference: run.reference } : null,
    generatedAt: now.toISOString(),
    rows,
    totals: totalsOf(rows),
  };
}

/**
 * What a month's report would look like if payroll were run now for these staff (or everyone
 * payable), at their current pay with that month's advance repayments. Nothing is saved, so you can
 * check it and fix anything before running payroll.
 */
export async function buildPreviewReport(month: string, employeeIds?: string[], now = new Date()): Promise<PayrollReport> {
  const employees = await db().employee.findMany({
    where: { deletedAt: null, status: { in: ["ACTIVE", "ON_LEAVE"] }, ...(employeeIds ? { id: { in: employeeIds } } : {}) },
    include: { allowances: true },
    orderBy: { fullName: "asc" },
  });
  const ids = employees.map((e) => e.id);
  const [heading, owed, installments] = await Promise.all([
    reportHeading(),
    owedByEmployee(ids),
    db().advanceInstallment.findMany({
      where: { month, status: "DUE", advance: { employeeId: { in: ids }, deletedAt: null } },
      include: { advance: { select: { employeeId: true, date: true, reason: true } } },
      orderBy: { advance: { date: "asc" } },
    }),
  ]);

  const rows = employees.map((employee) => {
    const allowances = employee.allowances.map((a) => ({ name: a.name, amount: a.amount.toFixed(2) }));
    const line = computeLine({
      basic: employee.basicSalary,
      allowances,
      earnings: [],
      unpaidDays: "0",
      installments: installments
        .filter((i) => i.advance.employeeId === employee.id)
        .map((i) => ({ id: i.id, label: `Advance repayment${i.advance.reason ? ` (${i.advance.reason})` : ""}`, amount: i.amount })),
      otherDeductions: [],
    });
    const thisMonth = sum(line.deductions.filter((d) => d.kind === "ADVANCE").map((d) => d.amount));
    return reportRow({
      employee,
      earnings: [{ label: "Basic salary", amount: employee.basicSalary.toFixed(2) }, ...allowances.map((a) => ({ label: a.name, amount: a.amount }))],
      deductions: line.deductions,
      gross: line.gross,
      totalDeductions: line.totalDeductions,
      net: line.net,
      pending: (owed.get(employee.id) ?? ZERO).minus(thisMonth),
    });
  });

  return { month, status: "Preview", ...heading, payment: null, generatedAt: now.toISOString(), rows, totals: totalsOf(rows) };
}

/** The household, you, your wife and your signature, for a report. */
async function reportHeading(): Promise<Pick<PayrollReport, "household" | "owner" | "wife" | "signature">> {
  const [settings, family] = await Promise.all([
    db().householdSettings.findUnique({ where: { id: "default" } }),
    db().familyMember.findMany({ where: { deletedAt: null, relationship: { in: ["SELF", "WIFE"] } }, select: { fullName: true, relationship: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const file = settings?.signatureFileId ? await db().storedFile.findUnique({ where: { id: settings.signatureFileId }, select: { mimeType: true, data: true } }) : null;
  return {
    household: { name: settings?.employerName ?? "", address: settings?.address ?? "" },
    owner: family.find((m) => m.relationship === "SELF")?.fullName ?? "",
    wife: family.find((m) => m.relationship === "WIFE")?.fullName ?? "",
    // The PDF library reads PNG and JPEG only, which is all a signature can be saved as.
    signature: file && SIGNATURE_TYPES.includes(file.mimeType) ? `data:${file.mimeType};base64,${Buffer.from(file.data).toString("base64")}` : null,
  };
}

export const SIGNATURE_TYPES = ["image/png", "image/jpeg"];

/** What each employee still owes on advances, before this month's repayment. */
async function owedByEmployee(employeeIds: string[]): Promise<Map<string, Dec>> {
  const advances = await db().advance.findMany({ where: { deletedAt: null, employeeId: { in: employeeIds } }, include: { installments: true } });
  const owed = new Map<string, Dec>();
  for (const a of advances) owed.set(a.employeeId, (owed.get(a.employeeId) ?? ZERO).plus(advanceBalance(a.amount, a.installments).outstanding));
  return owed;
}

function reportRow(input: {
  employee: { fullName: string; role: string; paymentMethod: string };
  earnings: Amount[];
  deductions: Deduction[];
  gross: Dec;
  totalDeductions: Dec;
  net: Dec;
  pending: Dec;
}): PayrollReportRow {
  return {
    name: input.employee.fullName,
    role: input.employee.role,
    paidBy: input.employee.paymentMethod === "BANK_TRANSFER" ? "Bank transfer" : "Cash",
    earnings: input.earnings,
    deductions: input.deductions.map((d) => ({ label: d.label, amount: d.amount })),
    gross: input.gross.toFixed(2),
    totalDeductions: input.totalDeductions.toFixed(2),
    net: input.net.toFixed(2),
    advancePending: round2(input.pending.lt(0) ? ZERO : input.pending).toFixed(2),
  };
}

function totalsOf(rows: PayrollReportRow[]): PayrollReport["totals"] {
  const total = (pick: (r: PayrollReportRow) => string, only?: PayrollReportRow["paidBy"]) =>
    round2(sum(rows.filter((r) => !only || r.paidBy === only).map(pick))).toFixed(2);
  return {
    gross: total((r) => r.gross),
    deductions: total((r) => r.totalDeductions),
    net: total((r) => r.net),
    advancePending: total((r) => r.advancePending),
    cash: total((r) => r.net, "Cash"),
    bank: total((r) => r.net, "Bank transfer"),
  };
}

/** A safe file name, such as "Payroll report 2026-11.pdf". */
export const payrollReportFilename = (month: string) => `Payroll report ${month}.pdf`;

/** The email's text, so it's readable even without opening the PDF. */
export function payrollReportEmailText(report: PayrollReport): { subject: string; text: string } {
  const period = periodLabel(report.month);
  const lines = report.rows.map((r) => {
    const deductions = r.deductions.length ? r.deductions.map((d) => `${d.label} ${rupees(d.amount)}`).join(", ") : "none";
    const pending = Number(r.advancePending) > 0 ? `; advance still pending ${rupees(r.advancePending)}` : "";
    return `- ${r.name} (${r.role}, ${r.paidBy.toLowerCase()}): net ${rupees(r.net)}. Gross ${rupees(r.gross)}, deductions: ${deductions}${pending}.`;
  });
  const handedOutBy = report.wife ? `\nCash to be handed out by ${report.wife}.` : "";
  return {
    subject: `${report.status === "Test run" ? "TEST RUN · " : ""}Payroll report · ${period} · ${rupees(report.totals.net)} net to pay`,
    text: [
      `Payroll report for ${period} (${report.status}).${handedOutBy}`,
      "",
      `Staff: ${report.rows.length}`,
      `Gross: ${rupees(report.totals.gross)}`,
      `Deductions: ${rupees(report.totals.deductions)}`,
      `Net to pay: ${rupees(report.totals.net)} (cash ${rupees(report.totals.cash)}, bank transfer ${rupees(report.totals.bank)})`,
      `Advances still pending: ${rupees(report.totals.advancePending)}`,
      "",
      ...lines,
      "",
      "The full report is attached as a PDF.",
    ].join("\n"),
  };
}

export type ReportEmail = { to: string; subject: string; text: string; attachment: { filename: string; content: Buffer } };
export type ReportDeliver = (email: ReportEmail) => Promise<boolean>;

/** Resend's shared sender, as for the daily email, which can write to the address the Resend account is registered with. */
const deliverByResend: ReportDeliver = async ({ to, subject, text, attachment }) => {
  const configured = process.env.DIGEST_FROM?.match(/<([^>]+)>/)?.[1] ?? process.env.DIGEST_FROM?.trim();
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: `Sohail-HQ payroll <${configured || "onboarding@resend.dev"}>`,
      to: [to],
      subject,
      text,
      attachments: [{ filename: attachment.filename, content: attachment.content.toString("base64") }],
    }),
  }).catch(() => null);
  return Boolean(response?.ok);
};

/** Emails a month's payroll report, with the PDF attached, to the address you sign in with. */
export async function emailPayrollReport(
  month: string,
  deliver: ReportDeliver | null = process.env.RESEND_API_KEY ? deliverByResend : null,
): Promise<{ ok: true; to: string } | { ok: false; error: string; status: number }> {
  const to = primaryEmail();
  if (!to) return { ok: false, error: "No primary email is set up.", status: 503 };
  if (!deliver) return { ok: false, error: "Email isn't set up on this server.", status: 503 };
  const report = await buildPayrollReport(month);
  if (!report) return { ok: false, error: "No payroll for that month.", status: 404 };

  const { renderPayrollReportPdf } = await import("@/lib/household/payrollReportPdf");
  const pdf = await renderPayrollReportPdf(report);
  const sent = await deliver({ to, ...payrollReportEmailText(report), attachment: { filename: payrollReportFilename(month), content: pdf } });
  return sent ? { ok: true, to } : { ok: false, error: "The email couldn't be sent just now. Please try again in a minute.", status: 502 };
}
