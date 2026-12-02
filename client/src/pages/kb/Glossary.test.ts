// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GLOSSARY_CATEGORIES,
  glossaryGroupId,
  groupGlossary,
  normalizeGlossaryText,
  searchGlossary,
} from "./Glossary.helpers";

// Keep authentication, account data, and all shell workflows out of page tests.
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("main", { "data-testid": "whip-layout" }, children),
}));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));

import GlossaryPage, { GLOSSARY } from "./Glossary";

let host: HTMLDivElement;
let root: Root;
let writeText: ReturnType<typeof vi.fn>;
let network: ReturnType<typeof vi.fn>;
let originalClipboard: PropertyDescriptor | undefined;

beforeEach(() => {
  (globalThis as any).React = React;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  network = vi.fn(() => {
    throw new Error("Live APIs are forbidden in glossary tests");
  });
  vi.stubGlobal("fetch", network);
  writeText = vi.fn().mockResolvedValue(undefined);
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  expect(network).not.toHaveBeenCalled();
  if (originalClipboard)
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  else delete (navigator as any).clipboard;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function renderPage() {
  await act(async () => root.render(React.createElement(GlossaryPage)));
}
function searchInput(): HTMLInputElement {
  return host.querySelector<HTMLInputElement>("#glossary-search")!;
}
async function search(query: string) {
  await act(async () => {
    // Bypass React's tracker so this exercises the actual controlled onChange.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(searchInput(), query);
    searchInput().dispatchEvent(new Event("input", { bubbles: true }));
    searchInput().dispatchEvent(new Event("change", { bubbles: true }));
  });
}
function button(label: string): HTMLButtonElement {
  const match = Array.from(
    host.querySelectorAll<HTMLButtonElement>("button")
  ).find(
    element =>
      element.getAttribute("aria-label") === label ||
      element.textContent?.trim() === label
  );
  expect(match, `Expected button: ${label}`).toBeDefined();
  return match!;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
async function category(name: string) {
  const match = host.querySelector<HTMLButtonElement>(
    `button[aria-label^="${name} category,"]`
  );
  expect(match).not.toBeNull();
  await click(match!);
}
function visibleTerms(): string[] {
  return Array.from(
    host.querySelectorAll("article h3"),
    element => element.textContent!
  );
}

function terms(query: string): string[] {
  return searchGlossary(GLOSSARY, query).map(entry => entry.term);
}

describe("glossary terminology and search helpers", () => {
  it("preserves every original term, category and definition byte-for-byte", () => {
    expect(GLOSSARY).toHaveLength(56);
    // Fingerprint captured from the original committed glossary before this change.
    expect(
      createHash("sha256").update(JSON.stringify(GLOSSARY)).digest("hex")
    ).toBe("96e26fae7bbb4d8cbe0d93694e7ae59c47c1c349c6103841534c9ef93b502b6d");
    expect(new Set(GLOSSARY.map(entry => entry.term)).size).toBe(
      GLOSSARY.length
    );
  });

  it("normalizes capitalization, punctuation, spacing and ampersands", () => {
    expect(normalizeGlossaryText("  WEAR & TEAR!!  ")).toBe("wear and tear");
    expect(terms("wear and tear")).toContain("Wear & Tear");
    expect(terms(" UM-UIM ")[0]).toBe("UM/UIM");
    expect(terms(" condition-report CR ")[0]).toBe("Condition Report (CR)");
  });

  it("finds full acronym names and non-contiguous definition words", () => {
    expect(terms("  actual   CASH value  ")).toContain("ACV");
    expect(terms("medical no fault")).toContain("PIP");
    expect(terms("transportation network company")).toContain("TNC");
    expect(terms("medical nonexistentword")).toEqual([]);
  });

  it("puts exact and prefix term matches ahead of incidental definition mentions", () => {
    expect(terms("ACV")[0]).toBe("ACV");
    expect(terms("TNC Period 1")[0]).toBe("TNC Period 1");
    expect(terms("Whip").slice(0, 2)).toEqual(["Whip", "Whip Pay"]);
  });

  it("combines query and category and treats blank or punctuation-only input as browsing", () => {
    expect(searchGlossary(GLOSSARY, "TNC", "Legal")).toEqual([]);
    expect(
      searchGlossary(GLOSSARY, "", "Legal").every(
        entry => entry.cat === "Legal"
      )
    ).toBe(true);
    expect(searchGlossary(GLOSSARY, "   ")).toEqual(searchGlossary(GLOSSARY));
    expect(searchGlossary(GLOSSARY, "!!!")).toEqual(searchGlossary(GLOSSARY));
  });

  it("groups numbered terms first and sorts all terms within A–Z groups", () => {
    const groups = groupGlossary(searchGlossary(GLOSSARY));
    expect(groups[0]).toEqual({
      letter: "#",
      entries: [GLOSSARY.find(entry => entry.term === "10K")!],
    });
    expect(groups.map(group => group.letter)).toEqual([
      "#",
      "A",
      "B",
      "C",
      "D",
      "E",
      "F",
      "I",
      "L",
      "M",
      "P",
      "R",
      "S",
      "T",
      "U",
      "W",
    ]);
    expect(
      groups
        .find(group => group.letter === "T")!
        .entries.map(entry => entry.term)
    ).toEqual([
      "TAVT",
      "Textline",
      "TNC",
      "TNC Inspection",
      "TNC Period 0",
      "TNC Period 1",
      "TNC Period 2",
      "TNC Period 3",
      "Total Loss",
    ]);
    expect(glossaryGroupId("#")).toBe("glossary-letter-numbers");
  });
});

describe("Claims Glossary page interactions", () => {
  it("uses one Whip shell and the shared frame, with all definitions readable and search labeled", async () => {
    await renderPage();
    expect(host.querySelectorAll('[data-testid="whip-layout"]')).toHaveLength(
      1
    );
    expect(host.querySelectorAll("h1")).toHaveLength(1);
    expect(host.querySelector("h1")?.textContent).toBe("Claims Glossary");
    expect(
      host.querySelector('a[href="/reference-hub"]')?.textContent
    ).toContain("Reference Hub");
    expect(
      host.querySelector('label[for="glossary-search"]')?.textContent
    ).toBe("Search terms or definitions");
    expect(searchInput().getAttribute("aria-describedby")).toBe(
      "glossary-search-help"
    );
    expect(visibleTerms()).toHaveLength(56);
    for (const entry of GLOSSARY) {
      const article = Array.from(host.querySelectorAll("article")).find(
        element => element.querySelector("h3")?.textContent === entry.term
      )!;
      expect(article.querySelector("p")?.textContent).toBe(entry.def);
      expect(article.className).toContain("bg-card");
      expect(article.className).toContain("text-card-foreground");
    }
  });

  it("searches real input, displays ranked results and updates category counts", async () => {
    await renderPage();
    await search("  ACV  ");
    expect(visibleTerms()[0]).toBe("ACV");
    expect(visibleTerms().length).toBeLessThan(GLOSSARY.length);
    expect(host.querySelector("#glossary-results")?.textContent).toContain(
      "best term matches first"
    );
    expect(
      host.querySelector('nav[aria-label="Jump to glossary letter"]')
    ).toBeNull();
    for (const cat of GLOSSARY_CATEGORIES) {
      const count = searchGlossary(GLOSSARY, "ACV", cat).length;
      expect(
        host.querySelector(
          `button[aria-label="${cat} category, ${count} terms"]`
        )
      ).not.toBeNull();
    }
  });

  it("combines categories and search, exposes pressed state and restores all terms on reset", async () => {
    await renderPage();
    await category("Claims");
    expect(
      host
        .querySelector('button[aria-label^="Claims category,"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(visibleTerms()).toEqual(
      searchGlossary(GLOSSARY, "", "Claims").map(entry => entry.term)
    );
    await search("ACV");
    expect(visibleTerms()).toEqual(
      searchGlossary(GLOSSARY, "ACV", "Claims").map(entry => entry.term)
    );
    await click(button("Reset all filters"));
    expect(searchInput().value).toBe("");
    expect(document.activeElement).toBe(searchInput());
    expect(visibleTerms()).toHaveLength(56);
    expect(
      host
        .querySelector('button[aria-label^="All category,"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("clears query by button or Escape without losing the chosen category", async () => {
    await renderPage();
    await category("Claims");
    await search("ACV");
    await click(button("Clear search"));
    expect(searchInput().value).toBe("");
    expect(document.activeElement).toBe(searchInput());
    expect(visibleTerms()).toHaveLength(
      searchGlossary(GLOSSARY, "", "Claims").length
    );
    await search("PIP");
    await act(async () =>
      searchInput().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
    );
    expect(searchInput().value).toBe("");
    expect(
      host
        .querySelector('button[aria-label^="Claims category,"]')
        ?.getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("makes an empty category search recoverable without discarding the query", async () => {
    await renderPage();
    await category("Legal");
    await search("ACV");
    expect(visibleTerms()).toEqual([]);
    expect(host.querySelector("#glossary-results")?.textContent).toContain(
      "No matching terms"
    );
    expect(host.querySelector("#glossary-results")?.textContent).toContain(
      "available in other categories"
    );
    await click(button("Search all categories"));
    expect(searchInput().value).toBe("ACV");
    expect(visibleTerms()[0]).toBe("ACV");
  });

  it("offers useful guidance and full reset when no definition matches anywhere", async () => {
    await renderPage();
    await category("Internal");
    await search("nonexistentword");
    expect(host.querySelector("#glossary-results")?.textContent).toContain(
      "Try fewer words"
    );
    expect(host.querySelector("#glossary-results")?.textContent).toContain(
      "in Internal"
    );
    expect(
      host.querySelector('button[aria-label^="All category,"]')?.textContent
    ).toContain("0");
    await click(button("Reset search and categories"));
    expect(visibleTerms()).toHaveLength(56);
    expect(document.activeElement).toBe(searchInput());
  });

  it("provides only real A–Z jump targets and moves keyboard focus to their headings", async () => {
    await renderPage();
    const links = Array.from(
      host.querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="Jump to glossary letter"] a'
      )
    );
    expect(links[0].getAttribute("href")).toBe("#glossary-letter-numbers");
    for (const link of links)
      expect(host.querySelector(link.getAttribute("href")!)).not.toBeNull();
    expect(host.querySelector('a[aria-label="Jump to Z"]')).toBeNull();
    const target = host.querySelector<HTMLElement>("#glossary-letter-t")!;
    const scroll = vi
      .spyOn(target, "scrollIntoView")
      .mockImplementation(() => {});
    await click(
      host.querySelector<HTMLAnchorElement>('a[aria-label="Jump to T"]')!
    );
    expect(document.activeElement).toBe(target);
    expect(scroll).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
    await category("Legal");
    expect(host.querySelector('a[aria-label="Jump to T"]')).toBeNull();
    expect(host.querySelector('a[aria-label="Jump to L"]')).not.toBeNull();
  });

  it("copies the complete original definition with an accessible success message", async () => {
    await renderPage();
    await search("ACV");
    await click(button("Copy definition for ACV"));
    const entry = GLOSSARY.find(item => item.term === "ACV")!;
    expect(writeText).toHaveBeenCalledWith(`ACV: ${entry.def}`);
    expect(host.querySelector("article [role='status']")?.textContent).toBe(
      "ACV definition copied."
    );
    expect(button("Copy definition for ACV").textContent).toContain("Copied");
  });

  it("handles denied or unavailable clipboard access with manual-copy guidance", async () => {
    await renderPage();
    await search("ACV");
    writeText.mockRejectedValueOnce(new Error("Permission denied"));
    await click(button("Copy definition for ACV"));
    expect(
      host.querySelector("article [role='status']")?.textContent
    ).toContain("Select the definition to copy it manually");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    await click(button("Copy definition for ACV"));
    expect(
      host.querySelector("article [role='status']")?.textContent
    ).toContain("Copy unavailable");
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(button("Copy definition for ACV").disabled).toBe(false);
  });
});
