export type ClaimsDeskInstallChoice = {
  outcome: "accepted" | "dismissed";
  platform?: string;
};

/** Nonstandard Chromium fallback; prompt() must be invoked during the click. */
export type ClaimsDeskInstallPromptEvent = Event & {
  prompt(): Promise<ClaimsDeskInstallChoice | void>;
  userChoice?: Promise<ClaimsDeskInstallChoice>;
};

export type ClaimsDeskInstallResult =
  | "idle"
  | "accepted"
  | "dismissed"
  | "error"
  | "manual"
  | "busy"
  | "installed"
  | "unavailable";

export type ClaimsDeskInstallSnapshot = Readonly<{
  eligible: boolean;
  installed: boolean;
  available: boolean;
  prompting: boolean;
  embedded: boolean;
  inAppBrowser: boolean;
  platform: "ios" | "android" | "desktop";
  result: ClaimsDeskInstallResult;
}>;

export type ClaimsDeskInstallOptions = {
  /** Required, fail-closed scope check. Evaluate the current route AND product host/context. */
  isEligible: () => boolean;
  /** Optional browser injection for isolated tests; defaults to window at initialization. */
  window?: Window;
};

const INITIAL: ClaimsDeskInstallSnapshot = Object.freeze({
  eligible: false,
  installed: false,
  available: false,
  prompting: false,
  embedded: false,
  inAppBrowser: false,
  platform: "desktop",
  result: "idle",
});

let snapshot = INITIAL;
let browser: Window | undefined;
let eligibility: (() => boolean) | undefined;
let deferredPrompt: ClaimsDeskInstallPromptEvent | undefined;
let consumedEvents = new WeakSet<Event>();
let installedEventSeen = false;
let activeAttempt: object | undefined;
let removeListeners: (() => void) | undefined;
const subscribers = new Set<() => void>();

function publish(next: ClaimsDeskInstallSnapshot) {
  if (
    (Object.keys(next) as (keyof ClaimsDeskInstallSnapshot)[]).every(
      key => next[key] === snapshot[key]
    )
  )
    return;
  snapshot = Object.freeze(next);
  subscribers.forEach(notify => notify());
}

function isEligible() {
  try {
    return eligibility?.() === true;
  } catch {
    return false;
  }
}

function isEmbedded(win: Window) {
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

function environment(win: Window) {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  const ua = nav.userAgent || "";
  const ios =
    /iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && nav.maxTouchPoints > 1);
  return {
    embedded: isEmbedded(win),
    // Hints only: UA detection cannot identify every embedded browser.
    inAppBrowser:
      /FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|; wv\)|\bwv\b/i.test(ua),
    platform: ios
      ? ("ios" as const)
      : /Android/i.test(ua)
        ? ("android" as const)
        : ("desktop" as const),
    installed:
      installedEventSeen ||
      nav.standalone === true ||
      win.matchMedia?.("(display-mode: standalone)").matches === true,
  };
}

/** Re-evaluate after SPA context changes. No history patching or private URL capture. */
function refresh() {
  if (!browser) return;
  const current = environment(browser);
  const eligible = isEligible();
  if (
    !eligible ||
    current.installed ||
    current.embedded ||
    current.inAppBrowser
  ) {
    deferredPrompt = undefined;
  }
  if (current.installed) activeAttempt = undefined;
  publish({
    ...snapshot,
    ...current,
    eligible,
    available: !!deferredPrompt,
    prompting: !!activeAttempt,
    result: current.installed ? "installed" : snapshot.result,
  });
}

function capture(event: Event) {
  refresh();
  const promptEvent = event as ClaimsDeskInstallPromptEvent;
  if (
    !snapshot.eligible ||
    snapshot.installed ||
    snapshot.embedded ||
    snapshot.inAppBrowser ||
    consumedEvents.has(event) ||
    typeof promptEvent.prompt !== "function"
  )
    return;
  event.preventDefault();
  deferredPrompt = promptEvent;
  publish({ ...snapshot, available: true, result: "idle" });
}

