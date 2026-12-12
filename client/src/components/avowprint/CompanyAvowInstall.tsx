import React, { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function isStandalone() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isAppleMobile() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Local browser events only: no requests, timers, storage or service worker. */
export function CompanyAvowInstall() {
  const helpId = useId();
  const [installed, setInstalled] = useState(isStandalone);
  const [busy, setBusy] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const deferred = useRef<InstallPromptEvent | null>(null);
  const consumed = useRef(new WeakSet<Event>());
  const lock = useRef(false);
  const live = useRef(false);
  const installedRef = useRef(installed);

  useEffect(() => {
    live.current = true;
    const displayMode = window.matchMedia?.("(display-mode: standalone)");
    function confirmInstalled() {
      installedRef.current = true;
      deferred.current = null;
      setInstalled(true);
      setBusy(false);
      setNotice(null);
      setShowHelp(false);
    }
    function beforeInstall(event: Event) {
      const candidate = event as InstallPromptEvent;
      if (installedRef.current || lock.current || consumed.current.has(event) ||
          typeof candidate.prompt !== "function" || !candidate.userChoice) return;
      event.preventDefault();
      deferred.current = candidate;
    }
    function modeChanged() {
      if (isStandalone()) confirmInstalled();
    }
    window.addEventListener("beforeinstallprompt", beforeInstall);
    window.addEventListener("appinstalled", confirmInstalled);
    displayMode?.addEventListener?.("change", modeChanged);
    return () => {
      live.current = false;
      deferred.current = null;
      window.removeEventListener("beforeinstallprompt", beforeInstall);
      window.removeEventListener("appinstalled", confirmInstalled);
      displayMode?.removeEventListener?.("change", modeChanged);
    };
  }, []);

  async function install() {
    if (lock.current || installedRef.current) return;
    const event = deferred.current;
    setNotice(null);
    if (!event) {
      setShowHelp(true);
      return;
    }
    // A browser-supplied event is single-use, including dismissal or rejection.
    deferred.current = null;
    consumed.current.add(event);
    lock.current = true;
    setBusy(true);
    setShowHelp(false);
    try {
      // Keep prompt() in the explicit click's user-activation call stack.
      await event.prompt();
      const choice = await event.userChoice;
      if (!live.current || installedRef.current) return;
      if (choice.outcome === "accepted") {
        setNotice("Install request accepted. Follow your browser’s installation steps.");
      } else {
        setNotice("Installation dismissed. You can keep using AvowPrint here.");
        setShowHelp(true);
      }
    } catch {
      if (live.current && !installedRef.current) {
        setNotice("The install prompt could not open. Try your browser’s install menu instead.");
        setShowHelp(true);
      }
    } finally {
      lock.current = false;
      if (live.current) setBusy(false);
    }
  }

  return (
    <section aria-label="AvowPrint app installation" className="rounded-xl border border-border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {installed ? "AvowPrint is installed or open as an app on this device." : "Keep AvowPrint handy on your home screen or desktop."}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={installed || busy}
          aria-controls={showHelp ? helpId : undefined}
          onClick={() => void install()}
        >
          {installed ? "AvowPrint installed" : busy ? "Opening install prompt…" : "Install AvowPrint"}
        </Button>
      </div>
      {notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
      {showHelp && !installed && (
        <div id={helpId} className="mt-3 space-y-2 text-sm text-muted-foreground">
          {isAppleMobile() ? (
            <>
              <p>On iPhone or iPad, open this page in Safari. Tap Share → Add to Home Screen → Add. If shown, leave Open as Web App enabled.</p>
              <p>Inside another app? Use its menu to open this page in Safari first.</p>
            </>
          ) : (
            <>
              <p>In Chrome or Edge, use the address-bar install icon or the browser menu’s Install app option (sometimes under Save and share or Apps). On Android, it may say Add to Home screen.</p>
              <p>On Mac in Safari, choose File → Add to Dock, if available.</p>
              <p>Inside another app? Use its menu to open this page in your device’s browser first.</p>
            </>
          )}
          <p>If no install option is available, keep using AvowPrint in your browser. Installation depends on your browser and device.</p>
        </div>
      )}
    </section>
  );
}
