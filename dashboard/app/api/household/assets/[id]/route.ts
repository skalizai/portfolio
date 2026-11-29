import { requireApiSession } from "@/lib/auth";
import { AssetInputSchema, removeAsset, updateAsset } from "@/lib/household/assets";
import { readFormWithFile, resultResponse } from "@/lib/household/forms";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const form = await readFormWithFile(request, AssetInputSchema, "file");
  if (!form.ok) return form.response;
  return resultResponse(await updateAsset((await params).id, form.data, form.fileId));
}

export async function DELETE(_request: Request, { params }: Context) {
  const denied = await requireApiSession();
  if (denied) return denied;
  return resultResponse(await removeAsset((await params).id));
}
