import React, { Component, lazy, Suspense, useMemo, useState, type ReactNode } from "react";

export function isSoftphoneModuleLoadFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  return name === "ChunkLoadError" || (typeof message === "string" &&
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk .+ failed/i.test(message));
}

type PhonePageLoader = () => Promise<{ default: React.ComponentType }>;
const loadPhonePage: PhonePageLoader = () => import("../pages/Softphone");
const MAX_PAGE_RETRIES = 2;

class PhonePageBoundary extends Component<{
  children: ReactNode; attempt: number; retry: () => void;
}, { error: unknown }> {
  state: { error: unknown } = { error: null };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    const moduleFailure = isSoftphoneModuleLoadFailure(this.state.error);
    return <main className="p-6 bg-background text-foreground" role="alert">
      <h1 className="text-xl font-semibold mb-2">Phone workspace could not open</h1>
      <p className="mb-3">{moduleFailure
        ? "Phone page code could not be downloaded. Check your network and retry. An old tab may reference code that is no longer available after an update."
        : "The phone workspace encountered an error. Its existing Aircall client has not been restarted."}</p>
      <p className="mb-3">This is not a missing Claims route. No call was redialed and this tab was not refreshed. Keep it open to preserve other unsaved work.</p>
      {moduleFailure && this.props.attempt < MAX_PAGE_RETRIES &&
        <button type="button" className="rounded bg-primary text-primary-foreground px-4 py-2" onClick={this.props.retry}>Retry phone page</button>}
      {moduleFailure && this.props.attempt >= MAX_PAGE_RETRIES &&
        <p>Retry limit reached. Retrying the same retired code cannot restore it. After any call has ended, you can open <a className="underline" href="/softphone" target="_blank" rel="noopener noreferrer">Phone in a new tab</a> to load current code. Do not start a second phone session during a call.</p>}
      {!moduleFailure && <p>Do not reopen during a call. Preserve any unsaved details before opening Phone again after the call ends.</p>}
    </main>;
  }
}

/** Only manual retry creates a new lazy identity. A phone-page failure must not
 * reach the app boundary and unmount the persistent call provider/widget.
 * A native browser may cache a failed/retired URL; no cache bust or reload is safe. */
export function SoftphoneRoute({ loadPage = loadPhonePage }: { loadPage?: PhonePageLoader }) {
  const [attempt, setAttempt] = useState(0);
  const PhonePage = useMemo(() => lazy(loadPage), [loadPage, attempt]);
  return <PhonePageBoundary key={attempt} attempt={attempt} retry={() => setAttempt(value => Math.min(MAX_PAGE_RETRIES, value + 1))}>
    <Suspense fallback={<main role="status" aria-live="polite" className="p-6">Opening phone workspace…</main>}><PhonePage /></Suspense>
  </PhonePageBoundary>;
}

export default function SoftphoneAppRoute() {
  return <SoftphoneRoute />;
}
