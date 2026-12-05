import { requireApiSession } from "@/lib/auth";
import { readFormWithFile, resultResponse } from "@/lib/household/forms";
import { createLoan, LoanInputSchema } from "@/lib/household/loans";

/** Records money you've lent, with an optional photo of a receipt or note (PDF or image, up to 5 MB). */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const form = await readFormWithFile(request, LoanInputSchema, "file");
  if (!form.ok) return form.response;
  return resultResponse(await createLoan(form.data, form.fileId), true);
}
