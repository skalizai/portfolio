import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssetForm } from "@/components/household/AssetForm";
import { db } from "@/lib/db";
import { ASSET_CATEGORIES } from "@/lib/household/assets";

export default async function EditAssetPage({ params }: { params: Promise<{ id: string }> }) {
  const a = await db().asset.findFirst({ where: { id: (await params).id, deletedAt: null } });
  if (!a) notFound();
  const owners = await db().familyMember.findMany({ where: { deletedAt: null }, select: { id: true, fullName: true }, orderBy: { createdAt: "asc" } });

  return (
    <>
      <Link href="/household/assets" className="inline-flex items-center gap-1 text-sm text-dim hover:text-txt">
        <ArrowLeft aria-hidden className="size-4" /> All assets
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">Edit {a.name}</h1>
      <div className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <AssetForm
          id={a.id}
          categories={Object.entries(ASSET_CATEGORIES)}
          owners={owners.map((o) => ({ id: o.id, name: o.fullName }))}
          initial={{
            name: a.name,
            category: a.category,
            currency: a.currency === "PKR" ? "PKR" : "AED",
            value: a.value?.toString() ?? "",
            purchasePrice: a.purchasePrice?.toString() ?? "",
            purchaseDate: a.purchaseDate?.toISOString().slice(0, 10) ?? "",
            location: a.location,
            ownerId: a.ownerId ?? "",
            notes: a.notes,
          }}
        />
      </div>
    </>
  );
}
