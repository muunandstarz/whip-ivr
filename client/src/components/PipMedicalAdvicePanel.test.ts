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

import type { MedicalEvidencePacket } from "@shared/medicalEvidence";
const syntheticPacket: MedicalEvidencePacket={version:1,packetId:"synthetic-full",pages:[{fileId:"source",fileName:"synthetic.pdf",page:14,text:"99213 charge $200. Reported neck pain. Prior injury unknown.",method:"visual",status:"partial",issues:["Synthetic missing scan detail"]}],coverage:[{fileId:"source",fileName:"synthetic.pdf",totalPages:14,status:"incomplete",issues:["Earlier pages unavailable"]}],identities:[],issues:["Coverage incomplete"],humanReviewRequired:true};
const extracted={"synthetic-line-1":{source:"synthetic.pdf · original page 14",quote:"99213 charge $200",revenueCode:"0450",citation:{fileId:"source",fileName:"synthetic.pdf",page:14,quote:"99213 charge $200"}}};
describe("full-demand panel source and stale safety",()=>{
  it("populates extracted editable page quotes/revenue codes and visibly reports clinical incompleteness",async()=>{
    await act(async()=>root.render(React.createElement(PipMedicalAdvicePanel,{input,disabled:false,demandEvidence:syntheticPacket,extractedEvidence:extracted,sourceContextKey:"packet-A",mode:"BI",jurisdiction:"CA"})));
    expect(container.querySelector<HTMLInputElement>('#pip-source-synthetic-line-1')?.value).toContain("page 14");expect(container.querySelector<HTMLInputElement>('#pip-revenue-synthetic-line-1')?.value).toBe("0450");expect(container.textContent).toContain("INCOMPLETE");expect(container.textContent).toContain("Prior injury unknown");expect(container.textContent).toContain("no benefit caps");
    mocks.mutate.mockResolvedValueOnce(response);await act(async()=>button("Request Claude medical advice").click());
    expect(mocks.mutate.mock.calls[0][0]).toMatchObject({mode:"BI",state:"CA",demandEvidence:syntheticPacket,evidence:[{lineId:"synthetic-line-1",citation:extracted["synthetic-line-1"].citation}]});
    await fill("pip-quote-synthetic-line-1","charge $200");expect(container.textContent).not.toContain("Synthetic source review only");mocks.mutate.mockResolvedValueOnce(response);await act(async()=>button("Request Claude medical advice").click());expect(mocks.mutate.mock.calls[1][0].evidence[0].citation.quote).toBe("charge $200");
  });
  it("handler/source switch invalidates an in-flight response and clears retained clinical/manual evidence",async()=>{
    let resolve!:(value:typeof response)=>void;mocks.mutate.mockReturnValueOnce(new Promise(done=>resolve=done));
    await fill("pip-injury","Old synthetic injury");await act(async()=>button("Request Claude medical advice").click());
    await act(async()=>root.render(React.createElement(PipMedicalAdvicePanel,{input,disabled:false,sourceContextKey:"different-handler"})));
    await act(async()=>resolve(response));expect(container.textContent).not.toContain("Synthetic source review only");expect(container.querySelector<HTMLTextAreaElement>('#pip-injury')?.value).toBe("");expect(button("Request Claude medical advice").disabled).toBe(false);
  });
  it("allows clinical-only BI packet with zero bill lines without manufacturing a manual service",async()=>{
    mocks.mutate.mockResolvedValueOnce({...response,lines:[]});await act(async()=>root.render(React.createElement(PipMedicalAdvicePanel,{input:{...input,lines:[]},disabled:false,demandEvidence:syntheticPacket,sourceContextKey:"clinical-only",mode:"BI"})));
    expect(button("Request Claude medical advice").disabled).toBe(false);await act(async()=>button("Request Claude medical advice").click());expect(mocks.mutate.mock.calls[0][0].lines).toEqual([]);
  });
});

