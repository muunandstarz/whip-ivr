import React from "react";
import type { AvowRequest } from "@shared/avowprintNative";

const labels = {
  pending: "Not sent yet",
  accepted: "Email accepted",
  failed: "Delivery failed",
  uncertain: "Acceptance unknown",
} as const;

/** Local display only: no queries, timers, delivery attempts or ownership decisions. */
export function AvowDeliveryStatus({ request }: { request: AvowRequest }) {
  const progress = request.deliveryProgress;
  if (!progress) return null;
  if (request.status === "voided" || request.status === "declined") return <p className="text-xs text-muted-foreground">This request is {request.status}. Delivery is stopped; retained signatures are unchanged.</p>;
  const finalCopies = progress.destinations.filter(destination => destination.kind !== "invitation");
  const relevant = request.status === "completed" ? finalCopies : progress.destinations;
  const accepted = relevant.filter(destination => destination.status === "accepted").length;
  const needsAttention = relevant.some(destination => destination.status !== "accepted") || progress.awaitingCompletion;
  const unknown = relevant.some(destination => destination.status === "uncertain");
  return <section aria-label="Document delivery status" className="rounded-lg border border-border p-3 space-y-2">
    <p role="status" className="text-sm font-medium">
      {progress.awaitingCompletion ? "Signatures saved. Final PDF needs attention." : request.status === "completed"
        ? finalCopies.length ? `Signed PDF ready · ${accepted} of ${finalCopies.length} copy emails accepted` : "Signed PDF ready · Copy email status unavailable"
        : `${accepted} of ${relevant.length} invitation emails accepted`}
    </p>
    {needsAttention && <p className="text-xs text-amber-800 dark:text-amber-200">
      {progress.blockedReason || (unknown ? "Some email acceptance is unknown. Check sender mail history; these emails will not be blindly resent."
        : progress.awaitingCompletion ? "Retry completion safely. Existing signatures and originals stay retained."
        : "Some destinations still need attention. Retry sends only eligible pending or failed emails.")}
    </p>}
    <details open={needsAttention || undefined} className="text-xs">
      <summary className="min-h-11 cursor-pointer font-medium">Destinations</summary>
      <ul className="mt-2 space-y-2">
        {relevant.map(destination => <li key={`${destination.kind}:${destination.recipientId}`} className="min-w-0 break-words">
          <span className="font-medium">{destination.name || (destination.kind === "sender_completion" ? "Your completed copy" : "Recipient")}</span>
          {" · "}{destination.email}{" · "}{labels[destination.status]}
          <span className="block text-muted-foreground">{destination.kind === "invitation" ? "Signing invitation" : "Completed signed PDF"}</span>
          {destination.lastAttemptAt != null && <time className="block text-muted-foreground" dateTime={new Date(destination.lastAttemptAt).toISOString()}>Last attempt: {new Date(destination.lastAttemptAt).toLocaleString()}</time>}
        </li>)}
      </ul>
    </details>
    <p className="text-xs text-muted-foreground">Email acceptance is not confirmation of inbox delivery.</p>
  </section>;
}
