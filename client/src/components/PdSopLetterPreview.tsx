import React, { useRef, useState } from "react";
import DocgenPdfPreview from "@/components/DocgenPdfPreview";
import { Button } from "@/components/ui/button";
import { useFreshPdfPreview } from "@/hooks/useFreshPdfPreview";
import { createPdSopLetterPdf } from "@/lib/pdSopLetterPdf";
import { downloadReceipt } from "@/lib/receiptBrowser";

export default function PdSopLetterPreview({ text, filename, disabled, logoBase64 }: { text: string; filename: string; disabled: boolean; logoBase64: string }) {
  const fingerprint = JSON.stringify([text, filename, disabled]);
  const preview = useFreshPdfPreview(fingerprint);
  const viewer = preview.url ? `${fingerprint}:${preview.url}` : "";
  const liveViewer = useRef(viewer); liveViewer.current = viewer;
  const [rendered, setRendered] = useState("");
  const [reviewed, setReviewed] = useState("");
  const [error, setError] = useState("");
  const [showText, setShowText] = useState(true);
  const ready = !disabled && !!viewer && rendered === viewer && reviewed === viewer;
  function generate() {
    if (disabled) return;
    setError(""); setRendered(""); setReviewed("");
    try {
      const bytes = createPdSopLetterPdf(text, logoBase64);
      preview.replace(new Blob([bytes.slice().buffer], { type: "application/pdf" }));
      setShowText(false);
    } catch (failure) { preview.clear(); setError(failure instanceof Error ? failure.message : "The letter PDF could not be generated."); }
  }
  return <section aria-label="SOP letter preview" className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4">
    <h2 className="font-semibold">Recipient letter</h2>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={disabled} onClick={() => void navigator.clipboard.writeText(text).catch(() => setError("Text could not be copied. Select the recipient text instead."))}>Copy letter text</Button>
      <Button type="button" variant="outline" disabled={disabled} onClick={generate}>Preview letter PDF</Button>
      <Button type="button" disabled={!ready} onClick={() => { if (ready && preview.url) downloadReceipt(preview.url, filename); }}>Download reviewed letter</Button>
      <Button type="button" variant="ghost" onClick={() => setShowText(value => !value)}>{showText ? "Hide text" : "Show text"}</Button>
    </div>
    {disabled && <p className="text-sm text-muted-foreground">Complete and review the required details before copying or generating the recipient letter.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {showText && <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-6">{text}</pre>}
    {preview.url && <>
      <DocgenPdfPreview key={viewer} src={preview.url} title="SOP letter PDF preview" filename={filename} allowDownload={false} className="h-[70vh] min-h-[420px]" onFirstPageRendered={() => { if (liveViewer.current === viewer) setRendered(viewer); }} onPreviewError={() => { if (liveViewer.current === viewer) { setRendered(""); setReviewed(""); } }} />
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={reviewed === viewer} disabled={disabled || rendered !== viewer} onChange={event => setReviewed(event.target.checked ? viewer : "")} />I reviewed this exact PDF and its claim details.</label>
    </>}
  </section>;
}
