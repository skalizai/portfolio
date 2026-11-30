import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/household/audit";
import { saveUpload } from "@/lib/household/files";

export const SettingsInputSchema = z.object({
  employerName: z.string().trim().min(1, "Enter your household or employer name").max(120),
  address: z.string().trim().max(300).default(""),
  defaultPkrPerAed: z
    .string()
    .trim()
    .regex(/^\d+(\.\d+)?$/, "The exchange rate must be a number, like 76.25")
    .refine((value) => Number(value) > 0, "The exchange rate must be above zero"),
  payrollDay: z.coerce.number().int().min(1, "Choose a day from 1 to 28").max(28, "Choose a day from 1 to 28"),
  expiryAlertDays: z.coerce.number().int().min(1, "Choose 1 to 365 days").max(365, "Choose 1 to 365 days"),
});

/** The single settings row, created with defaults if it's somehow missing. */
export async function getHouseholdSettings() {
  // A plain read; the row is only written in the rare case it's missing.
  return (await db().householdSettings.findUnique({ where: { id: "default" } })) ?? db().householdSettings.create({ data: { id: "default" } });
}

export async function saveHouseholdSettings(input: z.infer<typeof SettingsInputSchema>) {
  return db().$transaction(async (tx) => {
    const before = await tx.householdSettings.upsert({ where: { id: "default" }, create: { id: "default" }, update: {} });
    const after = await tx.householdSettings.update({ where: { id: "default" }, data: input });
    await audit(tx, { entity: "Settings", entityId: "default", action: "update", before, after });
    return after;
  });
}

/** Saves your signature (PNG or JPEG, drawn or a photo) for payroll reports, replacing any earlier one. */
export async function saveSignature(file: File): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (file.type !== "image/png" && file.type !== "image/jpeg") return { ok: false, error: "Please draw your signature, or choose a PNG or JPEG photo of it." };
  const saved = await saveUpload(file);
  if (!saved.ok) return saved;
  const settings = await getHouseholdSettings();
  await db().$transaction(async (tx) => {
    await tx.householdSettings.update({ where: { id: "default" }, data: { signatureFileId: saved.id } });
    if (settings.signatureFileId) await tx.storedFile.deleteMany({ where: { id: settings.signatureFileId } });
    await audit(tx, { entity: "Settings", entityId: "default", action: "update", before: { signatureFileId: settings.signatureFileId }, after: { signatureFileId: saved.id } });
  });
  return { ok: true, id: saved.id };
}

/** Removes your signature, so reports go back to a blank line to sign on. */
export async function removeSignature(): Promise<void> {
  const settings = await getHouseholdSettings();
  if (!settings.signatureFileId) return;
  await db().$transaction(async (tx) => {
    await tx.householdSettings.update({ where: { id: "default" }, data: { signatureFileId: null } });
    await tx.storedFile.deleteMany({ where: { id: settings.signatureFileId! } });
    await audit(tx, { entity: "Settings", entityId: "default", action: "update", before: { signatureFileId: settings.signatureFileId }, after: { signatureFileId: null } });
  });
}
