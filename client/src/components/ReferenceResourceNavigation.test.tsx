// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReferenceResourceNavigation from "./ReferenceResourceNavigation";
import {
  referenceLinkActive,
  referenceNavigationLinks,
} from "@/lib/referenceNavigation";

let root: Root, host: HTMLDivElement;
const closed = vi.fn();
const find = (label: string) =>
  Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent === label
  )!;
const panel = (button: HTMLButtonElement) =>
  document.getElementById(button.getAttribute("aria-controls")!)!;
async function render(sidebar = false) {
  await act(async () =>
    root.render(
      <ReferenceResourceNavigation
        admin={false}
        isImpersonating={false}
        sidebar={sidebar}
        onNavigate={closed}
      />
    )
  );
}
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function pointer(node: HTMLElement, type: string, pointerType = "mouse") {
  await act(async () =>
    node.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true }))
  );
}
beforeEach(() => {
  window.history.replaceState(null, "", "/reference-hub");
  closed.mockReset();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network forbidden");
    })
  );
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as any);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("compact accessible reference resource dropdowns", () => {
  it("keeps Hub dropdowns collapsed, but coverage and Total Recon immediately available", async () => {
    await render();
    for (const label of ["Featured calculators", "Liability & recovery"]) {
      const trigger = find(label);
      expect(trigger.type).toBe("button");
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(panel(trigger).hidden).toBe(true);
      expect(panel(trigger).getAttribute("aria-labelledby")).toBe(trigger.id);
      expect(trigger.className).toContain("min-h-11");
      expect(trigger.className).toContain("focus-visible:ring-2");
    }
    expect(host.querySelector('a[href="/kb/reference-hub"]')?.textContent).toBe(
      "Coverage Reference"
    );
    expect(host.querySelector('a[href="/kb/total-recon"]')?.textContent).toBe(
      "Total Recon Repairs"
    );
    expect(host.querySelector("a button, button a, a a")).toBeNull();
  });
  it.each(["Featured calculators", "Liability & recovery"] as const)(
    "click opens exact catalog targets for %s, a second click dismisses",
    async group => {
      await render();
      const trigger = find(group);
      await click(trigger);
      expect(
        Array.from(panel(trigger).querySelectorAll("a")).map(node =>
          node.getAttribute("href")
        )
      ).toEqual(
        referenceNavigationLinks(group, false, false).map(link => link.href)
      );
      expect(panel(trigger).hidden).toBe(false);
      await click(trigger);
      expect(panel(trigger).hidden).toBe(true);
      expect(closed).not.toHaveBeenCalled();
    }
  );
  it("protects the unchanged external DV destination and does not make an internal navigation request", async () => {
    await render();
    await click(find("Featured calculators"));
    const dv = host.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expect(dv.getAttribute("href")).toBe(
      "https://dvcalc-unkzbfqd.manus.space/agent-login"
    );
    expect(dv.rel).toBe("noopener noreferrer");
    expect(dv.textContent).toContain("Opens in a new tab");
  });
  it("supports fine-mouse hover; a click pins it while crossing children", async () => {
    await render();
    const trigger = find("Liability & recovery");
    await pointer(trigger, "pointerover");
    expect(panel(trigger).hidden).toBe(false);
    await click(trigger);
    await pointer(trigger.parentElement!, "pointerout");
    expect(panel(trigger).hidden).toBe(false);
    await click(trigger);
    expect(panel(trigger).hidden).toBe(true);
  });
  it.each(["touch", "pen"])(
    "ignores %s hover and supports explicit touch-style click",
    async pointerType => {
      await render();
      const trigger = find("Liability & recovery");
      await pointer(trigger, "pointerover", pointerType);
      expect(panel(trigger).hidden).toBe(true);
      await click(trigger);
      expect(panel(trigger).hidden).toBe(false);
    }
  );
  it("ignores mouse hover on a coarse/no-hover screen", async () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false } as any);
    await render();
    const trigger = find("Liability & recovery");
    await pointer(trigger, "pointerover");
    expect(panel(trigger).hidden).toBe(true);
  });
  it.each(["Liability & recovery", "Knowledge & policies"])(
    "keeps sidebar %s click-controlled even on a fine-mouse screen",
    async label => {
      await render(true);
      const trigger = find(label);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      for (const pointerType of ["mouse", "pen", "touch"]) {
        await pointer(trigger, "pointerover", pointerType);
        expect(panel(trigger).hidden).toBe(true);
        await pointer(trigger.parentElement!, "pointerout", pointerType);
        expect(panel(trigger).hidden).toBe(true);
      }
      await click(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      for (const pointerType of ["mouse", "pen", "touch"]) {
        await pointer(trigger.parentElement!, "pointerout", pointerType);
        await pointer(trigger, "pointerover", pointerType);
        expect(panel(trigger).hidden).toBe(false);
      }
      await act(async () => {
        panel(trigger).querySelector<HTMLAnchorElement>("a")!.focus();
        find(
          label === "Liability & recovery"
            ? "Knowledge & policies"
            : "Liability & recovery"
        ).focus();
      });
      expect(panel(trigger).hidden).toBe(false);
      await click(trigger);
      await pointer(trigger, "pointerover");
      expect(panel(trigger).hidden).toBe(true);
      expect(trigger.className).toContain("min-h-11");
      for (const link of Array.from(panel(trigger).querySelectorAll("a")))
        expect(link.className).toContain("min-h-11");
      expect(closed).not.toHaveBeenCalled();
    }
  );
  it.each(["mouse", "touch", "pen"])(
    "waits for a completed %s click before switching in-flow sidebar groups",
    async pointerType => {
      await render(true);
      const liability = find("Liability & recovery");
      const knowledge = find("Knowledge & policies");
      await click(liability);
      await pointer(knowledge, "pointerdown", pointerType);
      expect(panel(liability).hidden).toBe(false);
      expect(panel(knowledge).hidden).toBe(true);
      await pointer(knowledge, "pointerup", pointerType);
      expect(panel(liability).hidden).toBe(false);
      await click(knowledge);
      expect(panel(liability).hidden).toBe(true);
      expect(panel(knowledge).hidden).toBe(false);
      await click(knowledge);
      expect(panel(knowledge).hidden).toBe(true);
      expect(closed).not.toHaveBeenCalled();
    }
  );
  it.each(["Enter", " "])(
    "retains native %j activation, Escape restores focus from links",
    async key => {
      await render();
      const trigger = find("Liability & recovery");
      await act(async () => {
        trigger.focus();
        trigger.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true })
        );
        trigger.click();
      });
      const link = panel(trigger).querySelector<HTMLAnchorElement>("a")!;
      await act(async () => {
        link.focus();
        link.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
          })
        );
      });
      expect(panel(trigger).hidden).toBe(true);
      expect(document.activeElement).toBe(trigger);
    }
  );
  it.each([false, true])(
    "dismisses outside on completed click without hidden-link focus (sidebar=%s)",
    async sidebar => {
      await render(sidebar);
      const trigger = find("Liability & recovery");
      await click(trigger);
      await act(async () =>
        panel(trigger).querySelector<HTMLAnchorElement>("a")!.focus()
      );
      await pointer(document.body, "pointerdown", "touch");
      expect(panel(trigger).hidden).toBe(false);
      await click(document.body);
      expect(panel(trigger).hidden).toBe(true);
      expect(document.activeElement).toBe(trigger);
    }
  );
  it("does not collapse an in-flow menu between a sibling pointerdown and its completed click", async () => {
    vi.mocked(window.matchMedia).mockReturnValue({ matches: false } as any);
    await render();
    const calculators = find("Featured calculators"), liability = find("Liability & recovery");
    await click(calculators);
    await pointer(liability, "pointerdown", "touch");
    expect(panel(calculators).hidden).toBe(false);
    await click(liability);
    expect(panel(calculators).hidden).toBe(true);
    expect(panel(liability).hidden).toBe(false);
    expect(panel(liability).querySelector('a[href="/kb/liability-guide?reference=traffic#liability-traffic-laws"]')).toBeTruthy();
  });
  it("routes exact traffic shortcut and closes mobile callback only on actual link selection", async () => {
    await render(true);
    const trigger = find("Liability & recovery");
    await click(trigger);
    expect(closed).not.toHaveBeenCalled();
    await click(
      panel(trigger).querySelector<HTMLAnchorElement>(
        'a[href="/kb/liability-guide?reference=traffic#liability-traffic-laws"]'
      )!
    );
    expect(window.location.pathname).toBe("/kb/liability-guide");
    expect(window.location.search).toBe("?reference=traffic");
    expect(window.location.hash).toBe("#liability-traffic-laws");
    expect(closed).toHaveBeenCalledOnce();
    expect(panel(trigger).hidden).toBe(true);
  });
  it("has one exact active liability shortcut with an arbitrary selected state", async () => {
    window.history.replaceState(
      null,
      "",
      "/kb/liability-guide?reference=negligence&state=FL#liability-state-rules"
    );
    await render(true);
    const trigger = find("Liability & recovery");
    expect(trigger.getAttribute("aria-current")).toBe("location");
    expect(
      panel(trigger).querySelectorAll('a[aria-current="page"]')
    ).toHaveLength(1);
    expect(
      panel(trigger).querySelector('a[aria-current="page"]')?.textContent
    ).toBe("Negligence Rules");
    expect(
      referenceLinkActive(
        "/kb/liability-guide",
        "/kb/liability-guide",
        "reference=traffic"
      )
    ).toBe(false);
    expect(
      referenceLinkActive(
        "/kb/liability-guide",
        "/kb/liability-guide?reference=traffic#liability-traffic-laws",
        "reference=traffic&reference=traffic"
      )
    ).toBe(false);
  });
  it("does not duplicate the main calculator sidebar and collapses on query-only transitions", async () => {
    await render(true);
    expect(find("Featured calculators")).toBeUndefined();
    expect(host.querySelector('a[href="/pro-rata"]')).toBeNull();
    const trigger = find("Liability & recovery");
    await click(trigger);
    await act(async () =>
      window.history.pushState(null, "", "/reference-hub?category=Workspaces")
    );
    expect(panel(trigger).hidden).toBe(true);
    expect(closed).not.toHaveBeenCalled();
  });
});
