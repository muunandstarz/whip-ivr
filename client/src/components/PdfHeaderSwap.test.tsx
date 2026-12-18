// @vitest-environment happy-dom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultEstimateHeaderSettings } from "@shared/estimateHeaderSwap";
import type {
  PdfHeaderAnalysis,
  PdfHeaderSwapInput,
  PdfHeaderSwapOutput,
} from "@shared/pdfHeaderSwap";
import { pdfCustomerFilename } from "@shared/pdfCustomerDetails";
import type { DocgenPdfPreviewProps } from "./DocgenPdfPreview";
const mocks = vi.hoisted(() => ({
  inspect: vi.fn(),
  transform: vi.fn(),
  save: vi.fn(),
  open: vi.fn(),
  settingsSave: vi.fn(),
  refresh: vi.fn(),
  settingsRefresh: vi.fn(),
  download: vi.fn(),
  combine: vi.fn(),
  downloadBytes: vi.fn(),
  fetch: vi.fn(),
  settings: {} as {
    data?: { settings: typeof defaultEstimateHeaderSettings; canEdit: boolean };
    error?: Error;
    isLoading?: boolean;
  },
  saved: {} as { data?: unknown[]; error?: Error; isFetching?: boolean },
  viewers: new Map<string, DocgenPdfPreviewProps>(),
  options: [] as Record<string, unknown>[],
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    docgen: {
      estimateHeaderSettings: {
        useQuery: () => ({ ...mocks.settings, refetch: mocks.settingsRefresh }),
      },
      saveEstimateHeaderSettings: {
        useMutation: () => ({ mutateAsync: mocks.settingsSave }),
      },
      inspectPdfHeaders: {
        useMutation: () => ({ mutateAsync: mocks.inspect }),
      },
      swapPdfHeaders: { useMutation: () => ({ mutateAsync: mocks.transform }) },
      savePdfHeaderSwap: {
        useMutation: (options: unknown) => {
          mocks.options.push(options as Record<string, unknown>);
          return { mutateAsync: mocks.save };
        },
      },
      openPdfHeaderSwap: { useMutation: () => ({ mutateAsync: mocks.open }) },
      savedPdfHeaderSwaps: {
        useQuery: (_: unknown, options: Record<string, unknown>) => {
          mocks.options.push(options);
          return { ...mocks.saved, refetch: mocks.refresh };
        },
      },
    },
  },
}));
vi.mock("./EstimateHeaderSwap", () => ({
  default: (props: {
    onDraftChange?: (draft: Record<string, string>) => void;
  }) => {
    React.useEffect(
      () => props.onDraftChange?.({ savedHeaderSwapId: "7" }),
      []
    );
    return <div data-classic>Classic historical workflow</div>;
  },
}));
vi.mock("./DocgenPdfPreview", () => ({
  default: (props: DocgenPdfPreviewProps) => {
    mocks.viewers.set(props.title, props);
    const [pages, setPages] = useState<number[]>([]);
    return (
      <div
        data-preview={props.title}
        data-url={props.src}
        data-download={String(props.allowDownload)}
      >
        {props.renderPageOverlay && (
          <>
            {[1, 2].map(page => (
              <button
                key={page}
                onClick={() =>
                  setPages(previous => [
                    ...previous.filter(value => value !== page),
                    page,
                  ])
                }
              >
                {props.title} render page {page}
              </button>
            ))}
            <button
              onClick={() => {
                setPages([]);
                props.onPreviewError?.();
              }}
            >
              {props.title} fail preview
            </button>
            {pages.map(page => (
              <div key={page}>
                {props.renderPageOverlay?.({
                  pageNumber: page,
                  pageCount: 2,
                  width: 400,
                  height: 800,
                })}
              </div>
            ))}
          </>
        )}
      </div>
    );
  },
}));
vi.mock("@/lib/receiptBrowser", () => ({
  downloadReceipt: (...args: unknown[]) => mocks.download(...args),
}));
vi.mock("@/lib/pdfHeaderSwapCombined", () => ({
  combinePdfHeaderSwapPdfs: (...args: unknown[]) => mocks.combine(...args),
}));
vi.mock("@/lib/subroDownload", () => ({
  downloadSubroBytes: (...args: unknown[]) => mocks.downloadBytes(...args),
}));
import PdfHeaderSwap, { type PdfHeaderSwapProps } from "./PdfHeaderSwap";
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement,
  root: Root,
  draft: ReturnType<typeof vi.fn>,
  sequence = 0;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const text = (name: string) => `%PDF-1.7\nsynthetic original ${name}`;
const file = (name = "Final Bill.pdf") =>
  new File([text(name)], name, { type: "application/pdf" });
