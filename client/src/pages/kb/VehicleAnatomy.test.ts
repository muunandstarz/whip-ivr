// @vitest-environment happy-dom
import React, { act } from "react";
import { readFileSync } from "node:fs";

const scopedStyles = readFileSync(
  `${process.cwd()}/client/src/pages/kb/VehicleAnatomy.css`,
  "utf8"
);
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGINAL_PARTS, ORIGINAL_GUIDE } from "./VehicleAnatomy.fixtures";

// Isolate the page from auth, call, account, directory and database hooks in the shell.
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("main", { "data-test-shell": "whip" }, children),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: new Proxy(
    {},
    {
      get: () => {
        throw new Error("Vehicle Anatomy must not call live APIs");
      },
    }
  ),
}));
import VehicleAnatomy from "./VehicleAnatomy";

let container: HTMLDivElement;
let root: Root;
const list = () =>
  container.querySelector<HTMLElement>(
    '[aria-labelledby="anatomy-list-heading"]'
  )!;
const detail = () => container.querySelector<HTMLElement>("#anatomy-detail")!;
const search = () =>
  container.querySelector<HTMLInputElement>("#anatomy-search")!;
const componentButtons = () =>
  Array.from(
    list().querySelectorAll<HTMLButtonElement>(
      'button[aria-controls="anatomy-detail"]'
    )
  );
const component = (label: string) =>
  componentButtons().find(button => button.textContent?.includes(label))!;
const diagramButton = (id: number) =>
  container.querySelector<HTMLButtonElement>(
    `button[aria-label^="Diagram component ${id}:"]`
  )!;
const namedButton = (name: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    button =>
      button.textContent?.trim() === name ||
      button.getAttribute("aria-label") === name
  )!;
