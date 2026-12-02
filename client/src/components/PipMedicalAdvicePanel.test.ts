// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    docgen: {
      reviewPipWithClaude: {
        useMutation: () => ({ mutateAsync: mocks.mutate }),
      },
    },
  },
}));
import PipMedicalAdvicePanel from "./PipMedicalAdvicePanel";
const input = {
  state: "PA" as const,
  locality: "01",
  pipLimit: 5000,
  pipUsed: 0,
  dateOfLoss: "2026-10-30",
  emcStatus: "yes" as const,
  cobStatus: "none" as const,
  lines: [
    {
      id: "synthetic-line-1",
      provider: "Synthetic Care",
      providerType: "medical" as const,
      dos: "2026-11-01",
      pos: "11",
      cpt: "99213",
      modifier: "",
      units: 1,
      billed: 200,
      dxPointer: "1",
    },
  ],
};
const response = {
  modelId: "claude-sonnet-4-6",
  humanReviewRequired: true,
  summary: "Synthetic source review only",
  lines: [
    {
      lineId: "synthetic-line-1",
      rangeStatus: "out_of_range",
      lossRelation: "insufficient_source",
      recommendation: "Human review, no automatic denial",
      basis: "Synthetic PA cap evidence",
      uncertainty: "Causation unverified",
      evidence: ["99213 charge $200"],
      missingEvidence: ["Clinical record"],
    },
  ],
};
let container: HTMLDivElement, root: Root;
const button = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent === text
  )!;
async function fill(id: string, value: string) {
  const node = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      node.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.mutate.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(PipMedicalAdvicePanel, { input, disabled: false })
    )
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
describe("PIP Claude advice real component", () => {
  it("sends supplied source and loss facts only on explicit request, blocks duplicates and resets advice after edit", async () => {
    await fill("pip-injury", "Synthetic reported neck strain");
    await fill("pip-mechanism", "Synthetic rear impact");
    await fill("pip-source-synthetic-line-1", "synthetic.pdf page 1");
    await fill("pip-quote-synthetic-line-1", "99213 charge $200");
    expect(mocks.mutate).not.toHaveBeenCalled();
    let resolve!: (value: typeof response) => void;
    mocks.mutate.mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    );
    await act(async () => button("Request Claude medical advice").click());
    expect(button("Claude review running…").disabled).toBe(true);
    expect(mocks.mutate).toHaveBeenCalledOnce();
    expect(mocks.mutate.mock.calls[0][0]).toMatchObject({
      pipUsed: 0,
      injuryDescription: "Synthetic reported neck strain",
      mechanism: "Synthetic rear impact",
      evidence: [
        {
          lineId: "synthetic-line-1",
          source: "synthetic.pdf page 1",
          quote: "99213 charge $200",
          revenueCode: "",
        },
      ],
    });
    await act(async () => resolve(response));
    expect(container.textContent).toContain("claude-sonnet-4-6");
    expect(container.textContent).toContain("out of range");
    expect(container.textContent).toContain("Causation unverified");
    await fill("pip-mechanism", "Corrected synthetic mechanism");
    expect(container.textContent).not.toContain("Synthetic source review only");
    expect(input.pipUsed).toBe(0);
  });
  it("makes Claude errors retryable without displaying invented successful advice", async () => {
    mocks.mutate.mockRejectedValueOnce(
      new Error("Synthetic Claude unavailable")
    );
    await act(async () => button("Request Claude medical advice").click());
    expect(container.textContent).toContain("Synthetic Claude unavailable");
    expect(button("Retry Claude medical advice").disabled).toBe(false);
    mocks.mutate.mockResolvedValueOnce(response);
    await act(async () => button("Retry Claude medical advice").click());
    expect(container.textContent).toContain("Synthetic source review only");
  });
});
