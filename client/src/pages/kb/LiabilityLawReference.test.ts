// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiabilityJurisdiction } from "@shared/liabilityKnowledge";

const mocks = vi.hoisted(() => ({
  records: [] as LiabilityJurisdiction[],
  find: vi.fn(),
  analyze: vi.fn(),
  query: vi.fn(),
}));
vi.mock("@shared/liabilityKnowledge", async importOriginal => ({
  ...(await importOriginal<typeof import("@shared/liabilityKnowledge")>()),
  get LIABILITY_JURISDICTIONS() {
    return mocks.records;
  },
  findLiabilityJurisdiction: (state: string) => {
    mocks.find(state);
    return mocks.records.find(record => record.state === state);
  },
}));
// The reference component must never call the existing AI or workspace APIs.
vi.mock("@/lib/trpc", () => ({
  trpc: {
    kb: { analyzeFault: { useMutation: mocks.analyze } },
    claimsWorkspace: { dashboard: { useQuery: mocks.query } },
  },
}));
import LiabilityLawReference from "./LiabilityLawReference";

const STATES = [
  ["MD", "Maryland"],
  ["VA", "Virginia"],
  ["FL", "Florida"],
  ["GA", "Georgia"],
  ["IL", "Illinois"],
  ["MA", "Massachusetts"],
  ["PA", "Pennsylvania"],
  ["TX", "Texas"],
  ["NC", "North Carolina"],
  ["NJ", "New Jersey"],
] as const;
const RECORD_DATE = "2026-11-28";
const SOURCE_DATE = "2026-11-27";
const UNSAFE_URL = "javascript:alert('synthetic-fixture-only')";
const TRAFFIC_URL =
  "https://example.gov/synthetic/traffic?chapter=fixture#section-T-100";
const NEGLIGENCE_URL = "https://example.gov/synthetic/negligence#section-N-1";

/** Entirely synthetic data: none of these summaries purports to state law. */
function fixture(state: string, name: string): LiabilityJurisdiction {
  return {
    state,
    name,
    checkedAt: RECORD_DATE,
    status: "verified",
    negligence: {
      status: "verified",
      kind: `Synthetic ${state} rule kind — fixture only` as LiabilityJurisdiction["negligence"]["kind"],
      thresholdSummary: `Synthetic ${state} threshold; no real rule stated.`,
      damagesSummary: `Synthetic ${state} damages explanation; no recovery result.`,
      exceptions: [
        `Synthetic ${state} exception alpha; review source scope.`,
        `Synthetic ${state} exception beta; verify underlying facts.`,
      ],
      applicability: `Synthetic ${state} applicability and date scope; not legal guidance.`,
      sourceIds: ["negligence-source"],
    },
    traffic: [
      {
        id: "following-entry",
        title: "Synthetic following distance topic",
        scenario: "following",
        section: "Synthetic § T-100(a)",
        summary: "Synthetic following summary: amber marker; not a legal rule.",
        conditions: [
          "Synthetic condition: determine roadway scope.",
          "Synthetic condition: verify event date.",
        ],
        sourceIds: ["traffic-source"],
        status: "verified",
      },
      {
        id: "lane-entry",
        title: "Synthetic lane transition topic",
        scenario: "lane_change",
        section: "Synthetic § T-200(b)",
        summary:
          "Synthetic lateral summary: cobalt marker; not legal guidance.",
        conditions: ["Synthetic condition: disputed lane evidence."],
        sourceIds: ["lane-source"],
        status: "needs_verification",
      },
      {
        id: "left-entry",
        title: "Synthetic turning topic",
        scenario: "left_turn",
        section: "Synthetic § T-300(c)",
        summary:
          "Synthetic turning summary: coral marker; no fault conclusion.",
        conditions: ["Synthetic condition: signal phase remains disputed."],
        sourceIds: ["traffic-source"],
        status: "verified",
      },
    ],
    sources: [
      {
        id: "negligence-source",
        title: "Synthetic negligence authority title",
        url: NEGLIGENCE_URL,
        publisher: "Synthetic legislature — test fixture",
        checkedAt: SOURCE_DATE,
        section: "Synthetic source § N-1(d), transition note",
        evidenceExcerpt:
          "Synthetic negligence evidence excerpt; not actual statutory wording.",
      },
      {
        id: "traffic-source",
        title: "Synthetic traffic authority title",
        url: TRAFFIC_URL,
        publisher: "Synthetic traffic publisher — test fixture",
        checkedAt: SOURCE_DATE,
        section: "Synthetic source § T-100(a)(2)",
        evidenceExcerpt:
          "Synthetic traffic evidence excerpt; not actual statutory wording.",
      },
      {
        id: "lane-source",
        title: "Synthetic lane authority title",
        url: "https://example.gov/synthetic/lane#section-T-200",
        publisher: "Synthetic lane publisher — test fixture",
        checkedAt: "2026-11-26",
        section: "Synthetic source § T-200(b)(3)",
        evidenceExcerpt:
          "Synthetic lane evidence excerpt; verification incomplete.",
      },
    ],
    gaps: [],
    cautions: [],
  };
}

