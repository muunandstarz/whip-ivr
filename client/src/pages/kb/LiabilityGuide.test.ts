// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyLiabilityFacts,
  hydrateLiabilityScene,
  liabilityReadiness,
  liabilityAnalysisInput,
  isFaultResult,
  readLiabilityResponse,
  buildLiabilityPlainText,
  liabilityDraftText,
} from "./LiabilityGuide.helpers";

const mocks = vi.hoisted(() => ({
  user: { id: 7001 },
  preview: false,
  dashboard: {} as any,
  query: vi.fn(),
  analyze: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: mocks.preview }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) =>
    React.createElement("div", { "data-whip-layout": true }, children),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: any) =>
    React.createElement("a", { href, ...props }, children),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    claimsWorkspace: {
      dashboard: {
        useQuery: (_: unknown, options: unknown) => {
          mocks.query(options);
          return mocks.dashboard;
        },
      },
    },
    kb: {
      analyzeFault: { useMutation: () => ({ mutateAsync: mocks.analyze }) },
    },
  },
}));
import LiabilityGuide from "./LiabilityGuide";

const structured = {
  accidentType: "Synthetic disputed collision",
  faultAnalysis:
    "Synthetic analysis only. Accounts conflict; fault cannot be confirmed from these statements.",
  redFlags: ["Synthetic conflicting accounts"],
  stateLawImpact: "Synthetic response, not legal guidance.",
  estimatedFaultPct: 30,
  recoveryLikelihood: "Uncertain" as const,
  evidenceNeeded: ["Synthetic request: obtain the recorded witness statement"],
  recommendedAction: "Synthetic action: review evidence with a senior handler.",
};
const scene = {
  id: 8001,
  userId: 7001,
  title: "Synthetic saved scene",
  versionLabel: "Synthetic driver account",
  state: "MD",
  lossLocation: "Synthetic intersection",
  analysisNotes: "Legacy synthetic driver account",
  sceneData: {
    vehicles: [{ x: 45, y: 45, damage: "front" }],
    workpad: {
      narrative:
        "Synthetic driver states they stopped; the other account is disputed.",
      folNarrative:
        "Synthetic initial notice: impact reported; report status not supplied.",
      analysis: null,
    },
  },
};
let root: Root;
let container: HTMLDivElement;
let clipboard: ReturnType<typeof vi.fn>;
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const node = container.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};
const text = () => container.textContent ?? "";
const getButton = (label: string) => {
  const node = [...container.querySelectorAll("button")].find(
    node => node.textContent?.trim() === label
  );
  if (!node) throw new Error(`Missing button ${label}`);
  return node;
};
async function click(label: string) {
  await act(async () => {
    getButton(label).click();
  });
}
async function fill(id: string, value: string) {
  const element = find<HTMLSelectElement | HTMLTextAreaElement>(`#${id}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLTextAreaElement.prototype,
      "value"
    )!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function remount() {
  await act(async () => {
    root.unmount();
  });
  root = createRoot(container);
  await render();
}
async function render() {
  await act(async () => {
    root.render(React.createElement(LiabilityGuide));
  });
}
async function ready() {
  await fill(
    "liability-narrative",
    "Synthetic driver reports a collision and disputed accounts."
  );
  await fill("liability-state", "MD");
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.user = { id: 7001 };
  mocks.preview = false;
  mocks.query.mockClear();
  mocks.analyze
    .mockReset()
    .mockResolvedValue({ structured, determination: null });
  mocks.refetch.mockReset().mockResolvedValue({});
  mocks.dashboard = {
    data: { scenes: [] },
    isLoading: false,
    error: null,
    refetch: mocks.refetch,
  };
  window.history.replaceState({}, "", "/kb/liability-guide");
  (window as any).__whipActiveImpersonation = undefined;
  vi.spyOn(window, "confirm").mockReturnValue(true);
  clipboard = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboard },
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await render();
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  window.history.replaceState({}, "", "/");
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("manual-first reference presentation", () => {
  it("puts law lookup before manual AI intake and hides optional scene import by default", () => {
    expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    expect(find<HTMLElement>("#liability-scene-import").hidden).toBe(true);
    const law = find('[aria-labelledby="liability-law-reference-title"]');
    const intake = find('[aria-labelledby="liability-intake-title"]');
    expect(law.compareDocumentPosition(intake) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(find<HTMLDetailsElement>(".liability-safeguards").open).toBe(false);
  });
  it("supports a known state content-search deep link without loading a scene or running AI", async () => {
    window.history.replaceState({}, "", "/kb/liability-guide?reference=negligence&state=PA#liability-state-rules");
    await remount();
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe("PA");
    expect(find<HTMLSelectElement>("#liability-state").value).toBe("PA");
    expect(find(".liability-negligence-kind").textContent).toContain("comparative");
    expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
});

describe("Liability intake helpers (no model or claim data)", () => {
  it("restores text only from recorded workpad, preserving statements and not inferring damage from diagram", () => {
    const imported = hydrateLiabilityScene(scene);
    expect(imported.facts.narrative).toBe(scene.sceneData.workpad.narrative);
    expect(imported.facts.folNarrative).toBe(
      scene.sceneData.workpad.folNarrative
    );
    expect(imported.facts.damageLocation).toBe("");
    expect(imported.facts.policeReport).toBe("");
    expect(imported.facts.additionalContext).toBe(
      "Recorded loss location: Synthetic intersection"
    );
    expect(imported.source).toBe(
      "Synthetic saved scene — Synthetic driver account"
    );
    expect(
      hydrateLiabilityScene({
        ...scene,
        sceneData: JSON.stringify({
          workpad: {
            narrative: "",
            folNarrative: "Recorded empty driver statement",
          },
        }),
      }).facts.narrative
    ).toBe("");
    expect(
      hydrateLiabilityScene({ ...scene, sceneData: "broken" }).facts.narrative
    ).toBe(scene.analysisNotes);
  });
  it("requires the server's narrative minimum and an existing state, while labeling optional unknowns as gaps", () => {
    const facts = emptyLiabilityFacts();
    expect(liabilityReadiness(facts).ready).toBe(false);
    facts.narrative = "         a";
    facts.state = "MD";
    expect(liabilityReadiness(facts).ready).toBe(false);
    facts.narrative = "Synthetic driver's account";
    expect(liabilityReadiness(facts).ready).toBe(true);
    expect(liabilityReadiness(facts).gaps).toHaveLength(3);
    facts.state = "ZZ";
    expect(liabilityReadiness(facts).required.join(" ")).toContain(
      "supported state"
    );
  });
  it("retains optional tRPC fields and auto-detect semantics without inventing source facts", () => {
    expect(
      liabilityAnalysisInput({
        ...emptyLiabilityFacts(),
        narrative: "Synthetic account",
        state: "MD",
      })
    ).toEqual({
      narrative: "Synthetic account",
      state: "MD",
      folNarrative: undefined,
      accidentType: undefined,
      damageLocation: undefined,
      policeReport: undefined,
      additionalContext: undefined,
    });
  });
  it("validates structured output rather than faking omitted decisions or clamping percentages", () => {
    expect(isFaultResult(structured)).toBe(true);
    for (const pct of [-1, 101, NaN])
      expect(isFaultResult({ ...structured, estimatedFaultPct: pct })).toBe(
        false
      );
    expect(isFaultResult({ ...structured, evidenceNeeded: null })).toBe(false);
    expect(
      readLiabilityResponse({ structured: { faultAnalysis: "incomplete" } })
        .error
    ).toContain("valid structured");
    expect(
      readLiabilityResponse({ structured: null, determination: "" }).error
    ).toContain("No determination");
    expect(
      readLiabilityResponse({
        structured: null,
        determination: "Synthetic plain response",
      }).raw
    ).toBe("Synthetic plain response");
    const output = buildLiabilityPlainText(structured);
    for (const item of [
      structured.faultAnalysis,
      structured.stateLawImpact,
      structured.recommendedAction,
      ...structured.redFlags,
      ...structured.evidenceNeeded,
    ])
      expect(output).toContain(item);
    expect(
      liabilityDraftText(
        output,
        {
          ...emptyLiabilityFacts(),
          narrative: "Synthetic statement",
          state: "MD",
        },
        false
      )
    ).toContain("NOT OFFICIAL DOCUMENTATION");
  });
});

describe("Liability Guide mocked workflow", () => {
  it("uses one shell and resource frame, labeled native controls and mobile-first sections", () => {
    expect(container.querySelectorAll("[data-whip-layout]")).toHaveLength(1);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(find('a[href="/reference-hub"]').textContent).toContain(
      "Reference Hub"
    );
    expect(
      container.querySelectorAll("#liability-scenarios details")
    ).toHaveLength(8);
    expect(container.querySelector("summary button")).toBeNull();
    for (const id of [
      "liability-fol",
      "liability-narrative",
      "liability-state",
      "liability-type",
      "liability-damage",
      "liability-police",
      "liability-context",
    ])
      expect(container.querySelector(`label[for="${id}"]`)).not.toBeNull();
    expect(getButton("Get Fault Determination").disabled).toBe(true);
    expect(text()).toContain("No analysis yet");
    expect(text()).toContain("No saved scenes");
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it("places the shared reference outside the AI form with canonical neutral selectors and findable navigation", async () => {
    expect(container.querySelectorAll("#liability-state-rules")).toHaveLength(
      1
    );
    expect(container.querySelectorAll("#liability-traffic-laws")).toHaveLength(
      1
    );
    expect(find("#liability-law-reference-title").closest("form")).toBeNull();
    const expected = ["", ...liabilityStateOptions.map(item => item.value)];
    for (const id of ["liability-state", "liability-reference-state"]) {
      const select = find<HTMLSelectElement>(`#${id}`);
      expect([...select.options].map(item => item.value)).toEqual(expected);
      expect(
        [...select.options].slice(1).map(item => item.textContent)
      ).toEqual(
        liabilityStateOptions.map(item => `${item.name} (${item.state})`)
      );
    }
    expect(
      find(
        'nav[aria-label="Liability reference sections"] a[href="/kb/denied-escalation"]'
      ).textContent
    ).toBe("Denied / escalation");
    expect(
      find(
        'nav[aria-label="Liability reference sections"] a[href="#liability-intake-title"]'
      ).textContent
    ).toBe("Decision workspace");
    expect(text()).not.toContain("Source verification gap:");
    expect(text()).not.toContain("Florida (Pure Comparative)");
    expect(text()).not.toContain("Pure Comparative — FL");
    const cards = [
      ...container.querySelectorAll("#liability-scenarios details"),
    ];
    expect(cards).toHaveLength(8);
    Object.values(LIABILITY_MATRIX).forEach((scenario, index) => {
      for (const item of [
        scenario.title,
        scenario.condition,
        scenario.rule,
        scenario.evidence,
        ...scenario.exceptions,
      ])
        expect(cards[index].textContent).toContain(item);
    });
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it("synchronizes reference/form/scene state and invalidates matrix, review and copying through the edit workflow", async () => {
    await ready();
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "MD"
    );
    await fill("liability-matrix-path", "general");
    await fill("liability-matrix-evidence", "consistent");
    await click("Get Fault Determination");
    await act(async () =>
      find<HTMLInputElement>("#liability-reviewed").click()
    );
    await fill("liability-reference-state", "FL");
    expect(find<HTMLSelectElement>("#liability-state").value).toBe("FL");
    expect(find("#liability-state-rules").textContent).toContain(
      findLiabilityJurisdiction("FL")!.negligence.applicability
    );
    expect(find<HTMLSelectElement>("#liability-matrix-path").value).toBe(
      "unknown"
    );
    expect(find<HTMLSelectElement>("#liability-matrix-evidence").value).toBe(
      "unknown"
    );
    expect(find<HTMLInputElement>("#liability-reviewed").checked).toBe(false);
    expect(getButton("Copy decision draft").disabled).toBe(true);
    expect(text()).toContain("Previous / stale analysis");
    expect(mocks.analyze).toHaveBeenCalledOnce();
    await fill("liability-state", "NJ");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      "NJ"
    );
    mocks.dashboard.data = { scenes: [scene] };
    await remount();
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe("");
    await click("Import a saved scene (optional)");
    await fill("liability-scene", "8001");
    await click("Load selected scene");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe("MD");
    await click("Clear local facts");
    expect(find<HTMLSelectElement>("#liability-reference-state").value).toBe(
      ""
    );
  });
  it("reveals reference panels from top links including repeated same-anchor navigation", async () => {
    const nav = find('nav[aria-label="Liability reference sections"]');
    await act(async () =>
      nav
        .querySelector<HTMLAnchorElement>('a[href="#liability-traffic-laws"]')!
        .click()
    );
    expect(find<HTMLElement>("#liability-traffic-laws").hidden).toBe(false);
    await click("Negligence rules");
    expect(find<HTMLElement>("#liability-state-rules").hidden).toBe(false);
    await act(async () =>
      nav
        .querySelector<HTMLAnchorElement>('a[href="#liability-traffic-laws"]')!
        .click()
    );
    expect(find<HTMLElement>("#liability-traffic-laws").hidden).toBe(false);
    await act(async () =>
      nav
        .querySelector<HTMLAnchorElement>('a[href="#liability-state-rules"]')!
        .click()
    );
    expect(find<HTMLElement>("#liability-state-rules").hidden).toBe(false);
  });
  it("only imports a saved scene on explicit request and never overwrites local edits on query updates", async () => {
    mocks.dashboard.data = { scenes: [scene] };
    await remount();
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
    expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    await click("Import a saved scene (optional)");
    expect(mocks.query).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: true }));
    await fill("liability-scene", "8001");
    await click("Load selected scene");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      scene.sceneData.workpad.narrative
    );
    expect(find<HTMLSelectElement>("#liability-state").value).toBe("MD");
    expect(find<HTMLTextAreaElement>("#liability-fol").value).toBe(
      scene.sceneData.workpad.folNarrative
    );
    await fill("liability-narrative", "Synthetic edited local account");
    mocks.dashboard.data = {
      scenes: [
        {
          ...scene,
          sceneData: {
            workpad: { narrative: "Different synthetic server account" },
          },
        },
      ],
    };
    await render();
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      "Synthetic edited local account"
    );
    expect(text()).toContain("Edits below are local");
  });
  it("does not overwrite typing when initial workspace loading finishes late", async () => {
    mocks.dashboard = { ...mocks.dashboard, data: undefined, isLoading: true };
    await render();
    await click("Import a saved scene (optional)");
    expect(text()).toContain("Loading saved scenes");
    await fill("liability-narrative", "Typed synthetic account while waiting");
    mocks.dashboard = {
      ...mocks.dashboard,
      data: { scenes: [scene] },
      isLoading: false,
    };
    await render();
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      "Typed synthetic account while waiting"
    );
    await fill("liability-scene", "8001");
    await click("Load selected scene");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      scene.sceneData.workpad.narrative
    );
  });
  it("requires confirmation before clear/import and never mutates the saved scene", async () => {
    mocks.dashboard.data = { scenes: [scene] };
    await remount();
    await click("Import a saved scene (optional)");
    await fill("liability-scene", "8001");
    await fill("liability-narrative", "Synthetic local edit");
    vi.mocked(window.confirm).mockReturnValue(false);
    await click("Clear local facts");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      "Synthetic local edit"
    );
    await click("Load selected scene");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe(
      "Synthetic local edit"
    );
    vi.mocked(window.confirm).mockReturnValue(true);
    await click("Clear local facts");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
    expect(document.activeElement?.id).toBe("liability-narrative");
    expect(scene.sceneData.workpad.narrative).toBe(
      "Synthetic driver states they stopped; the other account is disputed."
    );
    await render();
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
  });
  it("renders imported historical analysis as stale and does not invent a ready draft", async () => {
    mocks.dashboard.data = {
      scenes: [
        {
          ...scene,
          sceneData: {
            workpad: {
              ...scene.sceneData.workpad,
              analysis: { structured, determination: null },
            },
          },
        },
      ],
    };
    await remount();
    await click("Import a saved scene (optional)");
    await fill("liability-scene", "8001");
    await click("Load selected scene");
    expect(text()).toContain("Previous / stale analysis");
    expect(text()).toContain(structured.faultAnalysis);
    expect(container.querySelector("#liability-decision")).toBeNull();
    expect(mocks.analyze).not.toHaveBeenCalled();
  });
  it("keeps honest query error/retry and suppresses workspace reads in Handler View", async () => {
    mocks.dashboard = {
      data: undefined,
      isLoading: false,
      error: new Error("Synthetic workspace unavailable"),
      refetch: mocks.refetch,
    };
    await render();
    await click("Import a saved scene (optional)");
    expect(text()).toContain("Manual intake remains available");
    await click("Retry loading scenes");
    expect(mocks.refetch).toHaveBeenCalledOnce();
    mocks.preview = true;
    mocks.dashboard.data = { scenes: [scene] };
    await remount();
    expect(mocks.query).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false })
    );
    expect(text()).toContain("No personal workspace data is loaded");
    expect(text()).not.toContain("Synthetic saved scene");
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
  });
  it("matches the backend payload and lets a handler edit/review/copy a marked draft without saving or delivering", async () => {
    await ready();
    await fill("liability-police", "pending");
    await click("Get Fault Determination");
    expect(mocks.analyze).toHaveBeenCalledOnce();
    expect(mocks.analyze).toHaveBeenCalledWith(
      expect.objectContaining({
        state: "MD",
        policeReport: "pending",
        accidentType: undefined,
      })
    );
    expect(find('[role="meter"]').getAttribute("aria-valuenow")).toBe("30");
    expect(text()).toContain("Uncertain");
    expect(text()).toContain(structured.evidenceNeeded[0]);
    await fill(
      "liability-decision",
      "Synthetic handler edit: further evidence required."
    );
    await act(async () => {
      find<HTMLInputElement>("#liability-reviewed").click();
    });
    await click("Copy decision draft");
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining(
        "Synthetic handler edit: further evidence required."
      )
    );
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining("Handler marked this draft reviewed")
    );
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining("RECORDED INPUT")
    );
    expect(text()).toContain("Draft copied. No official record was saved.");
    expect(text()).toContain(structured.faultAnalysis);
    await fill("liability-decision", "Synthetic second edit");
    expect(find<HTMLInputElement>("#liability-reviewed").checked).toBe(false);
  });
  it("disables stale copying and reports a late response for edited facts without applying it", async () => {
    await ready();
    await click("Get Fault Determination");
    await fill("liability-state", "VA");
    expect(getButton("Copy decision draft").disabled).toBe(true);
    expect(text()).toContain("Previous / stale analysis");
    const wait = deferred<any>();
    mocks.analyze.mockReturnValueOnce(wait.promise);
    await click("Get Fault Determination");
    expect(getButton("Analyzing…").disabled).toBe(true);
    await fill(
      "liability-narrative",
      "Synthetic changed account during analysis"
    );
    await act(async () => {
      wait.resolve({
        structured: { ...structured, faultAnalysis: "Should not be applied" },
        determination: null,
      });
    });
    expect(text()).toContain("late response was not applied");
    expect(text()).not.toContain("Should not be applied");
  });
  it("clears pending work locally and ignores a late response after clearing", async () => {
    const wait = deferred<any>();
    mocks.analyze.mockReturnValueOnce(wait.promise);
    await ready();
    await click("Get Fault Determination");
    await click("Clear local facts");
    await act(async () => {
      wait.resolve({ structured, determination: null });
    });
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
    expect(text()).not.toContain(structured.faultAnalysis);
    expect(text()).toContain("No analysis yet");
    expect(getButton("Get Fault Determination").disabled).toBe(true);
  });
  it("handles mutation errors, empty output, and retries with current editable facts", async () => {
    mocks.analyze.mockRejectedValueOnce(
      new Error("Synthetic model unavailable")
    );
    await ready();
    await click("Get Fault Determination");
    expect(find('[role="alert"]').textContent).toContain(
      "Synthetic model unavailable"
    );
    expect(getButton("Retry analysis").disabled).toBe(false);
    mocks.analyze.mockResolvedValueOnce({
      structured: null,
      determination: "",
    });
    await click("Retry analysis");
    expect(text()).toContain("No determination was returned");
    await click("Retry analysis");
    expect(container.querySelector("#liability-decision")).not.toBeNull();
  });
  it("shows malformed output for inspection, raw fallback for editing, and no unsupported success", async () => {
    mocks.analyze.mockResolvedValueOnce({
      structured: { estimatedFaultPct: 120 },
      determination: null,
    });
    await ready();
    await click("Get Fault Determination");
    expect(text()).toContain("valid structured determination");
    expect(container.querySelector('[role="meter"]')).toBeNull();
    expect(container.querySelector("#liability-decision")).toBeNull();
    mocks.analyze.mockResolvedValueOnce({
      structured: null,
      determination: "Synthetic raw response: evidence is incomplete.",
    });
    await click("Retry analysis");
    expect(find<HTMLTextAreaElement>("#liability-decision").value).toBe(
      "Synthetic raw response: evidence is incomplete."
    );
    expect(text()).toContain("Unstructured original response");
  });
  it("supports manual-copy fallback when the clipboard rejects", async () => {
    await ready();
    await click("Get Fault Determination");
    clipboard.mockRejectedValueOnce(new Error("Synthetic blocked clipboard"));
    await click("Copy decision draft");
    expect(text()).toContain("Clipboard unavailable");
    expect(text()).not.toContain("Draft copied");
    expect(document.activeElement?.id).toBe("liability-decision");
    expect(
      find<HTMLTextAreaElement>("#liability-decision").selectionStart
    ).toBe(0);
  });
  it("ends indefinite loading locally and ignores both stopped and timed-out responses", async () => {
    vi.useFakeTimers();
    const wait = deferred<any>();
    mocks.analyze.mockReturnValueOnce(wait.promise);
    await ready();
    await click("Get Fault Determination");
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(text()).toContain("within 60 seconds");
    await act(async () => {
      wait.resolve({ structured, determination: null });
    });
    expect(text()).not.toContain(structured.faultAnalysis);
    const second = deferred<any>();
    mocks.analyze.mockReturnValueOnce(second.promise);
    await click("Retry analysis");
    await click("Stop waiting");
    await act(async () => {
      second.resolve({ structured, determination: null });
    });
    expect(text()).toContain("Stopped waiting locally");
    expect(text()).not.toContain(structured.faultAnalysis);
  });
  it("guards a response from an unmounted body after auth owner changes", async () => {
    const wait = deferred<any>();
    mocks.analyze.mockReturnValueOnce(wait.promise);
    await ready();
    await click("Get Fault Determination");
    mocks.user = { id: 7002 };
    await render();
    await act(async () => {
      wait.resolve({ structured, determination: null });
    });
    expect(text()).not.toContain(structured.faultAnalysis);
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
  });
});

