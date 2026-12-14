import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { resultResponse } from "@/lib/household/forms";
import { payOffLoan, RepaymentInputSchema, undoPayOff } from "@/lib/household/loans";

/** Marks a loan paid off with a final payment {paidOn, amount, note}, or with {undo: true} reopens it. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  if (z.object({ undo: z.literal(true) }).safeParse(body).success) return resultResponse(await undoPayOff(id));
  const input = RepaymentInputSchema.safeParse(body);
  if (!input.success) return Response.json({ error: input.error.issues[0]?.message ?? "Check the payment." }, { status: 400 });
  return resultResponse(await payOffLoan(id, input.data));
}