async function click(button: HTMLButtonElement) {
  await act(async () => button.click());
}
async function typeQuery(value: string) {
  await act(async () => {
    const input = search();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function escape(element: HTMLElement) {
  await act(async () =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
    )
  );
}
function openDiagram() {
  container.querySelector<HTMLDetailsElement>("details")!.open = true;
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(VehicleAnatomy)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.documentElement.className = "";
  vi.unstubAllGlobals();
});

describe("Vehicle Anatomy repaired reference interaction", () => {
  it("uses one Whip shell and the real ResourcePageFrame with a return link and no invented vehicle selector", () => {
    expect(container.querySelectorAll('[data-test-shell="whip"]')).toHaveLength(
      1
    );
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("h1")?.textContent).toBe("Vehicle Anatomy");
    expect(
      container.querySelector<HTMLAnchorElement>('a[href="/reference-hub"]')
        ?.textContent
    ).toContain("Reference Hub");
    expect(container.querySelectorAll("select")).toHaveLength(0);
    expect(container.textContent).toContain(
      "not a model-specific repair or coverage determination"
    );
    expect(componentButtons()).toHaveLength(15);
    expect(detail().textContent).toContain("Select a component");
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "15 of 15 components available"
    );
  });

  it("preserves every existing source description, documentation tip and claim example verbatim", async () => {
    for (const part of ORIGINAL_PARTS) {
      await click(component(part.label));
      expect(detail().querySelector("h2")?.textContent).toBe(part.label);
      expect(
        Array.from(detail().querySelectorAll("p")).some(
          p => p.textContent === part.description
        )
      ).toBe(true);
      const lists = detail().querySelectorAll("ul");
      expect(
        Array.from(lists[0].querySelectorAll("li")).map(li => li.textContent)
      ).toEqual(part.docTips);
      expect(
        Array.from(lists[1].querySelectorAll("li")).map(li => li.textContent)
      ).toEqual(part.commonClaims);
      expect(component(part.label).getAttribute("aria-pressed")).toBe("true");
      expect(diagramButton(part.id).getAttribute("aria-pressed")).toBe("true");
    }
    const guide = container.querySelector(
      '[aria-labelledby="anatomy-guide-heading"]'
    )!;
    expect(
      Array.from(guide.querySelectorAll("li")).map(li => li.textContent)
    ).toEqual(ORIGINAL_GUIDE);
  });

  it("focuses readable details, keeps repeated selection open, and restores the originating label on close", async () => {
    const hood = component("Hood");
    await click(hood);
    expect(document.activeElement).toBe(detail());
    expect(detail().querySelector("h2")?.textContent).toBe("Hood");
    await click(hood);
    expect(detail().querySelector("h2")?.textContent).toBe("Hood");
    await click(namedButton("Close component guidance"));
    expect(detail().textContent).toContain("Select a component");
    expect(document.activeElement).toBe(hood);
    expect(hood.getAttribute("aria-pressed")).toBe("false");
  });

  it("searches labels, aliases in descriptions, documentation tips and claim types without changing the selected part", async () => {
    await typeQuery("  BACKGLASS  ");
    expect(componentButtons().map(button => button.textContent)).toEqual([
      "4Rear Window",
    ]);
    await click(component("Rear Window"));
    await typeQuery("heated camera");
    expect(componentButtons().map(button => button.textContent)).toEqual([
      "10Side Mirror",
    ]);
    expect(detail().querySelector("h2")?.textContent).toBe("Rear Window");
    expect(detail().textContent).toContain(
      "outside the current search results"
    );
    await typeQuery("POTHOLE");
    expect(componentButtons()).toHaveLength(2);
    expect(component("Front Wheel / Tire")).toBeDefined();
    expect(component("Rear Wheel / Tire")).toBeDefined();
    await typeQuery("hinge");
    expect(componentButtons()).toHaveLength(3);
    await typeQuery("   ");
    expect(componentButtons()).toHaveLength(15);
  });

  it("shows a truthful no-match state with no pins and offers a clear recovery action", async () => {
    await typeQuery("not-a-real-part");
    expect(componentButtons()).toHaveLength(0);
    expect(
      container.querySelectorAll('button[aria-label^="Diagram component"]')
    ).toHaveLength(0);
    expect(list().textContent).toContain(
      "No components match “not-a-real-part”."
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "No matching components"
    );
    expect(detail().textContent).toContain("Select a component");
    await click(namedButton("Show all components"));
    expect(search().value).toBe("");
    expect(document.activeElement).toBe(search());
    expect(componentButtons()).toHaveLength(15);
  });

  it("announces result counts, clears on Escape in search and returns focus safely when selection is filtered out", async () => {
    expect(search().getAttribute("aria-describedby")).toContain(
      "anatomy-result-count"
    );
    expect(
      container.querySelector('label[for="anatomy-search"]')?.textContent
    ).toBe("Search components and guidance");
    await typeQuery("hail");
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "7 of 15 components match your search"
    );
    await escape(search());
    expect(search().value).toBe("");
    expect(document.activeElement).toBe(search());
    await click(component("Hood"));
    await typeQuery("pothole");
    await escape(detail());
    expect(document.activeElement).toBe(search());
    expect(detail().textContent).toContain("Select a component");
    expect(search().value).toBe("pothole");
    await click(namedButton("Clear search"));
    expect(componentButtons()).toHaveLength(15);
  });

  it("gives native keyboard controls meaningful names, pressed state, visible focus and 44px minimum label targets", async () => {
    for (const button of componentButtons()) {
      expect(button.tagName).toBe("BUTTON");
      expect(button.type).toBe("button");
      expect(button.tabIndex).toBe(0);
      expect(button.textContent).toMatch(/[A-Za-z]/);
      expect(button.getAttribute("aria-pressed")).toBe("false");
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("focus-visible:ring-2");
      expect(button.getAttribute("aria-controls")).toBe("anatomy-detail");
    }
    component("Roof").focus();
    expect(document.activeElement).toBe(component("Roof"));
    await click(component("Roof"));
    await escape(detail());
    expect(document.activeElement).toBe(component("Roof"));
  });

  it("keeps original reference locations and uses nonoverlapping compact callouts with synchronized selection", async () => {
    openDiagram();
    expect(
      container.querySelector<HTMLImageElement>("img")?.getAttribute("src")
    ).toBe("/manus-storage/sedan-anatomy_c3bdb4de.png");
    expect(container.querySelector<HTMLImageElement>("img")?.alt).toContain(
      "front left and rear right"
    );
    expect(diagramButton(3).dataset.referenceX).toBe("56");
    expect(diagramButton(3).dataset.referenceY).toBe("24");
    expect(diagramButton(14).dataset.referenceX).toBe("78");
    expect(diagramButton(14).dataset.referenceY).toBe("62");
    expect(container.querySelectorAll(".anatomy-leaders line")).toHaveLength(
      15
    );
    expect(
      container.querySelector(".anatomy-leaders")?.getAttribute("aria-hidden")
    ).toBe("true");
    const pins = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-label^="Diagram component"]'
      )
    );
    for (const [i, pin] of pins.entries()) {
      expect(pin.getAttribute("aria-label")).toMatch(
        /^Diagram component \d+: .+/
      );
      expect(pin.className).toContain("anatomy-pin");
      for (const other of pins.slice(i + 1)) {
        const dx =
          Math.abs(parseFloat(pin.style.left) - parseFloat(other.style.left)) *
          2.2;
        const dy =
          Math.abs(parseFloat(pin.style.top) - parseFloat(other.style.top)) *
          1.2375;
        expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(28);
      }
    }
    await click(diagramButton(3));
    expect(component("Roof").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(detail());
    await escape(detail());
    expect(document.activeElement).toBe(diagramButton(3));
  });

  it("returns to search rather than a hidden pin when the optional diagram is closed", async () => {
    openDiagram();
    await click(diagramButton(1));
    container.querySelector<HTMLDetailsElement>("details")!.open = false;
    await escape(detail());
    expect(document.activeElement).toBe(search());
  });

  it("removes unverified pins on image failure while retaining the full searchable guidance", async () => {
    openDiagram();
    await act(async () =>
      container.querySelector("img")!.dispatchEvent(new Event("error"))
    );
    expect(container.querySelector("img")).toBeNull();
    expect(
      container.querySelectorAll('button[aria-label^="Diagram component"]')
    ).toHaveLength(0);
    expect(container.textContent).toContain(
      "The reference image could not load"
    );
    await typeQuery("backglass");
    await click(component("Rear Window"));
    expect(detail().textContent).toContain("Check defroster grid");
  });

  it("groups the expanded bounded car, guidance and component selection in one responsive workspace", () => {
    const workspace = container.querySelector(".anatomy-workspace")!;
    expect(workspace.getAttribute("aria-label")).toBe(
      "Vehicle component workspace"
    );
    expect(workspace.querySelector(".anatomy-visual")).not.toBeNull();
    expect(workspace.querySelector(".anatomy-guidance")).toBe(detail());
    expect(workspace.querySelector(".anatomy-components")).toBe(list());
    expect(container.querySelector<HTMLDetailsElement>("details")?.open).toBe(
      true
    );
    expect(workspace.nextElementSibling?.getAttribute("aria-labelledby")).toBe(
      "anatomy-guide-heading"
    );
    expect(scopedStyles).toContain(
      'grid-template-areas: "visual guidance" "components guidance"'
    );
    expect(scopedStyles).toContain(
      "@container anatomy-page (min-width: 42rem)"
    );
    expect(scopedStyles).toContain("max-width: 31.25rem");
    expect(scopedStyles).toContain("aspect-ratio: 16 / 9");
    expect(scopedStyles).not.toMatch(/900px|overflow-x|position:\s*fixed/);
  });

  it.each([320, 390])(
    "stacks the compact car then immediate guidance and full-size accessible labels at %ipx",
    width => {
      vi.stubGlobal("innerWidth", width);
      expect(scopedStyles).toContain(
        'grid-template-areas: "visual" "guidance" "components"'
      );
      expect(list().querySelector("ul")?.className).toContain("grid-cols-1");
      const diagram = container.querySelector(
        '[aria-label="Sedan component diagram"]'
      )!;
      expect(diagram.getAttribute("role")).toBe("group");
      expect(diagram.className).not.toMatch(/overflow-x|min-w-\[/);
      expect(diagram.firstElementChild?.className).toBe(
        "anatomy-diagram-canvas"
      );
      expect(scopedStyles).toContain("clamp(1.75rem, 8cqi, 2.5rem)");
      expect(search().className).toContain("text-base");
      expect(detail().className).toContain("min-w-0");
      expect(container.textContent).not.toContain("scroll sideways");
    }
  );

  it.each(["light", "dark", "high-contrast"])(
    "uses semantic card, accent and focus tokens for %s without animated control movement",
    async theme => {
      document.documentElement.className = theme === "light" ? "" : theme;
      await click(component("Side Mirror"));
      expect(list().className).toContain("bg-card");
      expect(list().className).toContain("text-card-foreground");
      expect(detail().className).toContain("bg-card");
      expect(detail().className).toContain("text-card-foreground");
      expect(component("Side Mirror").className).toContain(
        "bg-accent text-accent-foreground"
      );
      expect(component("Side Mirror").className).toContain("border-foreground");
      expect(component("Side Mirror").querySelector("svg")).not.toBeNull();
      for (const button of container.querySelectorAll("button")) {
        expect(button.className).toContain("focus-visible:ring-ring");
        expect(button.className).not.toMatch(
          /animate-|scale-|transition-all|#ff6221|#171b31/
        );
      }
    }
  );
});
