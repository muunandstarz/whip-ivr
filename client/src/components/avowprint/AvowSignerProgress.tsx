import React from "react";
import type { AvowSigner } from "@shared/avowprintNative";

const time = (value?: number) => value && Number.isFinite(value) ? new Date(value).toLocaleString(undefined, { timeZoneName: "short" }) : null;

/** Uses recorded native events only. Link access never implies an email was read. */
export function AvowSignerProgress({ recipient, upNext }: { recipient: AvowSigner; upNext: boolean }) {
  const viewed = time(recipient.viewedAt);
  const signed = time(recipient.signedAt);
  const declined = time(recipient.declinedAt);
  const invited = time(recipient.invitedAt);
  const signature = declined ? `Declined · ${declined}` : recipient.status === "signed" ? signed ? `Signed · ${signed}` : "Signed — timestamp unavailable" : recipient.role === "cc" ? "Copy only — no signature required" : recipient.status === "waiting" ? "Waiting for signing turn" : "Awaiting signature";
  return <div className="min-w-0 space-y-2">
    <p className="break-words font-semibold">{recipient.name} <span className="font-normal text-muted-foreground">· {recipient.role === "cc" ? "copy only" : recipient.status}{upNext ? " · up next" : ""}</span></p>
    <p className="break-all text-xs text-muted-foreground">{recipient.email}</p>
    <dl aria-label={`Signing progress for ${recipient.name}`} className="grid gap-3 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900/40 sm:grid-cols-2">
      <div><dt className="font-semibold">Invitation email</dt><dd className="mt-1 text-muted-foreground">{recipient.delivery === "accepted" ? "Email accepted by Gmail; inbox delivery not confirmed." : recipient.delivery === "failed" ? "Email send failed" : recipient.delivery === "pending" ? "Delivery pending or unconfirmed" : recipient.status === "waiting" ? "Not sent — waiting for signing turn" : "No email acceptance recorded"}{invited && <span className="mt-1 block">Invitation recorded · {invited}</span>}</dd></div>
      <div><dt className="font-semibold">Email opened</dt><dd className="mt-1 text-muted-foreground">Not tracked. Opening the signing link is recorded separately.</dd></div>
      <div><dt className="font-semibold">Signing document opened</dt><dd className="mt-1 text-muted-foreground">{viewed ? `Viewed · ${viewed}` : "No document view recorded"}</dd></div>
      <div><dt className="font-semibold">Signature</dt><dd className="mt-1 text-muted-foreground">{signature}</dd></div>
    </dl>
    {recipient.delivery === "pending" && recipient.deliveryError && <p className="text-xs text-amber-800 dark:text-amber-200">{recipient.deliveryError}</p>}
    {recipient.delivery === "failed" && <p className="text-xs text-red-700 dark:text-red-300">{recipient.deliveryError || "Invitation email failed."}</p>}
  </div>;
}
