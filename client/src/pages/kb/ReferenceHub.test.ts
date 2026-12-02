// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import baseline from "./ReferenceHub.facts.json";

// This page is read-only. Mock the application shell so no auth/API or live data is touched.
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-whip-shell": true }, children),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: React.ComponentProps<"a">) =>
    React.createElement("a", { href, ...props }, children),
}));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));

import ReferenceHub, {
  STATE_DATA,
  ORIGINAL_STATE_DATA,
  ORIGINAL_TL_DATA,
  TL_DATA,
  WHIP_STATES,
  UNAUTH_EXTEND,
  UNAUTH_DENY,
  DENIAL_NOTICE,
  TOTAL_LOSS_NOTICE,
  MAIL_NOTICE,
  UNAUTH_STEPS,
  MAIL_CARDS,
} from "./ReferenceHub";

let root: Root;
let container: HTMLDivElement;
let network: ReturnType<typeof vi.fn>;
const stateCodes = (attribute: string, tag = "article") =>
  Array.from(container.querySelectorAll(`${tag}[${attribute}]`)).map(node =>
    node.getAttribute(attribute)
  );
function node<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = container.querySelector<T>(selector);
  expect(element, selector).not.toBeNull();
  return element!;
}
function button(text: string) {
  const element = Array.from(
    container.querySelectorAll<HTMLButtonElement>("button")
  ).find(item => item.textContent?.trim() === text);
  expect(element, text).toBeDefined();
  return element!;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
}
async function tab(id: string) {
  await click(node(`#reference-tab-${id}`));
}
async function fill(selector: string, value: string) {
  const element = node<HTMLInputElement | HTMLSelectElement>(selector);
  await act(async () => {
    const prototype =
      element.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
      element,
      value
    );
    element.dispatchEvent(
      new Event(element.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function key(element: HTMLElement, value: string) {
  await act(async () =>
    element.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: value,
        bubbles: true,
        cancelable: true,
      })
    )
  );
}
function status() {
  return node('[role="status"]').textContent;
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  network = vi.fn(() => {
    throw new Error("Live network is forbidden in page tests");
  });
  vi.stubGlobal("fetch", network);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(ReferenceHub)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("Coverage Reference: preserved facts and actual read-only interactions", () => {
  it("preserves every original coverage, fee, state-rule, process and static routing fact", () => {
    expect(ORIGINAL_STATE_DATA).toEqual(baseline.states);
    expect(STATE_DATA.CA).toMatchObject({ bi: "30/60", pd: "15" });
    expect(STATE_DATA.HI).toMatchObject({ bi: "40/80", pd: "20" });
    expect(STATE_DATA.NJ.bi).toBe("35/70");
    expect(STATE_DATA.VT.bi).toBeNull();
    expect(ORIGINAL_TL_DATA).toEqual(baseline.totalLoss);
    expect(TL_DATA.WI.titleAmt).toBe("$214.50");
    expect(TL_DATA.NV.titleAmt).toBeNull();
    expect(TL_DATA.MD.reg).toBeNull();
    expect(WHIP_STATES).toEqual(baseline.operating);
    expect(UNAUTH_EXTEND).toEqual(baseline.extend);
    expect(UNAUTH_DENY).toEqual(baseline.deny);
    expect(DENIAL_NOTICE).toEqual(baseline.denial);
    expect(TOTAL_LOSS_NOTICE).not.toEqual(baseline.totalLossNotice);
    expect(TOTAL_LOSS_NOTICE).toContain("not automatically reimbursable");
    expect(MAIL_NOTICE).toEqual(baseline.mailNotice);
    expect(UNAUTH_STEPS).toEqual(baseline.steps);
    expect(MAIL_CARDS).toEqual(baseline.mailCards);
  });

  it("uses one existing shell and the resource frame, with all 51 entries readable on mobile and desktop", () => {
    expect(container.querySelectorAll("[data-whip-shell]")).toHaveLength(1);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(node("h1").textContent).toBe("Coverage Reference");
    expect(node('a[href="/reference-hub"]').textContent).toContain(
      "Reference Hub"
    );
    expect(stateCodes("data-coverage-state")).toHaveLength(51);
    expect(stateCodes("data-coverage-state", "tr")).toHaveLength(51);
    expect(status()).toBe("Showing 51 of 51 state entries");
    for (const [code, fact] of Object.entries(STATE_DATA)) {
      const card = node(`article[data-coverage-state="${code}"]`);
      const row = node(`tr[data-coverage-state="${code}"]`);
      for (const entry of [card, row]) {
        expect(entry.textContent).toContain(fact.name);
        if (fact.bi) expect(entry.textContent).toContain(fact.bi);
        if (fact.pd) expect(entry.textContent).toContain(fact.pd);
        if (fact.umNotes) expect(entry.textContent).toContain(fact.umNotes);
        if (fact.notes) expect(entry.textContent).toContain(fact.notes);
      }
    }
    expect(node('article[data-coverage-state="MI"]').textContent).toContain(
      "Needs verification"
    );
    expect(
      node('article[data-coverage-state="VT"]').querySelector(
        '[data-reference-status="needs-verification"]'
      )
    ).not.toBeNull();
    expect(node("[data-source-quality]").textContent).toContain(
      "51 partial jurisdictions"
    );
    expect(container.textContent).not.toContain("$Unlimk");
  });

  it("supports precise case-insensitive state codes, trimmed text, D.C. aliases and multi-word note searches", async () => {
    await fill("#reference-search", "  ca  ");
    expect(stateCodes("data-coverage-state")).toEqual(["CA"]);
    await fill("#reference-search", "MARYLAND");
    expect(stateCodes("data-coverage-state")).toEqual(["MD"]);
    await fill("#reference-search", "District of Columbia");
    expect(stateCodes("data-coverage-state")).toEqual(["DC"]);
    await fill("#reference-search", "MD floor BI");
    const expected = Object.entries(STATE_DATA)
      .filter(
        ([, fact]) => fact.mdFloor && fact.notes.toLowerCase().includes("bi")
      )
      .map(([code]) => code)
      .sort();
    // All words can match column labels as well as notes, so MD-floor entries remain discoverable.
    expect(stateCodes("data-coverage-state")).toContain("CA");
    expect(stateCodes("data-coverage-state")).toContain("GA");
    expect(
      expected.every(code => stateCodes("data-coverage-state").includes(code))
    ).toBe(true);
    await fill("#reference-search", "   ");
    expect(stateCodes("data-coverage-state")).toHaveLength(51);
  });

  it("combines operating-state and coverage filters, using text not color to communicate scope", async () => {
    await click(node('input[type="checkbox"]'));
    expect(stateCodes("data-coverage-state").sort()).toEqual(
      [...WHIP_STATES].sort()
    );
    await fill("#reference-coverage-filter", "pip");
    const expected = WHIP_STATES.filter(code => STATE_DATA[code].pip).sort();
    expect(stateCodes("data-coverage-state").sort()).toEqual(expected);
    expect(status()).toContain(
      `Showing ${expected.length} of 51 state entries`
    );
    for (const code of expected)
      expect(
        node(`article[data-coverage-state="${code}"]`).textContent
      ).toContain("Whip operating state");
    await fill("#reference-coverage-filter", "no-um");
    expect(stateCodes("data-coverage-state").sort()).toEqual(
      WHIP_STATES.filter(code => STATE_DATA[code].um === false).sort()
    );
  });

  it("resets query, state, operating-state and section filters from an actionable empty state and restores search focus", async () => {
    await fill("#reference-state", "AK");
    await click(node('input[type="checkbox"]'));
    await fill("#reference-coverage-filter", "pip");
    await fill("#reference-search", "no-match");
    expect(stateCodes("data-coverage-state")).toHaveLength(0);
    expect(container.textContent).toContain("No state entries match");
    expect(container.textContent).toContain(
      "Missing results do not determine coverage"
    );
    await click(button("Reset filters"));
    expect(node<HTMLInputElement>("#reference-search").value).toBe("");
    expect(node<HTMLSelectElement>("#reference-state").value).toBe("all");
    expect(node<HTMLSelectElement>("#reference-coverage-filter").value).toBe(
      "all"
    );
    expect(node<HTMLInputElement>('input[type="checkbox"]').checked).toBe(
      false
    );
    expect(document.activeElement).toBe(node("#reference-search"));
    expect(status()).toBe("Showing 51 of 51 state entries");
    expect(button("Reset filters").disabled).toBe(true);
  });

  it("clears only search with Escape or Clear search without losing the selected state", async () => {
    await fill("#reference-state", "VA");
    await fill("#reference-search", "notfound");
    await key(node("#reference-search"), "Escape");
    expect(stateCodes("data-coverage-state")).toEqual(["VA"]);
    expect(node<HTMLSelectElement>("#reference-state").value).toBe("VA");
    await fill("#reference-search", "2025");
    expect(node('article[data-coverage-state="VA"]').textContent).toContain(
      "Internal baseline (unverified)"
    );
    await click(button("Clear search"));
    expect(document.activeElement).toBe(node("#reference-search"));
    expect(node<HTMLSelectElement>("#reference-state").value).toBe("VA");
  });

  it("provides roving keyboard tabs with arrow wrapping, Home/End and labelled panels", async () => {
    const first = node<HTMLButtonElement>("#reference-tab-matrix");
    expect(first.tabIndex).toBe(0);
    expect(node<HTMLButtonElement>("#reference-tab-tl").tabIndex).toBe(-1);
    first.focus();
    await key(first, "ArrowRight");
    expect(node("#reference-tab-unauth").getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(document.activeElement).toBe(node("#reference-tab-unauth"));
    expect(node('[role="tabpanel"]').getAttribute("aria-labelledby")).toBe(
      "reference-tab-unauth"
    );
    await key(node("#reference-tab-unauth"), "End");
    expect(document.activeElement).toBe(node("#reference-tab-protocols"));
    await key(node("#reference-tab-protocols"), "ArrowRight");
    expect(document.activeElement).toBe(first);
    await key(first, "ArrowLeft");
    expect(document.activeElement).toBe(node("#reference-tab-protocols"));
    await key(node("#reference-tab-protocols"), "Home");
    expect(document.activeElement).toBe(first);
    expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(1);
  });

  it("keeps a state lookup across sections while preserving all displayed fee facts and verification notes", async () => {
    await fill("#reference-state", "MD");
    await tab("tl");
    expect(stateCodes("data-fee-state")).toEqual(["MD"]);
    expect(container.textContent).toContain(TOTAL_LOSS_NOTICE);
    expect(node('article[data-fee-state="MD"]').textContent).toContain("$200");
    expect(node('article[data-fee-state="MD"]').textContent).toContain(
      "Needs verification"
    );
    await click(button("Reset filters"));
    expect(stateCodes("data-fee-state")).toHaveLength(51);
    for (const [code, fact] of Object.entries(TL_DATA)) {
      for (const element of [
        node(`article[data-fee-state="${code}"]`),
        node(`tr[data-fee-state="${code}"]`),
      ]) {
        expect(element.textContent).toContain(fact.name);
        if (fact.taxRate) expect(element.textContent).toContain(fact.taxRate);
        if (fact.titleAmt) expect(element.textContent).toContain(fact.titleAmt);
        if (fact.regAmt) expect(element.textContent).toContain(fact.regAmt);
        if (fact.notes) expect(element.textContent).toContain(fact.notes);
      }
    }
  });

  it("filters total-loss tax and registration facts and searches rate values and notes", async () => {
    await tab("tl");
    await fill("#reference-fee-filter", "no-tax");
    expect(stateCodes("data-fee-state").sort()).toEqual(
      Object.entries(TL_DATA)
        .filter(([, fact]) => fact.tax === false)
        .map(([code]) => code)
        .sort()
    );
    await fill("#reference-fee-filter", "registration");
    expect(stateCodes("data-fee-state").sort()).toEqual(
      Object.entries(TL_DATA)
        .filter(([, fact]) => fact.reg === true)
        .map(([code]) => code)
        .sort()
    );
    await fill("#reference-search", "prorated");
    expect(stateCodes("data-fee-state")).toContain("CA");
    expect(stateCodes("data-fee-state")).not.toContain("MD");
    await click(button("Reset filters"));
    await fill("#reference-search", "6.25%");
    expect(stateCodes("data-fee-state").sort()).toEqual(["IL", "MA", "TX"]);
  });

  it("keeps the denial warning and four-step process unfiltered and does not invent rules for unlisted states", async () => {
    await tab("unauth");
    expect(stateCodes("data-listed-rule", "li").sort()).toEqual(
      [...UNAUTH_EXTEND, ...UNAUTH_DENY].sort()
    );
    expect(status()).toBe("Showing 19 of 19 listed state rules");
    expect(container.textContent).toContain(DENIAL_NOTICE);
    for (const step of UNAUTH_STEPS)
      expect(container.textContent).toContain(step.body);
    await fill("#reference-state", "AK");
    expect(stateCodes("data-listed-rule", "li")).toHaveLength(0);
    expect(container.textContent).toContain(
      "A missing state is not a coverage determination"
    );
    expect(container.textContent).toContain(DENIAL_NOTICE);
    expect(container.textContent).toContain(
      "4-Step Unauthorized Driver Process"
    );
  });

  it("filters and searches listed unauthorized-driver rules and opens the exact state coverage lookup", async () => {
    await tab("unauth");
    await fill("#reference-rule-filter", "deny");
    expect(stateCodes("data-listed-rule", "li").sort()).toEqual(
      [...UNAUTH_DENY].sort()
    );
    await fill("#reference-search", "Georgia");
    expect(stateCodes("data-listed-rule", "li")).toEqual(["GA"]);
    await click(node('button[aria-label="View Georgia coverage"]'));
    expect(node("#reference-tab-matrix").getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(stateCodes("data-coverage-state")).toEqual(["GA"]);
    expect(node<HTMLSelectElement>("#reference-state").value).toBe("GA");
    expect(document.activeElement).toBe(node("#reference-tab-matrix"));
    expect(node('article[data-coverage-state="GA"]').textContent).toContain(
      "Internal baseline (unverified)"
    );
  });

  it("searches static mail instructions without enabling suspended tools or applying unrelated state filters", async () => {
    await fill("#reference-state", "MD");
    await click(node('input[type="checkbox"]'));
    await tab("protocols");
    expect(status()).toBe("Showing 6 of 6 routing topics");
    expect(container.querySelector("#reference-state")).toBeNull();
    expect(container.textContent).toContain(
      "Mailroom and Mail Bot remain suspended"
    );
    expect(container.textContent).toContain(MAIL_NOTICE);
    for (const card of MAIL_CARDS) {
      expect(container.textContent).toContain(card.title);
      for (const item of card.items)
        expect(container.textContent).toContain(item);
    }
    await fill("#reference-search", "Jayla");
    expect(status()).toContain("Showing 2 of 6 routing topics");
    await fill("#reference-search", "summons");
    expect(status()).toContain("Showing 1 of 6 routing topics");
    expect(container.textContent).toContain(
      "Escalate directly to Jasmine — same day"
    );
    expect(
      container.querySelector('a[href*="mailroom"], a[href*="mail-bot"]')
    ).toBeNull();
    expect(
      Array.from(container.querySelectorAll("button")).some(element =>
        /send|enable|start mail/i.test(element.textContent ?? "")
      )
    ).toBe(false);
  });

  it("expands primary source links, effective dates and unknowns for coverage and fee cards", async () => {
    await fill("#reference-state", "CA");
    let details = node<HTMLDetailsElement>(
      'article[data-coverage-state="CA"] details'
    );
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(details.textContent).toContain("coverage.bi");
    expect(details.textContent).toContain("2025-01-01");
    expect(
      details.querySelector('a[href*="leginfo.legislature.ca.gov"]')
    ).not.toBeNull();
    expect(details.textContent).toContain("Known limits / unresolved facts");
    await tab("tl");
    details = node<HTMLDetailsElement>('article[data-fee-state="CA"] details');
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    expect(details.textContent).toContain("fees.titleAmt");
    expect(details.textContent).not.toContain("coverage.bi");
    expect(details.textContent).toContain("accessed 2026-12-02");
    expect(
      details.querySelector('a[rel="noopener noreferrer"]')
    ).not.toBeNull();
  });

  it("includes visible-focus tokens, labelled native controls, mobile card breakpoints, semantic surfaces and readable table semantics", () => {
    for (const control of container.querySelectorAll<HTMLElement>(
      'button, input, select, a, [role="region"]'
    )) {
      expect(control.className).toContain("focus-visible:");
    }
    for (const control of container.querySelectorAll<
      HTMLInputElement | HTMLSelectElement
    >('input:not([type="checkbox"]), select')) {
      expect(
        container.querySelector(`label[for="${control.id}"]`)
      ).not.toBeNull();
    }
    expect(
      node('input[type="checkbox"]').closest("label")?.textContent
    ).toContain("Whip operating states only");
    expect(node("table caption").textContent).toContain("50 states and D.C.");
    expect(container.querySelectorAll('thead th[scope="col"]')).toHaveLength(8);
    expect(container.querySelectorAll('tbody th[scope="row"]')).toHaveLength(
      51
    );
    expect(node('[aria-label="Coverage state cards"]').className).toContain(
      "md:hidden"
    );
    expect(node("table").parentElement?.parentElement?.className).toContain(
      "md:block"
    );
    expect(container.innerHTML).toContain("bg-card");
    expect(container.innerHTML).toContain("text-card-foreground");
    expect(container.innerHTML).toContain("bg-accent");
    expect(container.innerHTML).toContain("text-accent-foreground");
    expect(container.innerHTML).not.toMatch(
      /text-(green|red|orange|amber)-\d|#[a-f\d]{6}|animate-/i
    );
    expect(node('[role="status"]').getAttribute("aria-live")).toBe("polite");
    expect(container.querySelector("a a, a button")).toBeNull();
    expect(container.textContent).toContain("have not been revalidated");
  });
});
