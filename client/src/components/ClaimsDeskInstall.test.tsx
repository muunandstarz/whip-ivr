// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaimsDeskInstall } from "./ClaimsDeskInstall";
import {
  claimsDeskInstallController as controller,
  initializeClaimsDeskInstall,
  type ClaimsDeskInstallPromptEvent,
} from "@/lib/claimsDeskInstall";

let root: Root;
let host: HTMLDivElement;
let eligible: boolean;
let media: MediaQueryList;
beforeEach(() => {
  controller.dispose();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  eligible = true;
  media = Object.assign(new window.EventTarget(), {
    matches: false,
  }) as unknown as MediaQueryList;
  vi.spyOn(window, "matchMedia").mockReturnValue(media);
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Chrome");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  initializeClaimsDeskInstall({ isEligible: () => eligible });
});
afterEach(async () => {
  await act(async () => root.unmount());
  controller.dispose();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function render(compact = false, count = 1) {
  await act(async () =>
    root.render(
      <>
        {Array.from({ length: count }, (_, index) => (
          <ClaimsDeskInstall
            key={index}
            compact={compact}
            className="synthetic-sidebar-install"
          />
        ))}
      </>
    )
  );
}
function trigger(index = 0) {
  return host.querySelectorAll<HTMLButtonElement>(
    'button[aria-label="Install Claims Desk"]'
  )[index];
}
function event(outcome: "accepted" | "dismissed" = "dismissed") {
  const prompt = new window.Event("beforeinstallprompt", {
    cancelable: true,
  }) as ClaimsDeskInstallPromptEvent;
  prompt.prompt = vi.fn(async () => ({ outcome }));
  return prompt;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
function dialog() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}
async function close() {
  const done = Array.from(
    document.querySelectorAll<HTMLButtonElement>("button")
  ).find(button => button.textContent === "Done")!;
  await click(done);
  // Radix restores focus after closing its modal portal.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
  });
}

