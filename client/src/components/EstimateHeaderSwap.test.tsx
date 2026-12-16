// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultEstimateHeaderSettings,
  type EstimateHeaderSwapOutput,
} from "@shared/estimateHeaderSwap";

type Viewer = {
  title: string;
  src: string;
  filename: string;
  allowDownload: boolean;
  onFirstPageRendered?: () => void;
  onPreviewError?: () => void;
};
const mocks = vi.hoisted(() => ({
  transform: vi.fn(),
  save: vi.fn(),
  settingsSave: vi.fn(),
  open: vi.fn(),
  download: vi.fn(),
  combine: vi.fn(),
  downloadBytes: vi.fn(),
  refresh: vi.fn(),
  settingsQuery: {} as {
    data?: { settings: Record<string, unknown>; canEdit: boolean };
    error?: Error;
    isLoading?: boolean;
  },
  savedQuery: {} as {
    data?: {
      id: number;
      claimNumber: string;
      createdAt: string;
      files: { filename: string }[];
    }[];
    error?: Error;
    isLoading?: boolean;
    isFetching?: boolean;
  },
  savedOptions: [] as { enabled: boolean }[],
  viewers: new Map<string, Viewer>(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    docgen: {
      estimateHeaderSettings: {
        useQuery: () => ({ ...mocks.settingsQuery, refetch: mocks.refresh }),
      },
      saveEstimateHeaderSettings: {
        useMutation: () => ({ mutateAsync: mocks.settingsSave }),
      },
      swapEstimateHeaders: {
        useMutation: () => ({ mutateAsync: mocks.transform }),
      },
      saveEstimateHeaderSwap: {
        useMutation: () => ({ mutateAsync: mocks.save }),
      },
      openEstimateHeaderSwap: {
        useMutation: () => ({ mutateAsync: mocks.open }),
      },
      savedEstimateHeaderSwaps: {
        useQuery: (_: unknown, options: { enabled: boolean }) => {
          mocks.savedOptions.push(options);
          return { ...mocks.savedQuery, refetch: mocks.refresh };
        },
      },
    },
  },
}));
vi.mock("@/components/DocgenPdfPreview", () => ({
  default: (props: Viewer) => {
    mocks.viewers.set(props.title, props);
    return (
      <div
        data-preview={props.title}
        data-url={props.src}
        data-download={String(props.allowDownload)}
      />
    );
  },
}));
vi.mock("@/lib/receiptBrowser", () => ({
  downloadReceipt: (...args: unknown[]) => mocks.download(...args),
}));
vi.mock("@/lib/headerSwapCombined", () => ({
  combineHeaderSwapPdfs: (...args: unknown[]) => mocks.combine(...args),
}));
vi.mock("@/lib/subroDownload", () => ({
  downloadSubroBytes: (...args: unknown[]) => mocks.downloadBytes(...args),
}));
import EstimateHeaderSwap, {
  type EstimateHeaderSwapProps,
} from "./EstimateHeaderSwap";
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement,
  root: Root,
  draft: ReturnType<typeof vi.fn>,
  urlSequence = 0;
const sourceText = {
  estimate: "%PDF-1.7\nsynthetic original estimate",
  imageReport: "%PDF-1.7\nsynthetic original photos",
};
const outputText = {
  estimate: "%PDF-1.7\nsynthetic Whip estimate",
  imageReport: "%PDF-1.7\nsynthetic Whip photos",
};
const filenames = {
  estimate: "Final Bill 8.pdf",
  imageReport: "Image Report 14.pdf",
};
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const kinds = ["estimate", "imageReport"] as const;
const replacementText = {
  estimate: `${sourceText.estimate}\nreplacement estimate claim CL-NEW-SOURCE`,
  imageReport: `${sourceText.imageReport}\nreplacement photos claim CL-NEW-SOURCE`,
};
const response = (
  claimNumber = "CL-2026-071",
  originals = sourceText
): EstimateHeaderSwapOutput => ({
  files: kinds.map(kind => ({
    kind,
    filename: filenames[kind].replace(/\.pdf$/, " - Whip.pdf"),
    base64: btoa(outputText[kind]),
    size: outputText[kind].length,
    sha256: hash(outputText[kind]),
    pages: kind === "estimate" ? 4 : 20,
  })),
  report: {
    claimNumber,
    originals: kinds.map(kind => ({
      filename: filenames[kind],
      size: originals[kind].length,
      sha256: hash(originals[kind]),
      pages: kind === "estimate" ? 5 : 20,
    })),
    removed: [
      "Shop header and logo",
      "Shop warranty page",
      "Insurance payment and customer billing blocks",
    ],
    numericVerified: true,
    photosVerified: true,
  },
});
const largeResponse = () => {
  const output = response();
  const text = `${outputText.estimate}\n${"x".repeat(4 * 1024 * 1024)}`;
  output.files[0] = {
    ...output.files[0],
    base64: btoa(text),
    size: text.length,
    sha256: hash(text),
  };
  return output;
};
const openedResponse = () => {
  const output = response();
  return {
    files: output.files.map(({ base64: _, ...file }) => ({
      ...file,
      url: `/api/docgen/private/${file.kind}.pdf`,
    })),
    originals: output.report.originals.map((original, index) => ({
      ...original,
      url: `/api/docgen/private/original-${index}.pdf`,
    })),
    report: output.report,
  };
};
const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  container.querySelector<T>(selector)!;
const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find(
    button => button.textContent === text
  )!;
