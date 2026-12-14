// @vitest-environment happy-dom
import React, { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyAttachments, initialTLDraft, type AvowDocument } from "@shared/avowprint";

// All data is synthetic. fetch is always mocked; the upload body contains a tiny
// in-memory test file, not a real document or customer data.
const mocks = vi.hoisted(() => ({
  data: null as AvowDocument | null,
  fetched: true,
  query: vi.fn(),
  save: vi.fn(),
  generate: vi.fn(),
  refetch: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowprint: {
      get: {
        useQuery: (input: unknown, options: unknown) => {
          mocks.query(input, options);
          return {
            data: mocks.data,
            isSuccess: true,
            isFetchedAfterMount: mocks.fetched,
            error: null,
            refetch: mocks.refetch,
          };
        },
      },
      save: { useMutation: () => ({ mutateAsync: mocks.save }) },
      generate: { useMutation: () => ({ mutateAsync: mocks.generate }) },
    },
  },
}));
import { useAvowDocument } from "./useAvowDocument";
import { AvowRecipients } from "./AvowSigningPanel";
import { workspaceDraftSchema, validateSigningFields } from "@shared/avowprint";

const ID = "11111111-1111-4111-8111-111111111111";
function sample(): AvowDocument {
  return {
    id: ID,
    avowId: "AVOW-SYNTHETIC",
    kind: "standalone",
    title: "Synthetic original",
    claimNumber: null,
    revision: 4,
    status: "draft",
    draft: {
      tl: null,
      recipients: [],
      fields: [],
      routing: "sequential",
      attachments: { ...emptyAttachments(), document: ["original"] },
    },
    assets: [
      {
        id: "original",
        slot: "document",
        filename: "synthetic-original.pdf",
        mimeType: "application/pdf",
        size: 10,
        pages: 1,
        sha256: "a".repeat(64),
        url: "/api/avowprint/artifacts/original",
        createdAt: 0,
      },
    ],
    versions: [],
    currentVersion: null,
    events: [],
    createdAt: 0,
    updatedAt: 1,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let root: Root;
let container: HTMLDivElement;
let state: ReturnType<typeof useAvowDocument>;
let mounted: boolean;
function Harness({ initialDocument }: { initialDocument?: AvowDocument }) {
  state = useAvowDocument(ID, initialDocument);
  return <div>{state.title}{state.draft && <AvowRecipients draft={state.draft} onChange={state.change} disabled={state.busy} />}</div>;
}
async function render(strict = false, key = "initial", initialDocument?: AvowDocument) {
  await act(async () =>
    root.render(
      strict ? (
        <StrictMode>
          <Harness key={key} initialDocument={initialDocument} />
        </StrictMode>
      ) : (
        <Harness key={key} initialDocument={initialDocument} />
      )
    )
  );
  mounted = true;
}
async function unmount() {
  await act(async () => root.unmount());
  mounted = false;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.data = sample();
  mocks.fetched = true;
  mocks.fetch.mockRejectedValue(new Error("Unexpected synthetic network call"));
  mocks.refetch.mockResolvedValue({ data: mocks.data });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = true;
});
afterEach(async () => {
  if (mounted) await unmount();
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useAvowDocument operation safety", () => {
  it.each([undefined, {}, { finalizeFields: false }])("omits finalizeFields from the exact default generation payload with options %j", async options => {
    await render();
    mocks.generate.mockResolvedValueOnce({ ...sample(), revision: 5 });
    await act(async () => { await state.generate(options); });
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4 });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("forwards finalizeFields true only when explicitly requested, after saving the pending fields", async () => {
    mocks.data!.kind = "total_loss";
    mocks.data!.draft.tl = initialTLDraft("2026-12-01");
    await render();
    await act(async () => state.change(previous => ({ ...previous, routing: "parallel" })));
    const saved = { ...mocks.data!, revision: 5, draft: structuredClone(state.draft!) };
    mocks.save.mockResolvedValueOnce(saved);
    mocks.generate.mockResolvedValueOnce({ ...saved, revision: 6 });
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("No browser preference allowed"); });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("No browser preference allowed"); });
    await act(async () => { await state.generate({ finalizeFields: true }); });
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5, finalizeFields: true });
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(getItem).not.toHaveBeenCalled(); expect(setItem).not.toHaveBeenCalled();
    expect(state.error).toBeNull();
  });

  it("creates a blank recipient in the actual UI, saves/uploads/previews unchanged, then reloads partial contacts and invalidates review on correction", async () => {
    await render();
    await act(async () => { Array.from(container.querySelectorAll("button")).find(button => button.textContent?.includes("Add recipient"))!.click(); });
    const blank = structuredClone(state.draft!);
    expect(blank.recipients).toHaveLength(1);
    expect(blank.recipients[0]).toMatchObject({ name: "", email: "", role: "signer", authentication: "email" });
    expect(container.textContent).toContain("Recipient 1: Enter a full name");
    mocks.save.mockImplementation(async input => ({ ...sample(), draft: workspaceDraftSchema.parse(input.draft), revision: input.revision + 1 }));
    const uploaded = { ...sample(), revision: 6, draft: blank };
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => uploaded });
    await act(async () => { await state.upload("document", [new File(["synthetic"], "synthetic.pdf", { type: "application/pdf" })]); });
    expect(mocks.save.mock.calls[0][0].draft).toEqual(blank);
    expect(state.draft).toEqual(blank); expect(state.error).toBeNull();
    const version = { id: "33333333-3333-4333-8333-333333333333", number: 1, sha256: "a".repeat(64), size: 10, pages: 1, filename: "synthetic.pdf", url: "/api/avowprint/artifacts/frozen", revision: 7, createdAt: 1, build: "synthetic" };
    mocks.generate.mockResolvedValueOnce({ ...uploaded, revision: 7, status: "preview_ready", versions: [version], currentVersion: version });
    await act(async () => { await state.generate(); state.setReviewedId(version.id); });
    expect(state.error).toBeNull(); expect(state.draft).toEqual(blank); expect(state.isCurrentReview(version.id)).toBe(true);
    expect(validateSigningFields(state.draft!.recipients, state.draft!.fields, 1).join(" ")).toContain("Recipient 1: Enter a valid email");
    await act(async () => state.change(previous => ({ ...previous, recipients: previous.recipients.map(r => ({ ...r, name: "  Synthetic partial  ", email: "synthetic@" })) })));
    expect(state.isCurrentReview(version.id)).toBe(false);
    const partial = structuredClone(state.draft!);
    await act(async () => { await state.save(); });
    mocks.refetch.mockResolvedValueOnce({ data: { ...sample(), revision: 8, draft: workspaceDraftSchema.parse(partial) } });
    await act(async () => { await state.reload(); });
    expect(state.draft).toEqual(partial); expect(state.draft!.recipients[0].name).toBe("  Synthetic partial  ");
    expect(state.error).toBeNull(); expect(blank.recipients[0].email).toBe("");
  });

  it("reports unsupported draft recipient settings as a numbered friendly message without raw Zod JSON or network writes", async () => {
    await render();
    await act(async () => state.change(previous => ({ ...previous, recipients: [{ id: "bad", name: "Synthetic", email: "synthetic@", role: "signer", order: 1, authentication: "sms" as any }] })));
    await act(async () => { await state.generate(); });
    expect(state.error).toContain("Recipient 1:"); expect(state.error).toContain("email-link authentication");
    expect(state.error).not.toMatch(/\"code\"|\"path\"|invalid_value/);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    expect(state.draft!.recipients[0].email).toBe("synthetic@"); expect(state.dirty).toBe(true);
  });

  it("saves dirty draft/title first, uploads multipart with the resulting revision, and keeps original source metadata", async () => {
    await render();
    const original = structuredClone(state.document!);
    await act(async () => {
      state.changeTitle("Synthetic edited title");
      state.changeClaim("SYNTHETIC-CLAIM");
      state.change(previous => ({ ...previous, routing: "parallel" }));
    });
    const draft = structuredClone(state.draft!);
    const saved = {
      ...original,
      revision: 5,
      title: "Synthetic edited title",
      claimNumber: "SYNTHETIC-CLAIM",
      draft,
    };
    const saveGate = deferred<AvowDocument>();
    const uploadGate = deferred<Response>();
    mocks.save.mockReturnValueOnce(saveGate.promise);
    mocks.fetch.mockReturnValueOnce(uploadGate.promise);
    const file = new File(
      ["synthetic-placeholder-not-a-pdf"],
      "synthetic-replacement.pdf",
      { type: "application/pdf" }
    );
    let operation!: Promise<void>;
    await act(async () => {
      operation = state.upload("document", [file]);
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledWith({
      id: ID,
      revision: 4,
      draft,
      title: saved.title,
      claimNumber: saved.claimNumber,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(state.busy).toBe(true);
    // The required CAS save can be slow. Do not leave a dropped upload without
    // truthful feedback while waiting, or pretend any bytes are already sent.
    expect(state.uploadProgress).toEqual({ phase: "preparing", uploadedBytes: 0, totalBytes: file.size });
    await act(async () => saveGate.resolve(saved));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toBe(`/api/avowprint/documents/${ID}/assets`);
    expect(options).toMatchObject({
      method: "POST",
      credentials: "same-origin",
    });
    expect(options.body).toBeInstanceOf(FormData);
    const body = options.body as FormData;
    expect(body.get("slot")).toBe("document");
    expect(body.get("revision")).toBe("5");
    expect(body.getAll("files")).toHaveLength(1);
    expect((body.get("files") as File).name).toBe(file.name);
    const uploaded = {
      ...saved,
      revision: 6,
      assets: [
        ...original.assets,
        { ...original.assets[0], id: "replacement", filename: file.name },
      ],
      draft: {
        ...draft,
        attachments: { ...draft.attachments, document: ["replacement"] },
      },
    };
    await act(async () => {
      uploadGate.resolve({ ok: true, json: async () => uploaded } as Response);
      await operation;
    });
    expect(state.document?.assets).toEqual(uploaded.assets);
    expect(state.document?.assets[0]).toEqual(original.assets[0]);
    expect(state.draft?.attachments.document).toEqual(["replacement"]);
    expect(state.dirty).toBe(false);
    expect(state.busy).toBe(false);
    expect(state.uploadProgress).toBeNull();
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.refetch).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(original.assets).toHaveLength(1);
  });

  it("locks overlapping operations and edits, then preserves dirty input/review invalidation on a CAS failure", async () => {
    const versionId = "33333333-3333-4333-8333-333333333333";
    mocks.data!.currentVersion = {
      id: versionId,
      number: 1,
      sha256: "a".repeat(64),
      size: 10,
      pages: 1,
      filename: "synthetic.pdf",
      url: "/api/avowprint/artifacts/frozen",
      revision: 4,
      createdAt: 1,
      build: "synthetic",
    };
    await render();
    await act(async () => {
      state.setReviewedId(versionId);
      expect(state.isCurrentReview(versionId)).toBe(true);
      state.change(previous => ({ ...previous }));
      expect(state.isCurrentReview(versionId)).toBe(false);
      state.setReviewedId(versionId);
      state.changeClaim("SYNTHETIC-CLAIM");
      expect(state.isCurrentReview(versionId)).toBe(false);
      state.changeClaim("");
      state.setReviewedId(versionId);
      expect(state.isCurrentReview(versionId)).toBe(true);
      state.changeTitle("Synthetic unsaved");
      expect(state.isCurrentReview(versionId)).toBe(false);
    });
    expect(state.reviewedId).toBeNull();
    const gate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(gate.promise);
    let first!: ReturnType<typeof state.save>;
    await act(async () => {
      first = state.save();
      void state.save();
      void state.generate();
      state.changeTitle("Must be ignored while saving");
      state.change(previous => ({ ...previous, routing: "parallel" }));
    });
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(state.busy).toBe(true);
    expect(state.title).toBe("Synthetic unsaved");
    expect(state.draft!.routing).toBe("sequential");
    await act(async () => {
      gate.reject(new Error("Synthetic revision conflict"));
      await first;
    });
    expect(state.error).toBe("Synthetic revision conflict");
    expect(state.title).toBe("Synthetic unsaved");
    expect(state.document!.revision).toBe(4);
    expect(state.dirty).toBe(true);
    expect(state.busy).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("ignores stale background query updates and old unmounted generation responses resolved after a new view", async () => {
    await render();
    mocks.data = {
      ...sample(),
      revision: 99,
      title: "Out-of-order cached query",
    };
    await render();
    expect(state.document!.revision).toBe(4);
    expect(state.title).toBe("Synthetic original");
    const gate = deferred<AvowDocument>();
    mocks.generate.mockReturnValueOnce(gate.promise);
    let operation!: ReturnType<typeof state.generate>;
    await act(async () => {
      operation = state.generate();
    });
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4 });
    mocks.data = { ...sample(), revision: 6, title: "New view document" };
    await render(false, "new-view");
    const newState = state;
    await act(async () => {
      gate.resolve({ ...sample(), revision: 100, title: "Retired mutation" });
      await operation;
    });
    expect(state).toBe(newState);
    expect(state.title).toBe("New view document");
    expect(state.document!.revision).toBe(6);
    expect(state.busy).toBe(false);
    expect(state.error).toBeNull();
    const retired = state;
    await unmount();
    await retired.save();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("does not upload after an unmounted pending save and ignores an in-flight multipart response after retirement", async () => {
    await render();
    await act(async () => state.changeTitle("Synthetic pending upload"));
    const saveGate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(saveGate.promise);
    const file = new File(["synthetic"], "synthetic.pdf", {
      type: "application/pdf",
    });
    let operation!: Promise<void>;
    await act(async () => {
      operation = state.upload("document", [file]);
    });
    await render(false, "new-after-save");
    await act(async () => {
      saveGate.resolve({
        ...sample(),
        revision: 5,
        title: "Retired saved title",
      });
      await operation;
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(state.title).toBe("Synthetic original");
    const uploadGate = deferred<Response>();
    mocks.fetch.mockReturnValueOnce(uploadGate.promise);
    await act(async () => {
      operation = state.upload("document", [file]);
    });
    mocks.data = { ...sample(), title: "Latest active view" };
    await render(false, "new-after-upload");
    await act(async () => {
      uploadGate.resolve({
        ok: true,
        json: async () => ({
          ...sample(),
          revision: 99,
          title: "Retired upload title",
        }),
      } as Response);
      await operation;
    });
    expect(state.title).toBe("Latest active view");
    expect(state.document!.revision).toBe(4);
    expect(state.busy).toBe(false);
  });

  it("survives StrictMode effect cleanup/restart, waits for a post-mount fetch, and cleans the dirty beforeunload guard", async () => {
    mocks.fetched = false;
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    await render(true);
    expect(state.document).toBeNull();
    expect(state.title).toBe("");
    mocks.fetched = true;
    await render(true);
    expect(state.title).toBe("Synthetic original");
    await act(async () => state.changeTitle("Synthetic StrictMode edit"));
    const unloadCall = add.mock.calls.find(
      ([name]) => name === "beforeunload"
    )!;
    expect(unloadCall).toBeTruthy();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    mocks.save.mockResolvedValueOnce({
      ...sample(),
      revision: 5,
      title: "Synthetic StrictMode edit",
    });
    await act(async () => {
      await state.save();
    });
    expect(state.document!.revision).toBe(5);
    expect(state.dirty).toBe(false);
    expect(state.busy).toBe(false);
    expect(
      remove.mock.calls.some(
        ([name, listener]) =>
          name === "beforeunload" && listener === unloadCall[1]
      )
    ).toBe(true);
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("retains source selection and reports upload failure with throwOnError=%s", async throwOnError => {
    await render();
    const before = structuredClone(state.document!);
    mocks.fetch.mockResolvedValueOnce({ ok: false, json: async () => ({ message: "Synthetic source upload failed" }) });
    let caught: unknown;
    await act(async () => {
      try {
        await state.upload("document", [new File(["synthetic"], "synthetic.pdf", { type: "application/pdf" })], { throwOnError });
      } catch (error) { caught = error; }
    });
    expect(state.error).toBe("Synthetic source upload failed");
    expect(state.document).toEqual(before);
    expect(state.draft!.attachments).toEqual(before.draft.attachments);
    expect(state.busy).toBe(false);
    if (throwOnError) expect((caught as Error).message).toBe("Synthetic source upload failed");
    else expect(caught).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });
});

describe("shared upload transport hook regressions", () => {
  it("keeps retained sources and clears processing state after a single uncertain HTML gateway failure", async () => {
    await render(); const original = structuredClone(state.document!); const gate = deferred<Response>();
    mocks.fetch.mockReturnValueOnce(gate.promise); const file = new File(["synthetic"], "synthetic.pdf", { type: "application/pdf" });
    let operation!: Promise<void>, caught: unknown;
    await act(async () => { operation = state.upload("document", [file], { append: true, throwOnError: true }).catch(error => { caught = error; }); });
    expect(state.busy).toBe(true); expect(state.uploadProgress).toMatchObject({ phase: "uploading", totalBytes: 9, uploadedBytes: 0 });
    await act(async () => { await state.upload("document", [file]); }); expect(mocks.fetch).toHaveBeenCalledOnce();
    await act(async () => { gate.resolve({ ok: false, status: 500, json: async () => { throw new SyntaxError("Unexpected token <, <!html> not JSON"); } } as unknown as Response); await operation; });
    expect(state.error).toContain("unreadable response (HTTP 500)"); expect(state.error).not.toMatch(/Unexpected token|<!html>/);
    expect((caught as Error).message).toBe(state.error); expect(state.document).toEqual(original); expect(state.draft!.attachments).toEqual(original.draft.attachments);
    expect(state.busy).toBe(false); expect(state.uploadProgress).toBeNull(); expect(mocks.fetch).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled();
  });
});

describe("total-loss money review freshness", () => {
  it("invalidates a previously reviewed Send version immediately when adjustments change", async () => {
    const versionId = "33333333-3333-4333-8333-333333333333";
    mocks.data!.kind = "total_loss";
    mocks.data!.draft.tl = { ...initialTLDraft("2026-12-01"), adjustedValue: "100", taxRate: "0", dmvFee: "0" };
    mocks.data!.currentVersion = { id: versionId, number: 1, sha256: "a".repeat(64), size: 10, pages: 7, filename: "synthetic.pdf", url: "/api/avowprint/artifacts/frozen", revision: 4, createdAt: 1, build: "synthetic" };
    const frozen = structuredClone(mocks.data!);
    await render();
    await act(async () => state.setReviewedId(versionId));
    expect(state.isCurrentReview(versionId)).toBe(true);
    await act(async () => {
      state.change(previous => ({ ...previous, tl: { ...previous.tl!, settlementAdjustments: [{ id: "separate", label: "Separate payment", type: "addition", amount: "1.00" }] } }));
      expect(state.isCurrentReview(versionId)).toBe(false);
    });
    expect(state.reviewedId).toBeNull();
    expect(state.dirty).toBe(true);
    expect(state.document).toEqual(frozen);
    expect(state.draft!.tl!.settlementAdjustments).toHaveLength(1);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});


describe("explicit document append transport", () => {
  it.each([true, false, undefined])("sends append only when explicitly supplied: %s", async append => {
    await render();
    const current = sample();
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ ...current, revision: 5 }) });
    const files = [new File(["one"], "one.pdf", { type: "application/pdf" }), new File(["two"], "two.pdf", { type: "application/pdf" })];
    await act(async () => { await state.upload("document", files, append === undefined ? undefined : { append }); });
    const options = mocks.fetch.mock.calls[0][1];
    expect(options.credentials).toBe("same-origin");
    expect(options.body.get("revision")).toBe("4");
    expect(options.body.get("append")).toBe(append === undefined ? null : String(append));
    expect(options.body.getAll("files").map((file: File) => file.name)).toEqual(["one.pdf", "two.pdf"]);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });
});

describe("explicit fresh same-mount document handoff", () => {
  it("disables the duplicate initial native get, adopts once under StrictMode and never overwrites dirty edits from later props or cached query updates", async () => {
    const initial = { ...sample(), title: "Fresh company admission", revision: 12 };
    mocks.fetched = false;
    await render(true, "handoff", initial);
    expect(state.document).toBe(initial);
    expect(state.title).toBe(initial.title);
    expect(state.dirty).toBe(false);
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false, retry: false }));
    expect(mocks.refetch).not.toHaveBeenCalled();
    await act(async () => { state.changeTitle("Keep unsaved company edits"); state.change(previous => ({ ...previous, routing: "parallel" })); });
    mocks.fetched = true;
    mocks.data = { ...sample(), title: "Unrelated native query cache", revision: 99 };
    await render(true, "handoff", { ...initial, title: "Later company result", revision: 13 });
    expect(state.document).toBe(initial);
    expect(state.title).toBe("Keep unsaved company edits");
    expect(state.draft!.routing).toBe("parallel");
    expect(state.dirty).toBe(true);
    await render(true, "handoff");
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false }));
    expect(state.title).toBe("Keep unsaved company edits");
    expect(mocks.refetch).not.toHaveBeenCalled();
  });

  it("rejects a wrong-ID handoff and ignores a handoff added after mount, retaining the fresh native admission requirement", async () => {
    mocks.fetched = false;
    await render(false, "wrong", { ...sample(), id: "22222222-2222-4222-8222-222222222222", title: "Wrong file" });
    expect(state.document).toBeNull();
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: true }));
    await render(false, "wrong", { ...sample(), title: "Late prop must not grant admission" });
    expect(state.document).toBeNull();
    mocks.fetched = true;
    mocks.data = { ...sample(), title: "Fresh native read" };
    await render(false, "wrong", { ...sample(), title: "Still ignored" });
    expect(state.title).toBe("Fresh native read");
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: true }));
  });

  it.each(["standalone", "total_loss"] as const)("keeps %s native calls enabled and refuses cached data until fetched after mount when no handoff is supplied", async kind => {
    mocks.data = { ...sample(), kind, title: "Cached document must remain hidden" };
    mocks.fetched = false;
    await render();
    expect(state.document).toBeNull();
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: true, retry: false, refetchOnWindowFocus: false }));
    mocks.data = { ...mocks.data, title: "Authorized native response" };
    mocks.fetched = true;
    await render();
    expect(state.title).toBe("Authorized native response");
  });

  it("explicit approved discard performs one delayed native read even with the automatic query disabled, then accepts only that fresh result", async () => {
    const initial = { ...sample(), title: "Company handoff" };
    await render(false, "reload", initial);
    await act(async () => state.changeTitle("Pending local edit"));
    const gate = deferred<{ data: AvowDocument }>();
    mocks.refetch.mockReturnValueOnce(gate.promise);
    let operation!: ReturnType<typeof state.reload>;
    await act(async () => { operation = state.reload({ discardChanges: true }); void state.reload({ discardChanges: true }); });
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(state.busy).toBe(true);
    expect(state.title).toBe("Pending local edit");
    const fresh = { ...sample(), title: "Fresh authorized reload", revision: 17 };
    await act(async () => { gate.resolve({ data: fresh }); await operation; });
    expect(state.document).toBe(fresh);
    expect(state.title).toBe(fresh.title);
    expect(state.dirty).toBe(false);
    expect(state.error).toBeNull();
    expect(mocks.refetch).toHaveBeenCalledOnce();
    await render(false, "reload", { ...initial, title: "Stale input after reload" });
    expect(state.title).toBe(fresh.title);
    expect(mocks.query).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false }));
  });

  it.each(["denied with retained data", "missing response", "wrong ID", "rejected promise"])("fails Reload safely on %s without readopting the initial DTO or replacing edits", async failure => {
    const initial = { ...sample(), title: "Initial authorized company result" };
    await render(false, "failed-reload", initial);
    await act(async () => state.changeTitle("Keep unsaved edits on failure"));
    if (failure === "denied with retained data") mocks.refetch.mockResolvedValueOnce({ data: { ...initial, title: "Stale query data" }, error: new Error("Access no longer available") });
    else if (failure === "missing response") mocks.refetch.mockResolvedValueOnce({ data: undefined });
    else if (failure === "wrong ID") mocks.refetch.mockResolvedValueOnce({ data: { ...sample(), id: "different-document" } });
    else mocks.refetch.mockRejectedValueOnce(new Error("Reload unavailable"));
    await act(async () => { await state.reload(); });
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(state.error).toBeTruthy();
    expect(state.document).toBe(initial);
    expect(state.title).toBe("Keep unsaved edits on failure");
    expect(state.dirty).toBe(true);
    expect(state.busy).toBe(false);
    await render(false, "failed-reload", { ...initial, title: "Must not become fallback" });
    expect(state.title).toBe("Keep unsaved edits on failure");
  });

  it.each(["standalone", "total_loss"] as const)("preserves every %s input through failed Continue save and ordinary status reload, then retries explicitly", async kind => {
    const initial = { ...sample(), kind };
    if (kind === "total_loss") initial.draft.tl = initialTLDraft("2026-12-14");
    mocks.data = initial;
    await render();
    await act(async () => {
      state.changeTitle("Synthetic typed file title");
      state.changeClaim("SYNTHETIC-REFERENCE");
      state.change(previous => ({ ...previous, routing: "parallel", recipients: [{ id: "typed", name: "Synthetic Owner", email: "owner@example.test", role: "signer", order: 1, authentication: "email" }], ...(previous.tl ? { tl: { ...previous.tl, claimantName: "Synthetic Owner", claimNumber: "SYN-123", edits: { release1: "Synthetic manually reviewed wording" } } } : { composition: { body: "Synthetic typed cover" } }) }));
    });
    const typed = structuredClone(state.draft!);
    mocks.save.mockRejectedValueOnce(new Error("Synthetic failed save at Continue"));
    await act(async () => { await state.generate(); });
    expect(state.error).toContain("failed save"); expect(state.draft).toEqual(typed);
    expect(mocks.generate).not.toHaveBeenCalled();
    mocks.refetch.mockResolvedValueOnce({ data: { ...initial, revision: 5 } });
    await act(async () => { await state.reload(); });
    expect(state.document!.revision).toBe(5); expect(state.draft).toEqual(typed);
    expect(state.title).toBe("Synthetic typed file title"); expect(state.claimNumber).toBe("SYNTHETIC-REFERENCE");
    expect(state.dirty).toBe(true); expect(state.recoveryConflict).toBeNull();
    expect(state.recoveryNotice).toContain("inputs were kept"); expect(state.reviewedId).toBeNull();
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    const saved = { ...initial, revision: 6, title: state.title, claimNumber: state.claimNumber, draft: typed };
    mocks.save.mockResolvedValueOnce(saved); mocks.generate.mockResolvedValueOnce({ ...saved, revision: 7 });
    await act(async () => { await state.generate(); });
    expect(mocks.save.mock.calls[1][0]).toMatchObject({ revision: 5, draft: typed, title: "Synthetic typed file title" });
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 6 }); expect(state.draft).toEqual(typed); expect(state.error).toBeNull();
  });

  it("keeps conflicting local inputs and latches fresh concurrent saved changes until an explicit choice, never replaying a write", async () => {
    await render();
    await act(async () => state.changeTitle("My current unsaved title"));
    const fresh = { ...sample(), revision: 9, title: "Other saved title" };
    mocks.refetch.mockResolvedValue({ data: fresh });
    await act(async () => { await state.reload(); });
    expect(state.title).toBe("My current unsaved title"); expect(state.document).toBe(fresh); expect(state.recoveryConflict).toBe(fresh);
    await act(async () => { await state.reload(); await state.generate(); });
    expect(state.recoveryConflict).toBe(fresh); expect(state.error).toContain("changed elsewhere");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    await act(async () => state.resolveRecovery("keep-local"));
    expect(state.title).toBe("My current unsaved title"); expect(state.recoveryConflict).toBeNull(); expect(state.error).toBeNull(); expect(state.dirty).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
    mocks.save.mockResolvedValueOnce({ ...fresh, title: state.title, revision: 10 });
    await act(async () => { await state.save(); });
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ revision: 9, title: "My current unsaved title" }));
  });

  it("adopts reviewed saved inputs only after explicit conflict resolution without saving, uploading or generating", async () => {
    await render();
    await act(async () => state.changeTitle("Unsaved title"));
    const fresh = { ...sample(), title: "Reviewed saved title", revision: 8 };
    mocks.refetch.mockResolvedValueOnce({ data: fresh });
    await act(async () => { await state.reload(); });
    expect(state.title).toBe("Unsaved title");
    await act(async () => state.resolveRecovery("use-saved"));
    expect(state.title).toBe(fresh.title); expect(state.draft).toEqual(fresh.draft); expect(state.dirty).toBe(false);
    expect(state.recoveryConflict).toBeNull(); expect(state.reviewedId).toBeNull();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("recognizes a previously uncertain save already confirmed by the fresh read and never resends it automatically", async () => {
    await render();
    await act(async () => state.changeTitle("Server committed title"));
    mocks.save.mockRejectedValueOnce(new Error("Synthetic response lost"));
    await act(async () => { await state.save(); });
    const fresh = { ...sample(), title: "Server committed title", revision: 5 };
    mocks.refetch.mockResolvedValueOnce({ data: fresh });
    await act(async () => { await state.reload(); });
    expect(state.title).toBe(fresh.title); expect(state.dirty).toBe(false); expect(state.recoveryConflict).toBeNull();
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