describe("Claims Desk installation presentation", () => {
  it("has full accessible button name, compact option and caller presentation class", async () => {
    await render();
    expect(trigger().textContent).toBe("Install Claims Desk");
    expect(trigger().classList.contains("synthetic-sidebar-install")).toBe(
      true
    );
    expect(trigger().querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
    await render(true);
    expect(trigger().textContent).toBe("Install");
    expect(trigger().getAttribute("aria-label")).toBe("Install Claims Desk");
  });
  it("opens a titled, described modal with honest Android, Safari and desktop instructions", async () => {
    await render();
    await click(trigger());
    const content = dialog()!;
    expect(content.getAttribute("aria-modal")).toBe("true");
    expect(
      document.getElementById(content.getAttribute("aria-labelledby")!)
        ?.textContent
    ).toBe("Install Claims Desk");
    expect(
      document.getElementById(content.getAttribute("aria-describedby")!)
        ?.textContent
    ).toContain("internet connection");
    expect(content.textContent).toContain("Install app");
    expect(content.textContent).toContain("Add to Home screen");
    expect(content.textContent).toContain("Share");
    expect(content.textContent).toContain("Add to Home Screen");
    expect(content.textContent).toContain("Open as Web App");
    expect(content.textContent).toContain("if shown");
    expect(content.textContent).toContain("Chrome or Edge");
    expect(content.textContent).toContain("bookmark");
    expect(content.textContent).toContain("Add to Dock");
    expect(content.textContent).toContain("taskbar or Dock");
    expect(content.textContent).toContain("outside Preview");
    expect(content.textContent).toContain("not always the same as installing");
    expect(content.querySelectorAll("a, input, iframe")).toHaveLength(0);
  });
  it("returns focus to the trigger when the instructions close", async () => {
    await render();
    trigger().focus();
    await click(trigger());
    expect(dialog()).not.toBeNull();
    await close();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });
  it("closes with Escape and restores focus", async () => {
    await render();
    trigger().focus();
    await click(trigger());
    await act(async () => {
      document.dispatchEvent(
        new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
    });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });
  it("does not automatically prompt, captures before mounting, and keeps the event across presentation transition", async () => {
    const prompt = event();
    window.dispatchEvent(prompt);
    expect(prompt.prompt).not.toHaveBeenCalled();
    await render();
    await act(async () => root.render(<></>));
    await render(true);
    await click(trigger());
    expect(prompt.prompt).toHaveBeenCalledOnce();
    expect(dialog()?.textContent).toContain("Installation was not completed");
    await close();
    await click(trigger());
    expect(prompt.prompt).toHaveBeenCalledOnce();
  });
  it("calls native prompt synchronously from click and treats accepted as not yet installed", async () => {
    const prompt = event("accepted");
    window.dispatchEvent(prompt);
    await render();
    await act(async () => {
      trigger().click();
      expect(prompt.prompt).toHaveBeenCalledOnce();
    });
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toContain(
      "not yet confirmed"
    );
    expect(trigger()).toBeDefined();
    expect(controller.getSnapshot().installed).toBe(false);
  });
  it("renders sanitized failure guidance and supports another eligible event", async () => {
    const prompt = event();
    prompt.prompt = vi.fn(() =>
      Promise.reject(new Error("secret private URL"))
    );
    window.dispatchEvent(prompt);
    await render();
    await click(trigger());
    expect(dialog()?.textContent).toContain("could not complete");
    expect(document.body.textContent).not.toContain("secret private URL");
    await close();
    const next = event("accepted");
    await act(async () => {
      window.dispatchEvent(next);
    });
    await click(trigger());
    expect(next.prompt).toHaveBeenCalledOnce();
  });
  it("shares singleflight across two controls without opening a second dialog", async () => {
    let resolve!: (choice: { outcome: "dismissed" }) => void;
    const prompt = event();
    prompt.prompt = vi.fn(
      () =>
        new Promise<{ outcome: "dismissed" }>(yes => {
          resolve = yes;
        })
    );
    window.dispatchEvent(prompt);
    await render(false, 2);
    await act(async () => {
      trigger(0).click();
      trigger(1).click();
    });
    expect(prompt.prompt).toHaveBeenCalledOnce();
    expect(trigger(0).disabled).toBe(true);
    expect(trigger(1).disabled).toBe(true);
    expect(dialog()).toBeNull();
    await act(async () => {
      resolve({ outcome: "dismissed" });
    });
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1);
  });
  it("appinstalled hides controls, closes instructions and prevents a pending result from reopening", async () => {
    let resolve!: (choice: { outcome: "dismissed" }) => void;
    const prompt = event();
    prompt.prompt = vi.fn(
      () =>
        new Promise<{ outcome: "dismissed" }>(yes => {
          resolve = yes;
        })
    );
    window.dispatchEvent(prompt);
    await render();
    await click(trigger());
    await act(async () => {
      window.dispatchEvent(new window.Event("appinstalled"));
    });
    expect(trigger()).toBeUndefined();
    expect(dialog()).toBeNull();
    await act(async () => {
      resolve({ outcome: "dismissed" });
    });
    expect(dialog()).toBeNull();
  });
  it("hides in standalone and closes an open manual dialog on display-mode change", async () => {
    await render();
    await click(trigger());
    expect(dialog()).not.toBeNull();
    await act(async () => {
      Object.assign(media, { matches: true });
      media.dispatchEvent(new window.Event("change"));
    });
    expect(trigger()).toBeUndefined();
    expect(dialog()).toBeNull();
  });
  it("hides for iOS navigator.standalone and gives Safari steps in the ordinary browser", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      "iPhone Safari"
    );
    Object.defineProperty(window.navigator, "standalone", {
      value: true,
      configurable: true,
    });
    controller.refresh();
    await render();
    expect(trigger()).toBeUndefined();
    Object.defineProperty(window.navigator, "standalone", {
      value: false,
      configurable: true,
    });
    await act(async () => controller.refresh());
    await click(trigger());
    expect(dialog()?.textContent).toContain("iPhone or iPad · Safari");
    Reflect.deleteProperty(window.navigator, "standalone");
  });
  it("is fail-closed for company, rental or signing contexts and closes on context exit", async () => {
    eligible = false;
    controller.refresh();
    await render();
    expect(trigger()).toBeUndefined();
    eligible = true;
    await act(async () => controller.refresh());
    await click(trigger());
    eligible = false;
    await act(async () => controller.refresh());
    expect(trigger()).toBeUndefined();
    expect(dialog()).toBeNull();
  });
  it("explains embedded Preview limitations and does not hijack its event", async () => {
    vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
    controller.refresh();
    const prompt = event();
    window.dispatchEvent(prompt);
    await render();
    await click(trigger());
    expect(prompt.defaultPrevented).toBe(false);
    expect(prompt.prompt).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain(
      "not available inside this embedded Preview"
    );
  });
  it("gives in-app browser hints without claiming to install from another app", async () => {
    vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(
      "Android Instagram"
    );
    controller.refresh();
    const prompt = event();
    window.dispatchEvent(prompt);
    await render();
    await click(trigger());
    expect(prompt.defaultPrevented).toBe(false);
    expect(prompt.prompt).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("appears to be an in-app browser");
  });
  it("unmounts during pending prompt without losing global state or rendering a late dialog", async () => {
    let resolve!: (choice: { outcome: "accepted" }) => void;
    const prompt = event();
    prompt.prompt = vi.fn(
      () =>
        new Promise<{ outcome: "accepted" }>(yes => {
          resolve = yes;
        })
    );
    window.dispatchEvent(prompt);
    await render();
    await click(trigger());
    await act(async () => root.render(<></>));
    await act(async () => resolve({ outcome: "accepted" }));
    expect(dialog()).toBeNull();
    expect(controller.getSnapshot().result).toBe("accepted");
    await render();
    expect(trigger()).toBeDefined();
  });
});
