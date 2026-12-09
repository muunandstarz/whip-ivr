import React, { useId } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TLDraft } from "@shared/avowprint";
import {
  AVOW_EMAIL_TITLE_MAX,
  AVOW_FILE_TITLE_MAX,
  TL_DEFAULT_FILE_TITLE,
  avowSigningEmailSubject,
  composeTLFileTitle,
} from "@shared/avowprintFileTitle";

export type AvowFileTitleProps = {
  title: string;
  tl: TLDraft;
  onTitleChange: (title: string) => void;
  onTLChange: (tl: TLDraft) => void;
  disabled?: boolean;
};

/** No local identity state or effects: both sets of inputs edit the same TL draft. */
export default function AvowFileTitle({ title, tl, onTitleChange, onTLChange, disabled = false }: AvowFileTitleProps) {
  const id = useId();
  const composed = composeTLFileTitle(tl);
  const tooLong = !!composed && composed.length > AVOW_EMAIL_TITLE_MAX;
  // Save trims only the title's outer whitespace and supplies this default if empty.
  // Keep the raw editable title untouched; preview what the signing request will use.
  const savedTitle = title.trim() || TL_DEFAULT_FILE_TITLE;
  const missingName = !tl.claimantName.trim();
  const missingClaim = !tl.claimNumber.trim();
  return <section aria-label="File title and signing email subject" className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-3">
    <h2 className="text-sm font-semibold">File title &amp; signing email subject</h2>
    <p id={`${id}-help`} className="text-xs leading-relaxed text-muted-foreground">The file title appears in the signing email subject after “AvowPrint:”. Use the claimant’s name and full claim number so recipients can identify the claim.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label htmlFor={`${id}-name`} className="text-xs font-semibold">Claimant name for email subject (required)
        <Input id={`${id}-name`} name="subjectClaimantName" value={tl.claimantName} required maxLength={1000} disabled={disabled} aria-describedby={`${id}-canonical ${id}-missing`} onChange={event => { if (!disabled) onTLChange({ ...tl, claimantName: event.target.value }); }} />
      </label>
      <label htmlFor={`${id}-claim`} className="text-xs font-semibold">Full claim number for email subject (required)
        <Input id={`${id}-claim`} name="subjectClaimNumber" value={tl.claimNumber} required maxLength={1000} disabled={disabled} aria-describedby={`${id}-canonical ${id}-missing`} onChange={event => { if (!disabled) onTLChange({ ...tl, claimNumber: event.target.value }); }} />
      </label>
    </div>
    <p id={`${id}-canonical`} className="text-xs leading-relaxed text-muted-foreground">These are the same Claim &amp; claimant fields below, not separate email fields. CCC prefill and edits in either location use the same values; no re-entry is needed.</p>
    <p id={`${id}-missing`} className={`text-xs ${missingName || missingClaim ? "text-amber-800 dark:text-amber-200" : "text-muted-foreground"}`}>
      {missingName && missingClaim ? "Both the claimant name and full claim number are required to compose a title. Enter them here or review and apply CCC prefill below." : missingName ? "The claimant name is required to compose a title." : missingClaim ? "The full claim number is required to compose a title." : "Confirm both values against the claim before using them in the title."}
    </p>
    <label htmlFor={`${id}-title`} className="block text-xs font-semibold">File title
      <Input id={`${id}-title`} name="fileTitle" value={title} maxLength={AVOW_FILE_TITLE_MAX} disabled={disabled} aria-describedby={`${id}-help`} onChange={event => { if (!disabled) onTitleChange(event.target.value); }} />
    </label>
    <Button type="button" variant="outline" size="sm" disabled={disabled || !composed || tooLong || title === composed} onClick={() => { if (!disabled && composed && !tooLong && composed !== title) onTitleChange(composed); }}>Use name &amp; claim number</Button>
    {tooLong && <p className="text-xs text-amber-800 dark:text-amber-200">The name and full claim number exceed the {AVOW_EMAIL_TITLE_MAX}-character title space in the signing email subject. Enter a shorter file title that keeps the full claim number visible; neither value has been shortened.</p>}
    <dl className="space-y-2 rounded-lg bg-muted/40 p-3 text-xs">
      <div><dt className="font-semibold">File title preview</dt><dd className="mt-1 whitespace-pre-wrap break-words">{savedTitle}</dd></div>
      <div><dt className="font-semibold">Signing email subject preview</dt><dd className="mt-1 whitespace-pre-wrap break-words" data-avow-signing-subject>{avowSigningEmailSubject(savedTitle)}</dd></div>
    </dl>
    {avowSigningEmailSubject(savedTitle) !== `AvowPrint: ${savedTitle}` && <p className="text-xs text-amber-800 dark:text-amber-200">Email subjects replace control characters with spaces and stop at 256 characters, including “AvowPrint:”. Check the actual subject preview to confirm the full claim number is visible.</p>}
    {!title.trim() && <p className="text-xs text-muted-foreground">An empty file title is saved as “{TL_DEFAULT_FILE_TITLE}”. Name and claim fields stay blank until you enter or apply reviewed values.</p>}
    <p className="text-xs leading-relaxed text-muted-foreground">You can edit the title manually. Custom titles stay unchanged until you choose a replacement. Title or claim edits require a new generated PDF and exact-version review before sending; earlier signing requests stay frozen.</p>
  </section>;
}
