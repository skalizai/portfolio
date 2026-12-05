import { requireApiSession } from "@/lib/auth";
import { resultResponse } from "@/lib/household/forms";
import { removeRepayment } from "@/lib/household/loans";

/** Removes a repayment recorded by mistake; the audit log keeps it. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ repaymentId: string }> }) {
  const denied = await requireApiSession();
  if (denied) return denied;
  return resultResponse(await removeRepayment((await params).repaymentId));
}
