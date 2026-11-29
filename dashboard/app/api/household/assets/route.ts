import { requireApiSession } from "@/lib/auth";
import { AssetInputSchema, createAsset } from "@/lib/household/assets";
import { readFormWithFile, resultResponse } from "@/lib/household/forms";

/** Adds an asset, with an optional photo or document (PDF or image, up to 5 MB). */
export async function POST(request: Request) {
  const denied = await requireApiSession();
  if (denied) return denied;
  const form = await readFormWithFile(request, AssetInputSchema, "file");
  if (!form.ok) return form.response;
  return resultResponse(await createAsset(form.data, form.fileId), true);
}
