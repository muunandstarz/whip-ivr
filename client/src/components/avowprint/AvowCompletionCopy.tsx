import React from "react";
import { Mail } from "lucide-react";

export function AvowCompletionCopy({
  email,
  ready,
  loading = false,
  compact = false,
}: {
  email?: string | null;
  ready?: boolean;
  loading?: boolean;
  compact?: boolean;
}) {
  if (compact) return (
    <section aria-label="Automatic completion copy" className="flex items-start gap-2 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground">
      <Mail aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        {loading ? <p role="status" className="text-muted-foreground">Checking your account email…</p>
          : ready === false ? <p role="alert" className="text-amber-800 dark:text-amber-200">A valid account email is needed for your automatic completion copy. Check your signed-in account before sending.</p>
          : ready === true && email ? <p className="break-words">Completed copy to <strong className="break-all">{email}</strong></p>
          : <p className="text-muted-foreground">Completed copy to your account email.</p>}
      </div>
    </section>
  );
  return (
    <section aria-label="Automatic completion copy" className="rounded-xl border border-border bg-card p-4 text-card-foreground space-y-2">
      <h3 className="text-sm font-semibold">Your completion copy</h3>
      {loading ? (
        <p className="text-xs text-muted-foreground">Checking your account email…</p>
      ) : ready === false ? (
        <p role="alert" className="text-xs text-amber-800 dark:text-amber-200">
          A valid account email is needed for your automatic completion copy. Check your signed-in account before sending.
        </p>
      ) : ready === true && email ? (
        <p className="break-words text-xs text-muted-foreground">
          The completed signed PDF will be emailed automatically to <strong className="break-all text-foreground">{email}</strong>. No need to add yourself as a copy recipient.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Your account email is captured automatically when you send. No need to add yourself as a copy recipient.
        </p>
      )}
    </section>
  );
}
