// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { transformSync } from "esbuild";

const f = vi.hoisted(() => ({
  docs: [] as any[],
  pdfFail: false,
  writeText: vi.fn(),
  createUrl: vi.fn(),
  revokeUrl: vi.fn(),
}));
class MockPDF {
  calls: any[] = [];
  internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
  constructor() {
    if (f.pdfFail) throw new Error("Synthetic PDF failure");
    f.docs.push(this);
  }
  setTextColor(...args: any[]) {
    this.calls.push(["setTextColor", ...args]);
  }
  setFont(...args: any[]) {
    this.calls.push(["setFont", ...args]);
  }
  setFontSize(...args: any[]) {
    this.calls.push(["setFontSize", ...args]);
  }
  text(...args: any[]) {
    this.calls.push(["text", ...args]);
  }
  setDrawColor(...args: any[]) {
    this.calls.push(["setDrawColor", ...args]);
  }
  line(...args: any[]) {
    this.calls.push(["line", ...args]);
  }
  addPage() {
    this.calls.push(["addPage"]);
  }
  splitTextToSize(text: string, width: number) {
    this.calls.push(["splitTextToSize", text, width]);
    return text.match(/.{1,72}/g) || [" "];
  }
  output(type: string) {
    this.calls.push(["output", type]);
    return new Blob(["SYNTHETIC PDF"]);
  }
  save(name: string) {
    this.calls.push(["save", name]);
  }
}
vi.mock("jspdf", () => ({
  jsPDF: class {
    constructor() {
      return new MockPDF();
    }
  },
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: any) =>
    React.createElement("main", { "data-layout": "whip" }, children),
}));
vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: any) =>
    React.createElement("a", { href, ...props }, children),
}));
// Native select mock preserves the visible form contract without browser interaction.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: any) => {
    const parts = React.Children.toArray(children) as React.ReactElement<any>[];
    return React.createElement(
      "select",
      {
        value,
        id: parts[0].props.id,
        onChange: (e: any) => onValueChange(e.target.value),
      },
      parts[1].props.children
    );
  },
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: any) => children,
  SelectItem: ({ value, children }: any) =>
    React.createElement("option", { value }, children),
}));
import ProRataCalc, { runCalc, genLetter } from "./ProRataCalc";
let root: Root, node: HTMLDivElement;
beforeEach(() => {
  f.docs = [];
  f.pdfFail = false;
  f.writeText.mockReset().mockResolvedValue(undefined);
  // The mock checks iframe/link attributes, never loads a PDF or remote page.
  // Happy DOM cannot display its synthetic blob; do not hide other React errors.
  const reportError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args) => {
    if (String(args[0]).includes("Iframe page loading is disabled")) return;
    reportError(...args);
  });
  f.createUrl
    .mockReset()
    .mockImplementation(() => `blob:synthetic-${f.docs.length}`);
  f.revokeUrl.mockReset();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(URL, "createObjectURL").mockImplementation(f.createUrl);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(f.revokeUrl);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: f.writeText },
  });
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function render() {
  await act(async () => root.render(React.createElement(ProRataCalc)));
}
const buttons = () => Array.from(node.querySelectorAll("button"));
async function click(text: string) {
  const button = buttons().find(b => b.textContent?.trim() === text);
  expect(button, `Button ${text}`).toBeTruthy();
  await act(async () => button!.click());
}
async function input(id: string, value: string) {
  await act(async () => {
    const el = document.getElementById(id) as HTMLInputElement;
    expect(el).toBeTruthy();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function select(id: string, value: string) {
  await act(async () => {
    const el = document.getElementById(id) as HTMLSelectElement;
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const rowId = (idx = 0) =>
  node
    .querySelectorAll("fieldset")
    [idx].querySelector("input")!
    .id.replace(/-name$/, "");
async function validCalculation() {
  await render();
  await input(`${rowId()}-name`, "Synthetic Alpha");
  await input(`${rowId()}-carrier`, "Synthetic Carrier");
  await input(`${rowId()}-pd`, "20000");
  await click("Calculate Pro Rata Payments");
}

describe("Pro Rata bounded component workflows", () => {
  it("keeps one layout, labels inputs, exposes initial reset and announces the real empty state", async () => {
    await render();
    expect(node.querySelectorAll('[data-layout="whip"]')).toHaveLength(1);
    expect(node.querySelector('a[href="/reference-hub"]')).toBeTruthy();
    expect(node.textContent).toContain("No current allocation");
    expect(buttons().some(b => b.textContent === "Reset Calculator")).toBe(
      true
    );
    for (const el of node.querySelectorAll("input, select"))
      expect(node.querySelector(`label[for="${el.id}"]`)).toBeTruthy();
    expect(
      node
        .querySelector('button[aria-label="Remove claimant 1"]')
        ?.hasAttribute("disabled")
    ).toBe(true);
  });
  it("rejects missing, malformed and negative amounts with visible guidance and focused errors", async () => {
    await render();
    await input("memberFault", "");
    await input("pdLimit", "-20");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(
      "Review 3 input issues"
    );
    expect(document.activeElement?.id).toBe("memberFault");
    expect(node.querySelectorAll('[aria-invalid="true"]')).toHaveLength(3);
    await input("memberFault", "100");
    await input("pdLimit", "$15,000.00");
    await input(`${rowId()}-pd`, "12oops");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(
      "repair damages"
    );
    expect(node.querySelector("#results-title")).toBeNull();
    await input(`${rowId()}-pd`, "20,000.00");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector("#results-title")).toBeTruthy();
    expect(document.activeElement?.id).toBe("results-title");
  });
  it("focuses the safe reset choice, supports Escape, and preserves work until confirmation", async () => {
    await validCalculation();
    await click("Reset Calculator");
    expect(document.activeElement?.id).toBe("keep-working");
    await act(async () =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      )
    );
    expect(node.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.activeElement?.id).toBe("reset-calculator");
    expect(node.querySelector("#results-title")).toBeTruthy();
    expect(
      (node.querySelector('input[id$="-pd"]') as HTMLInputElement).value
    ).toBe("20000");
  });
  it("calculates explicit zero amounts without NaN, fabricated payments or negative totals", async () => {
    await render();
    await input("memberFault", "0");
    await input("pdLimit", "0");
    await input("biLimitPP", "0");
    await input("biLimitOcc", "0");
    await input(`${rowId()}-pd`, "0");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector("#results-title")).toBeTruthy();
    expect(node.textContent).toContain("Member has 0% fault");
    expect(node.querySelector("#snapsheet-note")?.textContent).toContain(
      "Total PD Issued: $0.00"
    );
    expect(node.querySelector("#snapsheet-note")?.textContent).toContain(
      "Total BI Issued: $0.00"
    );
    expect(node.textContent).not.toMatch(/NaN|Infinity|\$-/);
  });
  it("adds and removes rows, retains remaining facts and resets every input/result/preview", async () => {
    await validCalculation();
    await click("Preview PDF");
    const oldUrl = node.querySelector("iframe")!.getAttribute("src");
    await click("Add Claimant");
    expect(node.querySelectorAll("fieldset")).toHaveLength(2);
    expect(node.querySelector("#results-title")).toBeNull();
    expect(f.revokeUrl).toHaveBeenCalledWith(oldUrl);
    await input(`${rowId(1)}-name`, "Synthetic Beta");
    await act(async () =>
      node
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Remove claimant 1"]'
        )!
        .click()
    );
    expect(node.querySelectorAll("fieldset")).toHaveLength(1);
    expect(
      (node.querySelector('input[id$="-name"]') as HTMLInputElement).value
    ).toBe("Synthetic Beta");
    await click("Reset Calculator");
    await click("Keep working");
    expect(
      (node.querySelector('input[id$="-name"]') as HTMLInputElement).value
    ).toBe("Synthetic Beta");
    await click("Reset Calculator");
    await click("Reset all inputs");
    expect(node.querySelectorAll("fieldset")).toHaveLength(1);
    expect(
      (node.querySelector('input[id$="-name"]') as HTMLInputElement).value
    ).toBe("");
    for (const [id, expected] of [
      ["stateCode", "MD"],
      ["calcType", "both"],
      ["memberFault", "100"],
      ["pdLimit", "15000"],
      ["biLimitPP", "30000"],
      ["biLimitOcc", "60000"],
      ["claimNum", ""],
    ])
      expect((document.getElementById(id) as HTMLInputElement).value).toBe(
        expected
      );
    expect(node.querySelector("iframe")).toBeNull();
    expect(node.querySelector("#results-title")).toBeNull();
    expect(node.querySelector('[role="alert"]')).toBeNull();
    expect(node.textContent).not.toContain("copied");
  });
  it("keeps allocations editable, invalidates stale results on claim identity changes, and switches relevant fields", async () => {
    await validCalculation();
    expect(node.querySelector("form")).toBeTruthy();
    await click("Preview PDF");
    await input("claimNum", "SYNTHETIC-EDIT");
    expect(node.querySelector("iframe")).toBeNull();
    expect(node.querySelector("#results-title")).toBeNull();
    await select("calcType", "pd");
    expect(document.getElementById("biLimitPP")).toBeNull();
    expect(document.getElementById(`${rowId()}-bi`)).toBeNull();
    await select("stateCode", "TX");
    expect((document.getElementById("pdLimit") as HTMLInputElement).value).toBe(
      "25000"
    );
    await click("Calculate Pro Rata Payments");
    expect(node.textContent).toContain("SYNTHETIC-EDIT");
    expect(node.textContent).not.toContain("Bodily Injury Results");
  });
  it("handles Georgia demand-date validation and pairs each letter with the correct claimant", async () => {
    await render();
    await select("stateCode", "GA");
    await input(`${rowId()}-name`, "Synthetic Late");
    await input(`${rowId()}-pd`, "100");
    await input(`${rowId()}-bi`, "777");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(
      "actual BI demand date"
    );
    await input(`${rowId()}-demandDate`, "2026-11-03");
    await click("Add Claimant");
    await input(`${rowId(1)}-name`, "Synthetic Early");
    await input(`${rowId(1)}-pd`, "200");
    await input(`${rowId(1)}-bi`, "2222");
    await input(`${rowId(1)}-demandDate`, "2026-11-01");
    await click("Calculate Pro Rata Payments");
    expect(node.querySelector("#explanation-letter")?.textContent).toContain(
      "$777.00"
    );
    await click("Preview PDF");
    await click("Synthetic Early");
    expect(node.querySelector("iframe")).toBeNull();
    expect(f.revokeUrl).toHaveBeenCalledWith("blob:synthetic-1");
    expect(node.querySelector("#explanation-letter")?.textContent).toContain(
      "$2,222.00"
    );
    expect(
      node.querySelector("#explanation-letter")?.textContent
    ).not.toContain("$777.00");
  });
  it("announces independent rounding differences without changing allocations", async () => {
    await render();
    await select("calcType", "pd");
    await select("stateCode", "TX");
    await input("pdLimit", "1");
    await input(`${rowId()}-pd`, "1");
    for (let idx = 1; idx < 3; idx++) {
      await click("Add Claimant");
      await input(`${rowId(idx)}-pd`, "1");
    }
    await click("Calculate Pro Rata Payments");
    expect(node.textContent).toContain(
      "No rounding adjustment has been applied"
    );
    expect(
      node.querySelectorAll('article[aria-label^="Property damage"]')
    ).toHaveLength(3);
    expect(node.querySelector("#snapsheet-note")?.textContent).toContain(
      "Total PD Issued: $1.00"
    );
  });
  it("reports clipboard failure honestly, offers retry and never claims success before completion", async () => {
    await validCalculation();
    f.writeText.mockRejectedValueOnce(new Error("Synthetic denied clipboard"));
    await click("Copy to Clipboard");
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(
      "Clipboard copy failed"
    );
    expect(node.textContent).not.toContain("Notes copied");
    await click("Retry output action");
    expect(node.textContent).toContain("Notes copied to clipboard.");
    expect(f.writeText.mock.calls[0][0]).toBe(
      node.querySelector("#snapsheet-note")?.textContent
    );
    let resolve!: () => void;
    f.writeText.mockImplementationOnce(
      () =>
        new Promise<void>(r => {
          resolve = r;
        })
    );
    await click("Copy Letter");
    expect(node.textContent).toContain("Copying letter…");
    expect(node.textContent).not.toContain("Letter copied to clipboard.");
    await input("claimNum", "SYNTHETIC-CHANGED");
    await act(async () => resolve());
    expect(node.textContent).not.toContain("Letter copied");
  });
  it("supports clipboard unavailable and PDF failure/retry without discarding calculated results", async () => {
    await validCalculation();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    await click("Copy Letter");
    expect(node.textContent).toContain(
      "select and copy the displayed text manually"
    );
    f.pdfFail = true;
    await click("Preview PDF");
    expect(node.querySelector('[role="alert"]')?.textContent).toContain(
      "PDF creation failed"
    );
    expect(node.querySelector("#results-title")).toBeTruthy();
    expect(node.querySelector("iframe")).toBeNull();
    f.pdfFail = false;
    await click("Retry output action");
    expect(node.querySelector("iframe")?.title).toBe(
      "Current claimant explanation PDF preview"
    );
    expect(node.querySelector('[role="alert"]')).toBeNull();
  });
  it("revokes replaced PDF URLs, uses local preview without popup reliance, and cleans up on unmount", async () => {
    await validCalculation();
    await click("Preview PDF");
    expect(node.querySelector("iframe")?.getAttribute("src")).toBe(
      "blob:synthetic-1"
    );
    await click("Download PDF");
    expect(f.revokeUrl).toHaveBeenCalledWith("blob:synthetic-1");
    expect(f.docs[1].calls).toContainEqual(["save", "Whip_ProRata_Draft.pdf"]);
    await act(async () => root.unmount());
    expect(f.revokeUrl).toHaveBeenCalledWith("blob:synthetic-2");
    root = createRoot(node);
  });
});

// Compare every approved PDF rendering command, not merely button text.
const original = execFileSync(
  "git",
  [
    "show",
    "25e8f5ddd74ff07d630a77e40275a2f47c77c111:client/src/pages/ProRataCalc.tsx",
  ],
  { encoding: "utf8" }
);
const start = original.indexOf("const doc = new jsPDF();");
const renderer = original.slice(
  start,
  original.indexOf("return url;", start) + "return url;".length
);
const expectedRenderer = new Function(
  "jsPDF",
  "result",
  "activeLetterIdx",
  "genLetter",
  "URL",
  "setLetterPdfUrl",
  "shouldDownload",
  transformSync(renderer, { loader: "ts", target: "es2022" }).code
);
describe("Pro Rata approved PDF renderer", () => {
  it.each([
    "payment",
    "first-dollar",
    "contributory",
    "comparative",
    "zero",
    "bi",
  ])(
    "keeps identical page, text, branding, font, color and output calls for %s",
    async branch => {
      await render();
      await input("claimNum", "SYNTHETIC-PDF");
      await input(`${rowId()}-name`, "Synthetic PDF");
      await input(`${rowId()}-carrier`, "Synthetic Carrier");
      const state =
        branch === "comparative"
          ? "GA"
          : branch === "contributory"
            ? "MD"
            : "TX";
      const type = branch === "bi" ? "bi" : "both";
      const memberFault = branch === "zero" ? 0 : 100;
      const fault =
        branch === "contributory" ? 1 : branch === "comparative" ? 50 : 0;
      const pdDed = branch === "first-dollar" ? 2000 : 50;
      await select("stateCode", state);
      await select("calcType", type);
      await input("memberFault", String(memberFault));
      if (type !== "bi") await input("pdLimit", "1000");
      await input("biLimitPP", "1000");
      await input("biLimitOcc", "2000");
      await input(`${rowId()}-fault`, String(fault));
      if (type !== "bi") {
        await input(`${rowId()}-pd`, "2000");
        await input(`${rowId()}-pdDed`, String(pdDed));
      }
      await input(`${rowId()}-bi`, "3000");
      if (state === "GA") await input(`${rowId()}-demandDate`, "2026-11-01");
      await click("Calculate Pro Rata Payments");
      await click("Download PDF");
      const actual = f.docs[0].calls;
      const expected = runCalc(
        state,
        memberFault,
        type === "bi" ? 0 : 1000,
        1000,
        2000,
        type,
        "SYNTHETIC-PDF",
        [
          {
            id: "synthetic",
            name: "Synthetic PDF",
            carrier: "Synthetic Carrier",
            fault,
            pd: type === "bi" ? 0 : 2000,
            pdDed: type === "bi" ? 0 : pdDed,
            pdOop: 0,
            bi: 3000,
            biOop: 0,
            demandDate: state === "GA" ? "2026-11-01" : "",
          },
        ]
      );
      expectedRenderer(
        MockPDF,
        expected,
        0,
        genLetter,
        { createObjectURL: () => "blob:synthetic-expected" },
        () => {},
        true
      );
      expect(actual).toEqual(f.docs[1].calls);
      expect(actual).toContainEqual(["text", "whip", 14, 18]);
      expect(actual).toContainEqual(["setTextColor", 255, 98, 33]);
      expect(actual).toContainEqual(["save", "Whip_ProRata_SYNTHETIC-PDF.pdf"]);
    }
  );
});
