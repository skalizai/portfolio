import { requireApiSession } from "@/lib/auth";
import { resultResponse } from "@/lib/household/forms";
import { addRepayment, RepaymentInputSchema } from "@/lib/household/loans";

/** Records money paid back on a loan. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const body = RepaymentInputSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: body.error.issues[0]?.message ?? "Please check the repayment" }, { status: 400 });
  return resultResponse(await addRepayment((await params).id, body.data), true);
}
