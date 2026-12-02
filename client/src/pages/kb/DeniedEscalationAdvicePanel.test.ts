// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHECKLIST_REQUIRED,
  EMPTY_CONTEXT,
  EMPTY_MATRIX,
  type ReviewContext,
  type MatrixConditions,
} from "./deniedEscalationWorkflow";
const api = vi.hoisted(() => ({ mutateAsync: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    kb: {
      analyzeEscalation: {
        useMutation: () => ({ mutateAsync: api.mutateAsync }),
      },
    },
  },
}));
import Panel, {
  hasVerifiedEscalationAdvice,
} from "./DeniedEscalationAdvicePanel";
const syntheticResult = {
  analysis:
    "SYNTHETIC MOCK ONLY — Recorded facts need verification. No claim advice or approval is asserted.",
  provenance: {
    provider: "anthropic",
    model: "claude-synthetic-fixture",
    sourceBasis:
      "Synthetic fixture: preserved source matrix + entered synthetic facts only.",
    runAt: "2026-12-02T04:00:00.000Z",
    humanReviewRequired: true,
  },
};
let container: HTMLDivElement;
let root: Root;
let context: ReviewContext;
let matrix: MatrixConditions;
let checked: Set<string>;
let onCopy: ReturnType<typeof vi.fn>;
const button = () => container.querySelector<HTMLButtonElement>("button")!;
const status = () =>
  container.querySelector<HTMLElement>("#escalation-claude-status")!;
