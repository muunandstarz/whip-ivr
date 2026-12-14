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
async function browseNote(files: File[]) {
  Object.defineProperty(el("#pd-subro-note-file"), "files", {
    configurable: true,
    value: files,
  });
  await act(async () => {
    el("#pd-subro-note-file").dispatchEvent(
      new Event("change", { bubbles: true })
    );
  });
}
async function transferNote(
  kind: "paste" | "drop",
  text: string,
  files: File[] = [],
  types = ["text/plain"]
) {
  await act(async () => {
    const event = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(
      event,
      kind === "paste" ? "clipboardData" : "dataTransfer",
      {
        value: {
          files,
          types,
          getData: (type: string) =>
            type === "text/plain" ? text : "<b>HTML</b>",
        },
      }
    );
    el("#pd-subro-reviewNote").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
}
const noteFile = (text = "Cover rear bumper. Do not cover hood.") =>
  new File([text], "coverage.txt", { type: "text/plain" });
const noteValue = () => el<HTMLTextAreaElement>("#pd-subro-reviewNote").value;
async function manualSource() {
  await edit("#pd-subro-source-mode", "manual");
  await edit(
    "#pd-subro-manual-source",
    "Synthetic bumper and hood repair estimate"
  );
}
const coverageProposal = (): PdSubroProposal => ({
  ...proposal(),
  headerDemanded: "150.01",
  lines: [
    {
      ...proposal().lines[0],
      decision: "allow",
      decisionSource: "coverage_note",
      reason: "Cover rear bumper.",
      evidence: 'Coverage note: "Cover rear bumper."',
    },
    {
      ...newPdSubroLine("L2"),
      description: "Unrelated hood repair",
      sourcePage: "1",
      demanded: "50.00",
      supported: "0.00",
      decision: "exclude",
      decisionSource: "coverage_note",
      reason: "Do not cover hood.",
      evidence: 'Coverage note: "Do not cover hood."',
      aiReasoning:
        "Exact handler note excludes hood repair; review source and evidence.",
    },
  ],
});
async function applyCoverage() {
  mocks.mutate.mockResolvedValue(coverageProposal());
  await manualSource();
  await edit("#pd-subro-reviewNote", "Cover rear bumper. Do not cover hood.");
  await click("pd-subro-coverage");
  await click("pd-subro-proposal-reviewed");
  await click("pd-subro-apply");
}
function savedDraft() {
  return JSON.parse(onDraftChange.mock.calls.at(-1)![0].pdSubroRebuttalDraft);
}
class Reader {
  result: string | ArrayBuffer | null = null;
  onload?: () => void;
  onabort?: () => void;
  onerror?: () => void;
  readAsDataURL() {
    this.result = "data:application/pdf;base64,JVBERi0gZmljdGlvbmFs";
    queueMicrotask(() => this.onload?.());
  }
  readAsArrayBuffer(file: File) {
    void file.arrayBuffer().then(result => {
      this.result = result;
      this.onload?.();
    });
  }
  abort() {
    this.onabort?.();
  }
}
class DeferredNoteReader extends Reader {
  static instances: DeferredNoteReader[] = [];
  aborted = false;
  constructor() {
    super();
    DeferredNoteReader.instances.push(this);
  }
  readAsArrayBuffer(_file: File) {}
  abort() {
    this.aborted = true;
    super.abort();
  }
  finish(text: string | Uint8Array) {
    const encoded =
      typeof text === "string" ? new TextEncoder().encode(text) : text;
    this.result = encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength
    ) as ArrayBuffer;
    this.onload?.();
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
  DeferredNoteReader.instances = [];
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

describe("rendered coverage-note local input", () => {
  it("restores a note-only legacy scalar draft with no file metadata or source requirement", async () => {
    const exact = "Cover rear bumper.\nDo not cover hood.  ";
    const draft = serializePdSubroDraft(
      { ...emptyPdSubroForm(), reviewNote: exact },
      []
    );
    await mount({ initialDraft: draft });
    expect(noteValue()).toBe(exact);
    expect(savedDraft().form.reviewNote).toBe(exact);
    expect(savedDraft().lines).toEqual([]);
    expect(button("pd-subro-coverage").disabled).toBe(true);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("labels the existing note accessibly and replaces it with exact pasted/plain-text dropped content", async () => {
    await mount({ initialDraft: completeDraft() });
    expect(el('label[for="pd-subro-reviewNote"]').textContent).toBe(
      "Coverage note — what is / is not covered"
    );
    const exact =
      "  Cover rear bumper repair and refinish.\r\nDo not cover hood.  \n";
    await transferNote("paste", exact);
    expect(savedDraft().form.reviewNote).toBe(exact);
    const dropped =
      "  Do not cover front fender.\nKeep https://example.test/evidence as text.  ";
    await transferNote("drop", dropped);
    expect(savedDraft().form.reviewNote).toBe(dropped);
    expect(noteValue()).toBe(dropped);
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(1);
    expect(el<HTMLTextAreaElement>("#pd-subro-instructions").value).toBe("");
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it.each(["browse", "drop"] as const)(
    "reads one UTF-8 .txt by %s and persists only exact scalar note text",
    async kind => {
      await mount();
      const exact =
        "Cover café bumper repair 🚗.\r\nDo not cover unrelated hood.\n";
      const file = noteFile(exact);
      if (kind === "browse") await browseNote([file]);
      else await transferNote("drop", "ignored when a file is present", [file]);
      await act(async () => {
        await new Promise(done => setTimeout(done, 0));
      });
      expect(savedDraft().form.reviewNote).toBe(exact);
      const saved = onDraftChange.mock.calls.at(-1)![0];
      expect(Object.keys(saved)).toEqual(["pdSubroRebuttalDraft"]);
      expect(typeof saved.pdSubroRebuttalDraft).toBe("string");
      expect(saved.pdSubroRebuttalDraft).not.toContain("coverage.txt");
      expect(saved.pdSubroRebuttalDraft).not.toContain("base64");
      expect(savedDraft().lines).toHaveLength(0);
      expect(mocks.mutate).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain(
        "Reading local coverage note"
      );
    }
  );
  it("rejects multiple, unsupported, wrong MIME, empty and byte-oversized notes without changing note or rows", async () => {
    await mount({ initialDraft: completeDraft() });
    const before = savedDraft();
    const huge = noteFile("x");
    Object.defineProperty(huge, "size", { value: 32 * 1024 + 1 });
    for (const files of [
      [noteFile(), noteFile()],
      [new File(["x"], "note.pdf", { type: "application/pdf" })],
      [new File(["x"], "note.doc", { type: "text/plain" })],
      [new File(["x"], "note.txt", { type: "text/html" })],
      [noteFile("")],
      [huge],
    ]) {
      await browseNote(files);
      expect(el('[role="alert"]').textContent).toContain(
        "Current note and rows were preserved"
      );
      expect(savedDraft()).toEqual(before);
      expect(noteValue()).toBe(before.form.reviewNote);
    }
    await transferNote("drop", "", [noteFile(), noteFile()]);
    expect(savedDraft()).toEqual(before);
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("rejects invalid UTF-8, binary, whitespace-only and character-oversized file content without truncation", async () => {
    vi.stubGlobal("FileReader", DeferredNoteReader);
    await mount({ initialDraft: completeDraft() });
    const before = savedDraft();
    for (const content of [
      new Uint8Array([0xc3, 0x28]),
      new Uint8Array([0xff, 0xfe, 0x61, 0x00]),
      "binary\u0000data",
      "  \r\n\t ",
      "x".repeat(8001),
    ]) {
      await browseNote([noteFile("placeholder")]);
      await act(async () =>
        DeferredNoteReader.instances.at(-1)!.finish(content)
      );
      expect(el('[role="alert"]').textContent).toContain(
        "Current note and rows were preserved"
      );
      expect(savedDraft()).toEqual(before);
    }
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("rejects empty/oversized/binary pasted or dropped text and HTML-only/URL drops; treats HTML-looking plain text as text", async () => {
    await mount({ initialDraft: completeDraft() });
    const before = savedDraft();
    for (const kind of ["paste", "drop"] as const)
      for (const text of [
        "",
        " \n\t",
        "x".repeat(8001),
        "bad\u0000data",
        "bad\ud800data",
        "bad\udfffdata",
        "https://example.test/note",
      ]) {
        await transferNote(kind, text);
        expect(savedDraft()).toEqual(before);
        expect(el('[role="alert"]').textContent).toContain(
          "Current note and rows were preserved"
        );
      }
    await transferNote("drop", "", [], ["text/html"]);
    expect(savedDraft()).toEqual(before);
    const plain =
      '<img src="https://example.test/x" onerror="alert(1)"> Cover bumper only.';
    await transferNote("paste", plain, [], ["text/plain", "text/html"]);
    expect(noteValue()).toBe(plain);
    expect(container.querySelector("img")).toBeNull();
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("accepts exactly 8000 characters and rejects a typed oversized note without truncation", async () => {
    await mount();
    const exact = "é".repeat(8000);
    await transferNote("paste", exact);
    expect(savedDraft().form.reviewNote).toBe(exact);
    await edit("#pd-subro-reviewNote", exact + "x");
    expect(noteValue()).toBe(exact);
    expect(savedDraft().form.reviewNote).toBe(exact);
    await click("pd-subro-note-clear");
    expect(noteValue()).toBe("");
    expect(savedDraft().form.reviewNote).toBe("");
  });
  it("a subsequent file or plain-text drop wins even when older file onload fires after abort", async () => {
    vi.stubGlobal("FileReader", DeferredNoteReader);
    await mount();
    await browseNote([noteFile("first")]);
    const first = DeferredNoteReader.instances[0];
    await browseNote([noteFile("second")]);
    const second = DeferredNoteReader.instances[1];
    expect(first.aborted).toBe(true);
    await act(async () => second.finish("Second coverage note"));
    await act(async () => first.finish("Stale first coverage note"));
    expect(noteValue()).toBe("Second coverage note");
    await browseNote([noteFile("third")]);
    const third = DeferredNoteReader.instances[2];
    await transferNote("drop", "Exact dropped replacement");
    expect(third.aborted).toBe(true);
    await act(async () => third.finish("Stale third note"));
    expect(noteValue()).toBe("Exact dropped replacement");
    expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it.each([
    "form",
    "row",
    "note",
    "clear",
    "source-mode",
    "source-edit",
    "source-file",
    "source-clear",
    "invalid-drop",
  ])(
    "retires a local note read on %s edits without changing current rows",
    async action => {
      vi.stubGlobal("FileReader", DeferredNoteReader);
      await mount({ initialDraft: completeDraft() });
      if (action === "source-edit") await manualSource();
      await browseNote([noteFile("old")]);
      const reader = DeferredNoteReader.instances.at(-1)!;
      if (action === "form") await edit("#pd-subro-carrier", "New carrier");
      if (action === "row")
        await edit('[aria-label="Line 1 description"]', "Manual edited row");
      if (action === "note")
        await edit("#pd-subro-reviewNote", "Typed current note");
      if (action === "clear") await click("pd-subro-note-clear");
      if (action === "source-mode")
        await edit("#pd-subro-source-mode", "manual");
      if (action === "source-edit")
        await edit("#pd-subro-manual-source", "Edited complete source");
      if (action === "source-file") await upload();
      if (action === "source-clear")
        await act(async () => {
          Array.from(container.querySelectorAll("button"))
            .find(node => node.textContent === "Clear source")!
            .click();
        });
      if (action === "invalid-drop")
        await transferNote("drop", "", [], ["text/html"]);
      const currentNote = noteValue();
      expect(reader.aborted).toBe(true);
      await act(async () => reader.finish("Stale note must not overwrite"));
      expect(noteValue()).toBe(currentNote);
      expect(container.querySelectorAll("[data-line-id]")).toHaveLength(1);
      expect(mocks.mutate).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain(
        "Reading local coverage note"
      );
    }
  );
  it("retires note reads on unmount even if a stale reader later fires load", async () => {
    vi.stubGlobal("FileReader", DeferredNoteReader);
    await mount();
    await browseNote([noteFile()]);
    const reader = DeferredNoteReader.instances[0];
    const count = onDraftChange.mock.calls.length;
    await act(async () => root.unmount());
    expect(reader.aborted).toBe(true);
    await act(async () => reader.finish("Unmounted coverage note"));
    expect(onDraftChange.mock.calls.length).toBe(count);
    expect(mocks.mutate).not.toHaveBeenCalled();
    root = createRoot(container);
  });
});

describe("rendered pending coverage matching", () => {
  it("requires a nonempty note and source, supports zero lines, and keeps the result pending until reviewed Apply", async () => {
    await mount();
    expect(button("pd-subro-coverage").textContent).toBe(
      "Match coverage note to repairs with Claude"
    );
    expect(button("pd-subro-coverage").disabled).toBe(true);
    await edit("#pd-subro-reviewNote", "Cover bumper. Do not cover hood.");
    expect(button("pd-subro-coverage").disabled).toBe(true);
    await manualSource();
    await edit("#pd-subro-instructions", "Keep separate manual instructions.");
    mocks.mutate.mockResolvedValue(coverageProposal());
    await click("pd-subro-coverage");
    expect(mocks.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "coverage",
        reviewNote: "Cover bumper. Do not cover hood.",
        instructions: "Keep separate manual instructions.",
        manualSource: "Synthetic bumper and hood repair estimate",
        lines: [],
      })
    );
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(0);
    expect(el('[aria-label="Pending AI proposal"]').textContent).toContain(
      "Not covered — excluded from payment"
    );
    expect(button("pd-subro-apply").disabled).toBe(true);
    await click("pd-subro-apply");
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(0);
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(container.querySelectorAll("[data-line-id]")).toHaveLength(2);
    expect(el<HTMLInputElement>('[aria-label="Line 2 supported"]').value).toBe(
      "0.00"
    );
    expect(el<HTMLInputElement>('[aria-label="Line 2 demanded"]').value).toBe(
      "50.00"
    );
    expect(el("#pd-subro-coverage-summary").textContent).toContain(
      "Covered 1 · Excluded 1 · Unresolved 0"
    );
    expect(el('[aria-label="Exact cent totals"]').textContent).toContain(
      "Demanded $150.01"
    );
    expect(el('[aria-label="Exact cent totals"]').textContent).toContain(
      "Supported $100.01"
    );
    expect(button("pd-subro-final").disabled).toBe(true);
  });
  it("sends existing lines and source upload, preserves manual overrides, and never deletes omitted demand rows on coverage Apply", async () => {
    await mount({ initialDraft: completeDraft() });
    await upload();
    await edit(
      '[aria-label="Line 1 exact reason"]',
      "Handler manual reason survives"
    );
    mocks.mutate.mockResolvedValue({
      ...coverageProposal(),
      lines: [coverageProposal().lines[1]],
    });
    await click("pd-subro-coverage");
    expect(mocks.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "coverage",
        upload: expect.objectContaining({ fileName: "demand.pdf" }),
        lines: [
          expect.objectContaining({
            id: "L1",
            decisionSource: "manual",
            reason: "Handler manual reason survives",
          }),
        ],
      })
    );
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(savedDraft().lines).toHaveLength(2);
    expect(
      savedDraft().lines.find((row: { id: string }) => row.id === "L1")
    ).toEqual(
      expect.objectContaining({
        decision: "allow",
        supported: "100.01",
        demanded: "100.01",
        reason: "Handler manual reason survives",
        decisionSource: "manual",
      })
    );
  });
  it("exclude always sets zero, Allow undoes it to full demand, and actual row edits mark a manual override", async () => {
    await mount();
    await applyCoverage();
    await edit('[aria-label="Line 2 decision"]', "allow");
    expect(el<HTMLInputElement>('[aria-label="Line 2 supported"]').value).toBe(
      "50.00"
    );
    expect(savedDraft().lines[1].decisionSource).toBe("manual");
    await edit('[aria-label="Line 2 decision"]', "exclude");
    await edit('[aria-label="Line 2 supported"]', "49.00");
    await edit('[aria-label="Line 2 demanded"]', "60.00");
    expect(el<HTMLInputElement>('[aria-label="Line 2 supported"]').value).toBe(
      "0.00"
    );
    expect(el<HTMLInputElement>('[aria-label="Line 2 demanded"]').value).toBe(
      "60.00"
    );
    await edit('[aria-label="Line 2 decision"]', "allow");
    expect(el<HTMLInputElement>('[aria-label="Line 2 supported"]').value).toBe(
      "60.00"
    );
    await edit('[aria-label="Line 1 evidence"]', "Handler evidence override");
    expect(savedDraft().lines[0].decisionSource).toBe("manual");
  });
  it("note edits retire note-derived decisions and confirmation while preserving manually touched rows and invalidating pending/authority", async () => {
    await mount();
    await applyCoverage();
    await edit('[aria-label="Line 1 exact reason"]', "Manual exact reason");
    await act(async () =>
      el<HTMLInputElement>('[aria-label="Line 2 evidence confirmed"]').click()
    );
    expect(
      el<HTMLInputElement>('[aria-label="Line 2 evidence confirmed"]').checked
    ).toBe(true);
    await click("pd-subro-handler-reviewed");
    await click("pd-subro-authority");
    await click("pd-subro-payment-confirmed");
    await click("pd-subro-coverage");
    expect(container.querySelector("#pd-subro-apply")).not.toBeNull();
    await edit(
      "#pd-subro-reviewNote",
      "Cover rear bumper. Hood must be reviewed."
    );
    expect(container.querySelector("#pd-subro-apply")).toBeNull();
    expect(savedDraft().lines[0]).toEqual(
      expect.objectContaining({
        decision: "allow",
        supported: "100.01",
        reason: "Manual exact reason",
        decisionSource: "manual",
      })
    );
    expect(savedDraft().lines[1]).toEqual(
      expect.objectContaining({
        decision: "needs_review",
        demanded: "50.00",
        supported: "50.00",
        reason: "",
        evidence: "",
        aiReasoning: "",
        evidenceConfirmed: false,
        decisionSource: "coverage_note",
      })
    );
    expect(el<HTMLInputElement>("#pd-subro-handler-reviewed").checked).toBe(
      false
    );
    expect(el<HTMLInputElement>("#pd-subro-authority").checked).toBe(false);
    expect(el<HTMLInputElement>("#pd-subro-payment-confirmed").checked).toBe(
      false
    );
    expect(
      el<HTMLInputElement>('[aria-label="Line 2 evidence confirmed"]').checked
    ).toBe(false);
    expect(button("pd-subro-final").disabled).toBe(true);
    expect(el("#pd-subro-coverage-summary").textContent).toContain(
      "Covered 1 · Excluded 0 · Unresolved 1"
    );
  });
  it("evidence confirmation alone stays coverage_note so re-review may refresh classification", async () => {
    await mount();
    await applyCoverage();
    await act(async () =>
      el<HTMLInputElement>('[aria-label="Line 2 evidence confirmed"]').click()
    );
    expect(savedDraft().lines[1].decisionSource).toBe("coverage_note");
    const refreshed = coverageProposal();
    refreshed.lines[1] = {
      ...refreshed.lines[1],
      decision: "allow",
      supported: "50.00",
      reason: "Refreshed note classification",
    };
    mocks.mutate.mockResolvedValue(refreshed);
    await click("pd-subro-coverage");
    expect(mocks.mutate.mock.calls.at(-1)![0].lines[1]).toEqual(
      expect.objectContaining({
        evidenceConfirmed: true,
        decisionSource: "coverage_note",
      })
    );
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(savedDraft().lines[1]).toEqual(
      expect.objectContaining({
        decision: "allow",
        supported: "50.00",
        reason: "Refreshed note classification",
        decisionSource: "coverage_note",
      })
    );
    expect(
      el<HTMLInputElement>('[aria-label="Line 2 evidence confirmed"]').checked
    ).toBe(false);
  });
  it("a re-match cannot overwrite manual exclusions or allowances and preserves all original source amounts", async () => {
    await mount();
    await applyCoverage();
    await edit('[aria-label="Line 1 decision"]', "exclude");
    await edit('[aria-label="Line 1 exact reason"]', "Manual exclusion reason");
    await edit(
      '[aria-label="Line 1 evidence"]',
      "Verified manual source evidence"
    );
    await edit('[aria-label="Line 2 decision"]', "allow");
    await edit(
      "#pd-subro-reviewNote",
      "Cover bumper. Do not cover hood. Updated note."
    );
    await click("pd-subro-coverage");
    await click("pd-subro-proposal-reviewed");
    await click("pd-subro-apply");
    expect(savedDraft().lines[0]).toEqual(
      expect.objectContaining({
        description: "Fictional bumper repair",
        demanded: "100.01",
        supported: "0.00",
        sourcePage: "1",
        decision: "exclude",
        decisionSource: "manual",
        reason: "Manual exclusion reason",
        evidence: "Verified manual source evidence",
      })
    );
    expect(savedDraft().lines[1]).toEqual(
      expect.objectContaining({
        demanded: "50.00",
        supported: "50.00",
        decision: "allow",
        decisionSource: "manual",
      })
    );
    expect(el('[aria-label="Exact cent totals"]').textContent).toContain(
      "Demanded $150.01"
    );
  });
  it("a note change clears actual evidence confirmation and pending-payment preview but retains an old manual decided row", async () => {
    await mount({ initialDraft: completeDraft() });
    await click("pd-subro-handler-reviewed");
    await click("pd-subro-draft");
    expect(
      container.querySelector('[aria-label="Subrogation letter preview"]')
    ).not.toBeNull();
    await edit("#pd-subro-reviewNote", "New exact coverage note");
    expect(
      container.querySelector('[aria-label="Subrogation letter preview"]')
    ).toBeNull();
    expect(savedDraft().lines[0].decision).toBe("allow");
    expect(savedDraft().lines[0].reason).toBe("Allow exactly as instructed.");
  });
  it("keeps all coverage request/run/edit/unmount fences and retires pending local note reads when matching starts", async () => {
    vi.stubGlobal("FileReader", DeferredNoteReader);
    const resolvers: ((value: PdSubroProposal) => void)[] = [];
    mocks.mutate.mockImplementation(
      () => new Promise(done => resolvers.push(done))
    );
    await mount();
    await manualSource();
    await edit("#pd-subro-reviewNote", "Cover bumper. Do not cover hood.");
    await browseNote([noteFile()]);
    const reader = DeferredNoteReader.instances[0];
    await click("pd-subro-coverage");
    expect(reader.aborted).toBe(true);
    await act(async () => reader.finish("Stale imported note"));
    expect(noteValue()).toBe("Cover bumper. Do not cover hood.");
    await click("pd-subro-coverage");
    await act(async () => resolvers[1](coverageProposal()));
    await act(async () => resolvers[0](proposal("Obsolete coverage result")));
    expect(container.textContent).not.toContain("Obsolete coverage result");
    await click("pd-subro-coverage");
    await edit("#pd-subro-reviewNote", "Edited current coverage note");
    await act(async () => resolvers[2](proposal("Stale note result")));
    expect(container.textContent).not.toContain("Stale note result");
    await click("pd-subro-coverage");
    const count = onDraftChange.mock.calls.length;
    await act(async () => root.unmount());
    await act(async () => resolvers[3](coverageProposal()));
    expect(onDraftChange.mock.calls.length).toBe(count);
    root = createRoot(container);
  });
});
