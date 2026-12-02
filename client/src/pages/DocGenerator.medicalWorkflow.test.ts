// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync("client/src/pages/DocGenerator.tsx", "utf8");
const constants = source.slice(
  source.indexOf("const MBR_STATE_PIP:"),
  source.indexOf("function MedicalBillReviewTab()")
);
const component = source.slice(
  source.indexOf("function MedicalBillReviewTab()"),
  source.indexOf("\n\nconst KLUTCH_STATE_RULES")
);
const transpiled = ts.transpileModule(
  `${constants}\n${component}\nreturn MedicalBillReviewTab;`,
  { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }
).outputText;
const Icon = () => React.createElement("span");
const Button = ({ children, variant, size, ...props }: any) =>
  React.createElement("button", props, children);
const Panel = ({ title, children }: any) =>
  React.createElement(
    "section",
    null,
    React.createElement("h3", null, title),
    children
  );
const Grid2 = ({ children }: any) => React.createElement("div", null, children);
const Field = ({ label, id, value, onChange, ...props }: any) =>
  React.createElement(
    "label",
    { htmlFor: id },
    label,
    React.createElement("input", {
      id,
      value,
      ...props,
      onChange: (event: any) => onChange(event.target.value),
    })
  );
const mutate = vi.fn();
const saves = vi.fn();
const Pdf = class {
  internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
  setFont() {}
  setFontSize() {}
  setTextColor() {}
  addPage() {}
  text() {}
  splitTextToSize(value: string) {
    return [value];
  }
};
const names = [
  "React",
  "trpc",
  "toast",
  "jsPDF",
  "Panel",
  "Grid2",
  "Field",
  "Button",
  "RefreshCw",
  "Sparkles",
  "CheckCircle",
  "X",
  "Stethoscope",
  "AlertTriangle",
  "Eye",
  "Download",
  "Copy",
  "addWhipLetterhead",
  "addLetterFooter",
  "getPDFDataUrl",
  "downloadPDF",
];
const Medical = new Function(...names, transpiled)(
  React,
  {
    docgen: {
      analyzeMedicalDemand: { useMutation: () => ({ mutateAsync: mutate }) },
    },
  },
  { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  Pdf,
  Panel,
  Grid2,
  Field,
  Button,
  Icon,
  Icon,
  Icon,
  Icon,
  Icon,
  Icon,
  Icon,
  Icon,
  Icon,
  () => 38,
  () => {},
  () => "data:application/pdf;base64,c3ludGhldGlj",
  saves
);
const syntheticAnalysis = {
  bills: [],
  diagnoses: [],
  treatmentTimeline: [],
  treatmentGaps: [],
  cptAnalysis: [],
  redFlags: [],
  mechanismAssessment: "Synthetic mechanism unverified",
  pipExposure: 0,
  pipAllowed: 0,
  pipRemaining: 2500,
  biExposure: 0,
  umbiExposure: 0,
  totalApplicable: 0,
  totalNotApplicable: 0,
  biSettlementLow: 0,
  biSettlementHigh: 0,
  biOpeningOffer: 0,
  biAuthority: 0,
  biRationale: "No fixture valuation",
  expertSummary: "Synthetic Claude review",
  responseLetter: "SYNTHETIC TEST ONLY\n\nFictional response draft.",
};
let root: Root, container: HTMLDivElement, fetchMock: ReturnType<typeof vi.fn>;
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { resolve, promise };
};
const button = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent?.trim() === text
  )!;
const click = async (node: HTMLElement) => {
  await act(async () => node.click());
};
async function upload(slot = "demand", name = "synthetic.pdf") {
  const node = container.querySelector<HTMLInputElement>(
    `#mbr-upload-${slot}`
  )!;
  Object.defineProperty(node, "files", {
    configurable: true,
    value: [new File(["synthetic bytes"], name, { type: "application/pdf" })],
  });
  await act(async () =>
    node.dispatchEvent(new Event("change", { bubbles: true }))
  );
}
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
  mutate.mockReset();
  saves.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(Medical)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("actual Medical Demand function synthetic DOM contracts", () => {
  it("waits for every supporting upload, blocks duplicate analysis, and retains sources for failed review retry", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        signedUrl: "https://example.invalid/synthetic-demand.pdf",
      }),
    });
    await upload();
    const pendingUpload = deferred<any>();
    fetchMock.mockReturnValueOnce(pendingUpload.promise);
    await upload("medicalRecords");
    expect(button("Run Medical Review").disabled).toBe(true);
    await act(async () =>
      pendingUpload.resolve({
        ok: true,
        json: async () => ({
          signedUrl: "https://example.invalid/synthetic-records.pdf",
        }),
      })
    );
    const pendingReview = deferred<any>();
    mutate.mockReturnValueOnce(pendingReview.promise);
    await click(button("Run Medical Review"));
    expect(button("Analyzing…").disabled).toBe(true);
    expect(mutate).toHaveBeenCalledOnce();
    expect(mutate.mock.calls[0][0]).toMatchObject({
      demandFileUrl: "https://example.invalid/synthetic-demand.pdf",
      medicalRecordsUrl: "https://example.invalid/synthetic-records.pdf",
      state: "MD",
      coverageType: "all",
      liabilityPercent: 100,
    });
    await act(async () =>
      pendingReview.resolve({ success: false, analysis: null, raw: "" })
    );
    expect(container.textContent).toContain("No review content was returned");
    mutate.mockResolvedValueOnce({
      success: true,
      analysis: syntheticAnalysis,
    });
    await click(button("Retry Medical Review"));
    expect(container.textContent).toContain("Synthetic Claude review");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("retains failed files for upload retry and guards removed uploads against late responses", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Synthetic failure" }),
    });
    await upload();
    expect(container.textContent).toContain("Upload failed: Synthetic failure");
    const late = deferred<any>();
    fetchMock.mockReturnValueOnce(late.promise);
    await click(button("Retry Demand Package"));
    await click(
      container.querySelector<HTMLButtonElement>(
        'button[aria-label="Remove Demand Package"]'
      )!
    );
    await act(async () =>
      late.resolve({
        ok: true,
        json: async () => ({ signedUrl: "https://example.invalid/stale.pdf" }),
      })
    );
    expect(button("Run Medical Review").disabled).toBe(true);
    expect(container.textContent).not.toContain(
      "Uploaded and ready for analysis"
    );
  });
  it("allows verified draft editing, current preview/download and invalidates stale results on claim edits", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        signedUrl: "https://example.invalid/synthetic.pdf",
      }),
    });
    await upload();
    mutate.mockResolvedValueOnce({
      success: true,
      analysis: syntheticAnalysis,
    });
    await click(button("Run Medical Review"));
    await click(button("Response Letter"));
    await fill("mbr-letter-draft", "SYNTHETIC edited draft");
    await click(button("Preview PDF"));
    expect(container.querySelector("iframe")?.title).toBe(
      "Medical response letter PDF preview"
    );
    await click(button("Download PDF"));
    expect(saves).toHaveBeenCalledWith(
      expect.anything(),
      "Whip_MedicalResponse_Draft.pdf"
    );
    await fill("mbr-letter-draft", "SYNTHETIC second edit");
    expect(container.querySelector("iframe")).toBeNull();
    await fill("mbr-claim", "SYNTHETIC-NEW");
    expect(container.textContent).not.toContain("Synthetic Claude review");
  });
  it("does not report Word extraction support or fake successful structured output", async () => {
    await upload("demand", "synthetic.docx");
    expect(container.textContent).toContain(
      "Word document extraction is not supported"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
