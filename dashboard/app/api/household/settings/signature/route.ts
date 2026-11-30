import { requireApiSession } from "@/lib/auth";
import { removeSignature, saveSignature } from "@/lib/household/settings";

/** Sets or replaces your signature for payroll reports. */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Draw your signature or choose a photo of it." }, { status: 400 });
  const saved = await saveSignature(file);
  return saved.ok ? Response.json({ id: saved.id }, { status: 201 }) : Response.json({ error: saved.error }, { status: 400 });
}

export async function DELETE() {
  const denied = await requireApiSession();
  if (denied) return denied;
  await removeSignature();
  return Response.json({ ok: true });
}