import type { MedicalAdviceResult } from "./PipMedicalAdvicePanel";
const clinicalResponse: MedicalAdviceResult = {
  ...response,
  lines: [{ ...response.lines[0], rangeStatus: "out_of_range", lossRelation: "insufficient_source" }],
  clinical: {
    chronology: Array.from({ length: 80 }, (_, index) => ({
      id: `synthetic-fact-${index}`, date: "", category: "history", assertion: "unknown", priorStatus: "unknown",
      description: `SYNTHETIC chronology page ${index + 1}`,
      citations: [{ fileId: "source", fileName: "synthetic.pdf", page: index + 1, quote: `Synthetic quote page ${index + 1}` }],
    })),
    missingEvidence: ["Synthetic missing final record", "Synthetic prior history unverified"],
    priorInjuryStatus: "unknown", sourceIncomplete: true,
  },
};
describe("typed current medical advice callback", () => {
  it("publishes every clinical fact, missing item, summary, line and model only after explicit successful review", async () => {
    const changed = vi.fn();
    await act(async () => root.render(React.createElement(PipMedicalAdvicePanel, { input, disabled: false, onAdviceChange: changed })));
    await fill("pip-injury", "SYNTHETIC injury");
    await fill("pip-mechanism", "SYNTHETIC mechanism");
    expect(mocks.mutate).not.toHaveBeenCalled(); expect(changed.mock.calls.every(([value]) => value === null)).toBe(true);
    mocks.mutate.mockResolvedValueOnce(clinicalResponse);
    await act(async () => button("Request Claude medical advice").click());
    expect(changed).toHaveBeenLastCalledWith(clinicalResponse);
    expect(changed.mock.lastCall?.[0].clinical.chronology).toHaveLength(80);
    expect(changed.mock.lastCall?.[0].clinical.missingEvidence).toEqual(clinicalResponse.clinical?.missingEvidence);
    expect(container.textContent).toContain("SYNTHETIC chronology page 80");
    expect(container.textContent).toContain("Synthetic quote page 80");
    expect(container.textContent).toContain("Synthetic missing final record");
    expect(container.textContent).toContain("Synthetic prior history unverified");
    await fill("pip-injury", "SYNTHETIC corrected injury");
    expect(changed).toHaveBeenLastCalledWith(null);
    mocks.mutate.mockResolvedValueOnce(clinicalResponse);
    await act(async () => button("Request Claude medical advice").click());
    await fill("pip-mechanism", "SYNTHETIC corrected mechanism");
    expect(changed).toHaveBeenLastCalledWith(null);
    expect(container.textContent).not.toContain(clinicalResponse.summary);
  });

  it.each(["source", "line", "scope", "disabled"])("invalidates callback output on %s changes and rejects held results", async kind => {
    const changed = vi.fn();
    const props = { input, disabled: false, onAdviceChange: changed, sourceContextKey: "callback-packet" };
    await act(async () => root.render(React.createElement(PipMedicalAdvicePanel, props)));
    mocks.mutate.mockResolvedValueOnce(clinicalResponse);
    await act(async () => button("Request Claude medical advice").click());
    expect(changed).toHaveBeenLastCalledWith(clinicalResponse);
    let resolve!: (value: MedicalAdviceResult) => void;
    mocks.mutate.mockReturnValueOnce(new Promise<MedicalAdviceResult>(done => { resolve = done; }));
    await act(async () => button("Request Claude medical advice").click());
    expect(changed).toHaveBeenLastCalledWith(null);
    const changedProps = kind === "source" ? { ...props, sourceContextKey: "different-packet" }
      : kind === "line" ? { ...props, input: { ...input, lines: [{ ...input.lines[0], billed: 201 }] } }
      : kind === "scope" ? { ...props, mode: "BI" as const, jurisdiction: "CA" }
      : { ...props, disabled: true };
    await act(async () => root.render(React.createElement(PipMedicalAdvicePanel, changedProps)));
    await act(async () => resolve(clinicalResponse));
    expect(changed).toHaveBeenLastCalledWith(null);
    expect(container.textContent).not.toContain(clinicalResponse.summary);
    expect(changed.mock.calls.filter(([value]) => value !== null)).toHaveLength(1);
  });

  it("clears on retry failure and unmount without publishing a late response", async () => {
    const changed = vi.fn();
    await act(async () => root.render(React.createElement(PipMedicalAdvicePanel, { input, disabled: false, onAdviceChange: changed })));
    mocks.mutate.mockResolvedValueOnce(clinicalResponse);
    await act(async () => button("Request Claude medical advice").click());
    mocks.mutate.mockRejectedValueOnce(new Error("SYNTHETIC current review unavailable"));
    await act(async () => button("Request Claude medical advice").click());
    expect(changed).toHaveBeenLastCalledWith(null);
    let resolve!: (value: MedicalAdviceResult) => void;
    mocks.mutate.mockReturnValueOnce(new Promise<MedicalAdviceResult>(done => { resolve = done; }));
    await act(async () => button("Retry Claude medical advice").click());
    await act(async () => root.render(null));
    const count = changed.mock.calls.length;
    expect(changed).toHaveBeenLastCalledWith(null);
    await act(async () => resolve(clinicalResponse));
    expect(changed).toHaveBeenCalledTimes(count);
  });

  it("does not loop or invalidate current results when the consumer passes an inline callback", async () => {
    const observed: Array<MedicalAdviceResult | null> = [];
    let renders = 0;
    function Consumer() {
      const [current, setCurrent] = React.useState<MedicalAdviceResult | null>(null);
      renders += 1;
      return React.createElement("div", null,
        React.createElement("span", { "data-current-model": true }, current?.modelId || "No current result"),
        React.createElement(PipMedicalAdvicePanel, { input, disabled: false, onAdviceChange: next => { observed.push(next); setCurrent(next); } }),
      );
    }
    await act(async () => root.render(React.createElement(Consumer)));
    mocks.mutate.mockResolvedValueOnce(clinicalResponse);
    await act(async () => button("Request Claude medical advice").click());
    expect(container.querySelector("[data-current-model]")?.textContent).toBe("claude-sonnet-4-6");
    expect(observed.filter(value => value !== null)).toEqual([clinicalResponse]);
    expect(renders).toBeLessThan(6); expect(mocks.mutate).toHaveBeenCalledOnce();
  });
});