function inspection(input: PdfHeaderSwapInput): PdfHeaderAnalysis {
  return {
    documents: input.documents.map(document => ({
      id: document.id,
      filename: document.filename,
      size: atob(document.base64).length,
      sha256: hash(atob(document.base64)),
      pages: 2,
      detectedTitle: "Native Final Bill",
      recognized: !document.filename.startsWith("Manual"),
      reason: "Synthetic native inspection",
      suggestions: [
        {
          page: 1,
          rect: document.filename.startsWith("Manual")
            ? null
            : { x: 0, y: 0, width: 1, height: 0.15 },
        },
        { page: 2, rect: null },
      ],
    })),
  };
}
function output(input: PdfHeaderSwapInput): PdfHeaderSwapOutput {
  return {
    files: input.documents.map(document => {
      const raw = `%PDF-1.7\nverified output ${document.id} ${document.title ?? "Native Final Bill"}`;
      return {
        id: document.id,
        filename: pdfCustomerFilename(document),
        base64: btoa(raw),
        size: raw.length,
        sha256: hash(raw),
        pages: 2 + (document.customerDetails ? 1 : 0),
      };
    }),
    report: {
      originals: inspection(input).documents.map(
        ({
          recognized: _,
          reason: __,
          detectedTitle: ___,
          suggestions: ____,
          customerFields: _____,
          ...original
        }) => original
      ),
      removed: ["Synthetic verified header only"],
      numericVerified: true,
      photosVerified: true,
      protectedVerified: true,
      ...(input.documents.some(
        document => document.customerDetails || document.naming
      )
        ? {
            customerDetails: input.documents.map(document => ({
              id: document.id,
              sourceSha256: hash(atob(document.base64)),
              addedPages: document.customerDetails
                ? (1 as const)
                : (0 as const),
              fields: Object.entries(
                document.customerDetails?.values ?? {}
              ).map(([name, value]) => ({
                name: name as "customerName",
                value: value!,
                placement: "details-page" as const,
                page: 3,
              })),
              ...(document.naming
                ? {
                    naming: {
                      lastName: document.naming.lastName,
                      vin8: document.naming.vin.slice(-8),
                    },
                  }
                : {}),
            })),
          }
        : {}),
    },
  };
}
function historical(id = 12) {
  const input: PdfHeaderSwapInput = {
    documents: [
      {
        id: "historical",
        filename: "Saved.pdf",
        base64: btoa(text("Saved.pdf")),
      },
    ],
    settings: defaultEstimateHeaderSettings,
  };
  const result = output(input);
  return {
    id,
    report: result.report,
    files: result.files.map(({ base64: _, ...entry }) => ({
      ...entry,
      url: "/private/output.pdf",
    })),
    originals: result.report.originals.map(entry => ({
      ...entry,
      url: "/private/original.pdf",
    })),
    bytes: {
      "/private/output.pdf": atob(result.files[0].base64),
      "/private/original.pdf": text("Saved.pdf"),
    },
  };
}
const query = <T extends HTMLElement = HTMLElement>(selector: string) =>
  container.querySelector<T>(selector)!;
const button = (label: string) =>
  Array.from(container.querySelectorAll("button")).find(
    node => node.textContent === label
  )!;