function allFixtures(): LiabilityJurisdiction[] {
  return STATES.map(([state, name]) => {
    const record = fixture(state, name);
    if (state === "MD") {
      record.status = "partial";
      record.gaps = ["Synthetic gap: historical scope has not been checked."];
      record.cautions = ["Synthetic caution: review venue and event dates."];
    }
    if (state === "VA") {
      record.status = "unavailable";
      record.gaps = [
        "Synthetic gap: authority unavailable in this fixture snapshot.",
      ];
    }
    if (state === "FL") {
      record.status = "partial";
      record.negligence.applicability =
        "Synthetic Florida filing-date transition: the example filing date controls the example transition; this is fixture text, not an actual Florida rule.";
      record.negligence.exceptions.push(
        "Synthetic Florida exception: do not apply the fixture transition without checking filing dates."
      );
    }
    return record;
  });
}

let root: Root;
let container: HTMLDivElement;
let clipboard: ReturnType<typeof vi.fn>;
let network: ReturnType<typeof vi.fn>;
let change: ReturnType<typeof vi.fn>;
let renderedState: string;
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const node = container.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};
const panel = (mode: "negligence" | "traffic") =>
  find<HTMLElement>(
    mode === "negligence" ? "#liability-state-rules" : "#liability-traffic-laws"
  );
