import React from "react";

export function AvowCompletionCopy({
  email,
  ready,
  loading = false,
}: {
  email?: string | null;
  ready?: boolean;
  loading?: boolean;
}) {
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
