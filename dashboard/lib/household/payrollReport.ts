import { db } from "@/lib/db";
import { round2, sum, ZERO } from "@/lib/household/money";
import { advanceBalance, type Deduction, type Earning } from "@/lib/household/payroll-calc";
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
  status: "Draft" | "Approved" | "Paid";
  household: { name: string; address: string };
  /** You, and your wife, who hands out the cash. Empty when they aren't in Family. */
  owner: string;
  wife: string;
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

  const [settings, family, advances] = await Promise.all([
    db().householdSettings.findUnique({ where: { id: "default" } }),
    db().familyMember.findMany({ where: { deletedAt: null, relationship: { in: ["SELF", "WIFE"] } }, select: { fullName: true, relationship: true }, orderBy: { createdAt: "asc" } }),
    db().advance.findMany({ where: { deletedAt: null, employeeId: { in: run.lines.map((l) => l.employeeId) } }, include: { installments: true } }),
  ]);

  const rows = run.lines.map((line): PayrollReportRow => {
    const deductions = line.deductions as Deduction[];
    const owed = sum(advances.filter((a) => a.employeeId === line.employeeId).map((a) => advanceBalance(a.amount, a.installments).outstanding));
    // A paid run has already marked this month's repayment as paid; otherwise take it off here.
    const thisMonth = run.status === "PAID" ? ZERO : sum(deductions.filter((d) => d.kind === "ADVANCE").map((d) => d.amount));
    const pending = owed.minus(thisMonth);
    return {
      name: line.employee.fullName,
      role: line.employee.role,
      paidBy: line.employee.paymentMethod === "BANK_TRANSFER" ? "Bank transfer" : "Cash",
      earnings: [
        { label: "Basic salary", amount: line.basic.toFixed(2) },
        ...(line.allowances as { name: string; amount: string }[]).map((a) => ({ label: a.name, amount: a.amount })),
        ...(line.earnings as Earning[]).map((e) => ({ label: e.label, amount: e.amount })),
      ],
      deductions: deductions.map((d) => ({ label: d.label, amount: d.amount })),
      gross: line.gross.toFixed(2),
      totalDeductions: line.totalDeductions.toFixed(2),
      net: line.net.toFixed(2),
      advancePending: round2(pending.lt(0) ? ZERO : pending).toFixed(2),
    };
  });

  const total = (pick: (r: PayrollReportRow) => string, only?: PayrollReportRow["paidBy"]) =>
    round2(sum(rows.filter((r) => !only || r.paidBy === only).map(pick))).toFixed(2);

  return {
    month,
    status: STATUS[run.status],
    household: { name: settings?.employerName ?? "", address: settings?.address ?? "" },
    owner: family.find((m) => m.relationship === "SELF")?.fullName ?? "",
    wife: family.find((m) => m.relationship === "WIFE")?.fullName ?? "",
    payment: run.status === "PAID" && run.paidAt ? { date: run.paidAt.toISOString().slice(0, 10), method: run.paidMethod, reference: run.reference } : null,
    generatedAt: now.toISOString(),
    rows,
    totals: {
      gross: total((r) => r.gross),
      deductions: total((r) => r.totalDeductions),
      net: total((r) => r.net),
      advancePending: total((r) => r.advancePending),
      cash: total((r) => r.net, "Cash"),
      bank: total((r) => r.net, "Bank transfer"),
    },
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
    subject: `Payroll report · ${period} · ${rupees(report.totals.net)} net to pay`,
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