const text = () => container.textContent ?? "";
const button = (label: string, scope: ParentNode = container) => {
  const node = [...scope.querySelectorAll("button")].find(
    node => node.textContent?.trim() === label
  );
  if (!node) throw new Error(`Missing button ${label}`);
  return node;
};
async function click(label: string, scope: ParentNode = container) {
  await act(async () => button(label, scope).click());
}
async function fill(id: string, value: string) {
  const element = find<HTMLInputElement | HTMLSelectElement>(`#${id}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function render(state = renderedState) {
  renderedState = state;
  await act(async () => {
    root.render(
      React.createElement(LiabilityLawReference, {
        state,
        onStateChange: change,
      })
    );
  });
}
async function remount(state = renderedState) {
  await act(async () => root.unmount());
  root = createRoot(container);
  await render(state);
}
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const record = (state = "MD") =>
  mocks.records.find(item => item.state === state)!;
const trafficCard = (title: string) =>
  find<HTMLElement>(
    `#liability-traffic-results article[aria-label="${title}"]`
  );

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.records = allFixtures();
  mocks.find.mockClear();
  mocks.analyze.mockClear();
  mocks.query.mockClear();
  network = vi.fn(() => {
    throw new Error("Network is forbidden in reference tests");
  });
  vi.stubGlobal("fetch", network);
  clipboard = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboard },
  });
  change = vi.fn();
  window.history.replaceState({}, "", "/kb/liability-guide");
  document.documentElement.className = "";
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  renderedState = "MD";
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.documentElement.className = "";
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("LiabilityLawReference controlled scope and modes", () => {
  it("renders readable sourced rule categories rather than internal enum codes", async () => {
    const labels = {
      contributory: "Contributory negligence",
      pure_comparative: "Pure comparative negligence",
      modified_50_bar: "Modified comparative negligence — 50% or more bar",
      modified_51_bar: "Modified comparative negligence — greater-than-50% bar",
      other: "Other negligence framework — review the sourced details",
    } as const;
    for (const [kind, label] of Object.entries(labels)) {
      record().negligence.kind = kind as LiabilityJurisdiction["negligence"]["kind"];
      await render("MD");
      expect(find("#liability-state-rules").textContent).toContain(label);
      if (kind.includes("_")) expect(find("#liability-state-rules").textContent).not.toContain(kind);
    }
  });
  it("offers exactly ten existing states plus no selection, with labeled native controls", () => {
    const select = find<HTMLSelectElement>("#liability-reference-state");
    expect(select.value).toBe("MD");
    expect([...select.options].map(option => option.value)).toEqual([
      "",
      ...STATES.map(([state]) => state),
    ]);
    expect(find('label[for="liability-reference-state"]').textContent).toBe(
      "Reference state"
    );
    expect(text()).toContain(
      "No scene, claim form or AI run is required."
    );
    expect(text()).toContain(
      "Coverage does not mean every issue is verified or complete."
    );
    expect(container.querySelector("h1")).toBeNull();
    expect(button("Negligence rules").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(button("Traffic laws").getAttribute("aria-pressed")).toBe("false");
    expect(panel("negligence").hidden).toBe(false);
    expect(panel("traffic").hidden).toBe(true);
    expect(container.querySelector('[role="tab"]')).toBeNull();
  });

  it("keeps the selected negligence framework above traffic browsing without opening bottom cautions", async () => {
    await click("Traffic laws");
    const summary = find('[aria-label="Maryland negligence framework summary"]');
    expect(summary.textContent).toContain(record().negligence.kind);
    expect(summary.textContent).toContain(record().negligence.thresholdSummary);
    expect(summary.compareDocumentPosition(find('[aria-label="Law reference view"]')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(find<HTMLDetailsElement>(".liability-record-cautions").open).toBe(false);
    await click("View full negligence rule, dates & exceptions");
    expect(panel("negligence").hidden).toBe(false);
    expect(panel("traffic").hidden).toBe(true);
    expect(mocks.analyze).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("calls the parent callback and waits for controlled state; accepts form-side updates", async () => {
    await fill("liability-reference-state", "NJ");
    expect(change).toHaveBeenLastCalledWith("NJ");
    expect(panel("negligence").textContent).toContain(record().negligence.kind);
    await render("NJ");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "NJ"
    );
    expect(panel("negligence").textContent).toContain(
      record("NJ").negligence.kind
    );
    expect(panel("negligence").textContent).not.toContain(
      record().negligence.kind
    );
    await render("fl");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "FL"
    );
    expect(panel("negligence").textContent).toContain(
      record("FL").negligence.applicability
    );
    expect(mocks.find).toHaveBeenLastCalledWith("FL");
  });

  it("synchronizes both directions when embedded in a controlled parent", async () => {
    function Harness() {
      const [state, setState] = useState("MD");
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(
          "button",
          { onClick: () => setState("TX") },
          "Synthetic form update"
        ),
        React.createElement("output", { id: "synthetic-form-state" }, state),
        React.createElement(LiabilityLawReference, {
          state,
          onStateChange: setState,
        })
      );
    }
    await act(async () => root.render(React.createElement(Harness)));
    await fill("liability-reference-state", "GA");
    expect(find("#synthetic-form-state").textContent).toBe("GA");
    await click("Synthetic form update");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "TX"
    );
  });

  it("has honest no-selection and unsupported states, even when an out-of-scope record exists", async () => {
    await render("");
    expect(text()).toContain(
      "Select a state to view its reference. No jurisdiction or legal rule is assumed."
    );
    expect(panel("negligence").querySelector("article")).toBeNull();
    await click("Traffic laws");
    expect(container.querySelector("#liability-reference-search")).toBeNull();
    mocks.records.push(fixture("ZZ", "Synthetic unsupported jurisdiction"));
    await render("ZZ");
    expect(text()).toContain("outside this 10-state reference coverage");
    expect(text()).not.toContain("Synthetic unsupported jurisdiction");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "ZZ"
    );
    expect(button("Traffic laws").getAttribute("aria-pressed")).toBe("true");
  });

  it("does not render unavailable legal facts and keeps missing-record states explicit", async () => {
    await render("VA");
    expect(text()).toContain("Record status: Reference unavailable");
    expect(text()).toContain(record("VA").gaps[0]);
    expect(text()).toContain(
      "No usable reference is available for Virginia (VA)"
    );
    expect(text()).not.toContain(record("VA").negligence.thresholdSummary);
    expect(container.querySelectorAll("article")).toHaveLength(0);
    mocks.records = mocks.records.filter(item => item.state !== "NJ");
    await render("NJ");
    expect(text()).toContain(
      "No usable reference is available for New Jersey (NJ)"
    );
    expect(
      [...find<HTMLSelectElement>("#liability-reference-state").options].some(
        option => option.value === "NJ"
      )
    ).toBe(true);
  });

  it.each(["traffic", "negligence"] as const)(
    "honors initial ?reference=%s and exposes exact panel anchors",
    async mode => {
      window.history.replaceState(
        {},
        "",
        `/kb/liability-guide?reference=${mode}`
      );
      await remount();
      expect(panel(mode).hidden).toBe(false);
      expect(panel(mode === "traffic" ? "negligence" : "traffic").hidden).toBe(
        true
      );
      const label = mode === "traffic" ? "Traffic laws" : "Negligence rules";
      expect(button(label).getAttribute("aria-controls")).toBe(panel(mode).id);
      expect(button(label).getAttribute("aria-pressed")).toBe("true");
      expect(panel(mode).getAttribute("tabindex")).toBe("-1");
    }
  );

  it("defaults invalid query to negligence, follows anchor and history navigation, and uses native pressed buttons", async () => {
    window.history.replaceState(
      {},
      "",
      "/kb/liability-guide?reference=unknown"
    );
    await remount();
    expect(panel("negligence").hidden).toBe(false);
    await act(async () => {
      window.history.replaceState(
        {},
        "",
        "/kb/liability-guide#liability-traffic-laws"
      );
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(panel("traffic").hidden).toBe(false);
    await act(async () => {
      window.history.replaceState(
        {},
        "",
        "/kb/liability-guide?reference=negligence"
      );
      window.dispatchEvent(new Event("popstate"));
    });
    expect(panel("negligence").hidden).toBe(false);
    await act(async () => button("Traffic laws").focus());
    expect(document.activeElement).toBe(button("Traffic laws"));
    await click("Traffic laws");
    expect(panel("traffic").hidden).toBe(false);
    expect(change).not.toHaveBeenCalled();
    expect(button("Traffic laws").type).toBe("button");
  });

  it("supports initial direct traffic anchors without a query", async () => {
    window.history.replaceState(
      {},
      "",
      "/kb/liability-guide#liability-traffic-laws"
    );
    await remount();
    expect(panel("traffic").hidden).toBe(false);
  });
});

describe("Supplied facts, source provenance and caveats", () => {
  it("shows negligence threshold, damages, expanded applicability and exceptions without inventing law", () => {
    const rule = record().negligence;
    for (const fact of [
      rule.kind,
      rule.thresholdSummary,
      rule.damagesSummary,
      rule.applicability,
      ...rule.exceptions,
    ]) {
      expect(panel("negligence").textContent).toContain(fact);
    }
    expect(
      find('[aria-label="Applicability and dates"]').closest("details")
    ).toBeNull();
    expect(
      find('[aria-label="Important negligence exceptions"]').closest("details")
    ).toBeNull();
    expect(text()).toContain("Record status: Partial reference");
    expect(text()).toContain(
      "A verified negligence rule or traffic entry does not verify the whole record"
    );
    expect(text()).toContain(record().gaps[0]);
    expect(text()).toContain(record().cautions[0]);
    expect(text()).toContain(RECORD_DATE);
    expect(text()).toContain(SOURCE_DATE);
    expect(text()).toContain("not live-law certification");
    expect(text()).toContain(
      "Traffic citations are not a final civil-fault determination"
    );
    expect(text()).toContain(
      "Duties, causation, evidence, applicable dates, venue and exceptions matter."
    );
    expect(text()).toContain("leadership or counsel");
    expect(text()).not.toContain("Pure Comparative — FL");
  });

  it("keeps the supplied Florida filing-date transition and exceptions prominently expanded", async () => {
    await render("FL");
    const applicability = find('[aria-label="Applicability and dates"]');
    expect(applicability.textContent).toContain(
      "Synthetic Florida filing-date transition"
    );
    expect(applicability.closest("details")).toBeNull();
    expect(applicability.closest("[hidden]")).toBeNull();
    expect(
      find('[aria-label="Important negligence exceptions"]').textContent
    ).toContain("Synthetic Florida exception");
  });

  it("renders traffic sections, conditions, statuses and exact source metadata", async () => {
    await click("Traffic laws");
    for (const rule of record().traffic) {
      const article = trafficCard(rule.title);
      for (const fact of [
        rule.title,
        rule.section,
        rule.summary,
        ...rule.conditions,
      ]) {
        expect(article.textContent).toContain(fact);
      }
      const source = record().sources.find(
        item => item.id === rule.sourceIds[0]
      )!;
      for (const fact of [
        source.title,
        source.publisher,
        source.section,
        source.checkedAt,
        source.url,
      ]) {
        expect(article.textContent).toContain(fact);
      }
      const conditionSection = article.querySelector(
        '[aria-label="Conditions and limitations"]'
      )!;
      expect(conditionSection.closest("details")).toBeNull();
      const disclosure = article.querySelector("li details")!;
      expect(disclosure.open).toBe(false);
      expect(disclosure.querySelector("summary")?.textContent).toBe(
        "Evidence excerpt"
      );
      expect(disclosure.querySelector("blockquote")?.textContent).toContain(
        source.evidenceExcerpt
      );
    }
    expect(trafficCard(record().traffic[0].title).textContent).toContain(
      "Verified selected provision"
    );
    expect(trafficCard(record().traffic[1].title).textContent).toContain(
      "Needs verification"
    );
    await render("GA");
    expect(text()).toContain(
      "Record status: Verified selected-reference snapshot"
    );
    expect(text()).not.toContain("Record status: Partial reference");
    expect(text()).toContain("not live-law certification");
    for (const date of container.querySelectorAll("time")) {
      expect(date.getAttribute("datetime")).toBe(date.textContent);
    }
  });

  it("uses safe external source links with no opener or referrer and preserves statute fragments", () => {
    const links = [...container.querySelectorAll<HTMLAnchorElement>("a")];
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.href.startsWith("https://")).toBe(true);
      expect(link.target).toBe("_blank");
      expect(link.rel.split(" ")).toEqual(
        expect.arrayContaining(["noopener", "noreferrer"])
      );
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(link.textContent).toContain("opens in a new tab");
    }
    expect(find<HTMLAnchorElement>(`a[href="${TRAFFIC_URL}"]`).href).toBe(
      TRAFFIC_URL
    );
    expect(find<HTMLAnchorElement>(`a[href="${NEGLIGENCE_URL}"]`).href).toBe(
      NEGLIGENCE_URL
    );
  });

  it.each([
    UNSAFE_URL,
    "https://name:secret@example.gov/path",
    "http://name:secret@example.gov/path",
    "https://example.gov/white space",
    "https://example.gov/\ncontrol",
    "//example.gov/relative",
    "not-a-url",
  ])("does not create an unsafe source hyperlink: %s", async unsafe => {
    record().sources[0].url = unsafe;
    await render();
    expect(panel("negligence").querySelector("a")).toBeNull();
    expect(panel("negligence").textContent).toContain("source link not opened");
    expect(panel("negligence").textContent).toContain(unsafe);
    expect(panel("negligence").querySelector("script")).toBeNull();
  });

  it("preserves safe official HTTP links without inventing HTTPS and labels the transport", async () => {
    const url = "http://example.gov/synthetic/original#authority";
    record().sources[0].url = url;
    await render();
    const link = panel("negligence").querySelector<HTMLAnchorElement>("a")!;
    expect(link.getAttribute("href")).toBe(url);
    expect(link.textContent).toContain("HTTP (not secure)");
    await click("Copy negligence reference");
    expect(clipboard.mock.calls[0][0]).toContain(url);
    expect(clipboard.mock.calls[0][0]).toContain(
      "HTTP source link (not secure)"
    );
  });

  it("shows independently verified negligence despite whole-record partial historical gaps", async () => {
    expect(record().status).toBe("partial");
    expect(panel("negligence").textContent).toContain(
      "Negligence status: Verified selected-reference snapshot"
    );
    expect(panel("negligence").textContent).toContain(
      record().negligence.thresholdSummary
    );
    expect(text()).toContain(record().gaps[0]);
    await click("Copy negligence reference");
    expect(clipboard.mock.calls[0][0]).toContain(
      "Record status: Partial reference"
    );
    expect(clipboard.mock.calls[0][0]).toContain(
      "Negligence status: Verified selected-reference snapshot"
    );
  });

  it("does not show negligence marked needs verification while retaining separately available traffic", async () => {
    record().negligence.status = "needs_verification";
    await render();
    expect(panel("negligence").textContent).toContain(
      "Negligence reference not verified"
    );
    expect(panel("negligence").textContent).not.toContain(
      record().negligence.thresholdSummary
    );
    await click("Traffic laws");
    expect(trafficCard(record().traffic[0].title).textContent).toContain(
      record().traffic[0].summary
    );
  });

  it("identifies missing sources and absent exception/condition data without asserting none exist", async () => {
    record().negligence.sourceIds = ["synthetic-missing-source"];
    record().negligence.exceptions = [];
    record().negligence.applicability = "";
    record().traffic[0].conditions = [];
    record().traffic[0].sourceIds = [];
    await render();
    expect(panel("negligence").textContent).toContain(
      "Source ID “synthetic-missing-source” is missing"
    );
    expect(panel("negligence").textContent).toContain(
      "Do not assume none apply."
    );
    expect(panel("negligence").textContent).toContain(
      "Verify applicable dates and scope"
    );
    await click("Traffic laws");
    const article = trafficCard(record().traffic[0].title);
    expect(article.textContent).toContain(
      "Do not assume unconditional application."
    );
    expect(article.textContent).toContain("No supporting source is supplied");
  });

  it.each(["", "dark", "high-contrast"])(
    "retains theme tokens and native focusable controls in %s mode",
    async theme => {
      document.documentElement.className = theme;
      await render();
      const region = find(
        'section[aria-labelledby="liability-law-reference-title"]'
      );
      expect(region.className).toContain("bg-card");
      expect(region.className).toContain("text-card-foreground");
      expect(region.className).toContain("[overflow-wrap:anywhere]");
      await click("Traffic laws");
      for (const id of [
        "liability-reference-state",
        "liability-reference-search",
        "liability-reference-scenario",
      ]) {
        expect(find(`#${id}`).className).toContain("focus-visible:ring-ring");
        expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull();
      }
      expect(container.querySelector("table")).toBeNull();
      expect(container.querySelector("iframe")).toBeNull();
    }
  );
});

