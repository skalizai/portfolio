"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { cleanSignature } from "@/lib/household/signature";

const OUTLINE = "border border-line-strong";
// Big enough to stay sharp on the PDF, small enough to keep the stored file light.
const MAX_SIDE = 1200;

/** A photo of a signature, with the paper removed and cropped to the ink, as a PNG. */
async function cleanPhoto(file: File): Promise<Blob | "no-ink" | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  const source = document.createElement("canvas");
  source.width = width;
  source.height = height;
  const context = source.getContext("2d");
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, width, height);
  const cleaned = cleanSignature(context.getImageData(0, 0, width, height).data, width, height);
  if (!cleaned) return "no-ink";
  const result = document.createElement("canvas");
  result.width = cleaned.width;
  result.height = cleaned.height;
  result.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(cleaned.pixels), cleaned.width, cleaned.height), 0, 0);
  return new Promise((resolve) => result.toBlob(resolve, "image/png"));
}

async function upload(file: Blob, name: string): Promise<string | null> {
  const form = new FormData();
  form.append("file", file, name);
  const response = await fetch("/api/household/settings/signature", { method: "POST", body: form }).catch(() => null);
  if (response?.ok) return null;
  const data = await response?.json().catch(() => null);
  return data?.error ?? "Couldn't save your signature. Please try again.";
}

/** Draw your signature with a finger, mouse or pen, or upload a photo of it, for payroll reports. */
export function SignatureSettings({ currentFileId }: { currentFileId: string | null }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * event.currentTarget.width, y: ((event.clientY - box.top) / box.height) * event.currentTarget.height };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    context.lineWidth = 4;
    context.lineCap = "round";
    context.lineJoin = "round";
    // Dark ink on a clear background, so it sits on the white PDF in either theme.
    context.strokeStyle = "#14141f";
    context.beginPath();
    context.moveTo(x, y);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const { x, y } = point(event);
    context.lineTo(x, y);
    context.stroke();
    setDrawn(true);
  }

  function clear() {
    const c = canvas.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setDrawn(false);
  }

  async function done(error: string | null) {
    setBusy(false);
    setMessage(error ?? "Signature saved. It now appears on your payroll reports.");
    if (!error) {
      clear();
      router.refresh();
    }
  }

  async function saveDrawing() {
    const c = canvas.current;
    if (!c || !drawn) return;
    setBusy(true);
    setMessage("Saving…");
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, "image/png"));
    await done(blob ? await upload(blob, "signature.png") : "Couldn't read the drawing. Please try again.");
  }

  async function savePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setMessage("Cleaning up the photo…");
    const cleaned = await cleanPhoto(file).catch(() => null);
    if (cleaned === "no-ink") {
      await done("Couldn't find a signature in that photo. Try a clearer photo of dark ink on plain paper.");
      return;
    }
    setMessage("Saving…");
    // If the browser can't read the photo, the original is saved as it is.
    await done(cleaned ? await upload(cleaned, "signature.png") : await upload(file, file.name));
  }

  async function remove() {
    if (!window.confirm("Remove your signature? Reports will show a blank line to sign on instead.")) return;
    setBusy(true);
    const response = await fetch("/api/household/settings/signature", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    setMessage(response?.ok ? "Signature removed." : "Couldn't remove it. Please try again.");
    if (response?.ok) router.refresh();
  }

  return (
    <div className="space-y-4">
      {currentFileId ? (
        <div>
          <p className="text-sm text-dim">Your signature now</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private file behind sign-in, not an optimisable asset */}
          <img src={`/api/household/files/${currentFileId}`} alt="Your saved signature" className="mt-1 h-20 max-w-xs rounded-xl border border-line bg-white object-contain p-2" />
        </div>
      ) : (
        <p className="text-sm text-dim">No signature yet. Reports show a blank line above your name.</p>
      )}

      <div>
        <p className="text-sm">{currentFileId ? "Draw a new one" : "Draw it here"} with your finger, mouse or pen</p>
        <canvas
          ref={canvas}
          width={600}
          height={180}
          aria-label="Signature pad"
          className="mt-1 h-36 w-full max-w-md touch-none rounded-xl border border-line-strong bg-white"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={() => (drawing.current = false)}
          onPointerLeave={() => (drawing.current = false)}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" className="h-11" onClick={saveDrawing} disabled={busy || !drawn}>
            Save signature
          </Button>
          <Button type="button" variant="ghost" className={`h-11 ${OUTLINE}`} onClick={clear} disabled={busy || !drawn}>
            Clear
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex h-11 cursor-pointer items-center rounded-md px-4 text-sm ${OUTLINE}`}>
          Or upload a photo (PNG or JPEG). The paper is removed automatically
          <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={savePhoto} disabled={busy} />
        </label>
        {currentFileId && (
          <Button type="button" variant="ghost" className="h-11" onClick={remove} disabled={busy}>
            Remove signature
          </Button>
        )}
      </div>

      <p role="status" className="min-h-5 text-sm">
        {message}
      </p>
    </div>
  );
}