async function click(node: HTMLElement) {
  await act(async () => node.click());
}
async function settle() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}
async function render(props: EstimateHeaderSwapProps = {}) {
  await act(async () =>
    root.render(<EstimateHeaderSwap onDraftChange={draft} {...props} />)
  );
}
async function edit(selector: string, value: string) {
  await act(async () => {
    const node = el<HTMLInputElement>(selector);
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function upload(
  kind: (typeof kinds)[number],
  files = [
    new File([sourceText[kind]], filenames[kind], { type: "application/pdf" }),
  ]
) {
  Object.defineProperty(el(`#estimate-header-${kind}-upload`), "files", {
    configurable: true,
    value: files,
  });
  await act(async () =>
    el(`#estimate-header-${kind}-upload`).dispatchEvent(
      new Event("change", { bubbles: true })
    )
  );
  await settle();
}
async function both() {
  await upload("estimate");
  await upload("imageReport");
}
async function transform() {
  await click(el("#estimate-header-transform"));
  await settle();
}
async function renderCurrentPreviews() {
  await act(async () => {
    for (const title of [
      "Estimate original preview",
      "Estimate transformed preview",
      "Image report original preview",
      "Image report transformed preview",
    ])
      mocks.viewers.get(title)!.onFirstPageRendered!();
  });
}
async function review() {
  await renderCurrentPreviews();
  await click(el("#estimate-header-reviewed"));
}
function deferred<T>() {
  let resolve!: (result: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.viewers.clear();
  mocks.savedOptions = [];
  mocks.settingsQuery = {
    data: { settings: { ...defaultEstimateHeaderSettings }, canEdit: true },
    isLoading: false,
  };
  mocks.savedQuery = { data: [], isLoading: false, isFetching: false };
  mocks.transform.mockResolvedValue(response());
  mocks.settingsSave.mockResolvedValue(defaultEstimateHeaderSettings);
  mocks.save.mockResolvedValue({
    id: 12,
    claimNumber: "CL-2026-071",
    status: "saved_to_claims_desk",
  });
  mocks.open.mockResolvedValue(openedResponse());
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: webcrypto,
  });
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => `blob:header-${++urlSequence}`),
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
});

