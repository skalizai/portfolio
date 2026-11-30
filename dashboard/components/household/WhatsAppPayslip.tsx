"use client";

import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { whatsappLink } from "@/lib/household/whatsapp";

/**
 * Sends a payslip PDF by WhatsApp. On a phone (and browsers that can share files), the share sheet
 * opens with the PDF attached: pick WhatsApp, then the person. Elsewhere the PDF downloads and a
 * WhatsApp chat with the employee opens with a message ready, to attach the PDF to.
 */
export function WhatsAppPayslip({ payslipId, filename, number, message, label, size = "sm" }: { payslipId: string; filename: string; number: string | null; message: string; label: string; size?: "sm" | "md" }) {
  const [status, setStatus] = useState("");

  async function send() {
    setStatus("Getting the payslip…");
    const response = await fetch(`/api/household/payslips/${payslipId}?download`).catch(() => null);
    if (!response?.ok) {
      setStatus("Couldn't get the payslip. Please try again.");
      return;
    }
    const file = new File([await response.blob()], filename, { type: "application/pdf" });

    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: message });
        setStatus("");
      } catch (error) {
        // Closing the share sheet isn't an error.
        setStatus((error as Error).name === "AbortError" ? "" : "Couldn't open sharing. Please try again.");
      }
      return;
    }

    const url = URL.createObjectURL(file);
    const link = Object.assign(document.createElement("a"), { href: url, download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    window.open(whatsappLink(number, message), "_blank", "noopener");
    setStatus(number ? "PDF downloaded. Attach it in the WhatsApp chat that opened." : "PDF downloaded. No phone number on file, so choose the person in WhatsApp and attach it.");
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" variant="ghost" size={size} className={`border border-line-strong ${size === "md" ? "h-11" : ""}`} onClick={send}>
        <MessageCircle aria-hidden className="size-4" /> WhatsApp <span className="sr-only">{label}</span>
      </Button>
      {status && (
        <span role="status" className="text-xs text-dim">
          {status}
        </span>
      )}
    </span>
  );
}
