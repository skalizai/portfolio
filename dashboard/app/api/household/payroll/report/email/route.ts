import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { isMonth } from "@/lib/household/money";
import { emailPayrollReport } from "@/lib/household/payrollReport";
import { maskEmail } from "@/lib/security/email";

export const maxDuration = 30;

/** Emails a month's payroll report, PDF attached, to the address you sign in with. */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const body = z.object({ month: z.string() }).safeParse(await request.json().catch(() => null));
  if (!body.success || !isMonth(body.data.month)) return Response.json({ error: "Choose a month." }, { status: 400 });
  const result = await emailPayrollReport(body.data.month);
  return result.ok ? Response.json({ ok: true, to: maskEmail(result.to) }) : Response.json({ error: result.error }, { status: result.status });
}
