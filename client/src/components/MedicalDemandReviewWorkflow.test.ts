// @vitest-environment happy-dom
vi.mock("@/components/DocgenPdfPreview", () => ({ default: (props: any) => React.createElement("section", { "data-docgen-pdf-preview": "", "aria-label": props.title }) }));
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MedicalAdviceResult } from "./PipMedicalAdvicePanel";

const mocks = vi.hoisted(() => ({
  invalidated: undefined as undefined | (() => void),
  adviceChanged: undefined as undefined | ((advice: MedicalAdviceResult | null) => void),
  callbacks: [] as Array<((advice: MedicalAdviceResult | null) => void) | undefined>,
  mutate: vi.fn(),
  saved: vi.fn(),
  texts: [] as Array<{ text: string; page: number; x: number; y: number; font: string; size: number; color: number[] }>,
  documents: [] as Array<{ page: number }>,
}));
vi.mock("./PipBillReviewWorkflow", () => ({ default: (props: {
  onEvidenceInvalidated?: () => void; onAdviceChange?: (advice: MedicalAdviceResult | null) => void;
}) => {
  mocks.invalidated = props.onEvidenceInvalidated;
  mocks.adviceChanged = props.onAdviceChange;
  mocks.callbacks.push(props.onAdviceChange);
  return React.createElement("div", null, "Synthetic shared BI source workflow");
} }));
vi.mock("@/lib/trpc", () => ({ trpc: { docgen: {
  draftMedicalResponseWithClaude: { useMutation: () => ({ mutateAsync: mocks.mutate }) },
} } }));
vi.mock("jspdf", () => ({ jsPDF: class {
  internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
  page = 1;
  font = "";
  size = 0;
  color: number[] = [];
  constructor() { mocks.documents.push(this); }
  setFont(family: string, style: string) { this.font = `${family}:${style}`; }
  setFontSize(size: number) { this.size = size; }
  setTextColor(...color: number[]) { this.color = color; }
  addPage() { this.page += 1; }
  splitTextToSize(text: string) { return [text]; }
  text(text: string, x: number, y: number) { mocks.texts.push({ text, page: this.page, x, y, font: this.font, size: this.size, color: this.color }); }
  output() { return new Blob(["synthetic PDF"]); }
  save(name: string) { mocks.saved(name); }
} }));
import MedicalDemandReviewWorkflow from "./MedicalDemandReviewWorkflow";

const review: MedicalAdviceResult = {
  modelId: "claude-sonnet-4-6",
  summary: "SYNTHETIC complete source-limited review, human verification required.",
  lines: [{
    lineId: "synthetic-1", rangeStatus: "benchmark_unknown", lossRelation: "insufficient_source",
    recommendation: "Request original treatment records", basis: "Synthetic source only",
    uncertainty: "Prior history not verified", evidence: ["Synthetic bill quote"], missingEvidence: ["Original records"],
    citations: [{ fileId: "source", fileName: "synthetic.pdf", page: 80, quote: "Synthetic bill quote" }],
  }],
  clinical: {
    chronology: Array.from({ length: 80 }, (_, index) => ({
      id: `fact-${index}`, date: "", category: "history" as const, assertion: "unknown" as const,
      priorStatus: "unknown" as const, description: `SYNTHETIC fact from original page ${index + 1}`,
      citations: [{ fileId: "source", fileName: "synthetic.pdf", page: index + 1, quote: `Synthetic source page ${index + 1}` }],
    })),
    priorInjuryStatus: "unknown", sourceIncomplete: true,
    missingEvidence: ["Synthetic missing page 81", "Synthetic unresolved prior history"],
  },
};
const drafted = { draft: "SYNTHETIC Claude response requiring handler review.", modelId: "claude-sonnet-4-6", humanReviewRequired: true as const };
let root: Root, container: HTMLDivElement;
const button = (text: string) => Array.from(container.querySelectorAll("button")).find(node => node.textContent === text)!;
const letter = () => container.querySelector<HTMLTextAreaElement>("#mbr-letter-draft")!;
async function fill(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(letter(), value);
    letter().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function advise(next: MedicalAdviceResult | null = review) { await act(async () => mocks.adviceChanged?.(next)); }
function pending() {
  let resolve!: (value: typeof drafted) => void;
  let reject!: (reason: Error) => void;
  mocks.mutate.mockReturnValueOnce(new Promise<typeof drafted>((done, fail) => { resolve = done; reject = fail; }));
  return { resolve, reject };
}
beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.mutate.mockReset(); mocks.saved.mockReset(); mocks.texts.length = 0; mocks.documents.length = 0; mocks.callbacks.length = 0;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("about:blank");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  await act(async () => root.render(React.createElement(MedicalDemandReviewWorkflow)));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });

