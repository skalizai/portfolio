"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

const FIELD = "mt-1 h-11 w-full rounded-xl border border-line-strong bg-bg px-3 text-sm text-txt";
const FILE = "mt-1 block w-full text-sm file:mr-3 file:h-11 file:rounded-xl file:border file:border-line-strong file:bg-surface-2 file:px-3 file:text-txt";

export type AssetValues = { name: string; category: string; currency: "AED" | "PKR"; value: string; purchasePrice: string; purchaseDate: string; location: string; ownerId: string; notes: string };

/** Adds or edits an asset: what it is, what it's worth, and who owns it. */
export function AssetForm({ id, initial, categories, owners }: { id?: string; initial: AssetValues; categories: [string, string][]; owners: { id: string; name: string }[] }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("Saving…");
    const response = await fetch(id ? `/api/household/assets/${id}` : "/api/household/assets", { method: id ? "PUT" : "POST", body: new FormData(form) }).catch(() => null);
    setBusy(false);
    if (!response?.ok) {
      const body = await response?.json().catch(() => null);
      setMessage(body?.error ?? "Couldn't save that. Please try again.");
      return;
    }
    if (id) {
      router.push("/household/assets");
      router.refresh();
      return;
    }
    setMessage("Asset added.");
    form.reset();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block text-sm">
          What is it
          <input className={FIELD} name="name" required maxLength={120} placeholder="e.g. Toyota Corolla, Rolex, Home in Lahore" defaultValue={initial.name} />
        </label>
        <label className="block text-sm">
          Type
          <select className={FIELD} name="category" defaultValue={initial.category}>
            {categories.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Owner
          <select className={FIELD} name="ownerId" defaultValue={initial.ownerId}>
            <option value="">Not set</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <label className="block text-sm">
            Worth today
            <input className={FIELD} name="value" inputMode="decimal" placeholder="e.g. 45000" defaultValue={initial.value} />
          </label>
          <label className="block text-sm">
            Currency
            <select className={FIELD} name="currency" defaultValue={initial.currency}>
              <option value="AED">AED</option>
              <option value="PKR">PKR</option>
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Price paid
          <input className={FIELD} name="purchasePrice" inputMode="decimal" placeholder="Optional, in the same money" defaultValue={initial.purchasePrice} />
        </label>
        <label className="block text-sm">
          Date bought
          <input className={FIELD} type="date" name="purchaseDate" defaultValue={initial.purchaseDate} />
        </label>
        <label className="block text-sm">
          Where it is
          <input className={FIELD} name="location" maxLength={120} placeholder="e.g. Dubai, DHA Lahore" defaultValue={initial.location} />
        </label>
        <label className="block text-sm sm:col-span-2">
          Notes
          <input className={FIELD} name="notes" maxLength={1000} placeholder="e.g. registration number, serial number, insurance" defaultValue={initial.notes} />
        </label>
        <label className="block text-sm sm:col-span-2 lg:col-span-3">
          Photo or document {id ? "(replaces the current one)" : "(optional)"}
          <input className={FILE} type="file" name="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" className="h-11 rounded-xl px-6" disabled={busy}>
          {id ? "Save changes" : "Add asset"}
        </Button>
        <p role="status" className="text-sm">
          {message}
        </p>
      </div>
    </form>
  );
}