function appInstalled() {
  // An unrelated product's installation must not mark Claims Desk as installed.
  if (!isEligible() && !activeAttempt) return;
  installedEventSeen = true;
  deferredPrompt = undefined;
  activeAttempt = undefined;
  refresh();
}

/**
 * Call directly from an onClick, never after awaiting another operation.
 * Native prompt invocation occurs synchronously before the first await.
 */
async function requestInstall(): Promise<ClaimsDeskInstallResult> {
  refresh();
  if (!snapshot.eligible) return "unavailable";
  if (snapshot.installed) return "installed";
  if (activeAttempt) return "busy";
  const event = deferredPrompt;
  if (!event || snapshot.embedded || snapshot.inAppBrowser) return "manual";

  const attempt = {};
  activeAttempt = attempt;
  deferredPrompt = undefined;
  consumedEvents.add(event);
  publish({ ...snapshot, available: false, prompting: true, result: "idle" });
  let result: ClaimsDeskInstallResult;
  try {
    // Do not move this call behind an await: browser user activation is required.
    const response = await event.prompt();
    const choice =
      response || (event.userChoice ? await event.userChoice : undefined);
    result =
      choice?.outcome === "accepted"
        ? "accepted"
        : choice?.outcome === "dismissed"
          ? "dismissed"
          : "error";
  } catch {
    // Do not surface browser exception text or log potentially sensitive context.
    result = "error";
  }
  if (activeAttempt !== attempt)
    return snapshot.installed ? "installed" : "unavailable";
  activeAttempt = undefined;
  refresh();
  if (snapshot.installed) return "installed";
  if (!snapshot.eligible) return "unavailable";
  publish({ ...snapshot, prompting: false, result });
  return result;
}

function dispose() {
  removeListeners?.();
  removeListeners = undefined;
  browser = undefined;
  eligibility = undefined;
  deferredPrompt = undefined;
  activeAttempt = undefined;
  installedEventSeen = false;
  consumedEvents = new WeakSet<Event>();
  publish(INITIAL);
}

/** Stable global store: component unmounts remove subscriptions, not the early listener. */
export const claimsDeskInstallController = {
  getSnapshot: () => snapshot,
  getServerSnapshot: () => INITIAL,
  subscribe(notify: () => void) {
    subscribers.add(notify);
    return () => {
      subscribers.delete(notify);
    };
  },
  refresh,
  requestInstall,
  dispose,
};

/**
 * Bootstrap explicitly before React mounts. No browser-side import side effects.
 * Repeated initialization on the same window updates the predicate without losing
 * the captured event or registering duplicate listeners. Cleanup is bootstrap-owned.
 */
export function initializeClaimsDeskInstall(
  options: ClaimsDeskInstallOptions
): () => void {
  const win =
    options.window || (typeof window !== "undefined" ? window : undefined);
  if (!win) return () => {};
  if (browser && browser !== win) dispose();
  eligibility = options.isEligible;
  if (!browser) {
    browser = win;
    win.addEventListener("beforeinstallprompt", capture);
    win.addEventListener("appinstalled", appInstalled);
    const refreshEvents = [
      "popstate",
      "hashchange",
      "pageshow",
      "focus",
    ] as const;
    refreshEvents.forEach(name => win.addEventListener(name, refresh));
    const media = win.matchMedia?.("(display-mode: standalone)");
    if (media?.addEventListener) media.addEventListener("change", refresh);
    else media?.addListener?.(refresh);
    removeListeners = () => {
      win.removeEventListener("beforeinstallprompt", capture);
      win.removeEventListener("appinstalled", appInstalled);
      refreshEvents.forEach(name => win.removeEventListener(name, refresh));
      if (media?.removeEventListener)
        media.removeEventListener("change", refresh);
      else media?.removeListener?.(refresh);
    };
  }
  refresh();
  return dispose;
}
