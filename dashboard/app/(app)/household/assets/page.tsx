import { Paperclip, Pencil } from "lucide-react";
import Link from "next/link";
import { AssetForm } from "@/components/household/AssetForm";
import { RemoveButton } from "@/components/household/RemoveButton";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { ASSET_CATEGORIES, listAssets, valueInAed } from "@/lib/household/assets";
import { formatAed, formatPkr, sum } from "@/lib/household/money";
import { getHouseholdSettings } from "@/lib/household/settings";

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const formatIn = (currency: string, amount: { toString(): string }) => (currency === "PKR" ? formatPkr(amount.toString()) : formatAed(amount.toString()));

export default async function AssetsPage() {
  const settings = await getHouseholdSettings();
  const rate = settings.defaultPkrPerAed;
  const assets = await listAssets();
  const owners = await db().familyMember.findMany({ where: { deletedAt: null }, select: { id: true, fullName: true }, orderBy: { createdAt: "asc" } });
  const totalAed = sum(assets.map((a) => valueInAed(a, rate)));
  const groups = Object.entries(ASSET_CATEGORIES)
    .map(([key, label]) => ({ key, label, items: assets.filter((a) => (a.category in ASSET_CATEGORIES ? a.category : "OTHER") === key) }))
    .filter((g) => g.items.length > 0);

  return (
    <>
      <div>
        <h1 className="text-3xl font-semibold">Assets</h1>
        <p className="mt-2 text-dim">Your home, car, watches and anything else you own, with what each is worth today. Totals are in AED; PKR values use the rate in Settings ({rate.toString()}).</p>
      </div>

      <dl className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col rounded-[1.25rem] border border-line bg-surface p-4">
          <dt className="text-sm text-dim">Worth in total</dt>
          <dd className="order-first font-mono text-lg font-semibold break-all">{formatAed(totalAed)}</dd>
        </div>
        <div className="flex flex-col rounded-[1.25rem] border border-line bg-surface p-4">
          <dt className="text-sm text-dim">In rupees</dt>
          <dd className="order-first font-mono text-lg font-semibold break-all">{formatPkr(totalAed.times(rate))}</dd>
        </div>
        <div className="flex flex-col rounded-[1.25rem] border border-line bg-surface p-4">
          <dt className="text-sm text-dim">Assets</dt>
          <dd className="order-first font-mono text-lg font-semibold break-all">{assets.length}</dd>
        </div>
      </dl>

      <section aria-labelledby="new-asset" className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5">
        <h2 id="new-asset" className="text-lg font-semibold">
          Add an asset
        </h2>
        <div className="mt-4">
          <AssetForm
            categories={Object.entries(ASSET_CATEGORIES)}
            owners={owners.map((o) => ({ id: o.id, name: o.fullName }))}
            initial={{ name: "", category: "PROPERTY", currency: "AED", value: "", purchasePrice: "", purchaseDate: "", location: "", ownerId: "", notes: "" }}
          />
        </div>
      </section>

      {groups.length ? (
        groups.map((g) => (
          <section key={g.key} aria-labelledby={`assets-${g.key}`} className="mt-6">
            <h2 id={`assets-${g.key}`} className="flex flex-wrap items-baseline justify-between gap-2 text-lg font-semibold">
              {g.label} <span className="font-mono text-sm font-normal text-dim">{formatAed(sum(g.items.map((a) => valueInAed(a, rate))))}</span>
            </h2>
            <ul className="mt-3 space-y-3">
              {g.items.map((a) => (
                <li key={a.id} className="rounded-[1.25rem] border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold break-words">
                        {a.name}
                        {a.value && (
                          <>
                            {" · "}
                            <span className="font-mono">{formatIn(a.currency, a.value)}</span>
                            {a.currency === "PKR" && <span className="font-mono font-normal text-dim"> ≈ {formatAed(valueInAed(a, rate))}</span>}
                          </>
                        )}
                      </p>
                      <p className="text-sm text-dim">
                        {[
                          a.owner ? `Owner: ${a.owner.fullName}` : null,
                          a.location || null,
                          a.purchaseDate ? `Bought ${dateFormat.format(a.purchaseDate)}` : null,
                          a.purchasePrice ? `for ${formatIn(a.currency, a.purchasePrice)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {a.notes && <p className="mt-1 text-sm break-words">{a.notes}</p>}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {a.fileId && (
                        <Button asChild variant="ghost" size="sm" className="border border-line-strong">
                          <a href={`/api/household/files/${a.fileId}`} target="_blank" rel="noreferrer">
                            <Paperclip aria-hidden className="size-4" /> File <span className="sr-only">for {a.name}</span>
                          </a>
                        </Button>
                      )}
                      <Button asChild variant="ghost" size="sm" className="border border-line-strong">
                        <Link href={`/household/assets/${a.id}`}>
                          <Pencil aria-hidden className="size-4" /> Edit <span className="sr-only">{a.name}</span>
                        </Link>
                      </Button>
                      <RemoveButton path={`/api/household/assets/${a.id}`} label={a.name} question={`Remove ${a.name} from your assets?`} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="mt-6 rounded-[1.5rem] border border-line bg-surface p-5 text-dim">No assets yet. Add your home, car or watch above.</p>
      )}
    </>
  );
}