describe("Traffic search, scenario filter and counts", () => {
  beforeEach(async () => click("Traffic laws"));

  it("searches topic, section and summary case-insensitively and announces counts", async () => {
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 3 of 3"
    );
    expect(find("#liability-traffic-count").getAttribute("aria-live")).toBe(
      "polite"
    );
    expect(button("Reset filters").disabled).toBe(true);
    for (const needle of ["FOLLOWING DISTANCE", "T-100(a)", "AMBER MARKER"]) {
      await fill("liability-reference-search", `  ${needle}  `);
      expect(
        container.querySelectorAll("#liability-traffic-results article")
      ).toHaveLength(1);
      expect(find("#liability-traffic-results").textContent).toContain(
        record().traffic[0].title
      );
      expect(find("#liability-traffic-count").textContent).toContain(
        "Showing 1 of 3"
      );
    }
    expect(change).not.toHaveBeenCalled();
  });

  it("combines scenario and query, has no-results guidance and resets both filters with focus", async () => {
    await fill("liability-reference-scenario", "lane_change");
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 1 of 3"
    );
    expect(find("#liability-traffic-results").textContent).toContain(
      record().traffic[1].title
    );
    await fill("liability-reference-search", "amber marker");
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 0 of 3"
    );
    expect(find("#liability-traffic-results").textContent).toContain(
      "No traffic references match these filters."
    );
    expect(
      container.querySelectorAll("#liability-traffic-results article")
    ).toHaveLength(0);
    await click("Reset filters");
    expect(find<HTMLInputElement>("#liability-reference-search").value).toBe(
      ""
    );
    expect(find<HTMLSelectElement>("#liability-reference-scenario").value).toBe(
      "all"
    );
    expect(document.activeElement?.id).toBe("liability-reference-search");
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 3 of 3"
    );
  });

  it("offers all contract scenarios and can clear a search using native input events", async () => {
    expect(
      [...find<HTMLSelectElement>("#liability-reference-scenario").options].map(
        option => option.value
      )
    ).toEqual([
      "all",
      "following",
      "lane_change",
      "left_turn",
      "traffic_control",
      "backing",
      "parking",
      "other",
    ]);
    await fill("liability-reference-search", "not a synthetic match");
    await fill("liability-reference-search", "");
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 3 of 3"
    );
    await fill("liability-reference-scenario", "backing");
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 0 of 3"
    );
  });

  it("clears filters after a shared-state change, without changing reference mode", async () => {
    await fill("liability-reference-search", "amber");
    await fill("liability-reference-scenario", "following");
    await render("TX");
    expect(find<HTMLInputElement>("#liability-reference-search").value).toBe(
      ""
    );
    expect(find<HTMLSelectElement>("#liability-reference-scenario").value).toBe(
      "all"
    );
    expect(panel("traffic").hidden).toBe(false);
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 3 of 3 traffic references for Texas"
    );
  });

  it("distinguishes an empty supplied traffic catalog from no filtered matches", async () => {
    record().traffic = [];
    await render();
    expect(find("#liability-traffic-count").textContent).toContain(
      "Showing 0 of 0"
    );
    expect(find("#liability-traffic-results").textContent).toContain(
      "No traffic references are supplied"
    );
    expect(find("#liability-traffic-results").textContent).toContain(
      "does not mean no traffic law applies"
    );
  });
});

