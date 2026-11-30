import { requireApiSession } from "@/lib/auth";
import { isMonth } from "@/lib/household/money";
import { buildPreviewReport } from "@/lib/household/payrollReport";

export const maxDuration = 30;

/**
 * A preview of a month's payroll report before it's run, for everyone payable or only the staff in
 * ?ids=a,b,c. Nothing is saved. Opens in the browser.
 */
export async function GET(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const url = new URL(request.url);
  const month = url.searchParams.get("month") ?? "";
  if (!isMonth(month)) return Response.json({ error: "Choose a month." }, { status: 400 });
  const ids = url.searchParams.get("ids");
  const employeeIds = ids === null ? undefined : ids.split(",").filter(Boolean).slice(0, 500);
  if (employeeIds?.length === 0) return Response.json({ error: "Choose at least one employee." }, { status: 400 });

  const report = await buildPreviewReport(month, employeeIds);
  const { renderPayrollReportPdf } = await import("@/lib/household/payrollReportPdf");
  const pdf = await renderPayrollReportPdf(report);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(`Payroll preview ${month}.pdf`)}`,
      "cache-control": "private, no-store",
    },
  });
}
