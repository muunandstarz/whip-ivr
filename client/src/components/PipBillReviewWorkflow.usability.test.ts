// @vitest-environment happy-dom
import React, { act } from "react";
import JSZip from "jszip";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pdfText: [] as string[],
  saves: [] as string[],
  failEor: false,
  impersonating: null as null | { id: number; name: string; email: string },
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Synthetic Handler", email: "handler@example.invalid" },
  }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ impersonating: mocks.impersonating }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: { handlers: { list: { useQuery: () => ({ data: [] }) } } },
}));
vi.mock("./PipMedicalAdvicePanel", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal: any;
    constructor(options: any = {}) { const landscape = options.orientation === "landscape"; this.internal = { pageSize: { getWidth: () => landscape ? 792 : 612, getHeight: () => landscape ? 612 : 792 } }; }
    setProperties() {}
    getTextWidth(text: string) { return text.length * 4; }
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    setFillColor() {}
    setDrawColor() {}
    setLineWidth() {}
    rect() {}
    line() {}
    setPage() {}
    addPage() {}
    getNumberOfPages() {
      return 1;
    }
    text(text: string | string[]) {
      const value = Array.isArray(text) ? text.join("\n") : text;
      if (mocks.failEor && /^explanation of review - pip/i.test(value)) throw new Error("Synthetic EOR render failure");
      mocks.pdfText.push(value);
    }
    splitTextToSize(text: string) {
      return [text];
    }
    output(type: string) {
      if (type === "arraybuffer") return new TextEncoder().encode("synthetic PDF").buffer;
      return new Blob(["synthetic PDF"]);
    }
    save(filename: string) {
      mocks.saves.push(filename);
    }
  },
}));
import PipBillReviewWorkflow from "./PipBillReviewWorkflow";

