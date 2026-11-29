import { z } from "zod";
import { db } from "@/lib/db";
import { audit } from "@/lib/household/audit";
import { aedFromPkr, D, type Dec, round2, ZERO } from "@/lib/household/money";

/** Things the family owns: a home, a car, a watch. Values are today's estimates, in AED or PKR. */

type Fail = { ok: false; error: string; status: number };

export const ASSET_CATEGORIES = {
  PROPERTY: "Home or land",
  VEHICLE: "Car or vehicle",
  JEWELLERY: "Watch or jewellery",
  ELECTRONICS: "Electronics",
  OTHER: "Other",
} as const;
export type AssetCategory = keyof typeof ASSET_CATEGORIES;
const CATEGORY_KEYS = Object.keys(ASSET_CATEGORIES) as [AssetCategory, ...AssetCategory[]];

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const money = (what: string) => z.preprocess(blank, z.string().trim().regex(/^\d+(\.\d{1,2})?$/, `Enter the ${what} as a number, like 25000`).optional());

export const AssetInputSchema = z.object({
  name: z.string().trim().min(1, "Enter what it is, like Car or Home in Lahore").max(120),
  category: z.enum(CATEGORY_KEYS).default("OTHER"),
  currency: z.enum(["AED", "PKR"]).default("AED"),
  value: money("value"),
  purchasePrice: money("price paid"),
  purchaseDate: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date bought").optional()),
  location: z.string().trim().max(120).default(""),
  ownerId: z.preprocess(blank, z.string().optional()),
  notes: z.string().trim().max(1000).default(""),
});
export type AssetInput = z.infer<typeof AssetInputSchema>;

async function assetData(input: AssetInput) {
  if (input.ownerId) {
    const owner = await db().familyMember.findFirst({ where: { id: input.ownerId, deletedAt: null }, select: { id: true } });
    if (!owner) return null;
  }
  return {
    name: input.name,
    category: input.category,
    currency: input.currency,
    value: input.value ? round2(input.value) : null,
    purchasePrice: input.purchasePrice ? round2(input.purchasePrice) : null,
    purchaseDate: input.purchaseDate ? new Date(`${input.purchaseDate}T00:00:00Z`) : null,
    location: input.location,
    ownerId: input.ownerId ?? null,
    notes: input.notes,
  };
}

export async function listAssets() {
  return db().asset.findMany({
    where: { deletedAt: null },
    include: { owner: { select: { id: true, fullName: true } } },
    orderBy: [{ category: "asc" }, { createdAt: "asc" }],
  });
}

export async function createAsset(input: AssetInput, fileId?: string): Promise<{ ok: true; id: string } | Fail> {
  const data = await assetData(input);
  if (!data) return { ok: false, error: "That family member doesn't exist.", status: 404 };
  const asset = await db().asset.create({ data: { ...data, fileId: fileId ?? null } });
  await audit(db(), { entity: "Asset", entityId: asset.id, action: "create", after: asset });
  return { ok: true, id: asset.id };
}

export async function updateAsset(id: string, input: AssetInput, fileId?: string): Promise<{ ok: true } | Fail> {
  const before = await db().asset.findFirst({ where: { id, deletedAt: null } });
  if (!before) return { ok: false, error: "That asset doesn't exist.", status: 404 };
  const data = await assetData(input);
  if (!data) return { ok: false, error: "That family member doesn't exist.", status: 404 };
  const after = await db().asset.update({ where: { id }, data: { ...data, ...(fileId ? { fileId } : {}) } });
  await audit(db(), { entity: "Asset", entityId: id, action: "update", before, after });
  return { ok: true };
}

/** Hides an asset, such as one that was sold; the audit log keeps what it was. */
export async function removeAsset(id: string): Promise<{ ok: true } | Fail> {
  const before = await db().asset.findFirst({ where: { id, deletedAt: null } });
  if (!before) return { ok: false, error: "That asset doesn't exist.", status: 404 };
  const after = await db().asset.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit(db(), { entity: "Asset", entityId: id, action: "delete", before, after });
  return { ok: true };
}

/** An asset's value in AED: PKR is converted at the rate given (PKR per 1 AED). */
export function valueInAed(asset: { value: Dec | null; currency: string }, pkrPerAed: Dec | string | number): Dec {
  if (!asset.value) return ZERO;
  return asset.currency === "PKR" ? aedFromPkr(asset.value, pkrPerAed) : new D(asset.value);
}
