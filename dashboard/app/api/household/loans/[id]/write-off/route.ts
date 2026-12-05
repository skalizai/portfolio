import { z } from "zod";
import { requireApiSession } from "@/lib/auth";
import { resultResponse } from "@/lib/household/forms";
import { writeOffLoan } from "@/lib/household/loans";

/** Writes off what's left on a loan, or with {undo: true} takes the write-off back. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const body = z.object({ undo: z.boolean().default(false) }).safeParse(await request.json().catch(() => ({})));
  return resultResponse(await writeOffLoan((await params).id, body.success ? body.data.undo : false));
}
