// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyAttachments,
  initialTLDraft,
  type AvowDocument,
  type AvowDraft,
  type AvowField,
} from "@shared/avowprint";
import type { AvowNativeReadiness, AvowRequest } from "@shared/avowprintNative";
import type { TLPacketFormProps } from "@/components/avowprint/TLPacketForm";

// Fictional metadata and in-memory callbacks only. No backend, database, storage,
// real PDFs, emails or network. In particular the preview never auto-reports success.
const mocks = vi.hoisted(() => ({
  user: { id: 1, role: "admin", handlerProfileId: null } as {
    id: number;
    role: string;
    handlerProfileId: number | null;
  } | null,
  loading: false,
  impersonating: false,
  data: null as AvowDocument | null,
  fetched: true,
  list: [] as AvowDocument[],
  listFetched: true,
  history: [] as AvowRequest[],
  historyFetched: true,
  readiness: null as AvowNativeReadiness | null,
  tl: null as TLPacketFormProps | null,
  field: null as {
    fields: AvowField[];
    onChange: (fields: AvowField[]) => void;
  } | null,
  pdf: null as {
    src: string;
    filename: string;
    onFirstPageRendered: () => void;
    onPreviewError: () => void;
  } | null,
  queries: {
    get: vi.fn(),
    list: vi.fn(),
    readiness: vi.fn(),
    requests: vi.fn(),
  },
  save: vi.fn(),
  generate: vi.fn(),
  create: vi.fn(),
  send: vi.fn(),
  setup: vi.fn(),
  void: vi.fn(),
  retry: vi.fn(),
  refetch: vi.fn(),
  invalidate: vi.fn(),
  fetch: vi.fn(),
  open: vi.fn(),
  createPending: false,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user, loading: mocks.loading }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({ isImpersonating: mocks.impersonating }),
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock("wouter", () => ({
  Link: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLocation: () => ["/avowprint", vi.fn()],
  useRoute: () => [false, null],
  useSearch: () => "",
}));
vi.mock("@/components/DocgenPdfPreview", () => ({
  default: (props: NonNullable<typeof mocks.pdf>) => {
    mocks.pdf = props;
    return <div data-testid="pdf-preview" data-src={props.src} />;
  },
}));
vi.mock("@/components/avowprint/TLPacketForm", () => ({
  default: (props: TLPacketFormProps) => {
    mocks.tl = props;
    return <div data-testid="tl-form" />;
  },
}));
vi.mock("@/components/avowprint/AvowFieldEditor", () => ({
  default: (props: NonNullable<typeof mocks.field>) => {
    mocks.field = props;
    return <div data-testid="field-editor" />;
  },
}));
vi.mock("@/lib/trpc", () => {
  const query = (
    key: keyof typeof mocks.queries,
    data: () => unknown,
    fetched: () => boolean = () => true
  ) => ({
    useQuery: (input: unknown, options: unknown) => {
      mocks.queries[key](input, options);
      return {
        data: data(),
        isSuccess: true,
        isFetchedAfterMount: fetched(),
        isLoading: false,
        isFetching: false,
        error: null,
        refetch: mocks.refetch,
      };
    },
  });
  const mutation = (fn: typeof mocks.save, pending = () => false) => ({
    useMutation: () => ({ mutateAsync: fn, isPending: pending() }),
  });
  return {
    trpc: {
      useUtils: () => ({
        avowprintSigning: { requests: { invalidate: mocks.invalidate } },
      }),
      avowprint: {
        get: query(
          "get",
          () => mocks.data,
          () => mocks.fetched
        ),
        list: query(
          "list",
          () => mocks.list,
          () => mocks.listFetched
        ),
        readCccValuation: mutation(vi.fn()),
        save: mutation(mocks.save),
        generate: mutation(mocks.generate),
        create: mutation(mocks.create, () => mocks.createPending),
      },
      avowprintSigning: {
        readiness: query("readiness", () => mocks.readiness),
        requests: query(
          "requests",
          () => mocks.history,
          () => mocks.historyFetched
        ),
        send: mutation(mocks.send),
        initializeSeal: mutation(mocks.setup),
        void: mutation(mocks.void),
        retryDelivery: mutation(mocks.retry),
      },
    },
  };
});
import { AvowWorkspace } from "./AvowPrint";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
function sample(tl = false): AvowDocument {
  const draft: AvowDraft = {
    tl: tl
      ? {
          ...initialTLDraft("2026-12-01"),
          claimantName: "Synthetic Claimant",
          street: "10 Example Street",
          city: "Example City",
          zip: "00000",
          claimantEmail: "claimant@example.invalid",
          salutation: "Sample",
          claimNumber: "SYNTHETIC-123",
          dateOfLoss: "2026-11-01",
          vehicle: "2020 Example Model",
          vin: "1HGCM82633A004352",
          operatorName: "Synthetic Operator",
          adjustedValue: "2557.65",
          taxRate: "6.625",
          unavailable: {
            ccc: "Reviewed unavailable",
            license: "Reviewed unavailable",
            registration: "Reviewed unavailable",
            title: "Reviewed unavailable",
          },
        }
      : null,
    recipients: [
      {
        id: "signer",
        name: "Synthetic Claimant",
        email: "claimant@example.invalid",
        role: "signer",
        order: 1,
        authentication: "email",
      },
    ],
    fields: [
      {
        id: "signature",
        recipientId: "signer",
        type: "signature",
        page: 1,
        x: 10,
        y: 10,
        width: 20,
        height: 5,
        required: true,
        label: "Signature",
      },
    ],
    routing: "sequential",
    attachments: { ...emptyAttachments(), document: tl ? [] : ["original"] },
  };
  const version = {
    id: "33333333-3333-4333-8333-333333333333",
    number: 1,
    sha256: "a".repeat(64),
    size: 100,
    pages: 2,
    filename: "synthetic-frozen.pdf",
    url: "/api/avowprint/artifacts/frozen",
    revision: 4,
    createdAt: 1,
    build: "synthetic",
  };
  return {
    id: ID,
    avowId: "AVOW-SYNTHETIC",
    kind: tl ? "total_loss" : "standalone",
    title: "Synthetic file",
    claimNumber: null,
    revision: 4,
    status: "preview_ready",
    draft,
    assets: [
      {
        id: "original",
        slot: tl ? "license" : "document",
        filename: "synthetic-original.pdf",
        mimeType: "application/pdf",
        size: 100,
        pages: 2,
        sha256: "b".repeat(64),
        url: "/api/avowprint/artifacts/original",
        createdAt: 0,
      },
    ],
    versions: [version],
    currentVersion: version,
    events: [],
    createdAt: 0,
    updatedAt: 1,
  };
}
function request(): AvowRequest {
  const file = mocks.data!;
  return {
    id: OTHER,
    documentId: file.id,
    avowId: "AVOW-SYNTHETIC-REQUEST",
    title: file.title,
    claimNumber: null,
    versionId: file.currentVersion!.id,
    versionNumber: 1,
    sourceSha256: file.currentVersion!.sha256,
    status: "active",
    routing: "sequential",
    recipients: file.draft.recipients.map(r => ({
      ...r,
      status: "invited",
      delivery: "accepted",
    })),
    fields: file.draft.fields,
    events: [],
    createdAt: 1,
    expiresAt: 2,
    trust: "self-issued",
    nextRecipientIds: ["signer"],
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => {
    resolve = r;
  });
  return { promise, resolve };
}
let root: Root;
let container: HTMLDivElement;
let selected: string | null;
const button = (text: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    e => e.textContent?.trim() === text
  )!;
const labelInput = (text: string) =>
  Array.from(container.querySelectorAll("label"))
    .find(e => e.textContent?.startsWith(text))!
    .querySelector<HTMLInputElement>("input")!;
const review = () =>
  container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
async function render(id = selected) {
  selected = id;
  await act(async () =>
    root.render(
      <AvowWorkspace
        kind="standalone"
        id={id}
        onOpen={mocks.open}
        onBack={() => {}}
      />
    )
  );
}
async function click(element: HTMLElement) {
  expect(element).toBeTruthy();
  await act(async () => element.click());
}
async function change(
  element: HTMLInputElement | HTMLSelectElement,
  value: string
) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      element.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(element, value);
    element.dispatchEvent(
      new Event(element.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function readyToSend() {
  await click(button("3 · Review PDF"));
  await act(async () => mocks.pdf!.onFirstPageRendered());
  await click(review());
  expect(button("Send with AvowPrint").disabled).toBe(false);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.user = { id: 1, role: "admin", handlerProfileId: null };
  mocks.loading = false;
  mocks.impersonating = false;
  mocks.data = sample();
  mocks.fetched = true;
  mocks.list = [];
  mocks.listFetched = true;
  mocks.history = [];
  mocks.historyFetched = true;
  mocks.readiness = {
    enabled: true,
    sealReady: true,
    senderReady: true,
    reasons: [],
    trust: "self-issued",
    certificateFingerprint: "synthetic-fingerprint",
  };
  mocks.tl = null;
  mocks.pdf = null;
  mocks.field = null;
  mocks.createPending = false;
  mocks.refetch.mockResolvedValue({ data: mocks.data });
  mocks.invalidate.mockResolvedValue(undefined);
  mocks.send.mockResolvedValue({ avowId: "AVOW-SYNTHETIC-REQUEST" });
  mocks.fetch.mockRejectedValue(new Error("Unexpected synthetic network call"));
  selected = ID;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AvowPrint frozen source review", () => {
  it("disables Generate for incomplete standalone and total-loss drafts, including missing source slots", async () => {
    mocks.data!.draft.attachments.document = [];
    await render();
    expect(button("Generate & preview").disabled).toBe(true);
    mocks.data = { ...sample(true), id: OTHER };
    mocks.data.draft.tl!.claimantName = "";
    await render(OTHER);
    expect(button("Generate & preview").disabled).toBe(true);
    mocks.data = { ...sample(true), id: ID };
    mocks.data.draft.tl!.unavailable.license = "";
    await render(ID);
    expect(button("Generate & preview").disabled).toBe(true);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("sends only the saved exact version/hash after a real preview callback AND explicit review, and reports Gmail acceptance honestly", async () => {
    await render();
    await click(button("3 · Review PDF"));
    expect(mocks.pdf!.src).toBe(mocks.data!.currentVersion!.url);
    expect(mocks.pdf!.filename).toBe("synthetic-frozen.pdf");
    expect(review().disabled).toBe(true);
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(false);
    expect(review().checked).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review());
    await click(button("Send with AvowPrint"));
    expect(mocks.send).not.toHaveBeenCalled();
    await click(button("Send signing request"));
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith({
      id: ID,
      revision: 4,
      versionId: mocks.data!.currentVersion!.id,
      sha256: "a".repeat(64),
    });
    expect(mocks.invalidate).toHaveBeenCalledWith({ documentId: ID });
    mocks.history = [request()];
    await render();
    expect(container.textContent).toContain(
      "Email accepted by Gmail; inbox delivery not confirmed."
    );
    expect(container.textContent).not.toMatch(
      /email delivered|successfully delivered/i
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("revokes review and Send after a PDF error even when this version rendered successfully before", async () => {
    await render();
    await readyToSend();
    await click(button("Send with AvowPrint"));
    const staleSendButton = button("Send signing request");
    await act(async () => {
      mocks.pdf!.onPreviewError();
      staleSendButton.click();
    });
    expect(mocks.send).not.toHaveBeenCalled();
    if (button("Cancel")) await click(button("Cancel"));
    expect(review().checked).toBe(false);
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(false);
    expect(review().checked).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each([
    "wording",
    "amount",
    "recipient",
    "field",
    "attachment",
    "title",
  ] as const)(
    "invalidates reviewed preview immediately after a %s edit",
    async edit => {
      mocks.data = sample(true);
      await render();
      await readyToSend();
      if (edit === "field") {
        await click(button("2 · Place fields"));
        await act(async () =>
          mocks.field!.onChange(mocks.field!.fields.map(f => ({ ...f, x: 11 })))
        );
      } else if (edit === "recipient") {
        await change(labelInput("Full name"), "Synthetic Revised Recipient");
      } else {
        await click(button("1 · Prepare"));
        if (edit === "title")
          await change(labelInput("File title"), "Synthetic Revised Title");
        else
          await act(async () => {
            const p = mocks.tl!;
            if (edit === "attachment")
              p.onAttachmentsChange({
                ...p.attachments,
                license: ["original"],
              });
            else
              p.onChange({
                ...p.value,
                ...(edit === "amount"
                  ? { adjustedValue: "3000.00" }
                  : {
                      edits: { opening: "Synthetic reviewed custom wording" },
                    }),
              });
          });
      }
      expect(button("Send with AvowPrint").disabled).toBe(true);
      expect(container.textContent).toContain("Unsaved changes");
      await click(button("3 · Review PDF"));
      expect(container.textContent).toContain("Your edits are not included");
      expect(review().checked).toBe(false);
      expect(review().disabled).toBe(true);
      await act(async () => mocks.pdf!.onFirstPageRendered());
      expect(button("Send with AvowPrint").disabled).toBe(true);
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it("merges same-tick TL wording and attachment callbacks, preserves originals, then saves CAS before generating the resulting revision/title", async () => {
    mocks.data = sample(true);
    await render();
    const original = structuredClone(mocks.data!);
    await act(async () => {
      const p = mocks.tl!;
      p.onChange({
        ...p.value,
        unavailable: { ...p.value.unavailable, license: "" },
        edits: { opening: "Synthetic new wording" },
      });
      p.onAttachmentsChange({ ...p.attachments, license: ["original"] });
    });
    expect(mocks.tl!.value.edits).toEqual({ opening: "Synthetic new wording" });
    expect(mocks.tl!.value.unavailable.license).toBe("");
    expect(mocks.tl!.attachments.license).toEqual(["original"]);
    await change(labelInput("File title"), "Synthetic updated packet");
    const saved: AvowDocument = {
      ...original,
      revision: 5,
      title: "Synthetic updated packet",
      draft: {
        ...original.draft,
        tl: { ...mocks.tl!.value },
        attachments: { ...mocks.tl!.attachments },
      },
      currentVersion: null,
      status: "draft",
    };
    const freshVersion = {
      ...original.currentVersion!,
      id: OTHER,
      number: 2,
      revision: 5,
      filename: "synthetic-updated.pdf",
      sha256: "c".repeat(64),
      url: "/api/avowprint/artifacts/new-frozen",
    };
    const saveGate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(saveGate.promise);
    mocks.generate.mockResolvedValueOnce({
      ...saved,
      currentVersion: freshVersion,
      versions: [freshVersion, ...original.versions],
      status: "preview_ready",
    });
    await click(button("Generate & preview"));
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledWith({
      id: ID,
      revision: 4,
      title: saved.title,
      claimNumber: null,
      draft: saved.draft,
    });
    expect(mocks.generate).not.toHaveBeenCalled();
    await act(async () => saveGate.resolve(saved));
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
    expect(mocks.pdf!.src).toBe(freshVersion.url);
    expect(review().disabled).toBe(true);
    expect(container.textContent).toContain("Frozen version 2");
    expect(
      container.querySelectorAll('a[href="/api/avowprint/artifacts/frozen"]')
    ).toHaveLength(1);
    await click(button("1 · Prepare"));
    expect(labelInput("File title").value).toBe(saved.title);
    expect(mocks.tl!.assets).toEqual(original.assets);
    expect(mocks.data!.assets).toEqual(original.assets);
  });
});

describe("AvowPrint native account boundary", () => {
  it("offers native seal setup only to an unlinked native admin, never a provider choice or a cross-role field", async () => {
    mocks.readiness = {
      enabled: false,
      sealReady: false,
      senderReady: false,
      reasons: ["Synthetic seal not configured"],
      trust: null,
      certificateFingerprint: null,
    };
    vi.spyOn(window, "confirm").mockReturnValue(true);
    mocks.setup.mockResolvedValue(undefined);
    await render();
    expect(button("Set up native seal")).toBeTruthy();
    expect(container.textContent).not.toMatch(
      /DocuSign|Dropbox Sign|choose.*provider/i
    );
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("Set up native seal"));
    expect(mocks.setup).toHaveBeenCalledTimes(1);
    expect(mocks.setup).toHaveBeenCalledWith({ confirm: true });
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.user = { id: 2, role: "user", handlerProfileId: 9 };
    await render();
    expect(button("Set up native seal")).toBeUndefined();
    const role = Array.from(container.querySelectorAll("label"))
      .find(e => e.textContent?.startsWith("Role"))!
      .querySelector("select")!;
    await change(role, "cc");
    await click(button("2 · Place fields"));
    expect(mocks.field!.fields).toEqual([]);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(container.textContent).toContain("Add at least one signer");
  });

  it("does not adopt cached document/list data before a post-mount fetch, and mounts no queries in Handler View", async () => {
    mocks.fetched = false;
    await render();
    expect(container.textContent).toContain("Opening your saved file");
    expect(container.textContent).not.toContain("Synthetic file");
    mocks.fetched = true;
    await render();
    expect(container.textContent).toContain("AVOW-SYNTHETIC");
    mocks.list = [sample()];
    mocks.listFetched = false;
    await render(null);
    expect(container.textContent).not.toContain("Synthetic file");
    mocks.listFetched = true;
    await render();
    expect(container.textContent).toContain("Synthetic file");
    for (const blocked of ["local-preview", "linked-admin"]) {
      for (const query of Object.values(mocks.queries)) query.mockClear();
      mocks.impersonating = blocked === "local-preview";
      mocks.user = {
        id: 1,
        role: "admin",
        handlerProfileId: blocked === "linked-admin" ? 9 : null,
      };
      await render(ID);
      expect(container.textContent).toContain("Exit Handler View");
      for (const query of Object.values(mocks.queries))
        expect(query).not.toHaveBeenCalled();
      expect(container.textContent).not.toContain("Synthetic file");
    }
  });

  it("does not expose cached signing recipients/history before the post-mount request fetch", async () => {
    mocks.history = [request()];
    mocks.history[0].recipients[0].name = "Private cached recipient";
    mocks.historyFetched = false;
    await render();
    expect(
      container.querySelector('[aria-label="Signing request history"]')!
        .textContent
    ).not.toContain("Private cached recipient");
    mocks.historyFetched = true;
    await render();
    expect(
      container.querySelector('[aria-label="Signing request history"]')!
        .textContent
    ).toContain("Private cached recipient");
  });

  it("locks same-tick New file double submits and ignores a pending create retired by Handler View", async () => {
    await render(null);
    const gate = deferred<AvowDocument>();
    mocks.create.mockReturnValueOnce(gate.promise);
    await act(async () => {
      button("New signing document").click();
      button("New signing document").click();
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith({ kind: "standalone" });
    mocks.createPending = true;
    await render();
    expect(button("Creating…").disabled).toBe(true);
    mocks.impersonating = true;
    await render();
    await act(async () => gate.resolve(sample()));
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("retires pending saves across account, Handler View and file switches instead of adopting old mutations", async () => {
    for (const boundary of ["account", "handler", "file"]) {
      mocks.impersonating = false;
      mocks.user = { id: 1, role: "admin", handlerProfileId: null };
      mocks.data = sample();
      await render(ID);
      await change(labelInput("File title"), "Old pending mutation");
      const gate = deferred<AvowDocument>();
      mocks.save.mockReturnValueOnce(gate.promise);
      await click(button("Save file"));
      mocks.data = {
        ...sample(),
        id: boundary === "file" ? OTHER : ID,
        title: `New ${boundary} document`,
      };
      if (boundary === "account")
        mocks.user = { id: 2, role: "user", handlerProfileId: null };
      if (boundary === "handler") mocks.impersonating = true;
      await render(boundary === "file" ? OTHER : ID);
      await act(async () =>
        gate.resolve({
          ...sample(),
          revision: 99,
          title: "Retired response must never appear",
        })
      );
      expect(container.textContent).not.toContain(
        "Retired response must never appear"
      );
      if (boundary !== "handler")
        expect(labelInput("File title").value).toBe(`New ${boundary} document`);
      await render(null);
    }
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