describe("Exact local copy and honest fallback", () => {
  it("copies negligence facts, exceptions, applicability, complete source metadata, checked dates and limitations", async () => {
    await click("Copy negligence reference");
    expect(clipboard).toHaveBeenCalledOnce();
    const copied = clipboard.mock.calls[0][0] as string;
    const rule = record().negligence;
    for (const fact of [
      rule.kind,
      rule.thresholdSummary,
      rule.damagesSummary,
      rule.applicability,
      ...rule.exceptions,
      ...record().gaps,
      ...record().cautions,
      RECORD_DATE,
      SOURCE_DATE,
      NEGLIGENCE_URL,
      record().sources[0].title,
      record().sources[0].section,
      record().sources[0].publisher,
      record().sources[0].evidenceExcerpt,
      "Record status: Partial reference",
      "NOT A LIABILITY DETERMINATION",
      "not live-law certification",
      "does not recommend a fault percentage",
      "automatic denial",
      "leadership or counsel",
    ])
      expect(copied).toContain(fact);
    expect(copied).not.toContain("Synthetic lateral summary");
    expect(text()).toContain("Reference copied to your clipboard");
    expect(text()).toContain("No claim record was saved and nothing was sent.");
  });

  it("copies only the selected traffic card with exact facts and card-specific status and sources", async () => {
    await click("Traffic laws");
    const rule = record().traffic[1];
    await click(`Copy reference: ${rule.title}`);
    const copied = clipboard.mock.calls[0][0] as string;
    const source = record().sources[2];
    for (const fact of [
      rule.title,
      rule.section,
      rule.summary,
      ...rule.conditions,
      source.url,
      source.title,
      source.section,
      source.checkedAt,
      source.evidenceExcerpt,
      RECORD_DATE,
      "Entry status: Needs verification",
      "NOT A LIABILITY DETERMINATION",
      "Traffic citations are not a final civil-fault determination",
    ])
      expect(copied).toContain(fact);
    expect(copied).not.toContain(record().traffic[0].summary);
    expect(copied).not.toContain(record().negligence.thresholdSummary);
  });

  it("shows a visible, labeled, read-only selected manual-copy fallback on clipboard rejection and can retry", async () => {
    clipboard.mockRejectedValueOnce(new Error("Synthetic clipboard blocked"));
    await click("Copy negligence reference");
    const fallback = find<HTMLTextAreaElement>(
      "#liability-state-rules textarea"
    );
    expect(text()).toContain("Clipboard unavailable.");
    expect(text()).toContain("Nothing has been confirmed copied.");
    expect(text()).not.toContain("Reference copied to your clipboard");
    expect(fallback.readOnly).toBe(true);
    expect(fallback.value).toBe(clipboard.mock.calls[0][0]);
    expect(fallback.value).toContain(NEGLIGENCE_URL);
    expect(fallback.value).toContain(SOURCE_DATE);
    expect(fallback.value).toContain("NOT A LIABILITY DETERMINATION");
    expect(
      container.querySelector(`label[for="${fallback.id}"]`)?.textContent
    ).toBe("Reference text for manual copy");
    expect(document.activeElement).toBe(fallback);
    expect(fallback.selectionStart).toBe(0);
    expect(fallback.selectionEnd).toBe(fallback.value.length);
    await click("Copy negligence reference");
    expect(text()).toContain("Reference copied to your clipboard");
    expect(panel("negligence").querySelector("textarea")).toBeNull();
  });

  it("supports completely unavailable clipboard for a specific traffic card", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    await click("Traffic laws");
    const rule = record().traffic[0];
    await click(`Copy reference: ${rule.title}`);
    const article = trafficCard(rule.title);
    const fallback = article.querySelector("textarea")!;
    expect(article.textContent).toContain("Clipboard unavailable");
    expect(fallback.value).toContain(rule.summary);
    expect(fallback.value).toContain(TRAFFIC_URL);
    expect(article.textContent).not.toContain(
      "Reference copied to your clipboard"
    );
    expect(document.activeElement).toBe(fallback);
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("does not announce success early and de-duplicates a pending copy request", async () => {
    const pending = deferred();
    clipboard.mockReturnValueOnce(pending.promise);
    await click("Copy negligence reference");
    const busy = button("Copying reference…", panel("negligence"));
    expect(busy.disabled).toBe(true);
    expect(text()).toContain("Nothing has been confirmed copied yet");
    expect(text()).not.toContain("Reference copied to your clipboard");
    await act(async () => busy.click());
    expect(clipboard).toHaveBeenCalledOnce();
    await act(async () => pending.resolve());
    expect(text()).toContain("Reference copied to your clipboard");
  });

  it.each(["resolve", "reject"] as const)(
    "ignores late clipboard %s for a changed jurisdiction",
    async result => {
      const pending = deferred();
      clipboard.mockReturnValueOnce(pending.promise);
      await click("Copy negligence reference");
      await render("NJ");
      await act(async () =>
        result === "resolve"
          ? pending.resolve()
          : pending.reject(new Error("Synthetic late rejection"))
      );
      expect(text()).not.toContain("Reference copied to your clipboard");
      expect(text()).not.toContain("Clipboard unavailable");
      expect(button("Copy negligence reference").disabled).toBe(false);
      expect(panel("negligence").textContent).toContain(
        record("NJ").negligence.kind
      );
      expect(panel("negligence").querySelector("textarea")).toBeNull();
    }
  );

  it("invalidates copied feedback if the supplied record text changes", async () => {
    await click("Copy negligence reference");
    record().negligence.thresholdSummary =
      "Synthetic replacement threshold — fixture only.";
    await render();
    expect(text()).not.toContain("Reference copied to your clipboard");
    await click("Copy negligence reference");
    expect(clipboard.mock.calls[1][0]).toContain(
      "Synthetic replacement threshold — fixture only."
    );
  });

  it("keeps missing-source warnings in copied text", async () => {
    record().negligence.sourceIds = ["synthetic-missing-source"];
    await render();
    await click("Copy negligence reference");
    expect(clipboard.mock.calls[0][0]).toContain(
      "Source ID “synthetic-missing-source” is missing"
    );
  });

  it("never runs a model, loads a workspace, fetches sources, saves records or sends customer messages", async () => {
    await click("Traffic laws");
    await fill("liability-reference-search", "amber");
    await click(`Copy reference: ${record().traffic[0].title}`);
    await click("Negligence rules");
    await click("Copy negligence reference");
    expect(network).not.toHaveBeenCalled();
    expect(mocks.analyze).not.toHaveBeenCalled();
    expect(mocks.query).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(text()).toContain(
      "do not run analysis, save a claim record or send a customer message"
    );
  });
});