import {
  LIABILITY_MATRIX,
  emptyMatrixInput,
  liabilityMatrixRoute,
  matrixStateReference,
} from "./LiabilityGuide.matrix";
import { readLiabilityProvenance } from "./LiabilityGuide.helpers";
import {
  formatLiabilityStateReference,
  liabilityStateOptions,
  findLiabilityJurisdiction,
} from "@shared/liabilityKnowledge";

describe("Source matrix routing and verified advice distinction", () => {
  it("keeps all eight scenario routes reference-only and never infers no fault", () => {
    const facts = { ...emptyLiabilityFacts(), state: "MD" };
    const unknown = liabilityMatrixRoute(facts, emptyMatrixInput());
    expect(unknown.unknown).toBe(true);
    expect(unknown.referencePath).toContain("No fault or recovery finding");
    for (const [key, scenario] of Object.entries(LIABILITY_MATRIX)) {
      const route = liabilityMatrixRoute(
        { ...facts, accidentType: key },
        { path: "general", evidence: "consistent" }
      );
      expect(route.scenario?.rule).toBe(scenario.rule);
      expect(route.summary).toContain("NOT AI ADVICE");
      expect(route.summary).not.toContain("Estimated Fault");
      expect(route.referencePath).toContain("does not establish");
      expect(
        liabilityMatrixRoute(
          { ...facts, accidentType: key },
          { path: "exception", evidence: "consistent" }
        ).referencePath
      ).toContain("does not establish an exception");
      expect(
        liabilityMatrixRoute(
          { ...facts, accidentType: key },
          { path: "general", evidence: "conflicting" }
        ).unknown
      ).toBe(true);
    }
    expect(matrixStateReference("GA")).toBe(
      formatLiabilityStateReference("GA")
    );
    expect(matrixStateReference("TX")).toBe(
      formatLiabilityStateReference("TX")
    );
    expect(matrixStateReference("ZZ")).toContain("No recovery finding");
  });
  it("routes native conditions/evidence to existing rule and evidence, resets selections after fact edits, and copies only source references", async () => {
    await fill("liability-type", "rear-end");
    await fill("liability-state", "MD");
    expect(find<HTMLSelectElement>("#liability-matrix-path").value).toBe(
      "unknown"
    );
    await fill("liability-matrix-path", "general");
    await fill("liability-matrix-evidence", "consistent");
    expect(find("#liability-matrix").textContent).toContain(
      LIABILITY_MATRIX["rear-end"].rule
    );
    expect(find("#liability-matrix").textContent).toContain(
      LIABILITY_MATRIX["rear-end"].evidence
    );
    await click("Copy reference matrix");
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining("SOURCE ROUTING ONLY, NOT AI ADVICE")
    );
    expect(mocks.analyze).not.toHaveBeenCalled();
    await fill("liability-context", "Synthetic changed source context");
    expect(find<HTMLSelectElement>("#liability-matrix-path").value).toBe(
      "unknown"
    );
    expect(find<HTMLSelectElement>("#liability-matrix-evidence").value).toBe(
      "unknown"
    );
    await fill("liability-matrix-path", "exception");
    await fill("liability-matrix-evidence", "conflicting");
    expect(find("#liability-matrix").textContent).toContain(
      "Unknown / disputed facts"
    );
  });
  it("focuses the matrix manual-copy textbox only after it mounts on clipboard failure", async () => {
    clipboard.mockRejectedValueOnce(
      new Error("Synthetic unavailable clipboard")
    );
    await click("Copy reference matrix");
    expect(document.activeElement?.id).toBe("liability-matrix-copy");
    expect(find<HTMLTextAreaElement>("#liability-matrix-copy").readOnly).toBe(
      true
    );
  });
  it("does not label a response Claude without valid provenance, and carries verified metadata into a copied decision draft", async () => {
    const provenance = {
      provider: "anthropic" as const,
      model: "claude-sonnet-4-6",
      sourceBasis: "Synthetic source basis only",
      runAt: "2026-12-02T00:00:00.000Z",
      humanReviewRequired: true as const,
    };
    expect(
      readLiabilityProvenance({ ...provenance, model: "gpt-5-mini" })
    ).toBeNull();
    expect(
      readLiabilityProvenance({ ...provenance, runAt: "invalid" })
    ).toBeNull();
    mocks.analyze.mockResolvedValueOnce({
      structured,
      determination: null,
      provenance,
    });
    await ready();
    await click("Get Fault Determination");
    expect(text()).toContain("Claude response: claude-sonnet-4-6");
    await click("Copy decision draft");
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining("anthropic / claude-sonnet-4-6")
    );
    expect(clipboard).toHaveBeenCalledWith(
      expect.stringContaining("not independently verified current state law")
    );
  });
  it("protects edited draft from replacement when a fresh analysis is declined", async () => {
    await ready();
    await click("Get Fault Determination");
    await fill("liability-decision", "Synthetic important local edit");
    vi.mocked(window.confirm).mockReturnValue(false);
    await click("Get Fault Determination");
    expect(mocks.analyze).toHaveBeenCalledOnce();
    expect(find<HTMLTextAreaElement>("#liability-decision").value).toBe(
      "Synthetic important local edit"
    );
  });
});

describe("Owner-scoped scene imports", () => {
  it("does not hydrate a different user's cached saved scene after owner changes", async () => {
    mocks.dashboard.data = { scenes: [scene] };
    mocks.user = { id: 7002 };
    await remount();
    expect(find<HTMLTextAreaElement>("#liability-narrative").value).toBe("");
    expect(text()).not.toContain("Synthetic saved scene");
    expect(text()).toContain("No saved scenes are available");
  });
});
