// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pdfText: [] as string[],
  saves: [] as string[],
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { name: "Synthetic Handler", email: "handler@example.invalid" },
  }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ impersonating: null }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: { handlers: { list: { useQuery: () => ({ data: [] }) } } },
}));
vi.mock("./PipMedicalAdvicePanel", () => ({ default: () => null }));
vi.mock("sonner", () => ({ toast: mocks.toast }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 612, getHeight: () => 792 } };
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
      mocks.pdfText.push(Array.isArray(text) ? text.join("\n") : text);
    }
    splitTextToSize(text: string) {
      return [text];
    }
    output() {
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
  it("uses the unchanged letter renderer for provider previews, all payment downloads and exhaustion after real input review", async () => {
    await input("pip-claim", "SYNTHETIC-PIP-001");
    await input("pip-member", "Synthetic Member");
    await addSource();
    fetchMock.mockResolvedValueOnce(payload(syntheticLines));
    await click(button("Extract uploaded bills"));
    const paymentCard = Array.from(container.querySelectorAll("h4")).find(
      node => node.textContent?.startsWith("Payment letter")
    )!.parentElement!.parentElement!;
    const select = paymentCard.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      select.value = "Synthetic Care B";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(
      Array.from(paymentCard.querySelectorAll("button")).find(
        node => node.textContent?.trim() === "Preview"
      )!
    );
    expect(mocks.pdfText).toContain("PIP PAYMENT DETERMINATION");
    expect(mocks.pdfText).toContain("Synthetic Care B");
    expect(mocks.pdfText.join(" ")).toContain("75 Pa.C.S. § 1797");
    expect(paymentCard.querySelector("iframe")?.title).toContain(
      "Synthetic Care B"
    );
    await click(
      Array.from(paymentCard.querySelectorAll("button")).find(
        node => node.textContent?.trim() === "Download"
      )!
    );
    expect(mocks.saves).toEqual([
      "PIP_Payment_Letter_SYNTHETIC_PIP_001_Synthetic_Care_A.pdf",
      "PIP_Payment_Letter_SYNTHETIC_PIP_001_Synthetic_Care_B.pdf",
    ]);
    await input("pip-used", "5000");
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.textContent).not.toContain("Bill review results");
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    await click(button("Run PIP bill review"));
    const exhaustionCard = Array.from(container.querySelectorAll("h4")).find(
      node => node.textContent === "PIP exhaustion letter"
    )!.parentElement!.parentElement!;
    const preview = Array.from(exhaustionCard.querySelectorAll("button")).find(
      node => node.textContent?.trim() === "Preview"
    )!;
    expect(preview.disabled).toBe(false);
    await click(preview);
    expect(mocks.pdfText).toContain("PIP BENEFITS EXHAUSTION NOTICE");
    expect(mocks.pdfText.join(" ")).toContain("Remaining available PIP: $0.00");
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
