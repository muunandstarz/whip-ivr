import React, {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  claimsDeskInstallController,
  type ClaimsDeskInstallResult,
} from "@/lib/claimsDeskInstall";

export type ClaimsDeskInstallProps = {
  /** Presentation only; use on both the public sign-in page and dark sidebar. */
  className?: string;
  compact?: boolean;
};

export function useClaimsDeskInstall() {
  const state = useSyncExternalStore(
    claimsDeskInstallController.subscribe,
    claimsDeskInstallController.getSnapshot,
    claimsDeskInstallController.getServerSnapshot
  );
  // Recheck the current context on mount without replacing the bootstrap listener.
  useEffect(() => {
    claimsDeskInstallController.refresh();
  }, []);
  return {
    ...state,
    requestInstall: claimsDeskInstallController.requestInstall,
  };
}

const RESULT_COPY: Partial<Record<ClaimsDeskInstallResult, string>> = {
  accepted:
    "You accepted the browser’s install request. Installation is not yet confirmed. Follow any remaining browser steps, then look for Claims Desk on your device.",
  dismissed:
    "Installation was not completed. You can use the browser menu below, or try again if the browser offers another install prompt.",
  error:
    "The browser could not complete the install request. Use the browser menu below, or try again if another install prompt becomes available.",
};

/** No automatic prompts, storage, navigation, reloads or offline/service-worker work. */
export function ClaimsDeskInstall({
  className,
  compact = false,
}: ClaimsDeskInstallProps) {
  const state = useClaimsDeskInstall();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ClaimsDeskInstallResult>("idle");
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.installed || !state.eligible) setOpen(false);
  }, [state.installed, state.eligible]);

  if (state.installed || !state.eligible) return null;

  function install() {
    // Call immediately from the click: no await before the native prompt.
    void state.requestInstall().then(outcome => {
      if (
        !mounted.current ||
        outcome === "installed" ||
        outcome === "busy" ||
        outcome === "unavailable"
      )
        return;
      setResult(outcome);
      setOpen(true);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          size="sm"
          className={className}
          aria-label="Install Claims Desk"
          aria-busy={state.prompting}
          disabled={state.prompting}
          onClick={event => {
            // Radix would otherwise open instructions before the native choice.
            event.preventDefault();
            install();
          }}
        >
          <Download aria-hidden="true" />
          {compact ? "Install" : "Install Claims Desk"}
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-modal="true"
        className="max-h-[85dvh] overflow-y-auto"
        onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Install Claims Desk</DialogTitle>
          <DialogDescription>
            Add Claims Desk to your device for a convenient way to open the
            website. You will still need an internet connection and your usual
            sign-in.
          </DialogDescription>
        </DialogHeader>
        {RESULT_COPY[result] && (
          <p role="status" className="text-sm">
            {RESULT_COPY[result]}
          </p>
        )}
        <div className="space-y-4 text-sm">
          <p className="rounded-md border p-3">
            {state.embedded
              ? "Installation is not available inside this embedded Preview. "
              : state.inAppBrowser
                ? "This appears to be an in-app browser, where installation may not be available. "
                : "If you are in Preview or an in-app browser, installation may not be available there. "}
            Open the actual Claims Desk website in Chrome on Android or Safari
            on iPhone or iPad, outside Preview and other apps. Do not install a
            Preview page.
          </p>
          <section aria-labelledby={`${id}-android`}>
            <h3 id={`${id}-android`} className="font-medium">
              Android · Chrome
            </h3>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open the Claims Desk website in Chrome.</li>
              <li>Open Chrome’s menu (three dots).</li>
              <li>
                Choose <strong>Install app</strong> or{" "}
                <strong>Add to Home screen</strong>, if offered, and follow the
                browser’s steps.
              </li>
            </ol>
          </section>
          <section aria-labelledby={`${id}-ios`}>
            <h3 id={`${id}-ios`} className="font-medium">
              iPhone or iPad · Safari
            </h3>
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open the Claims Desk website in Safari.</li>
              <li>
                Tap <strong>Share</strong>, then{" "}
                <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Turn on <strong>Open as Web App</strong> if shown, then tap{" "}
                <strong>Add</strong>.
              </li>
            </ol>
          </section>
          <section aria-labelledby={`${id}-desktop`}>
            <h3 id={`${id}-desktop`} className="font-medium">
              Desktop
            </h3>
            <p>
              Open the actual Claims Desk website in Chrome or Edge. Look for an
              install icon in the address bar or an install option in the
              browser menu. If your browser does not offer installation,
              bookmark the website instead.
            </p>
            <p className="mt-2">
              On a supported Mac with Safari, choose <strong>File</strong> →{" "}
              <strong>Add to Dock</strong>. After installation, use your system’s
              usual options to pin Claims Desk to the taskbar or Dock.
            </p>
          </section>
          <p className="text-muted-foreground">
            Browser support and menu names vary. Adding a shortcut is not always
            the same as installing a web app.
          </p>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button">Done</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