const disabled = (selector: string) =>
  query<HTMLButtonElement>(selector).disabled;
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 15));
  });
}
async function waitFor(check: () => boolean) {
  for (let attempt = 0; attempt < 80 && !check(); attempt++) await settle();
  expect(check()).toBe(true);
}
async function render(props: PdfHeaderSwapProps = {}) {
  await act(async () =>
    root.render(<PdfHeaderSwap onDraftChange={draft} {...props} />)
  );
}
async function edit(selector: string, value: string) {
  await act(async () => {
    const node = query<HTMLInputElement>(selector);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function upload(files = [file()], selector = "#pdf-header-upload") {
  Object.defineProperty(query(selector), "files", {
    configurable: true,
    value: files,
  });
  await act(async () =>
    query(selector).dispatchEvent(new Event("change", { bubbles: true }))
  );
  await settle();
}
async function analyze() {
  await click(query("#pdf-header-analyze"));
  await settle();
}
async function transform() {
  await click(query("#pdf-header-transform"));
  await settle();
}
async function prepared(files = [file()]) {
  await render();
  await upload(files);
  await waitFor(
    () =>
      container.querySelectorAll("[data-pdf-document]").length === files.length
  );
  await analyze();
  await transform();
}
async function preview(historical = false) {
  await act(async () => {
    for (const [title, viewer] of Array.from(mocks.viewers))
      if (
        title.startsWith(historical ? "Saved " : "Before ") ||
        (!historical && title.startsWith("After "))
      )
        viewer.onFirstPageRendered?.();
  });
}
async function review(historical = false) {
  await preview(historical);
  await click(
    query(historical ? "#pdf-header-saved-reviewed" : "#pdf-header-reviewed")
  );
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.viewers.clear();
  mocks.options = [];
  mocks.settings = {
    data: { settings: defaultEstimateHeaderSettings, canEdit: true },
  };
  mocks.saved = { data: [] };
  mocks.inspect.mockImplementation(async (input: PdfHeaderSwapInput) =>
    inspection(input)
  );
  mocks.transform.mockImplementation(async (input: PdfHeaderSwapInput) =>
    output(input)
  );
  mocks.save.mockResolvedValue({ id: 12, status: "saved_to_claims_desk" });
  mocks.settingsSave.mockResolvedValue(defaultEstimateHeaderSettings);
  mocks.refresh.mockResolvedValue({ data: [] });
  mocks.combine.mockResolvedValue(
    new TextEncoder().encode("%PDF-1.7\ncombined")
  );
  const saved = historical();
  const { bytes, ...metadata } = saved;
  mocks.open.mockResolvedValue(metadata);
  mocks.fetch.mockImplementation(async (url: string) => {
    const raw = bytes[new URL(url).pathname as keyof typeof bytes];
    return new Response(raw, {
      status: 200,
      headers: { "content-length": String(raw.length) },
    });
  });
  vi.stubGlobal("fetch", mocks.fetch);
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: webcrypto,
  });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => `blob:flexible-${++sequence}`),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  draft = vi.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PdfHeaderSwap flexible rendered workflow", () => {
  it("publishes scalar edits to a stateful parent without a draft feedback loop", async () => {
    const published = vi.fn();
    function ControlledParent() {
      const [current, setCurrent] = useState<Record<string, unknown>>({
        pdfHeaderTitle1: "Original title",
      });
      return (
        <PdfHeaderSwap
          initialDraft={current}
          onDraftChange={value => {
            published(value);
            if (published.mock.calls.length > 12)
              throw new Error("Draft feedback loop");
            setCurrent({ ...value });
          }}
        />
      );
    }
    await act(async () => root.render(<ControlledParent />));
    await settle();
    expect(published).toHaveBeenCalledOnce();
    await upload();
    await edit('[aria-label="Title for Final Bill.pdf"]', "Supplement 3");
    const count = published.mock.calls.length;
    await settle();
    await settle();
    expect(published.mock.calls.length).toBe(count);
    expect(count).toBeLessThanOrEqual(4);
    expect(published.mock.calls.at(-1)![0].pdfHeaderTitle1).toBe(
      "Supplement 3"
    );
    expect(container.querySelector("#pdf-header-upload")).not.toBeNull();
  });
  it("defaults flexible with protected settings, 44px controls and no source or restored review", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    await render({
      initialDraft: {
        documents: [{ base64: "DO_NOT_RESTORE" }],
        reviewed: true,
        selection: { pages: [] },
        pdfHeaderTitle1: "Final Bill",
      },
    });
    expect(disabled("#pdf-header-analyze")).toBe(true);
    expect(disabled("#pdf-header-transform")).toBe(true);
    expect(query<HTMLInputElement>("#pdf-header-companyName").value).toBe(
      "Whip Claims Management"
    );
    expect(query<HTMLDetailsElement>("details").open).toBe(false);
    expect(query("#pdf-header-upload").className).toContain("min-h-11");
    expect(container.querySelector("#pdf-header-reviewed")).toBeNull();
    expect(draft.mock.calls.at(-1)![0]).toEqual({
      pdfHeaderSwapMode: "flexible",
      pdfHeaderTitle1: "Final Bill",
    });
    expect(storage).not.toHaveBeenCalled();
    expect(mocks.options.every(option => option.retry === false)).toBe(true);
  });
  it.each([1, 2, 6])(
    "transforms exactly %i ordered PDFs with blank titles preserving native labels and scalar-only drafts",
    async count => {
      await prepared(
        Array.from({ length: count }, (_, index) =>
          file(`Document ${index + 1}.pdf`)
        )
      );
      const input = mocks.transform.mock.calls[0][0];
      expect(input.documents).toHaveLength(count);
      expect(
        input.documents.every(
          (document: Record<string, unknown>) =>
            !Object.hasOwn(document, "title")
        )
      ).toBe(true);
      expect(input.settings).toEqual(defaultEstimateHeaderSettings);
      expect(
        container.querySelectorAll('[data-header-proof="current"]')
      ).toHaveLength(1);
      expect(
        container.querySelectorAll('[data-preview^="Before "]')
      ).toHaveLength(count);
      expect(JSON.stringify(draft.mock.calls)).not.toMatch(
        /base64|sha256|blob:|reviewed|selection|filename/
      );
      expect(query<HTMLInputElement>("#pdf-header-reviewed").disabled).toBe(
        true
      );
      expect(mocks.transform).toHaveBeenCalledOnce();
    }
  );
  it("uses a native bounded filename for a 180-character upload", async () => {
    const name = `${"A".repeat(176)}.pdf`;
    await prepared([file(name)]);
    expect(container.textContent).toContain(`${"A".repeat(169)} - Whip.pdf`);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  it.each(["seven", "oversize", "combined", "renamed", "path", "empty"])(
    "rejects %s uploads atomically while retaining current originals",
    async kind => {
      await render();
      await upload();
      let files: File[];
      if (kind === "seven")
        files = Array.from({ length: 6 }, (_, index) =>
          file(`Extra${index}.pdf`)
        );
      else if (kind === "combined") {
        files = [file("Large1.pdf"), file("Large2.pdf")];
        files.forEach(entry =>
          Object.defineProperty(entry, "size", { value: 16 * 1024 * 1024 })
        );
      } else if (kind === "oversize") {
        files = [file("Large.pdf")];
        Object.defineProperty(files[0], "size", {
          value: 20 * 1024 * 1024 + 1,
        });
      } else
        files = [
          new File(
            [kind === "empty" ? "" : "not PDF"],
            kind === "path" ? "../Bad.pdf" : "Renamed.pdf",
            { type: "application/pdf" }
          ),
        ];
      await upload(files);
      expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(1);
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      await click(button("Download original Final Bill.pdf"));
      expect(mocks.download).toHaveBeenCalledOnce();
      expect(mocks.inspect).not.toHaveBeenCalled();
    }
  );
  it("reorders and removes documents, retires output and requires new source-order analysis", async () => {
    await prepared([file("A.pdf"), file("B.pdf")]);
    await review();
    const previous = mocks.viewers.get("After pdf-1")!;
    await click(query('[aria-label="Move B.pdf up"]'));
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(previous.src);
    expect(disabled("#pdf-header-transform")).toBe(true);
    await analyze();
    await transform();
    expect(
      mocks.transform.mock.calls
        .at(-1)![0]
        .documents.map((entry: { filename: string }) => entry.filename)
    ).toEqual(["B.pdf", "A.pdf"]);
    await click(button("Remove A.pdf"));
    expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(1);
    expect(disabled("#pdf-header-transform")).toBe(true);
  });
  it("changes a trimmed per-document title without touching shared settings or reanalyzing unchanged bytes", async () => {
    mocks.settings.data!.canEdit = false;
    await prepared();
    await review();
    const old = mocks.viewers.get("After pdf-1")!;
    await edit(
      '[aria-label="Title for Final Bill.pdf"]',
      "  Supplement 2 / FINAL  "
    );
    expect(disabled("#pdf-header-transform")).toBe(false);
    expect(container.querySelector("#pdf-header-reviewed")).toBeNull();
    await transform();
    expect(mocks.inspect).toHaveBeenCalledOnce();
    expect(mocks.transform.mock.calls.at(-1)![0].documents[0].title).toBe(
      "Supplement 2 / FINAL"
    );
    expect(mocks.settingsSave).not.toHaveBeenCalled();
    expect(draft.mock.calls.at(-1)![0].pdfHeaderTitle1).toBe(
      "  Supplement 2 / FINAL  "
    );
    await act(async () => {
      old.onFirstPageRendered?.();
      old.onPreviewError?.();
    });
    expect(query<HTMLInputElement>("#pdf-header-reviewed").disabled).toBe(true);
    await edit('[aria-label="Title for Final Bill.pdf"]', "   ");
    await transform();
    expect(
      mocks.transform.mock.calls.at(-1)![0].documents[0]
    ).not.toHaveProperty("title");
  });
  it("settings edits retire all proof and apply only explicitly saved current settings", async () => {
    await prepared();
    await review();
    await edit("#pdf-header-companyName", "New Company");
    expect(disabled("#pdf-header-transform")).toBe(true);
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    await click(button("Save header settings"));
    expect(mocks.settingsSave.mock.calls[0][0].companyName).toBe("New Company");
    await analyze();
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0].settings.companyName).toBe(
      "New Company"
    );
  });
  it("requires every current before-and-after first-page proof before review/download/save", async () => {
    await prepared([file("A.pdf"), file("B.pdf")]);
    await act(async () =>
      mocks.viewers.get("After pdf-1")!.onFirstPageRendered?.()
    );
    expect(query<HTMLInputElement>("#pdf-header-reviewed").disabled).toBe(true);
    expect(mocks.viewers.get("After pdf-1")!.allowDownload).toBe(false);
    await preview();
    expect(query<HTMLInputElement>("#pdf-header-reviewed").disabled).toBe(
      false
    );
    expect(disabled("#pdf-header-save")).toBe(true);
    await click(query("#pdf-header-reviewed"));
    await click(button("Download reviewed A - Whip.pdf"));
    expect(mocks.download).toHaveBeenCalledWith(
      mocks.viewers.get("After pdf-1")!.src,
      "A - Whip.pdf"
    );
  });
  it("retires review on any current preview error and requires fresh successful proof", async () => {
    await prepared();
    await review();
    await act(async () =>
      mocks.viewers.get("Before pdf-1")!.onPreviewError?.()
    );
    expect(query<HTMLInputElement>("#pdf-header-reviewed").checked).toBe(false);
    expect(disabled("#pdf-header-save")).toBe(true);
    expect(disabled("#pdf-header-combined")).toBe(true);
    await act(async () =>
      mocks.viewers.get("Before pdf-1")!.onFirstPageRendered?.()
    );
    expect(query<HTMLInputElement>("#pdf-header-reviewed").checked).toBe(false);
    await click(query("#pdf-header-reviewed"));
    expect(disabled("#pdf-header-save")).toBe(false);
  });
  it.each(["order", "hash", "size", "pages", "count", "protected"])(
    "rejects invalid %s receipts with no partial output",
    async defect => {
      mocks.transform.mockImplementationOnce(
        async (input: PdfHeaderSwapInput) => {
          const receipt = output(input);
          if (defect === "order") receipt.files.reverse();
          if (defect === "hash") receipt.files[1].sha256 = "a".repeat(64);
          if (defect === "size") receipt.files[1].size++;
          if (defect === "pages") receipt.files[1].pages++;
          if (defect === "count") receipt.files.pop();
          if (defect === "protected")
            (receipt.report as Record<string, unknown>).protectedVerified =
              false;
          return receipt;
        }
      );
      await prepared([file("A.pdf"), file("B.pdf")]);
      expect(container.querySelector("[data-header-proof]")).toBeNull();
      expect(container.textContent).toContain("No partial output");
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.download).not.toHaveBeenCalled();
      expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(2);
    }
  );
  it.each(["title", "source", "settings", "remove"])(
    "ignores a pending transform and synchronous duplicate clicks after %s edits",
    async change => {
      await render();
      await upload();
      await analyze();
      const pending = deferred<PdfHeaderSwapOutput>();
      mocks.transform.mockReturnValueOnce(pending.promise);
      await act(async () => {
        query("#pdf-header-transform").click();
        query("#pdf-header-transform").click();
      });
      const input = mocks.transform.mock.calls[0][0];
      expect(mocks.transform).toHaveBeenCalledOnce();
      if (change === "title")
        await edit('[aria-label="Title for Final Bill.pdf"]', "New title");
      if (change === "source")
        await upload(
          [file("New.pdf")],
          '[aria-label="Replace Final Bill.pdf"]'
        );
      if (change === "settings") await edit("#pdf-header-phone", "123");
      if (change === "remove") await click(button("Remove Final Bill.pdf"));
      const urls = vi.mocked(URL.createObjectURL).mock.calls.length;
      await act(async () => pending.resolve(output(input)));
      await settle();
      expect(container.querySelector("[data-header-proof]")).toBeNull();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(urls);
    }
  );
  it("ignores analysis completed after a source edit and blocks over-150-page analysis", async () => {
    await render();
    await upload();
    const pending = deferred<PdfHeaderAnalysis>();
    mocks.inspect.mockReturnValueOnce(pending.promise);
    await click(query("#pdf-header-analyze"));
    const input = mocks.inspect.mock.calls[0][0];
    await edit('[aria-label="Title for Final Bill.pdf"]', "New");
    await act(async () => pending.resolve(inspection(input)));
    expect(disabled("#pdf-header-transform")).toBe(true);
    mocks.inspect.mockImplementationOnce(async (value: PdfHeaderSwapInput) => {
      const result = inspection(value);
      result.documents[0].pages = 150;
      result.documents[1].pages = 2;
      return result;
    });
    await upload([file("Second.pdf")]);
    await analyze();
    expect(container.textContent).toContain("page limit");
  });
  it("drops a late file read after a metadata edit and retains the previously uploaded original", async () => {
    await prepared();
    const deferredHash = deferred<ArrayBuffer>();
    const spy = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementationOnce(() => deferredHash.promise);
    await upload(
      [file("Replacement.pdf")],
      '[aria-label="Replace Final Bill.pdf"]'
    );
    await edit('[aria-label="Title for Final Bill.pdf"]', "Keep title");
    await act(async () =>
      deferredHash.resolve(
        new Uint8Array(Buffer.from(hash(text("Replacement.pdf")), "hex")).buffer
      )
    );
    await settle();
    expect(container.textContent).toContain("Final Bill.pdf");
    expect(
      container.querySelector('[aria-label="Replace Replacement.pdf"]')
    ).toBeNull();
    spy.mockRestore();
  });
  it("combines only the exact ordered reviewed outputs", async () => {
    await prepared([file("A.pdf"), file("B.pdf")]);
    await click(query("#pdf-header-combined"));
    expect(mocks.combine).not.toHaveBeenCalled();
    await review();
    await click(query("#pdf-header-combined"));
    await settle();
    const receipt = output(mocks.transform.mock.calls[0][0]);
    expect(mocks.combine).toHaveBeenCalledWith(
      receipt.files.map(entry => new TextEncoder().encode(atob(entry.base64)))
    );
    expect(mocks.downloadBytes).toHaveBeenCalledOnce();
  });
  it.each(["title", "unreview", "preview"])(
    "drops a pending combined download after %s invalidation",
    async change => {
      await prepared();
      await review();
      const pending = deferred<Uint8Array>();
      mocks.combine.mockReturnValueOnce(pending.promise);
      await act(async () => {
        query("#pdf-header-combined").click();
        query("#pdf-header-combined").click();
      });
      await settle();
      expect(mocks.combine).toHaveBeenCalledOnce();
      if (change === "title")
        await edit('[aria-label="Title for Final Bill.pdf"]', "New");
      if (change === "unreview") {
        await click(query("#pdf-header-reviewed"));
        await click(query("#pdf-header-reviewed"));
      }
      if (change === "preview")
        await act(async () =>
          mocks.viewers.get("After pdf-1")!.onPreviewError?.()
        );
      await act(async () =>
        pending.resolve(new TextEncoder().encode("%PDF-1.7\nstale"))
      );
      await settle();
      expect(mocks.downloadBytes).not.toHaveBeenCalled();
    }
  );
  it("retires review on a combined or individual download error", async () => {
    await prepared();
    await review();
    mocks.combine.mockRejectedValueOnce(new Error("Serialization failed"));
    await click(query("#pdf-header-combined"));
    await settle();
    expect(query<HTMLInputElement>("#pdf-header-reviewed").checked).toBe(false);
    expect(container.textContent).toContain("Serialization failed");
    await review();
    mocks.download.mockImplementationOnce(() => {
      throw new Error("Download failed");
    });
    await click(button("Download reviewed Final Bill - Whip.pdf"));
    expect(query<HTMLInputElement>("#pdf-header-reviewed").checked).toBe(false);
  });
  it("saves explicit retransform input and exact expected hash map only once, retaining the saved scalar id", async () => {
    await prepared([file("A.pdf"), file("B.pdf")]);
    await review();
    await act(async () => {
      query("#pdf-header-save").click();
      query("#pdf-header-save").click();
    });
    const input = mocks.transform.mock.calls[0][0];
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.save).toHaveBeenCalledWith({
      input,
      reviewed: true,
      expectedHashes: Object.fromEntries(
        output(input).files.map(entry => [entry.id, entry.sha256])
      ),
    });
    expect(draft.mock.calls.at(-1)![0]).toEqual({
      pdfHeaderSwapMode: "flexible",
      savedPdfHeaderSwapId: "12",
    });
    expect(mocks.refresh).not.toHaveBeenCalled();
    await click(button("Refresh saved files"));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
  it("never automatically retries an uncertain save or resaves the same reviewed fingerprint", async () => {
    mocks.save.mockRejectedValueOnce(new Error("Connection lost after save"));
    await prepared();
    await review();
    await click(query("#pdf-header-save"));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("No automatic retry");
    expect(query<HTMLInputElement>("#pdf-header-reviewed").checked).toBe(false);
    await transform();
    await review();
    expect(disabled("#pdf-header-save")).toBe(true);
    await click(button("Refresh saved files"));
    expect(mocks.save).toHaveBeenCalledOnce();
  });
  it("defaults old savedHeaderSwapId to explicit lazy classic and lets users switch to flexible", async () => {
    await render({ initialDraft: { savedHeaderSwapId: "7" } });
    await settle();
    expect(container.querySelector("[data-classic]")).not.toBeNull();
    expect(mocks.inspect).not.toHaveBeenCalled();
    await click(button("Flexible PDFs"));
    expect(query("#pdf-header-upload")).not.toBeNull();
  });
  it("opens saved v2 history read-only with verified signed bytes before any preview, no transform or save", async () => {
    await render({
      initialDraft: {
        savedPdfHeaderSwapId: "12",
        documents: ["DO_NOT_RESTORE"],
        reviewed: true,
      },
    });
    await settle();
    expect(mocks.open).toHaveBeenCalledWith({ id: 12 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(
      container.querySelector('[data-header-proof="saved"]')
    ).not.toBeNull();
    expect(query<HTMLInputElement>("#pdf-header-saved-reviewed").disabled).toBe(
      true
    );
    await review(true);
    await click(button("Download saved Saved - Whip.pdf"));
    expect(mocks.download).toHaveBeenCalledWith(
      mocks.viewers.get("Saved After historical")!.src,
      "Saved - Whip.pdf"
    );
    expect(mocks.inspect).not.toHaveBeenCalled();
    expect(mocks.transform).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it.each(["hash", "url", "receipt"])(
    "rejects historical %s mismatch before publishing any local preview",
    async defect => {
      if (defect === "hash")
        mocks.fetch.mockResolvedValueOnce(
          new Response("%PDF-1.7\ncorrupt bytes")
        );
      else {
        const { bytes: _, ...metadata } = historical();
        if (defect === "url") metadata.originals[0].url = "javascript:alert(1)";
        if (defect === "receipt") metadata.files[0].id = "wrong-id";
        mocks.open.mockResolvedValueOnce(metadata);
      }
      await render({ initialDraft: { savedPdfHeaderSwapId: "12" } });
      await settle();
      expect(container.querySelector('[data-header-proof="saved"]')).toBeNull();
      expect(container.textContent).toContain("No partial previews");
      expect(mocks.save).not.toHaveBeenCalled();
    }
  );
  it("refreshes signed access explicitly and retires old saved preview/download proof", async () => {
    await render({ initialDraft: { savedPdfHeaderSwapId: "12" } });
    await settle();
    await review(true);
    const old = mocks.viewers.get("Saved After historical")!;
    await click(button("Refresh access to saved #12"));
    await settle();
    expect(mocks.open).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.src);
    await act(async () => old.onFirstPageRendered?.());
    expect(query<HTMLInputElement>("#pdf-header-saved-reviewed").checked).toBe(
      false
    );
    expect(query<HTMLInputElement>("#pdf-header-saved-reviewed").disabled).toBe(
      true
    );
  });
  it("requires every actual manual page and exact SHA confirmation without a reanalyze dead end", async () => {
    await render();
    await upload([file("Manual.pdf")]);
    await analyze();
    expect(disabled("#pdf-header-transform")).toBe(true);
    await click(button("Select headers: Manual.pdf render page 1"));
    await click(button("Set rectangle on page 1"));
    await edit('[aria-label="Header width on page 1 for Manual.pdf"]', "0.8");
    const selector = query(
      'section[aria-label="Manual header selection for Manual.pdf"]'
    );
    expect(
      selector.querySelector<HTMLInputElement>('input[type="checkbox"]')!
        .disabled
    ).toBe(true);
    await act(async () => {
      const select = query<HTMLSelectElement>(
        '[aria-label="Selection page for Manual.pdf"]'
      );
      select.value = "2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Select headers: Manual.pdf render page 2"));
    await click(button("No header on page 2"));
    await click(selector.querySelector('input[type="checkbox"]')!);
    expect(disabled("#pdf-header-transform")).toBe(false);
    await transform();
    expect(mocks.inspect).toHaveBeenCalledOnce();
    const source = mocks.transform.mock.calls[0][0].documents[0];
    expect(source.selection).toEqual({
      sourceSha256: hash(text("Manual.pdf")),
      reviewed: true,
      pages: [
        { page: 1, rect: { x: 0, y: 0, width: 0.8, height: 0.15 } },
        { page: 2, rect: null },
      ],
    });
    expect(JSON.stringify(draft.mock.calls)).not.toContain("sourceSha256");
  });
  it("manual preview failure retires confirmed regions and recovers only after all actual pages render fresh", async () => {
    await render();
    await upload([file("Manual.pdf")]);
    await analyze();
    await click(button("Select headers: Manual.pdf render page 1"));
    await click(button("Set rectangle on page 1"));
    await act(async () => {
      const select = query<HTMLSelectElement>(
        '[aria-label="Selection page for Manual.pdf"]'
      );
      select.value = "2";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click(button("Select headers: Manual.pdf render page 2"));
    await click(button("No header on page 2"));
    const confirm = () =>
      query(
        'section[aria-label="Manual header selection for Manual.pdf"] input[type="checkbox"]'
      );
    await click(confirm());
    expect(disabled("#pdf-header-transform")).toBe(false);
    await click(button("Select headers: Manual.pdf fail preview"));
    expect(disabled("#pdf-header-transform")).toBe(true);
    expect((confirm() as HTMLInputElement).disabled).toBe(true);
    await click(button("Select headers: Manual.pdf render page 1"));
    expect((confirm() as HTMLInputElement).disabled).toBe(true);
    await click(button("Select headers: Manual.pdf render page 2"));
    expect((confirm() as HTMLInputElement).disabled).toBe(false);
    await click(confirm());
    expect(disabled("#pdf-header-transform")).toBe(false);
  });
  it("rejects combined output receipts above 40 MiB before allocating any output URL", async () => {
    mocks.transform.mockImplementationOnce(
      async (input: PdfHeaderSwapInput) => {
        const receipt = output(input);
        receipt.files.forEach(entry => {
          entry.size = 21 * 1024 * 1024;
        });
        return receipt;
      }
    );
    await prepared([file("A.pdf"), file("B.pdf")]);
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    expect(container.textContent).toContain("40 MiB");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  });
  it("rejects inconsistent recognized/manual analysis metadata", async () => {
    await render();
    await upload([file("Manual.pdf")]);
    mocks.inspect.mockImplementationOnce(async (input: PdfHeaderSwapInput) => {
      const result = inspection(input);
      result.documents[0].suggestions[0].rect = {
        x: 0,
        y: 0,
        width: 1,
        height: 0.15,
      };
      return result;
    });
    await analyze();
    expect(disabled("#pdf-header-transform")).toBe(true);
    expect(container.textContent).toContain("automatic/manual status");
  });
  it("retires source output on a failed replacement while retaining settings and original bytes", async () => {
    await prepared();
    await review();
    await upload(
      [new File(["renamed image"], "Bad.pdf", { type: "application/pdf" })],
      '[aria-label="Replace Final Bill.pdf"]'
    );
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    await click(button("Download original Final Bill.pdf"));
    expect(mocks.download).toHaveBeenCalledOnce();
    expect(query<HTMLInputElement>("#pdf-header-companyName").value).toBe(
      "Whip Claims Management"
    );
  });
  it("discards output if sources change during asynchronous output SHA verification", async () => {
    await render();
    await upload();
    await analyze();
    const pending = deferred<ArrayBuffer>();
    const spy = vi
      .spyOn(crypto.subtle, "digest")
      .mockImplementationOnce(() => pending.promise);
    await click(query("#pdf-header-transform"));
    await settle();
    expect(spy).toHaveBeenCalledOnce();
    await click(button("Remove Final Bill.pdf"));
    await act(async () =>
      pending.resolve(
        new Uint8Array(
          Buffer.from(
            output(mocks.transform.mock.calls[0][0]).files[0].sha256,
            "hex"
          )
        ).buffer
      )
    );
    await settle();
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
  it("ignores a late save confirmation after a current-source edit without issuing another save", async () => {
    await prepared();
    await review();
    const pending = deferred<{ id: number; status: string }>();
    mocks.save.mockReturnValueOnce(pending.promise);
    await click(query("#pdf-header-save"));
    await edit(
      '[aria-label="Title for Final Bill.pdf"]',
      "Changed during save"
    );
    await act(async () =>
      pending.resolve({ id: 12, status: "saved_to_claims_desk" })
    );
    await settle();
    expect(draft.mock.calls.at(-1)![0]).not.toHaveProperty(
      "savedPdfHeaderSwapId"
    );
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    expect(mocks.save).toHaveBeenCalledOnce();
  });
  it("settings save failures retain edits and originals but retire output and review", async () => {
    await prepared();
    await edit("#pdf-header-companyName", "Retained edits");
    mocks.settingsSave.mockRejectedValueOnce(new Error("Settings rejected"));
    await click(button("Save header settings"));
    expect(query<HTMLInputElement>("#pdf-header-companyName").value).toBe(
      "Retained edits"
    );
    expect(container.textContent).toContain("Settings rejected");
    expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(1);
    expect(disabled("#pdf-header-transform")).toBe(true);
  });
  it("keeps only scalar per-document titles across explicit mode switches and restores no bytes", async () => {
    await prepared();
    await edit('[aria-label="Title for Final Bill.pdf"]', "Retained title");
    await click(button("Classic estimate + image report"));
    await settle();
    await click(button("Flexible PDFs"));
    expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(0);
    expect(draft.mock.calls.at(-1)![0]).toEqual({
      pdfHeaderSwapMode: "flexible",
      pdfHeaderTitle1: "Retained title",
    });
    await upload();
    expect(
      query<HTMLInputElement>('[aria-label="Title for Final Bill.pdf"]').value
    ).toBe("Retained title");
  });
  it("does not resurrect restored title scalars after the final uploaded document is removed", async () => {
    await render({ initialDraft: { pdfHeaderTitle1: "Saved title" } });
    await upload();
    await edit('[aria-label="Title for Final Bill.pdf"]', "");
    await click(button("Remove Final Bill.pdf"));
    expect(draft.mock.calls.at(-1)![0]).toEqual({
      pdfHeaderSwapMode: "flexible",
    });
  });
  it("retains current uploads while opening a failed historical record", async () => {
    await prepared();
    mocks.open.mockRejectedValueOnce(new Error("Expired access"));
    mocks.saved.data = [{ id: 12, files: [{ filename: "Saved.pdf" }] }];
    await click(button("Show saved files"));
    await click(button("Open saved #12 · Saved.pdf"));
    expect(container.textContent).toContain("Expired access");
    expect(container.querySelectorAll("[data-pdf-document]")).toHaveLength(1);
    expect(
      container.querySelector('[data-header-proof="current"]')
    ).not.toBeNull();
    expect(mocks.transform).toHaveBeenCalledOnce();
  });
  it("retire saved download proof on historical preview failure without transforming", async () => {
    await render({ initialDraft: { savedPdfHeaderSwapId: "12" } });
    await settle();
    await review(true);
    await act(async () =>
      mocks.viewers.get("Saved After historical")!.onPreviewError?.()
    );
    expect(query<HTMLInputElement>("#pdf-header-saved-reviewed").checked).toBe(
      false
    );
    expect(disabled("#pdf-header-saved-combined")).toBe(true);
    expect(mocks.transform).not.toHaveBeenCalled();
  });
});

describe("Flexible customer updates and naming integration", () => {
  const customerInput = (label: string, name = "A.pdf") =>
    `[aria-label="${label} for ${name}"]`;
  const authorize = (name = "A.pdf") =>
    click(
      query(customerInput("I reviewed customer details and filenames", name))
    );
  it("permits handlers to override five independent fields, confirms exact uploaded SHA and appends verified pages/names", async () => {
    mocks.settings.data!.canEdit = false;
    await render();
    await upload([file("A.pdf"), file("B.pdf")]);
    await analyze();
    const fields = [
      ["Customer name", "Jane Smith"],
      ["Insurance company", "Example Insurer"],
      ["Adjuster name", "Alex Jones"],
      ["Customer phone", "555-0101"],
      ["Adjuster phone", "555-0102"],
    ];
    for (const [label, value] of fields)
      await edit(customerInput(label), value);
    await edit(customerInput("Customer last name for filenames"), "Smith");
    await edit(customerInput("VIN for filenames"), "1HGCM82633A004352");
    expect(disabled("#pdf-header-transform")).toBe(true);
    await authorize();
    expect(disabled("#pdf-header-transform")).toBe(false);
    await transform();
    const input = mocks.transform.mock.calls.at(-1)![0] as PdfHeaderSwapInput;
    expect(input.documents[0].customerDetails).toEqual({
      sourceSha256: hash(text("A.pdf")),
      reviewed: true,
      values: {
        customerName: "Jane Smith",
        insuranceCompany: "Example Insurer",
        adjusterName: "Alex Jones",
        customerPhone: "555-0101",
        adjusterPhone: "555-0102",
      },
    });
    expect(input.documents[0].naming).toEqual({
      sourceSha256: hash(text("A.pdf")),
      reviewed: true,
      lastName: "Smith",
      vin: "1HGCM82633A004352",
    });
    expect(input.documents[1]).not.toHaveProperty("customerDetails");
    expect(input.documents[1]).not.toHaveProperty("naming");
    expect(container.textContent).toContain("Smith_3A004352 - A - Whip.pdf");
    expect(container.textContent).toContain("1 added page");
    expect(container.textContent).toContain(
      "Authorized customer updates verified"
    );
    expect(container.textContent).toContain(
      "Customer & Insurance Details page"
    );
    expect(JSON.stringify(draft.mock.calls)).not.toMatch(
      /sourceSha256|confirmation|customerFields|base64|blob:/
    );
    expect(draft.mock.calls.at(-1)![0].pdfCustomer1_customerName).toBe(
      "Jane Smith"
    );
    await review();
    await click(query("#pdf-header-combined"));
    await settle();
    expect(mocks.downloadBytes.mock.calls.at(-1)![2]).toBe(
      "Whip - Reviewed PDFs.pdf"
    );
    await click(query("#pdf-header-save"));
    expect(mocks.save.mock.calls.at(-1)![0].input).toEqual(input);
    expect(mocks.save.mock.calls.at(-1)![0].expectedHashes).toEqual(
      Object.fromEntries(
        output(input).files.map(file => [file.id, file.sha256])
      )
    );
  });
  it("retains exact field authorization after title edits but retires it on values and replacement, and preserves blank source fields", async () => {
    await render();
    await upload([file("A.pdf")]);
    await analyze();
    await edit(customerInput("Customer name"), "Jane");
    await authorize();
    await transform();
    await review();
    await edit('[aria-label="Title for A.pdf"]', "Supplement 2");
    expect(
      query<HTMLInputElement>(
        customerInput("I reviewed customer details and filenames")
      ).checked
    ).toBe(true);
    await transform();
    await edit(customerInput("Customer phone"), "555");
    expect(container.querySelector("[data-header-proof]")).toBeNull();
    expect(disabled("#pdf-header-transform")).toBe(true);
    await edit(customerInput("Customer phone"), "   ");
    await authorize();
    await transform();
    expect(
      mocks.transform.mock.calls.at(-1)![0].documents[0].customerDetails.values
    ).toEqual({ customerName: "Jane" });
    await upload([file("Replacement.pdf")], '[aria-label="Replace A.pdf"]');
    expect(
      query<HTMLInputElement>(customerInput("Customer name", "Replacement.pdf"))
        .value
    ).toBe("");
    expect(
      query<HTMLInputElement>(
        customerInput(
          "I reviewed customer details and filenames",
          "Replacement.pdf"
        )
      ).checked
    ).toBe(false);
  });
  it("displays safely extracted values without persisting or submitting them as manual overrides", async () => {
    mocks.inspect.mockImplementationOnce(async (input: PdfHeaderSwapInput) => {
      const result = inspection(input);
      result.documents[0].customerFields = {
        customerName: "EXTRACTED JANE",
        insuranceCompany: "EXTRACTED INSURER",
      };
      return result;
    });
    await render();
    await upload([file("A.pdf")]);
    await analyze();
    expect(query<HTMLInputElement>(customerInput("Customer name")).value).toBe(
      ""
    );
    expect(container.textContent).toContain("Safely source-extracted");
    await transform();
    expect(
      mocks.transform.mock.calls.at(-1)![0].documents[0]
    ).not.toHaveProperty("customerDetails");
    expect(JSON.stringify(draft.mock.calls)).not.toMatch(
      /EXTRACTED|customerFields/
    );
  });
  it.each(["missing", "hash", "value", "name", "placement", "pages", "order"])(
    "rejects %s customer receipts without releasing partial output",
    async defect => {
      mocks.transform.mockImplementationOnce(
        async (input: PdfHeaderSwapInput) => {
          const result = output(input);
          if (defect === "missing") delete result.report.customerDetails;
          if (defect === "hash")
            result.report.customerDetails![0].sourceSha256 = "b".repeat(64);
          if (defect === "value")
            result.report.customerDetails![0].fields[0].value = "UNAUTHORIZED";
          if (defect === "name") result.files[0].filename = "Wrong.pdf";
          if (defect === "placement")
            result.report.customerDetails![0].fields[0].page = 1;
          if (defect === "pages") result.files[0].pages--;
          if (defect === "order") result.report.customerDetails!.reverse();
          return result;
        }
      );
      await render();
      await upload([file("A.pdf"), file("B.pdf")]);
      await analyze();
      await edit(customerInput("Customer name"), "Jane");
      await authorize();
      await transform();
      expect(container.querySelector("[data-header-proof]")).toBeNull();
      expect(container.textContent).toContain("No partial output");
    }
  );
  it("opens new saved receipts read-only with exact filename/page parity and combines the stored common identity", async () => {
    const sourceRaw = text("Saved.pdf"),
      input: PdfHeaderSwapInput = {
        documents: [
          {
            id: "saved-3",
            filename: "Saved.pdf",
            base64: btoa(sourceRaw),
            customerDetails: {
              sourceSha256: hash(sourceRaw),
              reviewed: true,
              values: { customerName: "Jane Smith" },
            },
            naming: {
              sourceSha256: hash(sourceRaw),
              reviewed: true,
              lastName: "Smith",
              vin: "3A004352",
            },
          },
        ],
        settings: defaultEstimateHeaderSettings,
      };
    const result = output(input);
    mocks.open.mockResolvedValue({
      id: 12,
      report: result.report,
      originals: result.report.originals.map(file => ({
        ...file,
        url: "/private/new-original.pdf",
      })),
      files: result.files.map(({ base64: _, ...file }) => ({
        ...file,
        url: "/private/new-output.pdf",
      })),
    });
    mocks.fetch.mockImplementation(
      async (url: string) =>
        new Response(
          new URL(url).pathname.endsWith("new-original.pdf")
            ? sourceRaw
            : atob(result.files[0].base64)
        )
    );
    await render({ initialDraft: { savedPdfHeaderSwapId: "12" } });
    await settle();
    expect(
      container.querySelector('[data-header-proof="saved"]')
    ).not.toBeNull();
    expect(container.textContent).toContain(
      "Smith_3A004352 - Saved - Whip.pdf"
    );
    expect(container.textContent).toContain("1 added page");
    await review(true);
    await click(query("#pdf-header-saved-combined"));
    await settle();
    expect(mocks.downloadBytes.mock.calls.at(-1)![2]).toBe(
      "Smith_3A004352 - Combined - Whip.pdf"
    );
    expect(mocks.transform).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe("Flexible customer scalar draft lifecycle", () => {
  it("restores intentional inputs with fresh-source approval and publishes to a stateful parent without feedback", async () => {
    const published = vi.fn();
    function Parent() {
      const [current, setCurrent] = useState<Record<string, unknown>>({
        pdfCustomer1_customerName: "Draft Jane",
        pdfCustomer1_lastName: "Smith",
        pdfCustomer1_vin: "3A004352",
        customerFields: { insuranceCompany: "EXTRACTED" },
        confirmation: "OLD",
        sourceSha256: "a".repeat(64),
      });
      return (
        <PdfHeaderSwap
          initialDraft={current}
          onDraftChange={value => {
            published(value);
            if (published.mock.calls.length > 20)
              throw new Error("Draft feedback loop");
            setCurrent({ ...value });
          }}
        />
      );
    }
    await act(async () => root.render(<Parent />));
    await settle();
    expect(published).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-customer-details]")).toBeNull();
    await upload([file("A.pdf")]);
    await analyze();
    expect(
      query<HTMLInputElement>('[aria-label="Customer name for A.pdf"]').value
    ).toBe("Draft Jane");
    expect(
      query<HTMLInputElement>(
        '[aria-label="I reviewed customer details and filenames for A.pdf"]'
      ).checked
    ).toBe(false);
    expect(disabled("#pdf-header-transform")).toBe(true);
    await edit('[aria-label="Customer name for A.pdf"]', "Updated Jane");
    const count = published.mock.calls.length;
    await settle();
    await settle();
    expect(published.mock.calls.length).toBe(count);
    expect(JSON.stringify(published.mock.calls)).not.toMatch(
      /EXTRACTED|customerFields|confirmation|sourceSha256|base64|blob:/
    );
    expect(published.mock.calls.at(-1)![0].pdfCustomer1_customerName).toBe(
      "Updated Jane"
    );
  });
});