let root: Root;
let container: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
};
const payload = (lines: unknown[], warning = "") => ({
  ok: true,
  json: async () => ({ lines, warning }),
});
const syntheticLines = [
  {
    provider: "Synthetic Care A",
    dos: "2026-11-01",
    pos: "11",
    cpt: "99213",
    units: 1,
    billed: 200,
  },
  {
    provider: "Synthetic Care B",
    dos: "2026-11-01",
    pos: "11",
    cpt: "99213",
    units: 1,
    billed: 200,
  },
];
const button = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
    node => node.textContent?.trim() === text
  )!;
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function input(id: string, value: string) {
  const node = container.querySelector<HTMLInputElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function addSource(name = "synthetic-bill.pdf") {
  const node = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(node, "files", {
    configurable: true,
    value: [
      new File(["synthetic only"], name, {
        type: "application/pdf",
        lastModified: 1,
      }),
    ],
  });
  await act(async () =>
    node.dispatchEvent(new Event("change", { bubbles: true }))
  );
}
beforeEach(async () => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(URL, "createObjectURL").mockImplementation(
    () => `blob:synthetic-${Math.random()}`
  );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  mocks.pdfText.length = 0;
  mocks.saves.length = 0;
  mocks.failEor = false;
  mocks.impersonating = null;
  await act(async () =>
    root.render(
      React.createElement(PipBillReviewWorkflow, {
        addLetterhead: () => 80,
        addFooter: () => {},
      })
    )
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PIP actual workflow with synthetic source responses", () => {
  it("blocks duplicate extraction and Clear prevents a late response restoring lines/results", async () => {
    await addSource();
    const pending = deferred<any>();
    fetchMock.mockReturnValueOnce(pending.promise);
    await click(button("Extract uploaded bills"));
    expect(button("Extracting bills…").disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/pip-bill-review/extract");
    expect(options.body.get("state")).toBe("PA");
    expect(options.body.getAll("files")).toHaveLength(1);
    await click(button("Clear packet and results"));
    await act(async () => pending.resolve(payload(syntheticLines)));
    expect(container.textContent).not.toContain("Bill review results");
    expect(container.querySelectorAll("fieldset legend")).toHaveLength(1);
    expect(container.textContent).not.toContain("Synthetic Care A");
  });
  it("shows empty and error responses honestly, retries the retained packet, and preserves source warnings", async () => {
    await addSource();
    fetchMock.mockResolvedValueOnce(
      payload([], "Synthetic source has no bill lines.")
    );
    await click(button("Extract uploaded bills"));
    expect(container.textContent).toContain(
      "Synthetic source has no bill lines."
    );
    expect(container.textContent).not.toContain("Standardized PIP outputs");
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Synthetic extraction failure" }),
    });
    await click(button("Extract uploaded bills"));
    expect(container.textContent).toContain("Synthetic extraction failure");
    expect(button("Retry extraction").disabled).toBe(false);
    fetchMock.mockResolvedValueOnce(
      payload(syntheticLines, "Verify synthetic page 2.")
    );
    await click(button("Retry extraction"));
    expect(container.textContent).toContain(
      "Source warning: Verify synthetic page 2."
    );
    expect(container.textContent).toContain("Bill review results");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("automatically creates all three claim-wide drafts and preserves correct exhaustion wording without claiming issuance", async () => {
    await input("pip-claim", "SYNTHETIC-PIP-001");
    await input("pip-member", "Synthetic Member");
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines));
    await click(button("Extract uploaded bills"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
    expect(Array.from(container.querySelectorAll("iframe")).map(node => node.title)).toEqual(["PIP Payment Letter", "PIP Payment Log", "Explanation of Review (EOR)"]);
    expect(mocks.pdfText.join(" ")).toContain("Synthetic Care A");
    expect(mocks.pdfText.join(" ")).toContain("Synthetic Care B");
    expect(mocks.pdfText.join(" ")).toContain("Enclosures: Explanation of Review (EOR); PIP Payment Log.");
    expect(mocks.pdfText.join(" ")).toContain("Proposed payment allocation only");
    const card = Array.from(container.querySelectorAll("h4")).find(node => node.textContent === "PIP Payment Letter")!.parentElement!.parentElement!;
    await click(Array.from(card.querySelectorAll("button")).find(node => node.textContent?.trim() === "Download PDF")!);
    expect(mocks.saves).toEqual(["PIP_Payment_Letter_SYNTHETIC_PIP_001.pdf"]);
    await input("pip-used", "5000");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.textContent).not.toContain("Bill review results");
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    await click(button("Run PIP bill review"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
    expect(mocks.pdfText.join(" ")).toContain("would exhaust the remaining PIP benefit");
    const exhaustion = Array.from(container.querySelectorAll("h4")).find(node => node.textContent === "PIP exhaustion letter")!.parentElement!;
    const preview = Array.from(exhaustion.querySelectorAll("button")).find(node => node.textContent?.trim() === "Preview")!;
    expect(preview.disabled).toBe(false); await click(preview);
    expect(container.querySelectorAll("iframe")).toHaveLength(4);
    expect(mocks.pdfText.join(" ")).toContain("Re: PIP benefits exhaustion");
    expect(mocks.pdfText.join(" ")).toContain("Remaining after this review: $0.00");
  });
  it("invalidates all previews on letter edits while retaining reviewed amounts and refreshes all three together", async () => {
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines)); await click(button("Extract uploaded bills"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
    await input("pip-letter-recipient", "Synthetic Legal Group");
    expect(container.querySelectorAll("iframe")).toHaveLength(0);
    expect(container.textContent).toContain("Bill review results");
    await click(button("Preview all 3"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
    expect(mocks.pdfText.join(" ")).toContain("Synthetic Legal Group");
  });
  it("does not expose an incomplete package when one required renderer fails, and supports retry", async () => {
    mocks.failEor = true;
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines)); await click(button("Extract uploaded bills"));
    expect(container.querySelectorAll("iframe")).toHaveLength(0);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Synthetic EOR render failure");
    mocks.failEor = false; await click(button("Preview all 3"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
  });
  it.each(["clear", "unmount"])("discards a pending ZIP after %s without downloading stale documents", async action => {
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines)); await click(button("Extract uploaded bills"));
    const pending = deferred<Blob>();
    vi.spyOn(JSZip.prototype, "generateAsync").mockReturnValueOnce(pending.promise);
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await click(button("Download all 3 (ZIP)"));
    if (action === "clear") await click(button("Clear packet and results"));
    else await act(async () => root.unmount());
    await act(async () => pending.resolve(new Blob(["Synthetic ZIP"])));
    expect(anchorClick).not.toHaveBeenCalled(); expect(container.querySelectorAll("iframe")).toHaveLength(0);
  });
  it("clears old outputs and payment confirmation and resets sign-off to the effective preview handler with their canonical extension", async () => {
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines)); await click(button("Extract uploaded bills"));
    await input("pip-letter-handlerName", "Manual previous signer");
    await click(container.querySelector('#pip-letter-issued')!);
    mocks.impersonating = { id: 3, name: "Mary Joy Badua", email: "synthetic-mj@example.invalid" };
    await act(async () => root.render(React.createElement(PipBillReviewWorkflow, { addLetterhead: () => 80, addFooter: () => {} })));
    expect(container.querySelectorAll("iframe")).toHaveLength(0);
    expect(container.querySelector<HTMLInputElement>('#pip-letter-handlerName')?.value).toBe("Mary Joy Badua");
    expect(container.querySelector<HTMLInputElement>('#pip-letter-handlerPhone')?.value).toContain("ext. 041");
    expect(container.querySelector<HTMLInputElement>('#pip-letter-issued')?.checked).toBe(false);
    expect(container.textContent).not.toContain("Bill review results");
  });
  it("requires fresh issued-payment confirmation after any bill edit or recalculation", async () => {
    await addSource(); fetchMock.mockResolvedValueOnce(payload(syntheticLines)); await click(button("Extract uploaded bills"));
    await click(container.querySelector('#pip-letter-issued')!);
    expect(container.querySelector<HTMLInputElement>('#pip-letter-issued')?.checked).toBe(true);
    const source = container.querySelector<HTMLInputElement>('input[id^="pip-billed-"]')!;
    await input(source.id, "300");
    expect(container.querySelector<HTMLInputElement>('#pip-letter-issued')?.checked).toBe(false);
    await click(button("Run PIP bill review"));
    expect(container.querySelectorAll("iframe")).toHaveLength(3);
    expect(container.querySelector<HTMLInputElement>('#pip-letter-issued')?.checked).toBe(false);
  });
  it("carries provider context into a new blank charge and every editable control has a label", async () => {
    await addSource();
    fetchMock.mockResolvedValueOnce(payload([syntheticLines[0]]));
    await click(button("Extract uploaded bills"));
    await click(button("Add line"));
    const fieldsets =
      container.querySelectorAll<HTMLFieldSetElement>("fieldset");
    const newLine = fieldsets[fieldsets.length - 1];
    expect(
      newLine.querySelector<HTMLInputElement>('input[id^="pip-provider"]')
        ?.value
    ).toBe("Synthetic Care A");
    expect(
      newLine.querySelector<HTMLInputElement>('input[id^="pip-billed"]')?.value
    ).toBe("");
    expect(container.textContent).not.toContain("Bill review results");
    for (const control of Array.from(
      container.querySelectorAll<HTMLInputElement>(
        "fieldset input, fieldset select"
      )
    )) {
      expect(control.id).not.toBe("");
      expect(
        container.querySelector(`label[for="${control.id}"]`)
      ).not.toBeNull();
    }
  });
});
