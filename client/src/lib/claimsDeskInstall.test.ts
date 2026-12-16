import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimsDeskInstallController as controller,
  initializeClaimsDeskInstall,
  type ClaimsDeskInstallPromptEvent,
} from "./claimsDeskInstall";

function fakeBrowser({
  ua = "Chrome",
  standalone = false,
  embedded = false,
  touch = 0,
} = {}) {
  const target = new EventTarget();
  const media = Object.assign(new EventTarget(), { matches: standalone });
  const browser = Object.assign(target, {
    navigator: { userAgent: ua, standalone: false, maxTouchPoints: touch },
    matchMedia: vi.fn(() => media),
    self: target,
    top: embedded ? {} : target,
  });
  return {
    browser: browser as unknown as Window,
    media,
    nav: browser.navigator,
  };
}
function promptEvent(outcome: "accepted" | "dismissed" = "dismissed") {
  const event = new Event("beforeinstallprompt", {
    cancelable: true,
  }) as ClaimsDeskInstallPromptEvent;
  event.prompt = vi.fn(async () => ({ outcome }));
  return event;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
beforeEach(() => controller.dispose());
afterEach(() => {
  controller.dispose();
  vi.restoreAllMocks();
});

describe("explicit scoped install bootstrap", () => {
  it("has no import-time browser activity or eligibility", () => {
    expect(controller.getSnapshot()).toMatchObject({
      eligible: false,
      available: false,
      installed: false,
    });
  });
  it("captures before React mount and survives unsubscribing and repeated bootstrap", async () => {
    const { browser } = fakeBrowser();
    const add = vi.spyOn(browser, "addEventListener");
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    const event = promptEvent();
    browser.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(controller.getSnapshot().available).toBe(true);
    const notify = vi.fn();
    const unsubscribe = controller.subscribe(notify);
    unsubscribe();
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    expect(
      add.mock.calls.filter(([type]) => type === "beforeinstallprompt")
    ).toHaveLength(1);
    expect(controller.getSnapshot().available).toBe(true);
    await controller.requestInstall();
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(notify).not.toHaveBeenCalled();
  });
  it.each(["company", "rental", "public signing"])(
    "does not prevent or retain a %s context event",
    async () => {
      const { browser } = fakeBrowser();
      let eligible = false;
      initializeClaimsDeskInstall({
        window: browser,
        isEligible: () => eligible,
      });
      const event = promptEvent();
      browser.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      eligible = true;
      controller.refresh();
      expect(await controller.requestInstall()).toBe("manual");
      expect(event.prompt).not.toHaveBeenCalled();
    }
  );
  it("fails closed when predicate throws and drops an event on context exit", async () => {
    const { browser } = fakeBrowser();
    let fail = false;
    initializeClaimsDeskInstall({
      window: browser,
      isEligible: () => {
        if (fail) throw new Error("private");
        return true;
      },
    });
    const event = promptEvent();
    browser.dispatchEvent(event);
    fail = true;
    controller.refresh();
    expect(await controller.requestInstall()).toBe("unavailable");
    expect(event.prompt).not.toHaveBeenCalled();
    fail = false;
    controller.refresh();
    expect(await controller.requestInstall()).toBe("manual");
  });
  it("cleans every listener, drops pending events and ignores late completion", async () => {
    const { browser, media } = fakeBrowser();
    const remove = vi.spyOn(browser, "removeEventListener");
    const removeMedia = vi.spyOn(media, "removeEventListener");
    const stop = initializeClaimsDeskInstall({
      window: browser,
      isEligible: () => true,
    });
    const waiting = deferred<void>();
    const event = promptEvent();
    event.prompt = vi.fn(() => waiting.promise);
    browser.dispatchEvent(event);
    const operation = controller.requestInstall();
    stop();
    stop();
    waiting.resolve();
    expect(await operation).toBe("unavailable");
    browser.dispatchEvent(promptEvent());
    expect(controller.getSnapshot().eligible).toBe(false);
    expect(remove.mock.calls).toHaveLength(6);
    expect(removeMedia).toHaveBeenCalledOnce();
  });
  it("ignores malformed events and never automatically calls prompt", () => {
    const { browser } = fakeBrowser();
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    const malformed = new Event("beforeinstallprompt", { cancelable: true });
    browser.dispatchEvent(malformed);
    expect(malformed.defaultPrevented).toBe(false);
    const event = promptEvent();
    browser.dispatchEvent(event);
    expect(event.prompt).not.toHaveBeenCalled();
  });
});

describe("single-use, synchronous prompting", () => {
  it.each(["accepted", "dismissed"] as const)(
    "reports %s honestly, consumes its own event once, and permits a future event",
    async outcome => {
      const { browser } = fakeBrowser();
      initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
      const event = promptEvent(outcome);
      browser.dispatchEvent(event);
      const request = controller.requestInstall();
      expect(event.prompt).toHaveBeenCalledOnce();
      expect(await request).toBe(outcome);
      expect(controller.getSnapshot().installed).toBe(false);
      browser.dispatchEvent(event);
      expect(controller.getSnapshot().available).toBe(false);
      expect(await controller.requestInstall()).toBe("manual");
      expect(event.prompt).toHaveBeenCalledOnce();
      const future = promptEvent();
      browser.dispatchEvent(future);
      await controller.requestInstall();
      expect(future.prompt).toHaveBeenCalledOnce();
    }
  );
  it.each(["throws", "rejects"])(
    "recovers when prompt %s, without retrying the consumed event",
    async failure => {
      const { browser } = fakeBrowser();
      initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
      const event = promptEvent();
      event.prompt = vi.fn(() => {
        if (failure === "throws") throw new Error("private");
        return Promise.reject(new Error("private"));
      });
      browser.dispatchEvent(event);
      expect(await controller.requestInstall()).toBe("error");
      expect(controller.getSnapshot()).toMatchObject({
        prompting: false,
        available: false,
        installed: false,
        result: "error",
      });
      expect(await controller.requestInstall()).toBe("manual");
      const future = promptEvent("accepted");
      browser.dispatchEvent(future);
      expect(await controller.requestInstall()).toBe("accepted");
    }
  );
  it("supports legacy userChoice while requiring an actual outcome", async () => {
    const { browser } = fakeBrowser();
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    const event = promptEvent();
    event.prompt = vi.fn(async () => {});
    event.userChoice = Promise.resolve({ outcome: "dismissed" });
    browser.dispatchEvent(event);
    expect(await controller.requestInstall()).toBe("dismissed");
    const noChoice = promptEvent();
    noChoice.prompt = vi.fn(async () => {});
    browser.dispatchEvent(noChoice);
    expect(await controller.requestInstall()).toBe("error");
  });
  it("singleflights concurrent controls and retains a future eligible event during the first choice", async () => {
    const { browser } = fakeBrowser();
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    const choice = deferred<{ outcome: "dismissed" }>();
    const event = promptEvent();
    event.prompt = vi.fn(() => choice.promise);
    browser.dispatchEvent(event);
    const first = controller.requestInstall();
    expect(await controller.requestInstall()).toBe("busy");
    expect(event.prompt).toHaveBeenCalledOnce();
    const future = promptEvent();
    browser.dispatchEvent(future);
    choice.resolve({ outcome: "dismissed" });
    await first;
    expect(controller.getSnapshot().available).toBe(true);
    await controller.requestInstall();
    expect(future.prompt).toHaveBeenCalledOnce();
  });
  it("appinstalled wins races with pending choice, and stale events cannot re-enable install", async () => {
    const { browser } = fakeBrowser();
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    const choice = deferred<{ outcome: "dismissed" }>();
    const event = promptEvent();
    event.prompt = vi.fn(() => choice.promise);
    browser.dispatchEvent(event);
    const first = controller.requestInstall();
    browser.dispatchEvent(new Event("appinstalled"));
    expect(controller.getSnapshot()).toMatchObject({
      installed: true,
      prompting: false,
      available: false,
    });
    const stale = promptEvent();
    browser.dispatchEvent(stale);
    expect(stale.defaultPrevented).toBe(false);
    choice.resolve({ outcome: "dismissed" });
    expect(await first).toBe("installed");
    expect(await controller.requestInstall()).toBe("installed");
  });
  it("does not mark Claims installed for an unrelated appinstalled event", () => {
    const { browser } = fakeBrowser();
    let eligible = false;
    initializeClaimsDeskInstall({
      window: browser,
      isEligible: () => eligible,
    });
    browser.dispatchEvent(new Event("appinstalled"));
    eligible = true;
    controller.refresh();
    expect(controller.getSnapshot().installed).toBe(false);
  });
});

describe("standalone and embedded environment", () => {
  it("hides install in standalone and responds to display-mode changes", async () => {
    const { browser, media } = fakeBrowser({ standalone: true });
    initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
    expect(await controller.requestInstall()).toBe("installed");
    media.matches = false;
    media.dispatchEvent(new Event("change"));
    expect(controller.getSnapshot().installed).toBe(false);
    browser.dispatchEvent(promptEvent());
    media.matches = true;
    media.dispatchEvent(new Event("change"));
    expect(controller.getSnapshot()).toMatchObject({
      installed: true,
      available: false,
    });
  });
  it.each(["iPhone Safari", "iPad Safari", "Macintosh Safari"])(
    "detects iOS %s and navigator.standalone",
    ua => {
      const { browser, nav } = fakeBrowser({ ua, touch: 5 });
      initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
      expect(controller.getSnapshot().platform).toBe("ios");
      nav.standalone = true;
      controller.refresh();
      expect(controller.getSnapshot().installed).toBe(true);
    }
  );
  it.each([
    { ua: "Android Chrome", embedded: true },
    { ua: "Android Instagram", embedded: false },
    { ua: "Android Chrome; wv)", embedded: false },
  ])(
    "uses manual guidance without intercepting embedded/in-app events: $ua $embedded",
    async options => {
      const { browser } = fakeBrowser(options);
      initializeClaimsDeskInstall({ window: browser, isEligible: () => true });
      const event = promptEvent();
      browser.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      expect(await controller.requestInstall()).toBe("manual");
      expect(event.prompt).not.toHaveBeenCalled();
      expect(controller.getSnapshot().platform).toBe("android");
    }
  );
  it("handles missing matchMedia support and switched browser cleanup", () => {
    const first = fakeBrowser();
    const second = fakeBrowser();
    Object.assign(first.browser, { matchMedia: undefined });
    initializeClaimsDeskInstall({
      window: first.browser,
      isEligible: () => true,
    });
    first.browser.dispatchEvent(promptEvent());
    initializeClaimsDeskInstall({
      window: second.browser,
      isEligible: () => true,
    });
    expect(controller.getSnapshot().available).toBe(false);
    first.browser.dispatchEvent(promptEvent());
    expect(controller.getSnapshot().available).toBe(false);
  });
});

describe("pending prompt context boundary", () => {
  it("does not report accepted after leaving the eligible Claims surface", async () => {
    const { browser } = fakeBrowser();
    let eligible = true;
    initializeClaimsDeskInstall({
      window: browser,
      isEligible: () => eligible,
    });
    const choice = deferred<{ outcome: "accepted" }>();
    const event = promptEvent();
    event.prompt = vi.fn(() => choice.promise);
    browser.dispatchEvent(event);
    const operation = controller.requestInstall();
    eligible = false;
    controller.refresh();
    choice.resolve({ outcome: "accepted" });
    expect(await operation).toBe("unavailable");
    expect(controller.getSnapshot()).toMatchObject({
      eligible: false,
      prompting: false,
      available: false,
    });
  });
});
