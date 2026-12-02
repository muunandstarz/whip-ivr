// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("../../../../shared/liabilityKnowledge.sources.json", async () => ({
  default: (
    await import("../../../../server/testFixtures/liabilityKnowledge")
  ).syntheticLiabilitySnapshot(),
}));
import LiabilityGuideMatrix from "./LiabilityGuideMatrix";
import {
  LIABILITY_MATRIX,
  MATRIX_COLLECTION_STATUSES,
  emptyMatrixInput,
  liabilityMatrixRoute,
  matrixEvidenceItems,
  type MatrixInput,
} from "./LiabilityGuide.matrix";
import {
  emptyLiabilityFacts,
  type LiabilityFacts,
} from "./LiabilityGuide.helpers";

let host: HTMLDivElement;
let root: Root | null;
let clipboard: ReturnType<typeof vi.fn>;
let scenarioChange: ReturnType<typeof vi.fn>;
let onInputChange: ReturnType<typeof vi.fn>;
let latestInput: MatrixInput;
let latestFacts: LiabilityFacts;
let externalFacts: (facts: LiabilityFacts) => void;
const find = <T extends Element = HTMLElement>(selector: string): T => {
  const result = host.querySelector<T>(selector);
  if (!result) throw new Error(`Missing ${selector}`);
  return result;
};
const text = () => host.textContent ?? "";
const copyButton = () => find<HTMLButtonElement>("button");
const currentSummary = () =>
  liabilityMatrixRoute(latestFacts, latestInput).summary;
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
async function copy() {
  await act(async () => {
    copyButton().click();
  });
}
function deferred() {
  let resolve!: () => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function Harness({ connected = true }: { connected?: boolean }) {
  const [facts, setFacts] = useState(emptyLiabilityFacts);
  const [input, setInput] = useState<MatrixInput>(emptyMatrixInput);
  latestFacts = facts;
  latestInput = input;
  externalFacts = setFacts;
  return React.createElement(LiabilityGuideMatrix, {
    facts,
    value: input,
    onChange: next => {
      onInputChange(next);
      setInput(next);
    },
    onScenarioChange: connected
      ? value => {
          scenarioChange(value);
          setFacts(current => ({ ...current, accidentType: value }));
          setInput(emptyMatrixInput());
        }
      : undefined,
  });
}
async function render(connected = true) {
  await act(async () => {
    root!.render(React.createElement(Harness, { connected }));
  });
}
beforeEach(async () => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  clipboard = vi.fn().mockResolvedValue(undefined);
  scenarioChange = vi.fn();
  onInputChange = vi.fn();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboard },
  });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await render();
});
afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Liability matrix local workspace (no server/model calls)", () => {
  it("offers a labeled direct scenario control with auto and all eight source scenarios, preserving original review selects", () => {
    const scenario = find<HTMLSelectElement>("#liability-matrix-scenario");
    expect([...scenario.options].map(option => option.value)).toEqual([
      "auto",
      ...Object.keys(LIABILITY_MATRIX),
    ]);
    expect(find('label[for="liability-matrix-scenario"]').textContent).toBe(
      "Accident scenario"
    );
    expect(scenario.value).toBe("auto");
    expect(scenario.disabled).toBe(false);
    expect(
      [...find<HTMLSelectElement>("#liability-matrix-path").options].map(
        option => [option.value, option.text]
      )
    ).toEqual([
      ["unknown", "Unknown / not established"],
      ["general", "General scenario condition recorded"],
      ["exception", "Exception / key question needs review"],
    ]);
    expect(
      [...find<HTMLSelectElement>("#liability-matrix-evidence").options].map(
        option => [option.value, option.text]
      )
    ).toEqual([
      ["unknown", "Unknown / not reviewed"],
      ["consistent", "Handler reports consistent evidence"],
      ["conflicting", "Missing / conflicting evidence"],
    ]);
    expect(text()).toContain("Reference, not determination");
    expect(find("#liability-matrix-route").getAttribute("aria-live")).toBe(
      "polite"
    );
    expect(copyButton().type).toBe("button");
  });

  it.each(Object.keys(LIABILITY_MATRIX))(
    "updates %s directly with exact source condition, prompt, evidence and unresolved questions",
    async accidentType => {
      await fill("liability-matrix-scenario", accidentType);
      expect(scenarioChange).toHaveBeenLastCalledWith(accidentType);
      const scenario =
        LIABILITY_MATRIX[accidentType as keyof typeof LIABILITY_MATRIX];
      for (const source of [
        scenario.condition,
        scenario.rule,
        scenario.evidence,
        ...scenario.exceptions,
      ]) {
        expect(text()).toContain(source);
      }
      for (const item of matrixEvidenceItems(accidentType)) {
        const control = find<HTMLSelectElement>(
          `#liability-matrix-collection-${item}`
        );
        expect(control.value).toBe("unknown");
        expect(
          [...control.options].map(option => [option.value, option.text])
        ).toEqual(Object.entries(MATRIX_COLLECTION_STATUSES));
      }
      await fill("liability-matrix-path", "general");
      await fill("liability-matrix-evidence", "consistent");
      expect(find("#liability-matrix-route").textContent).toContain(
        "Selection does not establish who was at fault"
      );
      await fill("liability-matrix-path", "exception");
      expect(find("#liability-matrix-route").textContent).toContain(
        "Selection does not establish an exception"
      );
      await fill("liability-matrix-evidence", "conflicting");
      expect(find("#liability-matrix-route").textContent).toContain(
        "Unknown / disputed facts"
      );
    }
  );

  it("keeps the optional callback backward compatible while making standalone scenario selection useful", async () => {
    await render(false);
    await fill("liability-matrix-scenario", "backing");
    expect(scenarioChange).not.toHaveBeenCalled();
    expect(latestFacts.accidentType).toBe("auto");
    expect(text()).toContain(LIABILITY_MATRIX.backing.rule);
    expect(text()).toContain("Scenario changes stay within this matrix");
    await fill("liability-matrix-path", "general");
    await fill("liability-matrix-evidence", "consistent");
    await copy();
    expect(clipboard).toHaveBeenLastCalledWith(
      expect.stringContaining("Selected scenario: Backing / Reversing")
    );
  });

  it("edits notes and collection statuses locally, keeps consistency independent, and copies their labeled current values", async () => {
    await fill("liability-matrix-scenario", "rear-end");
    const routeBefore = find("#liability-matrix-route").textContent;
    await fill(
      "liability-matrix-notes",
      "Synthetic note: report requested, account unverified."
    );
    await fill("liability-matrix-collection-police", "requested");
    await fill("liability-matrix-collection-damage", "reviewed");
    expect(latestInput.evidenceNotes).toBe(
      "Synthetic note: report requested, account unverified."
    );
    expect(latestInput.evidenceChecklist).toEqual({
      police: "requested",
      damage: "reviewed",
    });
    expect(latestInput.evidence).toBe("unknown");
    expect(find("#liability-matrix-route").textContent).toBe(routeBefore);
    expect(text()).toContain("2 of 4 collection statuses marked by handler");
    await copy();
    expect(clipboard).toHaveBeenLastCalledWith(currentSummary());
    const copied = clipboard.mock.calls[0][0] as string;
    expect(copied).toContain(
      "Local / handler-entered evidence notes (not independently verified)"
    );
    expect(copied).toContain("Police report: Handler marked requested");
    expect(copied).toContain(
      "Damage location / pattern: Handler marked reviewed"
    );
    expect(copied).toContain("SOURCE ROUTING ONLY, NOT AI ADVICE");
    expect(copied).not.toContain("Estimated Fault");
    expect(text()).toContain(
      "Nothing is saved or sent, including to AI analysis"
    );
    expect(onInputChange).toHaveBeenCalledTimes(3);
  });

  it("clears stale copied state on notes, checklist changes and external facts without a remount", async () => {
    await fill("liability-matrix-scenario", "parking");
    await copy();
    expect(text()).toContain("Reference matrix copied");
    await fill("liability-matrix-notes", "Synthetic edited notes");
    expect(text()).not.toContain("Reference matrix copied");
    await copy();
    await fill("liability-matrix-collection-footage", "unavailable");
    expect(text()).not.toContain("Reference matrix copied");
    await copy();
    await act(async () => {
      externalFacts({ ...latestFacts, state: "MD" });
    });
    expect(text()).not.toContain("Reference matrix copied");
  });

  it("uses expandable limits and exact selected-state reference without hiding the always-visible route disclaimer", async () => {
    await act(async () => {
      externalFacts({ ...latestFacts, state: "MD", accidentType: "merge" });
    });
    const stateDetails = [...host.querySelectorAll("details")].find(node =>
      node
        .querySelector("summary")
        ?.textContent?.includes("Selected checked state reference")
    )!;
    expect(stateDetails.open).toBe(false);
    expect(stateDetails.querySelector("p")?.textContent).toBe(
      liabilityMatrixRoute(latestFacts, latestInput).state
    );
    const limits = [...host.querySelectorAll("details")].find(node =>
      node.querySelector("summary")?.textContent?.includes("Reference limits")
    )!;
    expect(limits.open).toBe(false);
    expect(limits.textContent).toContain(
      "This matrix is not AI and must not be described as Claude advice"
    );
    expect(text()).toContain("Reference, not determination");
    expect(find("#liability-matrix-route").closest("details")).toBeNull();
  });

  it.each(["denied", "unavailable"])(
    "provides focused read-only exact manual-copy fallback with %s clipboard and permits retry",
    async mode => {
      await fill("liability-matrix-scenario", "single");
      await fill("liability-matrix-notes", "Synthetic TNC notes, unverified");
      if (mode === "denied")
        clipboard.mockRejectedValueOnce(
          new Error("Synthetic permission denied")
        );
      else
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: undefined,
        });
      await copy();
      const fallback = find<HTMLTextAreaElement>("#liability-matrix-copy");
      expect(fallback.readOnly).toBe(true);
      expect(fallback.value).toBe(currentSummary());
      expect(document.activeElement).toBe(fallback);
      expect(fallback.selectionStart).toBe(0);
      expect(fallback.selectionEnd).toBe(fallback.value.length);
      expect(text()).not.toContain("Reference matrix copied");
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: clipboard },
      });
      await copy();
      expect(text()).toContain("Reference matrix copied");
      expect(host.querySelector("#liability-matrix-copy")).toBeNull();
    }
  );

  it.each(["resolve", "reject"] as const)(
    "ignores late clipboard %s after notes/checklist edits, including edits back to the same summary",
    async result => {
      await fill("liability-matrix-scenario", "rear-end");
      const pending = deferred();
      clipboard.mockReturnValueOnce(pending.promise);
      await copy();
      expect(copyButton().disabled).toBe(true);
      expect(copyButton().textContent).toBe("Copying reference…");
      await copy();
      expect(clipboard).toHaveBeenCalledOnce();
      await fill("liability-matrix-notes", "Synthetic changed then reverted");
      await fill("liability-matrix-notes", "");
      await fill("liability-matrix-collection-police", "collected");
      await fill("liability-matrix-collection-police", "unknown");
      await act(async () => {
        if (result === "resolve") pending.resolve();
        else pending.reject(new Error("Synthetic late rejection"));
        await pending.promise.catch(() => {});
      });
      expect(text()).not.toContain("Reference matrix copied");
      expect(host.querySelector("#liability-matrix-copy")).toBeNull();
      expect(copyButton().disabled).toBe(false);
      await copy();
      expect(text()).toContain("Reference matrix copied");
    }
  );

  it("does not apply an unmounted clipboard result to a newly mounted matrix", async () => {
    const pending = deferred();
    clipboard.mockReturnValueOnce(pending.promise);
    await copy();
    await act(async () => {
      root!.unmount();
    });
    root = createRoot(host);
    await render();
    await act(async () => {
      pending.resolve();
      await pending.promise;
    });
    expect(text()).not.toContain("Reference matrix copied");
    expect(copyButton().disabled).toBe(false);
  });

  it("keeps matrix source local-only with no persistence, network, advice generation or unrelated operational controls", () => {
    const source = readFileSync(
      `${process.cwd()}/client/src/pages/kb/LiabilityGuideMatrix.tsx`,
      "utf8"
    );
    expect(source).not.toMatch(
      /useMutation|invokeLLM|invokeClaimsAdviceClaude|fetch\s*\(|localStorage|sessionStorage|MailBot|Mailroom/
    );
    expect(source).toContain("onScenarioChange?: (value: string) => void");
    expect(source).toContain("bg-teal-50");
    expect(source).toContain("bg-violet-50");
    expect(source).toContain("dark:bg-muted");
    expect(source).toContain("[.high-contrast_&]:bg-background");
  });
});