async function render(copyBusy = false) {
  await act(async () =>
    root.render(
      React.createElement(Panel, { context, matrix, checked, onCopy, copyBusy })
    )
  );
}
async function click() {
  await act(async () => button().click());
}
beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.mutateAsync.mockReset().mockResolvedValue(syntheticResult);
  onCopy = vi.fn();
  context = { ...EMPTY_CONTEXT };
  matrix = { ...EMPTY_MATRIX };
  checked = new Set();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("Denied escalation Claude panel — synthetic tRPC only", () => {
  it("does not auto-run and truthfully has no case-specific advice until entered facts and explicit execution", async () => {
    expect(button().disabled).toBe(true);
    expect(status().textContent).toContain("No case-specific advice yet");
    expect(api.mutateAsync).not.toHaveBeenCalled();
    context = { ...context, notes: "Synthetic facts only" };
    await render();
    expect(button().disabled).toBe(false);
    expect(status().textContent).toBe(
      "No Claude review has been run for the current facts."
    );
    expect(api.mutateAsync).not.toHaveBeenCalled();
  });
  it("reuses entered context and only original checked evidence, leaving unknown matrix/state empty rather than inferring", async () => {
    context = {
      ...context,
      notes: "  Synthetic review facts  ",
      claimReference: " SYN-MOCK ",
      carrier: " Synthetic Carrier ",
    };
    checked = new Set([CHECKLIST_REQUIRED[0], "not-a-source-item"]);
    await render();
    await click();
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    expect(api.mutateAsync).toHaveBeenCalledWith({
      narrative: "Synthetic review facts",
      state: "",
      claimReference: "SYN-MOCK",
      carrier: "Synthetic Carrier",
      situation: "",
      matrixConditions: EMPTY_MATRIX,
      confirmedChecklist: [CHECKLIST_REQUIRED[0]],
    });
    expect(
      container.querySelector("#escalation-claude-result")?.textContent
    ).toContain("claude-synthetic-fixture");
    expect(container.querySelector("time")?.getAttribute("datetime")).toBe(
      syntheticResult.provenance.runAt
    );
    expect(container.textContent).toContain("Source basis");
    expect(status().textContent).toContain("advisory only");
  });
  it("announces genuine pending state and disables duplicate submission without claiming completion", async () => {
    let resolve!: (value: typeof syntheticResult) => void;
    api.mutateAsync.mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    context = { ...context, notes: "Synthetic pending facts" };
    await render();
    await click();
    expect(button().disabled).toBe(true);
    expect(status().textContent).toContain("Running Claude escalation review");
    expect(container.querySelector("#escalation-claude-result")).toBeNull();
    await click();
    expect(api.mutateAsync).toHaveBeenCalledTimes(1);
    await act(async () => resolve(syntheticResult));
    expect(button().disabled).toBe(false);
  });
  it("makes Claude availability/error retry actionable and never replaces it with generic AI", async () => {
    api.mutateAsync.mockRejectedValueOnce(
      new Error("Synthetic Claude unavailable; no substitute model used")
    );
    context = { ...context, notes: "Synthetic retry facts" };
    await render();
    await click();
    expect(status().getAttribute("role")).toBe("alert");
    expect(status().textContent).toContain("Synthetic Claude unavailable");
    expect(status().textContent).toContain("No substitute model");
    expect(button().textContent).toBe("Retry Claude review");
    expect(container.querySelector("#escalation-claude-result")).toBeNull();
    await click();
    expect(api.mutateAsync).toHaveBeenCalledTimes(2);
    expect(status().textContent).toContain("Claude review complete");
  });
  it.each([
    { ...syntheticResult, analysis: " " },
    {
      ...syntheticResult,
      provenance: {
        ...syntheticResult.provenance,
        provider: "openai",
        model: "generic-model",
      },
    },
    {
      ...syntheticResult,
      provenance: { ...syntheticResult.provenance, runAt: "not-a-date" },
    },
    {
      ...syntheticResult,
      provenance: { ...syntheticResult.provenance, sourceBasis: "" },
    },
    {
      ...syntheticResult,
      provenance: { ...syntheticResult.provenance, humanReviewRequired: false },
    },
  ])(
    "rejects unverified/empty advice response without mislabeling it Claude",
    async bad => {
      api.mutateAsync.mockResolvedValueOnce(bad);
      context = { ...context, notes: "Synthetic invalid response facts" };
      await render();
      await click();
      expect(status().textContent).toContain("could not be verified");
      expect(container.querySelector("#escalation-claude-result")).toBeNull();
      expect(hasVerifiedEscalationAdvice(bad)).toBe(false);
    }
  );
  it("clears displayed advice after any facts/evidence change and ignores stale responses after edit/reset", async () => {
    context = { ...context, notes: "Synthetic original facts" };
    await render();
    await click();
    expect(container.querySelector("#escalation-claude-result")).not.toBeNull();
    checked = new Set([CHECKLIST_REQUIRED[1]]);
    await render();
    expect(container.querySelector("#escalation-claude-result")).toBeNull();
    let resolve!: (value: typeof syntheticResult) => void;
    api.mutateAsync.mockImplementationOnce(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    await click();
    context = { ...EMPTY_CONTEXT };
    matrix = { ...EMPTY_MATRIX };
    checked = new Set();
    await render();
    await act(async () => resolve(syntheticResult));
    expect(container.querySelector("#escalation-claude-result")).toBeNull();
    expect(status().textContent).toContain("No case-specific advice yet");
  });
  it("copies advisory text with exact provenance and no-delivery disclaimer only after successful verified response", async () => {
    context = { ...context, notes: "Synthetic copy facts" };
    await render();
    await click();
    const copy = container.querySelectorAll<HTMLButtonElement>("button")[1];
    expect(copy.textContent).toBe("Copy Claude review with provenance");
    await act(async () => copy.click());
    expect(onCopy).toHaveBeenCalledTimes(1);
    const text = onCopy.mock.calls[0][0];
    expect(text).toContain(syntheticResult.analysis);
    expect(text).toContain(`Model: ${syntheticResult.provenance.model}`);
    expect(text).toContain(
      `Source basis: ${syntheticResult.provenance.sourceBasis}`
    );
    expect(text).toContain(
      "Nothing was sent, filed, saved to a claim, or scheduled."
    );
    await render(true);
    expect(
      container.querySelectorAll<HTMLButtonElement>("button")[1].disabled
    ).toBe(true);
  });
  it("validates existing server text limits before run and keeps native keyboard focus/mobile semantic controls", async () => {
    for (const invalid of ["short", "x".repeat(25_001)]) {
      context = { ...EMPTY_CONTEXT, notes: invalid };
      await render();
      expect(button().disabled).toBe(true);
    }
    context = {
      ...EMPTY_CONTEXT,
      notes: "Synthetic validation facts",
      claimReference: "x".repeat(129),
    };
    await render();
    expect(button().disabled).toBe(true);
    context = {
      ...EMPTY_CONTEXT,
      notes: "Synthetic validation facts",
      carrier: "x".repeat(257),
    };
    await render();
    expect(button().disabled).toBe(true);
    context = { ...EMPTY_CONTEXT, notes: "Synthetic valid facts" };
    await render();
    expect(button().className).toContain("min-h-11");
    expect(button().className).toContain("focus-visible:ring-ring");
    expect(button().type).toBe("button");
    button().focus();
    expect(document.activeElement).toBe(button());
    expect(container.querySelector("section")?.className).toContain("min-w-0");
    expect(container.querySelector("section")?.className).toContain("bg-muted");
    expect(api.mutateAsync).not.toHaveBeenCalled();
  });
});
