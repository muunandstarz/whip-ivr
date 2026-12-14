// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    docgen: {
      proposePdSubroRebuttal: {
        useMutation: () => ({ mutateAsync: mocks.mutate }),
      },
    },
  },
}));
import PdSubroRebuttal, { type PdSubroRebuttalProps } from "./PdSubroRebuttal";
import {
  emptyPdSubroForm,
  newPdSubroLine,
  serializePdSubroDraft,
  type PdSubroProposal,
} from "@shared/pdSubroRebuttal";
let container: HTMLDivElement,
  root: Root,
  onDraftChange: ReturnType<typeof vi.fn>,
  renderPreview: ReturnType<typeof vi.fn>;
const proposal = (
  description = "Fictional bumper repair"
): PdSubroProposal => ({
  status: "pending_proposal",
  lines: [
    {
      ...newPdSubroLine("L1"),
      description,
      demanded: "100.01",
      supported: "100.01",
      sourcePage: "1",
      aiReasoning: "Proposed only; handler review required",
    },
  ],
  headerDemanded: "100.01",
  warnings: ["Verify every source page manually; no invented evidence"],
  sourceBasis: "Synthetic demand.pdf: all 18 PDF pages; text only",
  modelId: "claude-sonnet-4-6",
  humanReviewRequired: true,
});
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  container.querySelector<T>(selector)!;
const button = (id: string) => el<HTMLButtonElement>(`#${id}`);
async function click(id: string) {
  await act(async () => {
    button(id).click();
  });
}
async function edit(selector: string, value: string) {
  await act(async () => {
    const node = el<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      selector
    );
    const prototype =
      node instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : node instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(
      new Event(node instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function mount(props: PdSubroRebuttalProps = {}) {
  await act(async () => {
    root.render(
      React.createElement(PdSubroRebuttal, {
        onDraftChange,
        renderPreview,
        ...props,
      })
    );
  });
}
async function upload(
  file = new File(["%PDF- fictional"], "demand.pdf", {
    type: "application/pdf",
  })
) {
  Object.defineProperty(el("#pd-subro-file"), "files", {
    configurable: true,
    value: [file],
  });
  await act(async () => {
    el("#pd-subro-file").dispatchEvent(new Event("change", { bubbles: true }));
  });
}
class Reader {
  result: string | null = null;
  onload?: () => void;
  onabort?: () => void;
  readAsDataURL() {
    this.result = "data:application/pdf;base64,JVBERi0gZmljdGlvbmFs";
    queueMicrotask(() => this.onload?.());
  }
  abort() {
    this.onabort?.();
  }
}
function completeDraft() {
  const form = {
    ...emptyPdSubroForm(),
    date: "2026-12-14",
    carrier: "Fictional Carrier",
    adjuster: "Test Adjuster",
    carrierAddress: "Test address",
    carrierClaimNumber: "FULL-ADVERSE-1",
    whipClaimNumber: "MD-12345-123456-654321",
    dateOfLoss: "2026-12-01",
    insured: "Fictional Insured",
    vehicle: "2024 Test",
    demandDate: "2026-12-10",
    liabilityPosition: "Handler supplied liability position.",
    payee: "Fictional Carrier",
    paymentAddress: "Test destination",
    headerDemanded: "100.01",
    priorPayments: "0.00",
    approvedAmount: "100.01",
    reviewNote: "Monique's exact reasons remain in the editable rows.",
  };
  const lines = [
    {
      ...proposal().lines[0],
      decision: "allow" as const,
      reason: "Allow exactly as instructed.",
      evidence: "Source p1",
      evidenceConfirmed: true,
    },
  ];
  return serializePdSubroDraft(form, lines);
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("FileReader", Reader);
  mocks.mutate.mockReset().mockResolvedValue(proposal());
  onDraftChange = vi.fn();
  renderPreview = vi.fn((text: string, _filename: string, disabled: boolean) =>
    React.createElement("pre", { "data-disabled": String(disabled) }, text)
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("rendered subrogation handler workflow", () => {
  it("does nothing on mount, names the opposite-direction workflow, and defaults to Giovanni", async () => {
    await mount();
    expect(mocks.mutate).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Whip responding to an adverse carrier"
    );
    expect(container.textContent).toContain("apply your documented decisions");
    expect(el<HTMLInputElement>("#pd-subro-handler").value).toBe(
      "Giovanni Cabrera"
    );
    expect(button("pd-subro-final").disabled).toBe(true);
  });
  it("uploads full source and note, returns pending only, requires explicit review+Apply and preserves bytes outside drafts", async () => {
    await mount();
    await upload();
    await edit(
      "#pd-subro-reviewNote",
      "Monique: allow bumper. Keep this exactly."
    );
    await edit("#pd-subro-instructions", "Do not deduct bumper");
    await click("pd-subro-extract");
    expect(mocks.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        upload: {
          fileName: "demand.pdf",
          mimeType: "application/pdf",
          base64: "JVBERi0gZmljdGlvbmFs",
        },
        reviewNote: "Monique: allow bumper. Keep this exactly.",
        instructions: "Do not deduct bumper",
      })
    );
    expect(container.textContent).toContain("Pending proposal — not applied");
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(0);
    expect(button("pd-subro-apply").disabled).toBe(true);
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 description"]').value
    ).toBe("Fictional bumper repair");
    expect(
      container.querySelector('[aria-label="Pending AI proposal"]')
    ).toBeNull();
    expect(el<HTMLInputElement>("#pd-subro-handler-reviewed").checked).toBe(
      false
    );
    const saved = JSON.stringify(onDraftChange.mock.calls);
    expect(saved).not.toContain("JVBERi0gZmljdGlvbmFs");
    expect(saved).not.toContain("blob:");
    expect(saved).not.toContain("demand.pdf");
  });
  it("removes pending apply on source or input edits; old rows remain editable", async () => {
    await mount({ initialDraft: completeDraft() });
    await upload();
    await click("pd-subro-extract");
    await click("pd-subro-proposal-reviewed");
    await edit('[aria-label="Line 1 description"]', "Handler manual edit");
    expect(container.querySelector("#pd-subro-apply")).toBeNull();
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 description"]').value
    ).toBe("Handler manual edit");
    await click("pd-subro-extract");
    await upload(
      new File(["%PDF- second"], "other.pdf", { type: "application/pdf" })
    );
    expect(container.querySelector("#pd-subro-apply")).toBeNull();
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 description"]').value
    ).toBe("Handler manual edit");
  });
  it("ignores in-flight results after handler edit, review-note change, source replacement or clear", async () => {
    let resolve!: (result: PdSubroProposal) => void;
    mocks.mutate.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    await mount({ initialDraft: completeDraft() });
    await upload();
    await click("pd-subro-extract");
    await edit("#pd-subro-reviewNote", "Updated review instruction");
    await act(async () => resolve(proposal("Stale")));
    expect(container.textContent).not.toContain(
      "Pending proposal — not applied"
    );
    await click("pd-subro-extract");
    await upload(
      new File(["%PDF- other"], "replacement.pdf", { type: "application/pdf" })
    );
    await act(async () => resolve(proposal("Stale replacement")));
    expect(container.textContent).not.toContain("Stale replacement");
    await click("pd-subro-extract");
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find(node => node.textContent === "Clear source")!
        .click();
    });
    await act(async () => resolve(proposal("Stale clear")));
    expect(container.textContent).not.toContain("Stale clear");
  });
  it("second run wins even when the first finishes last", async () => {
    const resolvers: ((value: PdSubroProposal) => void)[] = [];
    mocks.mutate.mockImplementation(
      () => new Promise(done => resolvers.push(done))
    );
    await mount();
    await upload();
    await click("pd-subro-extract");
    await click("pd-subro-extract");
    await act(async () => resolvers[1](proposal("Second run")));
    expect(container.textContent).toContain("Second run");
    await act(async () => resolvers[0](proposal("Obsolete first")));
    expect(container.textContent).not.toContain("Obsolete first");
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 description"]').value
    ).toBe("Second run");
  });
  it("ignores model results after actual unmount", async () => {
    let resolve!: (value: PdSubroProposal) => void;
    mocks.mutate.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done;
        })
    );
    await mount();
    await upload();
    await click("pd-subro-extract");
    const count = onDraftChange.mock.calls.length;
    await act(async () => root.unmount());
    await act(async () => resolve(proposal("Unmounted")));
    expect(onDraftChange.mock.calls.length).toBe(count);
    expect(renderPreview).not.toHaveBeenCalled();
    root = createRoot(container);
  });
  it("preserves rows, exact reason and forms on AI failure and supports retry", async () => {
    await mount({ initialDraft: completeDraft() });
    await upload();
    mocks.mutate.mockRejectedValueOnce(
      new Error("Claude truncated. No advice applied.")
    );
    await click("pd-subro-review");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Claude truncated"
    );
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 description"]').value
    ).toBe("Fictional bumper repair");
    expect(
      el<HTMLTextAreaElement>('[aria-label="Line 1 exact reason"]').value
    ).toBe("Allow exactly as instructed.");
    expect(el<HTMLTextAreaElement>("#pd-subro-reviewNote").value).toContain(
      "Monique's exact reasons"
    );
    await click("pd-subro-review");
    expect(container.textContent).toContain("Pending proposal — not applied");
  });
  it("fails malformed client results without overwriting the editable table", async () => {
    await mount({ initialDraft: completeDraft() });
    await upload();
    mocks.mutate.mockResolvedValue({ status: "applied", lines: [] });
    await click("pd-subro-extract");
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(1);
    expect(container.querySelector("#pd-subro-apply")).toBeNull();
  });
  it("rejects oversize/empty/unsupported local files before any provider request and keeps rows", async () => {
    await mount({ initialDraft: completeDraft() });
    const huge = new File(["x"], "large.pdf", { type: "application/pdf" });
    Object.defineProperty(huge, "size", { value: 3 * 1024 * 1024 + 1 });
    for (const file of [
      huge,
      new File([], "empty.pdf", { type: "application/pdf" }),
      new File(["x"], "source.docx", { type: "application/msword" }),
    ]) {
      await upload(file);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "up to 3 MiB"
      );
    }
    expect(mocks.mutate).not.toHaveBeenCalled();
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(1);
  });
  it("manual source supports AI proposals but source text itself is never persisted", async () => {
    await mount();
    await edit("#pd-subro-source-mode", "manual");
    await edit("#pd-subro-manual-source", "Secret manual full estimate source");
    await click("pd-subro-extract");
    expect(mocks.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        manualSource: "Secret manual full estimate source",
      })
    );
    expect(JSON.stringify(onDraftChange.mock.calls)).not.toContain(
      "Secret manual full estimate source"
    );
  });
  it("restores scalar form safely but requires fresh handler review and payment confirmation", async () => {
    await mount({ initialDraft: completeDraft() });
    expect(el<HTMLInputElement>("#pd-subro-authority").checked).toBe(false);
    expect(el<HTMLInputElement>("#pd-subro-payment-confirmed").checked).toBe(
      false
    );
    expect(
      el<HTMLInputElement>('[aria-label="Line 1 evidence confirmed"]').checked
    ).toBe(false);
    await click("pd-subro-handler-reviewed");
    await click("pd-subro-draft");
    expect(renderPreview).toHaveBeenLastCalledWith(
      expect.stringContaining("DRAFT — NOT FINAL"),
      expect.stringContaining("DRAFT_"),
      true
    );
    expect(renderPreview.mock.calls.at(-1)![0]).not.toContain(
      "is being issued"
    );
    expect(button("pd-subro-final").disabled).toBe(true);
    await click("pd-subro-authority");
    await click("pd-subro-payment-confirmed");
    await click("pd-subro-final");
    expect(renderPreview).toHaveBeenLastCalledWith(
      expect.stringContaining("Payment issued"),
      expect.not.stringContaining("DRAFT_"),
      false
    );
    await edit("#pd-subro-approvedAmount", "100.00");
    expect(button("pd-subro-final").disabled).toBe(true);
    expect(
      container.querySelector('[aria-label="Subrogation letter preview"]')
    ).toBeNull();
    await click("pd-subro-handler-reviewed");
    await click("pd-subro-authority");
    await click("pd-subro-payment-confirmed");
    await click("pd-subro-final");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "must equal"
    );
  });
  it("invalid leading-zero and excessive-digit amounts do not throw during actual render", async () => {
    await mount();
    await click("pd-subro-add");
    for (const value of ["01", "000.29", "1234567890.00", "0.001", "1e2"]) {
      await edit('[aria-label="Line 1 demanded"]', value);
      await edit('[aria-label="Line 1 supported"]', value);
      expect(container.querySelector("[data-line-id]")?.textContent).toContain(
        "Review"
      );
      expect(el('[aria-label="Exact cent totals"]').textContent).toBeTruthy();
    }
  });
  it("supports real add, allow, exact-cent total and remove in manual mode without AI", async () => {
    await mount();
    await click("pd-subro-add");
    await edit('[aria-label="Line 1 description"]', "Manual operation");
    await edit('[aria-label="Line 1 demanded"]', "0.29");
    await edit('[aria-label="Line 1 decision"]', "allow");
    expect(el<HTMLInputElement>('[aria-label="Line 1 supported"]').value).toBe(
      "0.29"
    );
    expect(el('[aria-label="Exact cent totals"]').textContent).toContain(
      "Supported $0.29"
    );
    await act(async () => {
      el<HTMLButtonElement>('[aria-label="Remove line 1"]').click();
    });
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(0);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
});