describe("medical response draft preserved in safe new workflow", () => {
  it("supports manual editing, preview/download and invalidates stale previews without making any model call", async () => {
    expect(button("Preview PDF").disabled).toBe(true);
    expect(button("Draft response with Claude").disabled).toBe(true);
    await fill("SYNTHETIC verified handler response");
    await act(async () => button("Preview PDF").click());
    expect(container.querySelector("[data-docgen-pdf-preview]")?.getAttribute("aria-label")).toBe("Medical response letter PDF preview");
    await act(async () => button("Download PDF").click());
    expect(mocks.saved).toHaveBeenCalledWith("Whip_MedicalResponse_Draft.pdf");
    await fill("SYNTHETIC changed response");
    expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull(); expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("enables only a current selected-Claude review and drafts only on explicit click with every chronology page and strict fields", async () => {
    await advise({ ...review, modelId: "different-model" });
    expect(button("Draft response with Claude").disabled).toBe(true);
    const withBackendExtras = { ...review, clinical: { ...review.clinical!, pagesReviewed: 80, causationStatus: "unknown" }, humanReviewRequired: true };
    await advise(withBackendExtras);
    expect(button("Draft response with Claude").disabled).toBe(false);
    expect(mocks.mutate).not.toHaveBeenCalled();
    mocks.mutate.mockResolvedValueOnce(drafted);
    await act(async () => button("Draft response with Claude").click());
    expect(mocks.mutate).toHaveBeenCalledOnce();
    const payload = mocks.mutate.mock.calls[0][0];
    expect(Object.keys(payload)).toEqual(["review"]);
    expect(Object.keys(payload.review).sort()).toEqual(["clinical", "lines", "modelId", "summary"]);
    expect(Object.keys(payload.review.clinical).sort()).toEqual(["chronology", "missingEvidence", "priorInjuryStatus", "sourceIncomplete"]);
    expect(payload.review.clinical).toEqual(review.clinical);
    expect(payload.review.clinical.chronology).toHaveLength(80);
    expect(payload.review.clinical.chronology.at(-1).citations[0].page).toBe(80);
    expect(payload.review.lines[0]).toEqual({ ...review.lines[0], citations: undefined });
    expect(Object.keys(payload.review.lines[0])).not.toContain("citations");
    expect(letter().value).toBe(drafted.draft); expect(document.activeElement).toBe(letter());
    await fill("SYNTHETIC handler corrected Claude response");
    expect(letter().value).toContain("handler corrected"); expect(mocks.mutate).toHaveBeenCalledOnce();
    expect(new Set(mocks.callbacks).size).toBe(1);
  });

  it("omits absent clinical data and accepts clinical-only review without inventing billed lines", async () => {
    mocks.mutate.mockResolvedValueOnce(drafted);
    await advise({ ...review, clinical: undefined });
    await act(async () => button("Draft response with Claude").click());
    expect(mocks.mutate.mock.calls[0][0].review).not.toHaveProperty("clinical");
    mocks.mutate.mockResolvedValueOnce(drafted);
    await advise({ ...review, lines: [] });
    await act(async () => button("Draft response with Claude").click());
    expect(mocks.mutate.mock.calls[1][0].review.lines).toEqual([]);
    expect(mocks.mutate.mock.calls[1][0].review.clinical.chronology).toHaveLength(80);
  });

  it("keeps an existing manual draft and preview during a new run and after Claude becomes unavailable", async () => {
    await advise(); await fill("SYNTHETIC existing manual draft");
    await act(async () => button("Preview PDF").click());
    const request = pending();
    await act(async () => button("Draft response with Claude").click());
    expect(button("Drafting response with Claude…").disabled).toBe(true);
    await act(async () => button("Drafting response with Claude…").click());
    expect(mocks.mutate).toHaveBeenCalledOnce();
    expect(letter().value).toBe("SYNTHETIC existing manual draft");
    expect(container.querySelector("[data-docgen-pdf-preview]")).not.toBeNull();
    expect(button("Download PDF").disabled).toBe(false);
    await act(async () => request.reject(new Error("Synthetic provider unavailable")));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Synthetic provider unavailable");
    expect(container.textContent).toContain("manual editing, preview and download remain available");
    expect(letter().value).toBe("SYNTHETIC existing manual draft");
    expect(container.querySelector("[data-docgen-pdf-preview]")).not.toBeNull();
    await act(async () => button("Download PDF").click());
    expect(mocks.saved).toHaveBeenCalledOnce();
    await fill("SYNTHETIC usable manual correction"); expect(letter().value).toContain("usable manual correction");
  });

  it("rejects unusable results without replacing a usable manual letter", async () => {
    await advise(); await fill("SYNTHETIC retained manual draft");
    mocks.mutate.mockResolvedValueOnce({ ...drafted, draft: " " });
    await act(async () => button("Draft response with Claude").click());
    expect(letter().value).toBe("SYNTHETIC retained manual draft");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("no usable response draft");
  });

  it.each(["source/claim/handler", "review invalidation", "changed review"])("clears response/preview and ignores a pending draft after %s changes", async kind => {
    await advise(); await fill("SYNTHETIC old handler draft");
    await act(async () => button("Preview PDF").click());
    const request = pending(); await act(async () => button("Draft response with Claude").click());
    if (kind === "source/claim/handler") await act(async () => mocks.invalidated?.());
    else await advise(kind === "changed review" ? { ...review, summary: "SYNTHETIC changed current review" } : null);
    expect(letter().value).toBe(""); expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    await act(async () => request.resolve(drafted));
    expect(letter().value).toBe(""); expect(container.querySelector("[data-docgen-pdf-preview]")).toBeNull();
    expect(button("Draft response with Claude").disabled).toBe(kind !== "changed review");
  });

  it.each(["edit", "clear"])("never overwrites a letter after a pending-response %s or a newer revision", async action => {
    await advise(); await fill("SYNTHETIC initial manual draft");
    const oldRequest = pending(); await act(async () => button("Draft response with Claude").click());
    if (action === "edit") await fill("SYNTHETIC edited while pending");
    else await act(async () => button("Clear response draft").click());
    const expected = action === "edit" ? "SYNTHETIC edited while pending" : "";
    expect(letter().value).toBe(expected);
    const newRequest = pending(); await act(async () => button("Draft response with Claude").click());
    await act(async () => oldRequest.resolve(drafted));
    expect(letter().value).toBe(expected);
    expect(button("Drafting response with Claude…").disabled).toBe(true);
    await act(async () => newRequest.resolve({ ...drafted, draft: "SYNTHETIC current revision response" }));
    expect(letter().value).toBe("SYNTHETIC current revision response");
  });

  it("ignores both late success and late errors on unmount and revokes the local preview", async () => {
    await advise(); await fill("SYNTHETIC unmount draft");
    await act(async () => button("Preview PDF").click());
    const request = pending(); await act(async () => button("Draft response with Claude").click());
    await act(async () => root.render(null));
    await act(async () => request.resolve(drafted));
    expect(container.textContent).toBe(""); expect(URL.revokeObjectURL).toHaveBeenCalledWith("about:blank");
    await act(async () => root.render(React.createElement(MedicalDemandReviewWorkflow)));
    await advise(); const failed = pending(); await act(async () => button("Draft response with Claude").click());
    await act(async () => root.render(null)); await act(async () => failed.reject(new Error("SYNTHETIC late error")));
    expect(container.textContent).toBe("");
  });

  it("keeps all response rows, first-page-only letterhead, continuation y20, body font and every footer", async () => {
    const letterhead = vi.fn((doc: { setFont: (font: string, style: string) => void; setFontSize: (size: number) => void }) => { doc.setFont("times", "bold"); doc.setFontSize(18); return 50; });
    const footer = vi.fn((doc: { setFont: (font: string, style: string) => void; setFontSize: (size: number) => void; setTextColor: (...colors: number[]) => void }) => { doc.setFont("courier", "bold"); doc.setFontSize(8); doc.setTextColor(70, 70, 70); });
    await act(async () => root.render(React.createElement(MedicalDemandReviewWorkflow, { addLetterhead: letterhead, addFooter: footer })));
    const rows = Array.from({ length: 160 }, (_, index) => `SYNTHETIC response row ${index + 1}`);
    await fill(rows.join("\n")); await act(async () => button("Preview PDF").click());
    expect(mocks.documents[0].page).toBeGreaterThan(2);
    expect(letterhead).toHaveBeenCalledOnce(); expect(footer).toHaveBeenCalledTimes(mocks.documents[0].page);
    expect(mocks.texts.map(item => item.text)).toEqual(rows);
    expect(mocks.texts[0].y).toBe(50);
    for (let page = 2; page <= mocks.documents[0].page; page++) expect(mocks.texts.find(item => item.page === page)?.y).toBe(20);
    expect(mocks.texts.every(item => item.y + 5 <= 275 && item.x === 14 && item.font === "helvetica:normal" && item.size === 10 && item.color.join(",") === "20,20,20")).toBe(true);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
});
