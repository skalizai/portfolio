import { requireApiSession } from "@/lib/auth";
import { isMonth } from "@/lib/household/money";
import { buildPayrollReport, payrollReportFilename } from "@/lib/household/payrollReport";

export const maxDuration = 30;

/** A month's payroll report as a PDF. Opens in the browser, or downloads with ?download. */
export async function GET(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const url = new URL(request.url);
  const month = url.searchParams.get("month") ?? "";
  if (!isMonth(month)) return Response.json({ error: "Choose a month." }, { status: 400 });
  const report = await buildPayrollReport(month);
  if (!report) return Response.json({ error: "No payroll for that month." }, { status: 404 });

  // Loaded here so the PDF library is only pulled in when a report is actually made.
  const { renderPayrollReportPdf } = await import("@/lib/household/payrollReportPdf");
  const pdf = await renderPayrollReportPdf(report);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${url.searchParams.has("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(payrollReportFilename(month))}`,
      "cache-control": "private, no-store",
    },
  });
}
