import { requireApiSession } from "@/lib/auth";
import { readFormWithFile, resultResponse } from "@/lib/household/forms";
import { LoanInputSchema, removeLoan, updateLoan } from "@/lib/household/loans";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const form = await readFormWithFile(request, LoanInputSchema, "file");
  if (!form.ok) return form.response;
  return resultResponse(await updateLoan((await params).id, form.data, form.fileId));
}

export async function DELETE(_request: Request, { params }: Context) {
  const denied = await requireApiSession();
  if (denied) return denied;
  return resultResponse(await removeLoan((await params).id));
}