describe("EstimateHeaderSwap", () => {
  it("starts with exact saved/default settings collapsed and no invented logo, source or review", async () => {
    await render();
    expect(el<HTMLInputElement>("#estimate-header-companyName").value).toBe(
      "Whip Claims Management"
    );
    expect(el<HTMLInputElement>("#estimate-header-addressLine1").value).toBe(
      "PO BOX 10622"
    );
    expect(el<HTMLInputElement>("#estimate-header-addressLine2").value).toBe(
      "Rockville, MD 20850"
    );
    expect(el<HTMLInputElement>("#estimate-header-phone").value).toBe(
      "(855) 906-5949"
    );
    expect(el<HTMLDetailsElement>("details").open).toBe(false);
    expect(container.querySelector("img")).toBeNull();
    expect(el<HTMLButtonElement>("#estimate-header-transform").disabled).toBe(
      true
    );
    expect(mocks.savedOptions.every(options => options.enabled === false)).toBe(
      true
    );
  });
  it("uploads original PDFs, uses protected RPC, prefills the actual claim, and sends no bytes into drafts", async () => {
    const localWrite = vi.spyOn(Storage.prototype, "setItem");
    await render({
      initialDraft: { estimate: "DO_NOT_RESTORE", reviewed: true },
    });
    await both();
    await transform();
    expect(mocks.transform).toHaveBeenCalledWith({
      estimate: {
        filename: filenames.estimate,
        base64: btoa(sourceText.estimate),
      },
      imageReport: {
        filename: filenames.imageReport,
        base64: btoa(sourceText.imageReport),
      },
      settings: defaultEstimateHeaderSettings,
    });
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe(
      "CL-2026-071"
    );
    expect(container.textContent).toContain("Shop warranty page");
    expect(JSON.stringify(draft.mock.calls)).not.toContain("base64");
    expect(JSON.stringify(draft.mock.calls)).not.toContain(
      btoa(sourceText.estimate)
    );
    expect(localWrite).not.toHaveBeenCalled();
    localWrite.mockRestore();
  });
  it("omits a blank document-title override from transforms and scalar drafts", async () => {
    await render();
    const title = el<HTMLInputElement>("#estimate-header-document-title");
    expect(title.value).toBe("");
    expect(title.maxLength).toBe(80);
    expect(title.closest("details")!.querySelector("summary")!.textContent).toContain("Header settings");
    expect(container.querySelector('label[for="estimate-header-document-title"]')!.textContent).toContain("Document title / override");
    expect(el("#estimate-header-document-title-help").textContent).toContain("Leave blank to keep the original document title");
    await both();
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("documentTitle");
    await edit("#estimate-header-document-title", "   ");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
    await transform();
    expect(mocks.transform).toHaveBeenCalledTimes(2);
    for (const [input] of mocks.transform.mock.calls) {
      expect(input).not.toHaveProperty("documentTitle");
      expect(input.settings).toEqual(defaultEstimateHeaderSettings);
    }
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  it("lets non-administrators apply a trimmed per-run title and retires old preview proof on title edits", async () => {
    mocks.settingsQuery.data!.canEdit = false;
    await render();
    const title = el<HTMLInputElement>("#estimate-header-document-title");
    expect(title.readOnly).toBe(false);
    expect(title.disabled).toBe(false);
    expect(el<HTMLInputElement>("#estimate-header-companyName").readOnly).toBe(true);
    expect(button("Save header settings")).toBeUndefined();
    await both();
    await edit("#estimate-header-document-title", "  Final Bill - Reconciled / 2  ");
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).toEqual({
      estimate: { filename: filenames.estimate, base64: btoa(sourceText.estimate) },
      imageReport: { filename: filenames.imageReport, base64: btoa(sourceText.imageReport) },
      documentTitle: "Final Bill - Reconciled / 2",
      settings: defaultEstimateHeaderSettings,
    });
    await review();
    expect(button("Download reviewed estimate").disabled).toBe(false);
    const old = [
      "Estimate original preview", "Estimate transformed preview",
      "Image report original preview", "Image report transformed preview",
    ].map(name => mocks.viewers.get(name)!);
    await edit("#estimate-header-document-title", "  Supplement 2 / FINAL  ");
    expect(container.querySelector('[data-preview="Estimate transformed preview"]')).toBeNull();
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(button("Download reviewed estimate")).toBeUndefined();
    expect(container.querySelector("#estimate-header-save")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(old[1].src);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(old[3].src);
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0].documentTitle).toBe("Supplement 2 / FINAL");
    await act(async () => {
      for (const viewer of old) {
        viewer.onFirstPageRendered!();
        viewer.onPreviewError!();
      }
    });
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(true);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").checked).toBe(false);
    expect(button("Download reviewed estimate").disabled).toBe(true);
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    await review();
    await click(el("#estimate-header-save"));
    expect(mocks.save.mock.calls[0][0].input).toEqual(mocks.transform.mock.calls.at(-1)![0]);
    expect(mocks.save.mock.calls[0][0].input.documentTitle).toBe("Supplement 2 / FINAL");
    expect(mocks.settingsSave).not.toHaveBeenCalled();
    expect(draft.mock.calls.at(-1)![0]).toEqual({
      claimNumber: "", documentTitle: "  Supplement 2 / FINAL  ", savedHeaderSwapId: "12",
    });
  });
  it("restores and clears only the scalar document-title draft without restoring PDFs or review", async () => {
    await render({ initialDraft: {
      documentTitle: "  Estimate of Record  ",
      estimate: { filename: filenames.estimate, base64: btoa(sourceText.estimate) },
      imageReport: { filename: filenames.imageReport, base64: btoa(sourceText.imageReport) },
      reviewed: true,
    } });
    expect(el<HTMLInputElement>("#estimate-header-document-title").value).toBe("  Estimate of Record  ");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "", documentTitle: "  Estimate of Record  " });
    await edit("#estimate-header-document-title", "   ");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
    await edit("#estimate-header-document-title", "");
    expect(el<HTMLInputElement>("#estimate-header-document-title").value).toBe("");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
    for (const kind of kinds)
      expect(el<HTMLInputElement>(`#estimate-header-${kind}-upload`).files!.length).toBe(0);
    expect(el<HTMLButtonElement>("#estimate-header-transform").disabled).toBe(true);
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(container.querySelector("[data-preview]")).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(mocks.transform).not.toHaveBeenCalled();
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(JSON.stringify(draft.mock.calls)).not.toContain("base64");
    expect(JSON.stringify(draft.mock.calls)).not.toContain(btoa(sourceText.estimate));
    expect(JSON.stringify(draft.mock.calls)).not.toContain(btoa(sourceText.imageReport));
  });
  it.each(["estimate", "imageReport", "both"] as const)(
    "retires the automatic claim after %s replacement, even with unchanged filenames",
    async replacement => {
      await render();
      await both();
      await transform();
      await review();
      const old = mocks.viewers.get("Estimate transformed preview")!;
      expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-2026-071");
      expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
      const originals = { ...sourceText };
      for (const kind of kinds) {
        if (replacement !== "both" && replacement !== kind) continue;
        originals[kind] = replacementText[kind];
        await upload(kind, [new File([originals[kind]], filenames[kind], { type: "application/pdf" })]);
        expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("");
        expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      }
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.src);
      mocks.transform.mockResolvedValue(response("CL-NEW-SOURCE", originals));
      await transform();
      expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
      for (const kind of kinds)
        expect(mocks.transform.mock.calls.at(-1)![0][kind].base64).toBe(btoa(originals[kind]));
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-NEW-SOURCE");
      expect(container.textContent).not.toContain("Integrity checked · Claim CL-2026-071");
      expect(el("#estimate-header-claim-help").textContent).toContain("Read from the original estimate");
      expect(button("Download reviewed estimate").disabled).toBe(true);
      await act(async () => {
        old.onFirstPageRendered!();
        old.onPreviewError!();
      });
      expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(true);
      await review();
      expect(button("Download reviewed estimate").disabled).toBe(false);
      expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    }
  );
  it.each(kinds)("clearing %s retires an extracted claim and requires a fresh pair and review", async kind => {
    await render();
    await both();
    await transform();
    await review();
    await click(button(`Clear ${kind === "estimate" ? "estimate" : "image report"}`));
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("");
    expect(el("#estimate-header-claim-help").textContent).toContain("Leave blank");
    expect(el<HTMLButtonElement>("#estimate-header-transform").disabled).toBe(true);
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
    await upload(kind);
    mocks.transform.mockResolvedValue(response("CL-REEXTRACTED"));
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-REEXTRACTED");
    expect(button("Download reviewed estimate").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("re-extracts on the same source pair and after settings edits without relabeling the automatic claim as an override", async () => {
    await render();
    await both();
    await transform();
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
    expect(el("#estimate-header-claim-help").textContent).toContain("Read from the original estimate");
    await edit("#estimate-header-companyName", "Klutch Claims Management");
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-2026-071");
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
    expect(mocks.transform.mock.calls.at(-1)![0].settings.companyName).toBe("Klutch Claims Management");
    expect(el("#estimate-header-claim-help").textContent).toContain("Read from the original estimate");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
  });
  it("keeps an extracted claim on rejected replacement while retiring output and never sends it as an override", async () => {
    await render();
    await both();
    await transform();
    await upload("estimate", [new File(["not a real PDF"], filenames.estimate, { type: "application/pdf" })]);
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-2026-071");
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  it.each(["estimate", "imageReport", "both", "clear estimate", "clear imageReport"] as const)(
    "explicitly retains a deliberate override through %s, even when it equals the previous extracted claim",
    async change => {
      await render();
      await both();
      await transform();
      await edit("#estimate-header-claim-number", "CL-2026-071 ");
      expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "CL-2026-071 " });
      const originals = { ...sourceText };
      if (change.startsWith("clear ")) {
        const kind = change === "clear estimate" ? "estimate" : "imageReport";
        await click(button(`Clear ${kind === "estimate" ? "estimate" : "image report"}`));
        expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-2026-071 ");
        expect(el("#estimate-header-claim-help").textContent).toContain("override is retained");
        await upload(kind);
      } else {
        for (const kind of kinds) {
          if (change !== "both" && change !== kind) continue;
          originals[kind] = replacementText[kind];
          await upload(kind, [new File([originals[kind]], filenames[kind], { type: "application/pdf" })]);
        }
      }
      expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-2026-071 ");
      expect(el("#estimate-header-claim-help").textContent).toContain("override is retained");
      expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      mocks.transform.mockResolvedValue(response("CL-2026-071", originals));
      await transform();
      expect(mocks.transform.mock.calls.at(-1)![0].claimNumber).toBe("CL-2026-071");
      expect(container.querySelector('[role="alert"]')).toBeNull();
      expect(el("#estimate-header-claim-help").textContent).toContain("Your override was applied");
      expect(button("Download reviewed estimate").disabled).toBe(true);
      expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "CL-2026-071 " });
    }
  );
  it("clearing a manual override returns to automatic extraction rather than restoring the previous detected value", async () => {
    await render();
    await both();
    await transform();
    await edit("#estimate-header-claim-number", "MANUAL-9");
    await edit("#estimate-header-claim-number", "");
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("");
    expect(el("#estimate-header-claim-help").textContent).toContain("Leave blank");
    mocks.transform.mockResolvedValue(response("CL-REEXTRACTED"));
    await transform();
    expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("CL-REEXTRACTED");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "" });
  });
  it("restores only the deliberate scalar override and saved ID, and keeps both across source replacement", async () => {
    await render({ initialDraft: { claimNumber: "DRAFT-MANUAL", savedHeaderSwapId: "12" } });
    await settle();
    await both();
    await upload("estimate", [new File([replacementText.estimate], filenames.estimate, { type: "application/pdf" })]);
    mocks.transform.mockResolvedValue(response("DRAFT-MANUAL", { ...sourceText, estimate: replacementText.estimate }));
    await transform();
    expect(mocks.open).toHaveBeenCalledWith({ id: 12 });
    expect(mocks.transform.mock.calls.at(-1)![0].claimNumber).toBe("DRAFT-MANUAL");
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("DRAFT-MANUAL");
    expect(draft.mock.calls.at(-1)![0]).toEqual({ claimNumber: "DRAFT-MANUAL", savedHeaderSwapId: "12" });
    expect(el<HTMLInputElement>("#estimate-header-saved-reviewed").checked).toBe(false);
  });
  it.each(["estimate", "imageReport", "both", "clear estimate", "clear imageReport", "manual edit"] as const)(
    "cannot restore a retired automatic claim or output from a pending response after %s",
    async change => {
      await render();
      await both();
      await transform();
      const pending = deferred<EstimateHeaderSwapOutput>();
      mocks.transform.mockReturnValueOnce(pending.promise);
      await click(el("#estimate-header-transform"));
      await settle();
      expect(mocks.transform.mock.calls.at(-1)![0]).not.toHaveProperty("claimNumber");
      if (change === "manual edit") await edit("#estimate-header-claim-number", "MANUAL-PENDING");
      else if (change.startsWith("clear "))
        await click(button(change === "clear estimate" ? "Clear estimate" : "Clear image report"));
      else
        for (const kind of kinds) {
          if (change !== "both" && change !== kind) continue;
          await upload(kind, [new File([replacementText[kind]], filenames[kind], { type: "application/pdf" })]);
        }
      const urlCount = vi.mocked(URL.createObjectURL).mock.calls.length;
      await act(async () => pending.resolve(response("CL-STALE-RESPONSE")));
      await settle();
      expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe(change === "manual edit" ? "MANUAL-PENDING" : "");
      expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      expect(container.querySelector('[data-preview="Estimate transformed preview"]')).toBeNull();
      expect(container.textContent).not.toContain("CL-STALE-RESPONSE");
      expect(URL.createObjectURL).toHaveBeenCalledTimes(urlCount);
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    }
  );
  it("discards extraction and output when the source pair is cleared during output hash verification", async () => {
    await render();
    await both();
    await transform();
    const pendingHash = deferred<ArrayBuffer>();
    const digest = vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(() => pendingHash.promise);
    try {
      await click(el("#estimate-header-transform"));
      await settle();
      expect(digest).toHaveBeenCalledTimes(1);
      await click(button("Clear image report"));
      const urlCount = vi.mocked(URL.createObjectURL).mock.calls.length;
      const bytes = Uint8Array.from(Buffer.from(hash(outputText.estimate), "hex"));
      await act(async () => pendingHash.resolve(bytes.buffer));
      await settle();
      expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe("");
      expect(el("#estimate-header-claim-help").textContent).toContain("Leave blank");
      expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      expect(container.querySelector('[data-preview="Estimate transformed preview"]')).toBeNull();
      expect(URL.createObjectURL).toHaveBeenCalledTimes(urlCount);
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    } finally {
      digest.mockRestore();
    }
  });
  it("accepts an unchanged estimate page count without inventing a warranty deletion and still requires review", async () => {
    const output = response();
    output.files[0].pages = 2;
    output.report.originals[0].pages = 2;
    output.report.removed = ["Verified header/billing only; protected totals/version retained"];
    mocks.transform.mockResolvedValue(output);
    await render();
    await both();
    await transform();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).not.toContain("Shop warranty page");
    expect(container.textContent).toContain("protected totals/version retained");
    expect(button("Download reviewed estimate").disabled).toBe(true);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(true);
    await review();
    expect(button("Download reviewed estimate").disabled).toBe(false);
    await click(button("Download reviewed estimate"));
    expect(mocks.download).toHaveBeenCalledOnce();
  });

  it("retains source downloads and settings when a mixed final page is not safely supported", async () => {
    mocks.transform.mockRejectedValue(new Error("Mixed final page contains unknown/protected warranty text; refusing redaction."));
    await render();
    await both();
    await transform();
    expect(container.textContent).toContain("Your originals and settings are retained. No partial output can be downloaded.");
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(button("Download reviewed estimate")).toBeUndefined();
    expect(el<HTMLInputElement>("#estimate-header-companyName").value).toBe("Whip Claims Management");
    await click(button("Download original estimate"));
    await click(button("Download original image report"));
    expect(mocks.download).toHaveBeenCalledTimes(2);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("requires all four genuine preview callbacks and explicit review, then downloads exact verified URLs", async () => {
    await render();
    await both();
    await transform();
    expect(button("Download reviewed estimate").disabled).toBe(true);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(
      true
    );
    expect(
      mocks.viewers.get("Estimate transformed preview")!.allowDownload
    ).toBe(false);
    await act(async () =>
      mocks.viewers.get("Estimate transformed preview")!.onFirstPageRendered!()
    );
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(
      true
    );
    await review();
    expect(button("Download reviewed estimate").disabled).toBe(false);
    await click(button("Download reviewed estimate"));
    expect(mocks.download).toHaveBeenCalledWith(
      mocks.viewers.get("Estimate transformed preview")!.src,
      "Final Bill 8 - Whip.pdf"
    );
    await click(button("Download original estimate"));
    expect(mocks.download).toHaveBeenLastCalledWith(
      mocks.viewers.get("Estimate original preview")!.src,
      "Final Bill 8.pdf"
    );
  });
  it("requires genuine preview readiness and explicit review before combining estimate then image-report bytes", async () => {
    const combined = new TextEncoder().encode("%PDF-1.7\ncombined reviewed output");
    mocks.combine.mockResolvedValueOnce(combined);
    const output = response();
    output.files.reverse();
    mocks.transform.mockResolvedValueOnce(output);
    await render();
    await both();
    await transform();
    expect(button("Download combined PDF").disabled).toBe(true);
    await click(button("Download combined PDF"));
    expect(mocks.combine).not.toHaveBeenCalled();
    await act(async () => mocks.viewers.get("Estimate transformed preview")!.onFirstPageRendered!());
    expect(button("Download combined PDF").disabled).toBe(true);
    await renderCurrentPreviews();
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(false);
    expect(button("Download combined PDF").disabled).toBe(true);
    await click(el("#estimate-header-reviewed"));
    expect(button("Download combined PDF").disabled).toBe(false);
    await click(button("Download combined PDF"));
    await settle();
    expect(mocks.combine).toHaveBeenCalledTimes(1);
    expect(mocks.combine).toHaveBeenCalledWith(
      new TextEncoder().encode(outputText.estimate),
      new TextEncoder().encode(outputText.imageReport)
    );
    expect(mocks.downloadBytes).toHaveBeenCalledTimes(1);
    expect(mocks.downloadBytes).toHaveBeenCalledWith(
      combined, "application/pdf", "Whip_CL-2026-071_Estimate-and-Images.pdf"
    );
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it.each(["title edit", "review revoked", "preview error"] as const)(
    "discards a pending combined download after %s and preserves the review gate",
    async change => {
      const pending = deferred<Uint8Array>();
      mocks.combine.mockReturnValueOnce(pending.promise);
      await render();
      await both();
      await transform();
      await review();
      await act(async () => {
        button("Download combined PDF").click();
        el("#estimate-header-download-combined").click();
      });
      await settle();
      expect(mocks.combine).toHaveBeenCalledTimes(1);
      expect(el<HTMLButtonElement>("#estimate-header-download-combined").disabled).toBe(true);
      if (change === "title edit") {
        await edit("#estimate-header-document-title", "Supplement 2");
        await transform();
        await review();
      } else if (change === "review revoked") {
        await click(el("#estimate-header-reviewed"));
      } else {
        await act(async () => mocks.viewers.get("Image report transformed preview")!.onPreviewError!());
      }
      await act(async () => pending.resolve(new TextEncoder().encode("%PDF-1.7\nstale combined output")));
      await settle();
      expect(mocks.downloadBytes).not.toHaveBeenCalled();
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
      expect(button("Download combined PDF").disabled).toBe(change !== "title edit");
      if (change !== "title edit")
        expect(el<HTMLInputElement>("#estimate-header-reviewed").checked).toBe(false);
    }
  );
  it("integrity-checks a synthetic PDF output larger than 3.3 MiB without weakening review or original downloads", async () => {
    const output = largeResponse();
    const file = output.files[0];
    expect(file.size).toBeGreaterThan(3.3 * 1024 * 1024);
    mocks.transform.mockResolvedValue(output);
    await render();
    await both();
    const originalUrls = kinds.map(
      kind =>
        mocks.viewers.get(
          kind === "estimate"
            ? "Estimate original preview"
            : "Image report original preview"
        )!.src
    );
    await transform();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Integrity checked");
    const integrity = Array.from(container.querySelectorAll("dl > div")).find(
      node =>
        node.querySelector("dt")!.textContent === `Output · ${file.filename}`
    )!;
    expect(integrity.textContent).toContain("4 pages · 4.00 MiB");
    expect(integrity.textContent).toContain(`SHA-256 ${file.sha256}`);
    const outputBlob = vi.mocked(URL.createObjectURL).mock.calls[2][0] as Blob;
    expect(outputBlob.size).toBe(file.size);
    expect(
      createHash("sha256")
        .update(Buffer.from(await outputBlob.arrayBuffer()))
        .digest("hex")
    ).toBe(file.sha256);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(
      true
    );
    for (const title of [
      "Estimate transformed preview",
      "Image report transformed preview",
    ])
      expect(mocks.viewers.get(title)!.allowDownload).toBe(false);
    for (const label of ["estimate", "image report"])
      expect(button(`Download reviewed ${label}`).disabled).toBe(true);
    await click(button("Download reviewed estimate"));
    expect(mocks.download).not.toHaveBeenCalled();
    await renderCurrentPreviews();
    expect(el<HTMLInputElement>("#estimate-header-reviewed").disabled).toBe(
      false
    );
    expect(el<HTMLInputElement>("#estimate-header-reviewed").checked).toBe(
      false
    );
    expect(button("Download reviewed estimate").disabled).toBe(true);
    await click(el("#estimate-header-reviewed"));
    for (const label of ["estimate", "image report"])
      expect(button(`Download reviewed ${label}`).disabled).toBe(false);
    await click(button("Download reviewed estimate"));
    expect(mocks.download).toHaveBeenCalledWith(
      mocks.viewers.get("Estimate transformed preview")!.src,
      file.filename
    );
    for (const kind of kinds) {
      const index = kinds.indexOf(kind);
      const title =
        kind === "estimate"
          ? "Estimate original preview"
          : "Image report original preview";
      expect(mocks.viewers.get(title)!.src).toBe(originalUrls[index]);
      expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(originalUrls[index]);
      const originalBlob = vi.mocked(URL.createObjectURL).mock.calls[
        index
      ][0] as Blob;
      expect(originalBlob.size).toBe(sourceText[kind].length);
      expect(await originalBlob.text()).toBe(sourceText[kind]);
      await click(
        button(
          `Download original ${kind === "estimate" ? "estimate" : "image report"}`
        )
      );
      expect(mocks.download).toHaveBeenLastCalledWith(
        originalUrls[index],
        filenames[kind]
      );
    }
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("rejects malformed multi-MiB output without exposing partial results or replacing originals", async () => {
    const output = largeResponse();
    output.files[0].base64 = `${output.files[0].base64.slice(0, -1)}!`;
    mocks.transform.mockResolvedValue(output);
    await render();
    await both();
    const originalUrls = [
      mocks.viewers.get("Estimate original preview")!.src,
      mocks.viewers.get("Image report original preview")!.src,
    ];
    await transform();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "canonical PDF base64"
    );
    expect(container.textContent).not.toContain("Integrity checked");
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(button("Download reviewed estimate")).toBeUndefined();
    expect(button("Download reviewed image report")).toBeUndefined();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    for (const kind of kinds) {
      const index = kinds.indexOf(kind);
      expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(originalUrls[index]);
      await click(
        button(
          `Download original ${kind === "estimate" ? "estimate" : "image report"}`
        )
      );
      expect(mocks.download).toHaveBeenLastCalledWith(
        originalUrls[index],
        filenames[kind]
      );
    }
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("keeps active proof callbacks stable across readiness, review and repeated render events", async () => {
    await render();
    await both();
    await transform();
    const titles = ["Estimate original preview", "Estimate transformed preview", "Image report original preview", "Image report transformed preview"];
    const before = titles.map(title => mocks.viewers.get(title)!);
    await renderCurrentPreviews();
    for (let index = 0; index < titles.length; index++) {
      expect(mocks.viewers.get(titles[index])!.onFirstPageRendered).toBe(before[index].onFirstPageRendered);
      expect(mocks.viewers.get(titles[index])!.onPreviewError).toBe(before[index].onPreviewError);
    }
    await click(el("#estimate-header-reviewed"));
    const ready = titles.map(title => mocks.viewers.get(title)!);
    await act(async () => {
      for (let repeat = 0; repeat < 5; repeat++)
        for (const viewer of ready) viewer.onFirstPageRendered!();
    });
    for (let index = 0; index < titles.length; index++)
      expect(mocks.viewers.get(titles[index])).toBe(ready[index]);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").checked).toBe(true);
    expect(button("Download reviewed estimate").disabled).toBe(false);
  });
  it("keeps reopened proof callbacks stable and duplicate readiness preserves explicit saved review", async () => {
    await render({ initialDraft: { savedHeaderSwapId: "12" } });
    await settle();
    const titles = ["Saved original 1 preview", "Saved original 2 preview", "Saved estimate output preview", "Saved image report output preview"];
    const before = titles.map(title => mocks.viewers.get(title)!);
    await act(async () => {
      for (const viewer of before) viewer.onFirstPageRendered!();
    });
    await click(el("#estimate-header-saved-reviewed"));
    const ready = titles.map(title => mocks.viewers.get(title)!);
    for (let index = 0; index < titles.length; index++) {
      expect(ready[index].onFirstPageRendered).toBe(before[index].onFirstPageRendered);
      expect(ready[index].onPreviewError).toBe(before[index].onPreviewError);
    }
    await act(async () => {
      for (let repeat = 0; repeat < 5; repeat++)
        for (const viewer of ready) viewer.onFirstPageRendered!();
    });
    for (let index = 0; index < titles.length; index++)
      expect(mocks.viewers.get(titles[index])).toBe(ready[index]);
    expect(el<HTMLInputElement>("#estimate-header-saved-reviewed").checked).toBe(true);
    expect(mocks.viewers.get("Saved estimate output preview")!.allowDownload).toBe(true);
  });
  it("edits reset results and review immediately; stale callbacks cannot revive old results", async () => {
    await render();
    await both();
    await transform();
    await review();
    const old = mocks.viewers.get("Estimate transformed preview")!;
    await edit("#estimate-header-claim-number", "OVERRIDE-NEW");
    expect(
      container.querySelector('[data-preview="Estimate transformed preview"]')
    ).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(old.src);
    await act(async () => {
      old.onFirstPageRendered!();
      old.onPreviewError!();
    });
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("applies an explicit claim override and resets outputs on a settings edit", async () => {
    await render();
    await both();
    await edit("#estimate-header-claim-number", "CUSTOM-9");
    mocks.transform.mockResolvedValue(response("CUSTOM-9"));
    await transform();
    await review();
    expect(mocks.transform.mock.calls[0][0].claimNumber).toBe("CUSTOM-9");
    await edit("#estimate-header-companyName", "Klutch Claims Management");
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    await click(button("Save header settings"));
    expect(mocks.settingsSave).toHaveBeenCalledWith({
      ...defaultEstimateHeaderSettings,
      companyName: "Klutch Claims Management",
    });
  });
  it("does not permit non-administrators to change or save header settings", async () => {
    mocks.settingsQuery.data!.canEdit = false;
    await render();
    expect(el<HTMLInputElement>("#estimate-header-companyName").readOnly).toBe(
      true
    );
    expect(button("Save header settings")).toBeUndefined();
    await edit("#estimate-header-companyName", "Unauthorized brand");
    expect(mocks.settingsSave).not.toHaveBeenCalled();
  });
  it("rejects oversized, empty, wrong-type and renamed non-PDF uploads while keeping previous originals", async () => {
    await render();
    await both();
    await transform();
    await review();
    const oversized = new File(["%PDF-1.7"], "too-large.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(oversized, "size", { value: 21 * 1024 * 1024 });
    for (const file of [
      oversized,
      new File([], "empty.pdf", { type: "application/pdf" }),
      new File(["not a real PDF"], "renamed.pdf", { type: "application/pdf" }),
      new File(["%PDF-1.7"], "image.jpg", { type: "image/jpeg" }),
    ]) {
      await upload("estimate", [file]);
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(container.textContent).toContain(filenames.estimate);
    }
    expect(mocks.transform).toHaveBeenCalledTimes(1);
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
  });
  it("accepts one dropped original PDF and rejects ambiguous multiple-file drops", async () => {
    await render();
    async function drop(files: File[]) {
      await act(async () => {
        const event = new Event("drop", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "dataTransfer", { value: { files } });
        el('[data-upload-slot="estimate"]').dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
      });
      await settle();
    }
    const file = new File([sourceText.estimate], filenames.estimate, {
      type: "application/pdf",
    });
    await drop([file]);
    expect(container.textContent).toContain(filenames.estimate);
    await drop([file, file]);
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "exactly one"
    );
  });
  it.each([
    "numeric",
    "photos",
    "hash",
    "size",
    "filename",
    "original",
    "missing",
    "duplicate",
    "pages",
    "claim",
    "encoding",
  ])(
    "fails closed on invalid %s output, preserving original downloads",
    async failure => {
      const output: any = response();
      if (failure === "numeric") output.report.numericVerified = false;
      if (failure === "photos") output.report.photosVerified = false;
      if (failure === "hash") output.files[0].sha256 = "0".repeat(64);
      if (failure === "size") output.files[0].size++;
      if (failure === "filename") output.files[0].filename = "wrong.pdf";
      if (failure === "original")
        output.report.originals[0].sha256 = "0".repeat(64);
      if (failure === "missing") output.files.pop();
      if (failure === "duplicate") output.files[1] = output.files[0];
      if (failure === "pages") output.files[1].pages = 19;
      if (failure === "claim") output.report.claimNumber = "";
      if (failure === "encoding") output.files[0].base64 = "not canonical!";
      mocks.transform.mockResolvedValue(output);
      await render();
      await both();
      await transform();
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      expect(button("Download reviewed estimate")).toBeUndefined();
      await click(button("Download original estimate"));
      expect(mocks.download).toHaveBeenCalledTimes(1);
      expect(mocks.save).not.toHaveBeenCalled();
    }
  );
  it("blocks an override/response mismatch", async () => {
    await render();
    await both();
    await edit("#estimate-header-claim-number", "CLAIM-OVERRIDE");
    await transform();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "claim number"
    );
  });
  it("preserves uploaded PDFs on server failure and supports a deliberate transform retry", async () => {
    mocks.transform.mockRejectedValueOnce(
      new Error("Required Total Recon anchor is missing")
    );
    await render();
    await both();
    await transform();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "anchor is missing"
    );
    expect(button("Download original estimate")).toBeDefined();
    await transform();
    expect(mocks.transform).toHaveBeenCalledTimes(2);
    expect(container.querySelector("#estimate-header-reviewed")).not.toBeNull();
  });
  it("single-flights transforms and discards a pending response after a claim edit", async () => {
    const pending = deferred<EstimateHeaderSwapOutput>();
    mocks.transform.mockReturnValue(pending.promise);
    await render();
    await both();
    await act(async () => {
      el("#estimate-header-transform").click();
      el("#estimate-header-transform").click();
    });
    await settle();
    expect(mocks.transform).toHaveBeenCalledTimes(1);
    await edit("#estimate-header-claim-number", "EDITED-WHILE-PENDING");
    await act(async () => pending.resolve(response()));
    await settle();
    expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
    expect(el<HTMLInputElement>("#estimate-header-claim-number").value).toBe(
      "EDITED-WHILE-PENDING"
    );
  });
  it("retired preview errors cannot relock a newly reviewed result; current errors do", async () => {
    await render();
    await both();
    await transform();
    const old = mocks.viewers.get("Estimate transformed preview")!;
    await transform();
    await review();
    await act(async () => old.onPreviewError!());
    expect(button("Download reviewed estimate").disabled).toBe(false);
    await act(async () =>
      mocks.viewers.get("Image report transformed preview")!.onPreviewError!()
    );
    expect(button("Download reviewed estimate").disabled).toBe(true);
    expect(el<HTMLInputElement>("#estimate-header-reviewed").checked).toBe(
      false
    );
  });
  it("saves the original transform request and exact reviewed hash map, without external submission", async () => {
    await render();
    await both();
    await transform();
    expect(el<HTMLButtonElement>("#estimate-header-save").disabled).toBe(true);
    await review();
    await click(el("#estimate-header-save"));
    expect(mocks.save).toHaveBeenCalledWith({
      input: mocks.transform.mock.calls[0][0],
      reviewed: true,
      expectedHashes: {
        estimate: hash(outputText.estimate),
        imageReport: hash(outputText.imageReport),
      },
    });
    expect(container.textContent).toContain(
      "does not submit anything to Snapsheet"
    );
    expect(container.textContent).toContain("Saved to Claims Desk");
    expect(draft.mock.calls.at(-1)![0].savedHeaderSwapId).toBe("12");
    expect(mocks.savedOptions.at(-1)!.enabled).toBe(true);
  });
  it("does not silently retry an uncertain save; opens saved records and keeps reviewed downloads", async () => {
    mocks.save.mockRejectedValue(new Error("Connection lost after request"));
    await render();
    await both();
    await transform();
    await review();
    await click(el("#estimate-header-save"));
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "Check Saved files"
    );
    expect(el<HTMLButtonElement>("#estimate-header-save").disabled).toBe(true);
    expect(button("Download reviewed estimate").disabled).toBe(false);
    await click(el("#estimate-header-save"));
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });
  it("opens metadata only on request, then authorizes actual PDFs and requires fresh review", async () => {
    mocks.savedQuery.data = [
      {
        id: 12,
        claimNumber: "CL-2026-071",
        createdAt: "2026-12-15T19:00:00Z",
        files: response().files,
      },
    ];
    await render();
    expect(mocks.open).not.toHaveBeenCalled();
    await click(button("Open saved files"));
    expect(mocks.savedOptions.at(-1)!.enabled).toBe(true);
    await click(button("Open claim CL-2026-071"));
    expect(mocks.open).toHaveBeenCalledWith({ id: 12 });
    expect(
      mocks.viewers.get("Saved estimate output preview")!.allowDownload
    ).toBe(false);
    expect(mocks.viewers.get("Saved original 1 preview")!.allowDownload).toBe(
      true
    );
    await act(async () => {
      for (const title of [
        "Saved original 1 preview",
        "Saved original 2 preview",
        "Saved estimate output preview",
        "Saved image report output preview",
      ])
        mocks.viewers.get(title)!.onFirstPageRendered!();
    });
    await click(el("#estimate-header-saved-reviewed"));
    expect(
      mocks.viewers.get("Saved estimate output preview")!.allowDownload
    ).toBe(true);
    await act(async () =>
      mocks.viewers.get("Saved estimate output preview")!.onPreviewError!()
    );
    expect(
      mocks.viewers.get("Saved estimate output preview")!.allowDownload
    ).toBe(false);
    expect(mocks.transform).not.toHaveBeenCalled();
  });
  it("reopens a saved scalar draft ID after reload without restoring bytes or prior review", async () => {
    await render({
      initialDraft: {
        savedHeaderSwapId: "12",
        reviewed: true,
        base64: btoa(sourceText.estimate),
      },
    });
    await settle();
    expect(mocks.open).toHaveBeenCalledWith({ id: 12 });
    expect(mocks.transform).not.toHaveBeenCalled();
    expect(
      el<HTMLInputElement>("#estimate-header-saved-reviewed").checked
    ).toBe(false);
    expect(el<HTMLButtonElement>("#estimate-header-transform").disabled).toBe(
      true
    );
    expect(JSON.stringify(draft.mock.calls)).not.toContain("base64");
  });
  it("rejects malformed reopened records and active-content URLs", async () => {
    const output = openedResponse();
    output.files[0].url = "javascript:alert(1)";
    mocks.open.mockResolvedValue(output);
    await render({ initialDraft: { savedHeaderSwapId: 12 } });
    await settle();
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "invalid"
    );
    expect(
      container.querySelector("#estimate-header-saved-reviewed")
    ).toBeNull();
  });
  it("fails safely when secure SHA-256 is unavailable", async () => {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {},
    });
    await render();
    await upload("estimate");
    expect(container.querySelector('[role="alert"]')!.textContent).toContain(
      "secure browser connection"
    );
    expect(el<HTMLButtonElement>("#estimate-header-transform").disabled).toBe(
      true
    );
    expect(mocks.transform).not.toHaveBeenCalled();
  });
  it.each(["file", "settings", "settings refresh"])(
    "discards a pending transform after a %s change",
    async change => {
      const pending = deferred<EstimateHeaderSwapOutput>();
      mocks.transform.mockReturnValue(pending.promise);
      await render();
      await both();
      await click(el("#estimate-header-transform"));
      await settle();
      if (change === "file")
        await upload("estimate", [
          new File(["%PDF-1.7\nnew source"], "replacement.pdf", {
            type: "application/pdf",
          }),
        ]);
      if (change === "settings")
        await edit("#estimate-header-phone", "(855) 111-2222");
      if (change === "settings refresh") {
        mocks.settingsQuery.data = {
          settings: {
            ...defaultEstimateHeaderSettings,
            companyName: "Klutch Claims Management",
          },
          canEdit: true,
        };
        await render();
      }
      await act(async () => pending.resolve(response()));
      await settle();
      expect(container.querySelector("#estimate-header-reviewed")).toBeNull();
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
      if (change === "file")
        expect(container.textContent).toContain("replacement.pdf");
    }
  );
  it("maps both editable address lines into the persisted tuple contract", async () => {
    await render();
    await edit("#estimate-header-addressLine1", "PO BOX 123");
    await edit("#estimate-header-addressLine2", "Rockville, MD 20851");
    await click(button("Save header settings"));
    expect(mocks.settingsSave).toHaveBeenCalledWith({
      ...defaultEstimateHeaderSettings,
      addressLines: ["PO BOX 123", "Rockville, MD 20851"],
    });
  });
  it("single-flights a pending save and keeps all form sources locked until it settles", async () => {
    const pending = deferred<{
      id: number;
      claimNumber: string;
      status: string;
    }>();
    mocks.save.mockReturnValue(pending.promise);
    await render();
    await both();
    await transform();
    await review();
    await act(async () => {
      el("#estimate-header-save").click();
      el("#estimate-header-save").click();
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(el<HTMLInputElement>("#estimate-header-claim-number").disabled).toBe(
      true
    );
    expect(
      el<HTMLInputElement>("#estimate-header-estimate-upload").disabled
    ).toBe(true);
    await act(async () =>
      pending.resolve({
        id: 12,
        claimNumber: "CL-2026-071",
        status: "saved_to_claims_desk",
      })
    );
    expect(el<HTMLButtonElement>("#estimate-header-save").disabled).toBe(true);
  });
  it("reopening saved access retires prior review and ignores obsolete saved preview callbacks", async () => {
    await render({ initialDraft: { savedHeaderSwapId: 12 } });
    await settle();
    const old = mocks.viewers.get("Saved estimate output preview")!;
    await act(async () => {
      for (const title of [
        "Saved original 1 preview",
        "Saved original 2 preview",
        "Saved estimate output preview",
        "Saved image report output preview",
      ])
        mocks.viewers.get(title)!.onFirstPageRendered!();
    });
    await click(el("#estimate-header-saved-reviewed"));
    expect(
      mocks.viewers.get("Saved estimate output preview")!.allowDownload
    ).toBe(true);
    await click(button("Reopen saved file #12"));
    expect(
      el<HTMLInputElement>("#estimate-header-saved-reviewed").checked
    ).toBe(false);
    await act(async () => {
      old.onFirstPageRendered!();
      old.onPreviewError!();
    });
    expect(
      mocks.viewers.get("Saved estimate output preview")!.allowDownload
    ).toBe(false);
  });
  it("revokes all owned blob URLs on unmount and never applies a late response", async () => {
    await render();
    await both();
    const pending = deferred<EstimateHeaderSwapOutput>();
    mocks.transform.mockReturnValue(pending.promise);
    await click(el("#estimate-header-transform"));
    await settle();
    const created = vi
      .mocked(URL.createObjectURL)
      .mock.results.map(result => result.value);
    await act(async () => root.unmount());
    await act(async () => pending.resolve(response()));
    await settle();
    for (const url of created)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    root = createRoot(container);
  });
});
