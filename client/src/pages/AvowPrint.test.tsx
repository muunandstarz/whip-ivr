// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyAttachments,
  initialTLDraft,
  syncTLOwnerRecipients,
  type AvowDocument,
  type AvowDraft,
  type AvowField,
} from "@shared/avowprint";
import { syncTLHandlerCopyRecipients } from "@shared/tlHandlerCopies";
import type { AvowNativeReadiness, AvowRequest } from "@shared/avowprintNative";
import type { TLPacketFormProps } from "@/components/avowprint/TLPacketForm";
import type { AvowFieldSizeValidation } from "@shared/avowprintFieldSize";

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
  routeId: null as string | null,
  search: "",
  navigate: vi.fn(),
  data: null as AvowDocument | null,
  fetched: true,
  getError: null as Error | null,
  list: [] as AvowDocument[],
  listFetched: true,
  history: [] as AvowRequest[],
  historyFetched: true,
  historyError: null as Error | null,
  readiness: null as AvowNativeReadiness | null,
  tl: null as TLPacketFormProps | null,
  field: null as {
    src: string;
    fields: AvowField[];
    recipients: AvowDraft["recipients"];
    onChange: (fields: AvowField[]) => void;
    onSizeValidation?: (state: AvowFieldSizeValidation) => void;
    disabled: boolean;
    suggestFields?: boolean;
    companyWorkspace?: boolean;
    selectedRecipientId?: string;
    onSelectedRecipientChange?: (id: string) => void;
  } | null,
  pdf: null as {
    src: string;
    filename: string;
    onFirstPageRendered: () => void;
    onPreviewError: () => void;
    renderPageOverlay?: (page: { pageNumber: number }) => React.ReactNode;
  } | null,
  queries: {
    get: vi.fn(),
    list: vi.fn(),
    readiness: vi.fn(),
    requests: vi.fn(),
  },
  queryMount: vi.fn(),
  privacy: { confidential: false, revision: 2, canChange: true, available: false },
  privacyQuery: vi.fn(),
  privacyMount: vi.fn(),
  privacySave: vi.fn(),
  privacyRead: vi.fn(),
  save: vi.fn(),
  generate: vi.fn(),
  create: vi.fn(),
  send: vi.fn(),
  setup: vi.fn(),
  void: vi.fn(),
  retry: vi.fn(),
  resend: vi.fn(),
  correctRecipient: vi.fn(),
  deleteDraft: vi.fn(),
  refetch: vi.fn(),
  invalidate: vi.fn(),
  fetch: vi.fn(),
  open: vi.fn(),
  createPending: false,
  realFieldEditor: false,
  sizeValidationMode: "automatic" as "automatic" | "manual" | "pending" | "unknown",
  sizePageCrops: {} as Record<string, Array<{ width: number; height: number }>>,
  loadPdf: vi.fn(),
  driveReadiness: vi.fn(),
  drivePickerToken: vi.fn(),
  driveChoose: vi.fn(),
  driveDownload: vi.fn(),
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
  useLocation: () => ["/avowprint", mocks.navigate],
  useRoute: () => mocks.routeId ? [true, { id: mocks.routeId }] : [false, null],
  useSearch: () => mocks.search,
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
    return <div data-testid="tl-form"><div data-upload-slot="ccc"><input aria-label="CCC source" type="file" disabled={props.disabled} /></div>{props.prefill}</div>;
  },
}));
vi.mock("@/lib/docgenPdfRenderer", () => ({ loadDocgenPdf: mocks.loadPdf }));
vi.mock("@/components/avowprint/AvowFieldEditor", async importOriginal => {
  const actual = await importOriginal<typeof import("@/components/avowprint/AvowFieldEditor")>();
  return {
    default: (props: React.ComponentProps<typeof actual.default>) => {
      mocks.field = { ...props, disabled: props.disabled ?? false };
      const fieldsKey = JSON.stringify(props.fields);
      const recipientKey = JSON.stringify(props.recipients);
      React.useEffect(() => {
        if (mocks.realFieldEditor || ["manual", "unknown"].includes(mocks.sizeValidationMode)) return;
        // This fixture models actual crop dimensions, not an always-green gate.
        // Explicit modes let race/pending/error tests control the callback.
        const crops = mocks.sizePageCrops[props.src] ?? Array.from({ length: 7 }, () => ({ width: 800, height: 1000 }));
        const issues = props.fields.flatMap(field => {
          if (field.type !== "signature" || !props.recipients.some(recipient => recipient.id === field.recipientId && recipient.role === "signer")) return [];
          const crop = crops[field.page - 1];
          const narrow = !crop || field.width * crop.width / 100 < 60;
          const short = !crop || field.height * crop.height / 100 < 12;
          return narrow || short ? [{ fieldId: field.id, page: field.page, message: narrow && short ? "This signature field is too narrow and too short. Enlarge it in Place fields." : short ? "This signature field is too short for a readable signature. Enlarge its height in Place fields." : "This signature field is too narrow for a readable signature. Enlarge its width in Place fields." }] : [];
        });
        props.onSizeValidation?.({ src: props.src, fieldsKey, pending: mocks.sizeValidationMode === "pending", issues });
      }, [props.src, fieldsKey, recipientKey, props.onSizeValidation, props.companyWorkspace]);
      return mocks.realFieldEditor ? <actual.default {...props} /> : <div data-testid="field-editor" />;
    },
  };
});
vi.mock("@/lib/avowDrivePicker", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/avowDrivePicker")>();
  return { ...actual, getDriveReadiness: mocks.driveReadiness, getDrivePickerToken: mocks.drivePickerToken, chooseDriveFile: mocks.driveChoose, downloadDriveFile: mocks.driveDownload };
});
vi.mock("@/lib/trpc", () => {
  const query = (
    key: keyof typeof mocks.queries,
    data: () => unknown,
    fetched: () => boolean = () => true
  ) => ({
    useQuery: (input: unknown, options: unknown) => {
      mocks.queries[key](input, options);
      const id = (input as { id?: string; documentId?: string } | undefined)?.id ?? (input as { documentId?: string } | undefined)?.documentId;
      React.useEffect(() => { mocks.queryMount(key, id); }, [key, id]);
      return {
        data: data(),
        isSuccess: true,
        isFetchedAfterMount: fetched(),
        isLoading: false,
        isFetching: false,
        error: key === "get" ? mocks.getError : key === "requests" ? mocks.historyError : null,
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
        avowprint: { list: { invalidate: mocks.invalidate } },
        avowWorkspace: {
          files: { invalidate: mocks.invalidate }, dashboard: { invalidate: mocks.invalidate },
          document: { invalidate: mocks.invalidate }, privacy: { invalidate: mocks.invalidate },
          folders: { invalidate: mocks.invalidate },
        },
        avowprintSigning: { requests: { invalidate: mocks.invalidate } },
      }),
      avowWorkspace: {
        privacy: { useQuery: (input: { id: string }, options: { enabled: boolean; refetchOnMount: string }) => {
          mocks.privacyQuery(input, options);
          // Count actual observer mounts, not render-time hook calls. With the
          // unchanged enabled + refetchOnMount: always policy each mounts a read.
          React.useEffect(() => { mocks.privacyMount(input, options); }, [input.id, options.enabled]);
          return { data: mocks.privacy, isFetchedAfterMount: true, isFetching: false, error: null, refetch: mocks.privacyRead };
        } },
        setPrivacy: mutation(mocks.privacySave),
      },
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
        deleteDraft: mutation(mocks.deleteDraft),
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
        resendSigner: mutation(mocks.resend),
        setReminder: mutation(vi.fn()),
        cancelReminder: mutation(vi.fn()),
        correctRecipient: mutation(mocks.correctRecipient),
      },
    },
  };
});
import AvowPrint, { AvowEditor, AvowWorkspace, TotalLossWorkspace } from "./AvowPrint";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
describe("automatic requester completion copies in every editor", () => {
  it.each(["company", "claims standalone", "claims total loss"] as const)(
    "shows the requester account email in %s without adding a self-copy recipient",
    async variant => {
      mocks.data = sample(variant === "claims total loss");
      mocks.readiness = { ...mocks.readiness!, senderEmail: "shared-from@example.test", completionCopyEmail: "requester@example.test", completionCopyReady: true };
      const recipients = structuredClone(mocks.data.draft.recipients);
      await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin claimsAccess={variant !== "company"} companyWorkspace={variant === "company"} />));
      await click(button("2 · Recipients & fields"));
      const notice = container.querySelector('[aria-label="Automatic completion copy"]');
      expect(notice?.textContent).toContain("requester@example.test");
      expect(notice?.textContent).not.toContain("shared-from@example.test");
      expect(notice?.textContent).toContain("Completed copy to");
      expect(notice?.querySelector("input,textarea,button")).toBeNull();
      expect(mocks.data.draft.recipients).toEqual(recipients);
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );
  it("blocks a newly reviewed send when the requesting account has no completion email", async () => {
    mocks.readiness = { ...mocks.readiness!, completionCopyReady: false, completionCopyEmail: null };
    await render(ID);
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(container.querySelector('[aria-label="Automatic completion copy"] [role="alert"]')?.textContent).toContain("valid account email");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
function sample(tl = false): AvowDocument {
  const draft: AvowDraft = {
    tl: tl
      ? {
          ...initialTLDraft("2026-12-01"),
          handlerName: "Monique Scott",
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
  if (tl) {
    version.pages = 7;
    const suggestedFields = ownerSuggestions()!.filter(field => !field.label.startsWith("Co-owner"));
    Object.assign(version, { suggestedFields });
    draft.fields = suggestedFields.map((field, index) => ({ ...field, id: `solo-field-${index}`, recipientId: "signer" }));
  }
  if (tl) draft.recipients = syncTLHandlerCopyRecipients(draft).recipients;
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
const coOwnerInformation = {
  hasCoOwner: true,
  coOwnerName: "Synthetic Co-owner",
  coOwnerEmail: "coowner@example.invalid",
  coOwnerStreet: "20 Other Example Street",
  coOwnerCity: "Other City",
  coOwnerState: "NJ",
  coOwnerZip: "11111",
};
function ownerSuggestions(): NonNullable<
  AvowDocument["currentVersion"]
>["suggestedFields"] {
  return [false, true].flatMap(coOwner =>
    [1, 2, 3].flatMap(page =>
      (page < 3
        ? (["signature", "date", "name"] as const)
        : (["signature", "date"] as const)
      ).map((type, index) => ({
        type,
        page,
        x: 10 + index * 25,
        y: coOwner ? 82 : 67,
        width: 20,
        height: 4,
        required: true,
        label: `${coOwner ? "Co-owner" : "Claimant"} ${type} ${page}`,
      }))
    )
  );
}
function coOwnedSample(): AvowDocument {
  const file = sample(true);
  Object.assign(file.draft.tl!, coOwnerInformation);
  const copies = file.draft.recipients.filter(recipient => recipient.role === "cc");
  file.draft.recipients = file.draft.recipients.filter(recipient => recipient.role !== "cc");
  file.draft.recipients.push({
    id: "co-owner",
    name: coOwnerInformation.coOwnerName,
    email: coOwnerInformation.coOwnerEmail,
    role: "signer",
    order: 2,
    authentication: "email",
  });
  file.draft.recipients.push(...copies);
  file.currentVersion!.pages = 7;
  file.currentVersion!.suggestedFields = ownerSuggestions();
  file.draft.fields = file.currentVersion!.suggestedFields!.map(
    (field, index) => ({
      ...field,
      id: `owner-field-${index}`,
      recipientId: field.label.startsWith("Co-owner") ? "co-owner" : "signer",
    })
  );
  return file;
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
    e => e.getAttribute("aria-label") === text || e.textContent?.trim() === text
  )!;
const labelInput = (text: string) =>
  Array.from(container.querySelectorAll("label"))
    .find(e => e.textContent?.startsWith(text))!
    .querySelector<HTMLInputElement>("input")!;
const review = () =>
  container.querySelector<HTMLInputElement>('input[type="checkbox"]:not([data-company-privacy])')!;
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
  await click(button("2 · Recipients & fields"));
  if (mocks.data?.kind === "total_loss") {
    await click(button("2 · Recipients & fields"));
    await click(button("Continue to review"));
  }
  await click(button("3 · Review & send"));
  await act(async () => mocks.pdf!.onFirstPageRendered());
  await click(review());
  expect(button("Send with AvowPrint").disabled).toBe(false);
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "DB_URL"]) vi.stubEnv(key, "");
  mocks.privacy = { confidential: false, revision: 2, canChange: true, available: false };
  mocks.privacyRead.mockImplementation(async () => ({ data: mocks.privacy }));
  mocks.privacySave.mockImplementation(async input => {
    mocks.privacy = { ...mocks.privacy, confidential: input.confidential, revision: input.revision + 1 };
    return mocks.privacy;
  });
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.user = { id: 1, role: "admin", handlerProfileId: null };
  mocks.loading = false;
  mocks.impersonating = false;
  mocks.routeId = null;
  mocks.search = "";
  mocks.data = sample();
  mocks.fetched = true;
  mocks.getError = null;
  mocks.list = [];
  mocks.listFetched = true;
  mocks.history = [];
  mocks.historyFetched = true;
  mocks.historyError = null;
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
  mocks.realFieldEditor = false;
  mocks.sizeValidationMode = "automatic";
  mocks.sizePageCrops = {};
  mocks.refetch.mockResolvedValue({ data: mocks.data });
  mocks.invalidate.mockResolvedValue(undefined);
  mocks.save.mockImplementation(async input => {
    const next = { ...mocks.data!, ...input, revision: input.revision + 1, currentVersion: null, status: "draft" };
    mocks.data = next as AvowDocument;
    return next;
  });
  mocks.generate.mockImplementation(async input => {
    const original = mocks.data!;
    const base = original.currentVersion ?? original.versions[0];
    const nextVersion = { ...base, id: base.number === 1 ? OTHER : `22222222-2222-4222-8222-${String(base.number + 1).padStart(12, "0")}`, number: base.number + 1, revision: input.revision + 1, sha256: "c".repeat(64), url: "/api/avowprint/artifacts/new-frozen" };
    delete nextVersion.tlFieldCheckpoint;
    if (original.kind === "total_loss" && input.finalizeFields === true) nextVersion.tlFieldCheckpoint = { version: 1, versionId: nextVersion.id, sha256: nextVersion.sha256, sourceRevision: input.revision, confirmedByUserId: mocks.user!.id, confirmedAt: 1234 };
    const next = { ...original, revision: input.revision + 1, currentVersion: nextVersion, versions: [nextVersion, ...original.versions], status: "preview_ready" } as AvowDocument;
    mocks.data = next;
    return next;
  });
  mocks.send.mockResolvedValue({ avowId: "AVOW-SYNTHETIC-REQUEST" });
  mocks.fetch.mockRejectedValue(new Error("Unexpected synthetic network call"));
  mocks.driveReadiness.mockResolvedValue({ configured: true, connected: true });
  mocks.drivePickerToken.mockResolvedValue({ accessToken: "synthetic-memory-only", apiKey: "synthetic-public-key", appId: "123", expiresAt: Date.now() + 60000 });
  mocks.driveChoose.mockResolvedValue("selected_file");
  mocks.driveDownload.mockResolvedValue(new File(["synthetic-original"], "drive-original.pdf", { type: "application/pdf" }));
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
  vi.unstubAllEnvs();
});

describe("AvowPrint frozen source review", () => {
  it("takes Continue to recipients and fields, never automatic Review or Send", async () => {
    await render(); await click(button("Continue to step 2"));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("false");
    // The editor is intentionally lazy: wait for its real mocked import to settle.
    await act(async () => { await import("@/components/avowprint/AvowFieldEditor"); });
    expect(mocks.field!.disabled).toBe(false); expect(mocks.pdf).toBeNull();
    expect(container.querySelector('[aria-label="Recipients and routing"]')).not.toBeNull();
    expect(button("Continue to review")).toBeDefined();
    expect(button("Send with AvowPrint").disabled).toBe(true); expect(mocks.send).not.toHaveBeenCalled();
    await click(button("3 · Review & send"));
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
  });
  it.each(["blank signer", "blank copy recipient", "no signer", "duplicate recipients", "invalid order", "invalid routing"])("keeps early preview generation but blocks field placement for %s", async kind => {
    const file = sample();
    if (kind === "blank signer") file.draft.recipients[0].email = "";
    if (kind === "blank copy recipient") file.draft.recipients.push({ ...file.draft.recipients[0], id: "copy", role: "cc", name: "", email: "" });
    if (kind === "no signer") file.draft.recipients = [];
    if (kind === "duplicate recipients") file.draft.recipients.push({ ...file.draft.recipients[0] });
    if (kind === "invalid order") file.draft.recipients[0].order = 0;
    if (kind === "invalid routing") file.draft.routing = "unsupported" as any;
    mocks.data = file;
    await render(); await click(button("Continue to step 2"));
    expect(mocks.generate).toHaveBeenCalledOnce(); expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(mocks.field!.disabled).toBe(true);
    const before = JSON.stringify(mocks.field!.fields);
    await act(async () => mocks.field!.onChange([])); expect(JSON.stringify(mocks.field!.fields)).toBe(before);
    expect(button("Send with AvowPrint").disabled).toBe(true); expect(mocks.send).not.toHaveBeenCalled();
    await click(button("Complete recipients & routing"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector<HTMLElement>('[aria-label="Recipients and routing"] .company-recipients__body')?.hidden).toBe(false);
  });
  it("re-enables placement after the incomplete recipient is explicitly completed", async () => {
    const file = sample(); file.draft.recipients[0].email = ""; mocks.data = file;
    await render(); await click(button("Continue to step 2")); expect(mocks.field!.disabled).toBe(true);
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 email"]')!, "signer@example.invalid");
    expect(mocks.field!.disabled).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });
  it("allows placing the very first field without requiring an existing signature field", async () => {
    const file = sample(); const firstField = file.draft.fields[0]; file.draft.fields = []; mocks.data = file;
    await render(); await click(button("Continue to step 2"));
    expect(mocks.field!.disabled).toBe(false); expect(mocks.field!.fields).toEqual([]);
    expect(mocks.field!.suggestFields).toBe(true); expect(mocks.field!.companyWorkspace).toBe(true);
    await act(async () => mocks.field!.onChange([firstField]));
    expect(mocks.field!.fields).toEqual([firstField]);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });
  it("blocks a retired field callback after a recipient becomes incomplete", async () => {
    await render(); await click(button("Continue to step 2"));
    const previous = mocks.field!; expect(previous.disabled).toBe(false);
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 email"]')!, "");
    expect(mocks.field!.disabled).toBe(true);
    await act(async () => previous.onChange([]));
    expect(mocks.field!.fields).toEqual(previous.fields);
    expect(button("Send with AvowPrint").disabled).toBe(true); expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([true, false])("keeps company standalone Continue recipient-first with recipient completion %s", async complete => {
    if (!complete) mocks.data!.draft.recipients[0].email = "";
    mocks.data!.currentVersion = null;
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace />));
    await click(button("Continue to step 2")); expect(mocks.generate).toHaveBeenCalledOnce();
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(mocks.field!.disabled).toBe(!complete); expect(mocks.pdf).toBeNull();
    expect(container.querySelector('[aria-label="Company field preparation"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Step 2 · Add recipients, then place fields");
    expect(button("Send with AvowPrint").disabled).toBe(true); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("disables Generate for incomplete standalone and total-loss drafts, including missing source slots", async () => {
    mocks.data!.draft.attachments.document = [];
    await render();
    expect(button("Continue to step 2").disabled).toBe(true);
    mocks.data = { ...sample(true), id: OTHER };
    mocks.data.draft.tl!.claimantName = "";
    await render(OTHER);
    expect(button("Continue to step 2").disabled).toBe(true);
    mocks.data = { ...sample(true), id: ID };
    mocks.data.draft.tl!.unavailable.license = "";
    await render(ID);
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("sends only the saved exact version/hash after a real preview callback AND explicit review, and reports Gmail acceptance honestly", async () => {
    await render();
    await click(button("2 · Recipients & fields"));
    await click(button("3 · Review & send"));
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
        await click(button("2 · Recipients & fields"));
        await act(async () =>
          mocks.field!.onChange(mocks.field!.fields.map(f => ({ ...f, x: 11 })))
        );
      } else if (edit === "recipient") {
        await change(labelInput("Full name"), "Synthetic Revised Recipient");
      } else {
        await click(button("1 · Add document"));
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
      await click(button("3 · Review & send"));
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
    await click(button("Continue to step 2"));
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
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Working PDF saved. Step 2 is required");
    await click(button("3 · Review & send"));
    expect(mocks.pdf!.src).toBe(freshVersion.url);
    expect(review().disabled).toBe(true);
    expect(container.querySelector('[aria-label="Frozen version"]')?.textContent).toContain("Version 2");
    expect(
      container.querySelectorAll('a[href="/api/avowprint/artifacts/frozen"]')
    ).toHaveLength(1);
    await click(button("1 · Add document"));
    expect(labelInput("File title").value).toBe(saved.title);
    expect(mocks.tl!.assets).toEqual(original.assets);
    expect(mocks.data!.assets).toEqual(original.assets);
  });
});

describe("AvowPrint co-owner signing", () => {
  it.each(["1", "2", "3", "4"] as const)("describes only applicable co-owner execution documents for disposition %s", async variant => {
    mocks.data = coOwnedSample();
    mocks.data.draft.tl!.variant = variant;
    const before = structuredClone(mocks.data);
    await render();
    await click(button("2 · Recipients & fields"));
    const help = Array.from(container.querySelectorAll("details")).find(details => details.querySelector("summary")?.textContent === "Total Loss field requirements")!;
    expect(help).toBeDefined();
    expect(help.textContent).toContain(variant === "1"
      ? "Both owners must sign the settlement letter, general release and power of attorney."
      : "Both owners must sign the settlement letter, general release.");
    if (variant !== "1") expect(help.textContent).not.toContain("power of attorney");
    expect(mocks.data).toEqual(before);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(["2", "3", "4"] as const)("removes only known managed POA fields when explicitly changing to disposition %s", async variant => {
    mocks.data = sample(true);
    const fields = mocks.data.draft.fields;
    const poa = fields.filter(field => field.page === 3);
    for (const field of poa) field.label = field.type === "signature" ? "Maryland POA — Owner's Signature" : "Maryland POA — Owner's Signature Date";
    const custom = { ...fields[0], id: "custom-source-note", type: "text" as const, page: 4, label: "Custom retained source note", required: false };
    mocks.data.draft.fields.push(custom);
    const retained = structuredClone(mocks.data.draft.fields.filter(field => field.page !== 3));
    await render();
    await act(async () => mocks.tl!.onChange({ ...mocks.tl!.value, variant, mileage: "Inactive nonnumeric mileage" }));
    await click(button("2 · Recipients & fields"));
    expect(mocks.field!.fields).toEqual(retained);
    expect(mocks.field!.recipients.some(recipient => recipient.id === "tl-handler-copy:monique-scott")).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("uses legacy co-owner inference without mutating saved drafts and requires both owner emails for carry", async () => {
    mocks.data = coOwnedSample();
    delete mocks.data.draft.tl!.hasCoOwner;
    delete mocks.data.draft.tl!.coOwnerEmail;
    const before = structuredClone(mocks.data);
    await render();
    expect(button("Use owner names & emails").disabled).toBe(true);
    expect(button("Use claimant name & email")).toBeUndefined();
    expect(mocks.data).toEqual(before);
    expect(mocks.tl!.value.hasCoOwner).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled();
    await act(async () =>
      mocks.tl!.onChange({
        ...mocks.tl!.value,
        coOwnerEmail: coOwnerInformation.coOwnerEmail,
      })
    );
    expect(button("Use owner names & emails").disabled).toBe(false);
    expect(mocks.tl!.value.hasCoOwner).toBeUndefined();
    await act(async () =>
      mocks.tl!.onChange({ ...mocks.tl!.value, claimantEmail: "   " })
    );
    expect(button("Use owner names & emails").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("carries both owner identities as signers, retaining custom recipients and routing/stages", async () => {
    mocks.data = coOwnedSample();
    const draft = mocks.data.draft;
    draft.routing = "mixed";
    draft.recipients = [
      {
        id: "custom-copy",
        name: "Synthetic Reviewer",
        email: "reviewer@example.invalid",
        role: "cc",
        order: 4,
        authentication: "email",
      },
      {
        id: "claimant",
        name: "Stale claimant",
        email: "stale-owner@example.invalid",
        role: "cc",
        order: 5,
        authentication: "email",
      },
      {
        id: "co-owner",
        name: "Stale co-owner",
        email: "stale-coowner@example.invalid",
        role: "cc",
        order: 6,
        authentication: "email",
      },
    ];
    draft.fields = [
      {
        ...draft.fields[0],
        recipientId: "claimant",
        id: "preserved-owner-field",
      },
    ];
    await render();
    await click(button("Use owner names & emails"));
    await click(button("2 · Recipients & fields"));
    expect(mocks.field!.recipients).toEqual([
      draft.recipients[0],
      {
        ...draft.recipients[1],
        name: draft.tl!.claimantName,
        email: draft.tl!.claimantEmail,
        role: "signer",
        tlOwner: "claimant",
      },
      {
        ...draft.recipients[2],
        name: coOwnerInformation.coOwnerName,
        email: coOwnerInformation.coOwnerEmail,
        role: "signer",
        tlOwner: "co-owner",
      },
    ]);
    expect(mocks.field!.fields).toEqual(draft.fields);
    expect(
      container.querySelector<HTMLSelectElement>(
        '[aria-label="Recipients and routing"] select'
      )!.value
    ).toBe("mixed");
    expect(container.textContent).toContain(
      "Both owners must sign the settlement letter, general release and power of attorney."
    );
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it("assigns suggested fields by full identity instead of first signer or same name, repairs mistakes, and avoids duplicates", async () => {
    mocks.data = coOwnedSample();
    const draft = mocks.data.draft;
    draft.routing = "parallel";
    const claimant = { ...draft.recipients[0], role: "cc" as const };
    const coOwner = {
      ...draft.recipients[1],
      id: "custom-exact-coowner",
      role: "cc" as const,
    };
    const decoy = {
      ...draft.recipients[0],
      id: "first-unrelated",
      email: "unrelated@example.invalid",
    };
    const customField = {
      ...draft.fields[0],
      id: "custom-field",
      label: "Custom reviewer signature",
      recipientId: decoy.id,
      page: 4,
    };
    const incorrect = {
      ...draft.fields.find(field => field.recipientId === "co-owner")!,
      recipientId: decoy.id,
    };
    draft.recipients = [decoy, claimant, coOwner];
    draft.fields = [customField, incorrect];
    await render();
    await click(button("2 · Recipients & fields"));
    await click(button("Add suggested TL signature fields"));
    const fields = mocks.field!.fields;
    expect(fields).toHaveLength(17);
    expect(fields).toContainEqual(customField);
    for (const field of fields.filter(field => field.id !== "custom-field"))
      expect(field.recipientId).toBe(
        field.label.startsWith("Co-owner") ? coOwner.id : claimant.id
      );
    expect(
      fields.find(
        field =>
          field.label === incorrect.label && field.page === incorrect.page
      )?.id
    ).toBe(incorrect.id);
    expect(
      mocks.field!.recipients.find(recipient => recipient.id === coOwner.id)
        ?.role
    ).toBe("signer");
    expect(
      mocks.field!.recipients.find(recipient => recipient.id === claimant.id)
        ?.role
    ).toBe("signer");
    await click(button("Add suggested TL signature fields"));
    expect(mocks.field!.fields).toEqual(fields);
    expect(mocks.field!.recipients).toHaveLength(3);
    expect(
      container.querySelector<HTMLSelectElement>(
        '[aria-label="Recipients and routing"] select'
      )!.value
    ).toBe("parallel");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not assign co-owner suggestions to the claimant when a legacy co-owner email is missing", async () => {
    mocks.data = coOwnedSample();
    delete mocks.data.draft.tl!.hasCoOwner;
    delete mocks.data.draft.tl!.coOwnerEmail;
    mocks.data.draft.recipients = [mocks.data.draft.recipients[0]];
    mocks.data.draft.fields = [];
    await render();
    await click(button("2 · Recipients & fields"));
    await click(button("Add suggested TL signature fields"));
    expect(mocks.field!.fields).toHaveLength(8);
    expect(
      mocks.field!.fields.every(
        field =>
          !field.label.startsWith("Co-owner") && field.recipientId === "signer"
      )
    ).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it.each(["co-owner", "custom-exact-coowner"])(
    "removes only the deliberately disabled co-owner %s and its fields, preserves details and restores on re-enable",
    async coOwnerId => {
      mocks.data = coOwnedSample();
      const draft = mocks.data.draft;
      draft.recipients[1].id = coOwnerId;
      draft.fields = draft.fields.map(field =>
        field.recipientId === "co-owner"
          ? { ...field, recipientId: coOwnerId }
          : field
      );
      const decoy = {
        ...draft.recipients[1],
        id: "unrelated-same-name",
        email: "other-coowner@example.invalid",
        order: 7,
      };
      const customField = {
        ...draft.fields[0],
        id: "unrelated-field",
        recipientId: decoy.id,
        label: "Custom other signing field",
        page: 4,
      };
      draft.recipients.push(decoy);
      draft.fields.push(customField);
      draft.routing = "mixed";
      await render();
      await act(async () =>
        mocks.tl!.onChange({ ...mocks.tl!.value, hasCoOwner: false })
      );
      expect(button("Use claimant name & email")).toBeTruthy();
      await click(button("2 · Recipients & fields"));
      expect(mocks.field!.recipients.map(recipient => recipient.id)).toEqual([
        "signer",
        "tl-handler-copy:monique-scott",
        decoy.id,
      ]);
      expect(
        mocks.field!.fields.some(field => field.recipientId === coOwnerId)
      ).toBe(false);
      expect(mocks.field!.fields).toContainEqual(customField);
      await click(button("1 · Add document"));
      expect(mocks.tl!.value).toMatchObject({
        ...coOwnerInformation,
        hasCoOwner: false,
      });
      expect(
        container.querySelector<HTMLSelectElement>(
          '[aria-label="Recipients and routing"] select'
        )!.value
      ).toBe("mixed");
      await act(async () =>
        mocks.tl!.onChange({ ...mocks.tl!.value, hasCoOwner: true })
      );
      await click(button("2 · Recipients & fields"));
      expect(
        mocks.field!.recipients.some(
          recipient =>
            recipient.email === coOwnerInformation.coOwnerEmail &&
            recipient.role === "signer"
        )
      ).toBe(true);
      expect(
        mocks.field!.recipients.find(recipient => recipient.id === decoy.id)
      ).toEqual(decoy);
      expect(mocks.field!.fields).toContainEqual(customField);
      expect(button("Send with AvowPrint").disabled).toBe(true);
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it("does not remove custom co-owner-like recipients or fields on unrelated edits to an already-disabled draft", async () => {
    mocks.data = coOwnedSample();
    mocks.data.draft.tl!.hasCoOwner = false;
    mocks.data.draft.recipients[1].id = "custom-exact-coowner";
    mocks.data.draft.fields = mocks.data.draft.fields.map(field =>
      field.recipientId === "co-owner"
        ? { ...field, recipientId: "custom-exact-coowner" }
        : field
    );
    const before = structuredClone(mocks.data.draft);
    await render();
    await act(async () =>
      mocks.tl!.onChange({
        ...mocks.tl!.value,
        operatorName: "Synthetic edited operator",
      })
    );
    await click(button("2 · Recipients & fields"));
    expect(mocks.field!.recipients).toEqual(before.recipients);
    expect(mocks.field!.fields).toEqual(before.fields);
  });

  it.each([1, 2, 3])(
    "blocks Send after exact preview review when the co-owner signature on document %s is missing",
    async page => {
      mocks.data = coOwnedSample();
      mocks.data.draft.fields = mocks.data.draft.fields.filter(
        field =>
          !(
            field.recipientId === "co-owner" &&
            field.type === "signature" &&
            field.page === page
          )
      );
      await render();
      await click(button("3 · Review & send"));
      await act(async () => mocks.pdf!.onFirstPageRendered());
      await click(review());
      expect(review().checked).toBe(false);
      expect(review().disabled).toBe(true);
      expect(button("Send with AvowPrint").disabled).toBe(true);
      expect(container.textContent).toContain(
        `Co-owner needs a required signature field on the ${["Settlement letter", "General Release", "Power of attorney"][page - 1]}`
      );
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it("requires fresh generation for old previews without separate co-owner lines, even with arbitrary owner signatures", async () => {
    mocks.data = coOwnedSample();
    mocks.data.currentVersion!.suggestedFields =
      mocks.data.currentVersion!.suggestedFields!.filter(
        field => !field.label.startsWith("Co-owner")
      );
    await render();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(container.textContent).toContain(
      "Generate a fresh co-owner packet with separate owner fields on all three documents."
    );
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it("allows a complete two-owner packet only through the unchanged exact version/hash and review gates", async () => {
    mocks.data = coOwnedSample();
    await render();
    await readyToSend();
    await click(button("Send with AvowPrint"));
    expect(mocks.send).not.toHaveBeenCalled();
    await click(button("Send signing request"));
    expect(mocks.send).toHaveBeenCalledWith({
      id: ID,
      revision: 5,
      versionId: mocks.data.currentVersion!.id,
      sha256: mocks.data.currentVersion!.sha256,
    });
  });

  it.each(["copy-only", "wrong-email", "wrong-name"])(
    "rejects a %s co-owner recipient even after preview review",
    async mismatch => {
      mocks.data = coOwnedSample();
      const recipient = mocks.data.draft.recipients[1];
      if (mismatch === "copy-only") recipient.role = "cc";
      if (mismatch === "wrong-email")
        recipient.email = "different@example.invalid";
      if (mismatch === "wrong-name") recipient.name = "Different Legal Owner";
      await render();
      await click(button("3 · Review & send"));
      await act(async () => mocks.pdf!.onFirstPageRendered());
      await click(review());
      expect(button("Send with AvowPrint").disabled).toBe(true);
      expect(container.textContent).toContain(
        "Add exactly one co-owner signer matching the co-owner’s full legal name and email"
      );
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it("requires both owners' manual signature/date fields on an actual non-Maryland POA", async () => {
    mocks.data = coOwnedSample();
    const draft = mocks.data.draft;
    Object.assign(draft.tl!, {
      claimState: "NJ",
      poaMode: "uploaded",
      poaFormName: "Synthetic Approved State Form",
      poaFormNumber: "SYNTHETIC-POA",
    });
    draft.attachments.poa = ["approved-state-form"];
    mocks.data.currentVersion!.suggestedFields =
      mocks.data.currentVersion!.suggestedFields!.filter(
        field => field.page < 3
      );
    draft.fields = draft.fields.map(field =>
      field.page === 3 ? { ...field, x: field.x + 2, y: field.y - 2 } : field
    );
    draft.fields = draft.fields.filter(
      field =>
        !(
          field.recipientId === "co-owner" &&
          field.page === 3 &&
          field.type === "date"
        )
    );
    await render();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(container.textContent).toContain(
      "Co-owner needs a required date field on the Power of attorney (place it on the approved state form)."
    );
    await click(button("2 · Recipients & fields"));
    await act(async () =>
      mocks.field!.onChange([
        ...mocks.field!.fields,
        {
          ...mocks.field!.fields.find(
            field => field.page === 3 && field.type === "date"
          )!,
          id: "manual-coowner-poa-date",
          recipientId: "co-owner",
        },
      ])
    );
    expect(container.textContent).not.toContain(
      "Co-owner needs a required date field on the Power of attorney"
    );
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(container.textContent).toContain("Unsaved changes");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("disables generation for enabled incomplete co-owner information but preserves it for editing", async () => {
    mocks.data = coOwnedSample();
    mocks.data.draft.tl!.coOwnerStreet = "";
    mocks.data.draft.tl!.coOwnerEmail = "invalid-email";
    await render();
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(container.textContent).toContain(
      "Co-owner street address is required."
    );
    expect(container.textContent).toContain(
      "A valid co-owner email is required."
    );
    expect(mocks.tl!.value.coOwnerName).toBe(coOwnerInformation.coOwnerName);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("locks carry and TL changes while saving, and field changes still revoke two-owner review", async () => {
    mocks.data = coOwnedSample();
    await render();
    await readyToSend();
    await click(button("2 · Recipients & fields"));
    await act(async () =>
      mocks.field!.onChange(
        mocks.field!.fields.map((field, index) =>
          index === 0 ? { ...field, x: field.x + 1 } : field
        )
      )
    );
    expect(button("Send with AvowPrint").disabled).toBe(true);
    const gate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(gate.promise);
    await click(button("Save draft"));
    expect(button("Use owner names & emails").disabled).toBe(true);
    expect(button("Add suggested TL signature fields").disabled).toBe(true);
    await click(button("1 · Add document"));
    expect(mocks.tl!.disabled).toBe(true);
    await act(async () =>
      mocks.tl!.onChange({ ...mocks.tl!.value, hasCoOwner: false })
    );
    expect(mocks.tl!.value.hasCoOwner).toBe(true);
    await act(async () =>
      gate.resolve({
        ...mocks.data!,
        revision: 5,
        currentVersion: null,
        status: "draft",
      })
    );
    expect(mocks.send).not.toHaveBeenCalled();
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
    await click(button("2 · Recipients & fields"));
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
    await click(button("2 · Recipients & fields"));
    expect(button("Set up native seal")).toBeUndefined();
    const role = Array.from(container.querySelectorAll("label"))
      .find(e => e.textContent?.startsWith("Role"))!
      .querySelector("select")!;
    await change(role, "cc");
    await click(button("2 · Recipients & fields"));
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
    expect(labelInput("File title").value).toBe("Synthetic file");
    expect(container.textContent).not.toContain("AVOW-SYNTHETIC");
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
      await click(button("Save draft"));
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

describe("co-owner identity corrections", () => {
  it("binds legacy custom IDs before the first edit and retains their required fields and stages", async () => {
    mocks.data = coOwnedSample();
    const draft = mocks.data.draft;
    const oldOwnerId = draft.recipients[0].id;
    const oldCoOwnerId = draft.recipients[1].id;
    draft.recipients[0] = { ...draft.recipients[0], id: "custom-owner-id", order: 4 };
    draft.recipients[1] = { ...draft.recipients[1], id: "custom-coowner-id", order: 8 };
    draft.fields = draft.fields.map(field => ({ ...field, recipientId: field.recipientId === oldOwnerId ? "custom-owner-id" : field.recipientId === oldCoOwnerId ? "custom-coowner-id" : field.recipientId }));
    const originalFields = structuredClone(draft.fields);
    await render();
    await act(async () => mocks.tl!.onChange({ ...mocks.tl!.value, claimantName: "Corrected Owner", claimantEmail: "corrected-owner@example.invalid" }));
    await act(async () => mocks.tl!.onChange({ ...mocks.tl!.value, coOwnerName: "Corrected Co-owner", coOwnerEmail: "corrected-coowner@example.invalid" }));
    await click(button("2 · Recipients & fields"));
    const owners = mocks.field!.recipients.filter(recipient => recipient.role === "signer");
    expect(owners.map(r => r.id)).toEqual(["custom-owner-id", "custom-coowner-id"]);
    expect(owners.map(r => r.email)).toEqual(["corrected-owner@example.invalid", "corrected-coowner@example.invalid"]);
    expect(owners.map(r => r.order)).toEqual([4, 8]);
    expect(owners.map(r => r.tlOwner)).toEqual(["claimant", "co-owner"]);
    expect(mocks.field!.recipients.filter(recipient => recipient.role === "cc")).toEqual([expect.objectContaining({ id: "tl-handler-copy:monique-scott", email: "monique.scott@drivewhip.com" })]);
    expect(mocks.field!.fields).toEqual(originalFields);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("walkthrough quick help in the actual workspace", () => {
  it.each([false, true])("keeps the %s workspace mounted with unsaved title and no signing side effects", async totalLoss => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    mocks.data = sample(totalLoss);
    await act(async () => root.render(<AvowWorkspace kind={totalLoss ? "total_loss" : "standalone"} id={ID} onOpen={mocks.open} onBack={() => {}} />));
    const title = labelInput("File title");
    await change(title, "Keep my unsaved title");
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.includes("Watch walkthrough"))!;
    await click(trigger);
    expect(document.querySelector("video")?.getAttribute("src")).toBe(`/api/avowprint/walkthroughs/${totalLoss ? "total-loss" : "standalone"}/video`);
    await click(button("Close"));
    expect(labelInput("File title")).toBe(title);
    expect(title.value).toBe("Keep my unsaved title");
    expect(button("Save draft").disabled).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps an already-reviewed source and enabled send gate intact after closing quick help", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    await render(); await readyToSend();
    const preview = mocks.pdf;
    const trigger = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(node => node.textContent?.includes("Watch walkthrough"))!;
    await click(trigger); await click(button("Close"));
    expect(mocks.pdf).toBe(preview);
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });
});

describe("Total Loss source-first and saved-copy navigation", () => {
  it("places CCC prefill inside the packet form insertion point rather than above source collection", async () => {
    mocks.data = sample(true);
    await render();
    expect(mocks.tl!.prefill).toBeTruthy();
    expect(container.querySelectorAll('[aria-label="CCC valuation prefill"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="tl-form"] [aria-label="CCC valuation prefill"]')).not.toBeNull();
    expect(button("Total Loss file library")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });

  it("shows completed-copy history above the editor and preserves the same unsaved input when opened", async () => {
    mocks.data = sample(true);
    const signed = request(); signed.status = "completed";
    signed.completedUrl = `/api/avowprint/requests/${OTHER}/completed`;
    signed.auditUrl = `/api/avowprint/requests/${OTHER}/audit`;
    mocks.history = [signed];
    await render();
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="tl-form"]')).toBeNull();
    await click(button("Prepare a new version"));
    const title = labelInput("File title");
    await change(title, "Keep this unsaved Total Loss file");
    const summary = Array.from(container.querySelectorAll("summary")).find(node => node.textContent === "Signing status & completed copies")!;
    const history = summary.parentElement as HTMLDetailsElement;
    expect(history.open).toBe(false);
    expect(history.compareDocumentPosition(container.querySelector('[data-testid="tl-form"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await click(summary);
    expect(history.open).toBe(true);
    expect(history.querySelector('a[download]')?.getAttribute("href")).toBe(signed.completedUrl);
    expect(labelInput("File title")).toBe(title);
    expect(title.value).toBe("Keep this unsaved Total Loss file");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("keeps the unsaved-work confirmation on the clearly named Total Loss library button", async () => {
    mocks.data = sample(true);
    const onBack = vi.fn();
    await act(async () => root.render(<AvowWorkspace kind="total_loss" id={ID} onOpen={mocks.open} onBack={onBack} />));
    await change(labelInput("File title"), "Still editing");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click(button("Total Loss file library"));
    expect(confirm).toHaveBeenCalledOnce(); expect(onBack).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await click(button("Total Loss file library"));
    expect(onBack).toHaveBeenCalledOnce();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("AvowPrint library scope query wiring", () => {
  it.each(["total_loss", "standalone"] as const)("selects Team completed explicitly while preserving My files in %s", async kind => {
    await act(async () => root.render(<AvowWorkspace kind={kind} onOpen={mocks.open} onBack={() => {}} />));
    expect(mocks.queries.list).toHaveBeenLastCalledWith({ kind, query: undefined, scope: "my_files" }, { retry: false });
    await click(button("Team completed"));
    expect(mocks.queries.list).toHaveBeenLastCalledWith({ kind, query: undefined, scope: "team_completed" }, { retry: false });
    expect(container.textContent).toContain("Team completed files");
    expect(container.querySelector('[aria-label="Search team completed files"]')).not.toBeNull();
    await click(button("My files"));
    expect(mocks.queries.list).toHaveBeenLastCalledWith({ kind, query: undefined, scope: "my_files" }, { retry: false });
    expect(container.querySelector('[aria-label="Filter files by status"]')).not.toBeNull();
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.queries.get).not.toHaveBeenCalled();
    for (const mutation of [mocks.create, mocks.save, mocks.generate, mocks.send, mocks.void, mocks.retry]) expect(mutation).not.toHaveBeenCalled();
  });
});

describe("draft deletion and selected-signer resend", () => {
  it("hides Delete draft without capability, requires confirmation when allowed, and supports safe retry", async () => {
    await render(); expect(button("Delete draft")).toBeUndefined();
    expect(container.querySelector('.avow-editor__toolbar')?.textContent).not.toContain("for your never-sent files");
    mocks.data = { ...sample(), canDeleteDraft: true, currentVersion: null, versions: [], status: "draft" };
    await render(OTHER);
    const trigger = button("Delete draft"); await click(trigger);
    expect(document.body.textContent).toContain("Delete this draft?"); expect(mocks.deleteDraft).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe("Cancel");
    await click(button("Cancel")); expect(mocks.deleteDraft).not.toHaveBeenCalled();
    await click(trigger);
    mocks.deleteDraft.mockRejectedValueOnce(new Error("The draft changed. Reload before deleting."));
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Delete draft")!);
    expect(document.body.textContent).toContain("The draft changed. Reload before deleting.");
    mocks.deleteDraft.mockResolvedValueOnce({ id: ID, deleted: true });
    await click(button("Retry delete draft"));
    expect(mocks.deleteDraft).toHaveBeenLastCalledWith({ id: ID, revision: mocks.data!.revision });
  });
  it("locks draft operations and the dialog while a confirmed deletion is pending", async () => {
    mocks.data = { ...sample(), canDeleteDraft: true, currentVersion: null, versions: [], status: "draft" };
    await render(); await click(button("Delete draft")); const d = deferred<{ id: string; deleted: true }>(); mocks.deleteDraft.mockReturnValueOnce(d.promise);
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Delete draft")!);
    expect(button("Deleting…").disabled).toBe(true); expect(button("Cancel").disabled).toBe(true); expect(button("Preparing document…").disabled).toBe(true);
    await act(async () => d.resolve({ id: ID, deleted: true }));
  });
  it("confirms exactly one eligible unsigned signer and reports uncertain delivery without blind resend", async () => {
    const r = request(); r.status = "active"; r.expiresAt = Date.now() + 600000;
    r.recipients = [{ ...sample().draft.recipients[0], status: "invited", resend: { allowed: true, invitationAttempts: 3 } }, { ...sample().draft.recipients[0], id: "later", name: "Later signer", status: "waiting", resend: { allowed: false, invitationAttempts: 0, reason: "Waiting for an earlier signer." } }, { ...sample().draft.recipients[0], id: "signed", name: "Already signed", status: "signed" }, { ...sample().draft.recipients[0], id: "copy", name: "Copy only", role: "cc", status: "cc" }];
    mocks.history = [r]; await render();
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Synthetic Claimant"]')!;
    expect(trigger.disabled).toBe(false); expect(document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Later signer"]')!.disabled).toBe(true);
    expect(document.querySelector('button[aria-label="Resend signing link to Already signed"]')).toBeNull(); expect(document.querySelector('button[aria-label="Resend signing link to Copy only"]')).toBeNull();
    expect(document.body.textContent).toContain("create a new version and collect fresh signatures");
    await click(trigger); expect(document.body.textContent).toContain("Resend to this signer?"); expect(mocks.resend).not.toHaveBeenCalled();
    await click(button("Cancel")); expect(mocks.resend).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
    await click(trigger);
    const updated = structuredClone(r); updated.recipients[0].delivery = "pending"; updated.recipients[0].deliveryError = "Email acceptance is uncertain. No automatic resend."; updated.recipients[0].resend = { allowed: false, invitationAttempts: 4, reason: "Email acceptance is uncertain." };
    mocks.resend.mockImplementationOnce(async () => { mocks.history = [updated]; return updated; });
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Resend signing link")!);
    expect(mocks.resend).toHaveBeenCalledWith({ id: r.id, recipientId: "signer", invitationAttempts: 3 });
    expect(document.body.textContent).toContain("Email acceptance is uncertain"); expect(trigger.isConnected ? trigger.disabled : document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Synthetic Claimant"]')!.disabled).toBe(true);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(button("Refresh").disabled).toBe(false);
    expect(document.activeElement).toBe(button("Refresh"));
    expect(mocks.resend).toHaveBeenCalledTimes(1);
  });
  it("restores focus to enabled Refresh after accepted resend cooldown and pending history cleanup", async () => {
    const r = request(); r.status = "active"; r.expiresAt = Date.now() + 600000;
    r.recipients[0].resend = { allowed: true, invitationAttempts: 3 };
    mocks.history = [r]; await render();
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Synthetic Claimant"]')!;
    await click(trigger);
    const refresh = button("Refresh");
    const focusTrigger = vi.spyOn(trigger, "focus");
    const focusRefresh = vi.spyOn(refresh, "focus");
    const updated = structuredClone(r);
    updated.recipients[0].resend = { allowed: false, invitationAttempts: 4, reason: "Wait before resending this invitation again." };
    mocks.resend.mockImplementationOnce(async () => { mocks.history = [updated]; return updated; });
    const cleanup = deferred<{ data: AvowRequest[] }>();
    mocks.refetch.mockReturnValueOnce(cleanup.promise);
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Resend signing link")!);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(trigger.disabled).toBe(true); expect(refresh.disabled).toBe(true);
    expect(button("Void request").disabled).toBe(true);
    expect(focusTrigger).not.toHaveBeenCalled(); expect(focusRefresh).not.toHaveBeenCalled();
    await act(async () => cleanup.resolve({ data: [updated] }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(trigger.disabled).toBe(true); expect(refresh.disabled).toBe(false);
    expect(document.activeElement).toBe(refresh);
    expect(focusTrigger).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Email accepted by Gmail; inbox delivery not confirmed.");
    expect(mocks.resend).toHaveBeenCalledTimes(1);
    expect(mocks.resend).toHaveBeenCalledWith({ id: r.id, recipientId: "signer", invitationAttempts: 3 });
  });
  it("locks resend actions during delivery and keeps the dialog available after a server error", async () => {
    const r = request(); r.status = "active"; r.expiresAt = Date.now() + 600000;
    r.recipients[0] = { ...sample().draft.recipients[0], status: "invited", resend: { allowed: true, invitationAttempts: 1 } };
    mocks.history = [r]; await render(); await click(document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Synthetic Claimant"]')!);
    const d = deferred<AvowRequest>(); mocks.resend.mockReturnValueOnce(d.promise); await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Resend signing link")!);
    expect(button("Resending…").disabled).toBe(true); expect(button("Cancel").disabled).toBe(true); expect(button("Void request").disabled).toBe(true);
    await act(async () => d.resolve(r));
    await click(document.querySelector<HTMLButtonElement>('button[aria-label="Resend signing link to Synthetic Claimant"]')!);
    mocks.resend.mockRejectedValueOnce(new Error("Invitation delivery changed. Refresh signing history.")); await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(b => b.textContent === "Resend signing link")!);
    expect(document.body.textContent).toContain("Invitation delivery changed"); expect(button("Retry selected signer").disabled).toBe(false);
  });
});


describe("delete drafts directly from the saved-file library", () => {
  const rowDelete = () => container.querySelector<HTMLButtonElement>('[aria-label="Delete draft: Synthetic file"]')!;
  const confirmDelete = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(node => node.textContent === "Delete draft")!;
  async function library(kind: "total_loss" | "standalone" = "total_loss") {
    await act(async () => root.render(<AvowWorkspace kind={kind} onOpen={mocks.open} onBack={() => {}} />));
  }
  function unused(tl = true): AvowDocument {
    return { ...sample(tl), canDeleteDraft: true, currentVersion: null, versions: [], status: "draft" };
  }
  it.each(["total_loss", "standalone"] as const)("offers row Delete draft in %s without opening the editor and cancels safely", async kind => {
    mocks.list = [unused(kind === "total_loss")]; await library(kind);
    const trigger = rowDelete(); expect(trigger.disabled).toBe(false); expect(trigger.closest('button button')).toBeNull();
    await click(trigger);
    expect(document.body.textContent).toContain("Delete this draft?");
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(mocks.queries.get).not.toHaveBeenCalled(); expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
    await click(button("Cancel"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(document.activeElement).toBe(trigger);
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });
  it("removes sent-history and unknown capability actions with a visible reason", async () => {
    for (const capability of [false, undefined]) {
      mocks.list = [{ ...sample(true), canDeleteDraft: capability }]; await library();
      expect(rowDelete()).toBeNull();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(container.textContent).toContain(capability === false ? "Sent-file history is retained" : "Deletion eligibility unavailable");
    }
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });
  it("requires fresh-mounted list data and never exposes deletion in Team completed", async () => {
    mocks.list = [unused()]; mocks.listFetched = false; await library(); expect(rowDelete()).toBeNull();
    mocks.listFetched = true; await library(); expect(rowDelete()).not.toBeNull();
    await click(button("Team completed")); expect(rowDelete()).toBeNull();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });
  it("uses exact saved id/revision, preserves the row on conflict, retries once, then removes it and restores focus", async () => {
    mocks.list = [unused()]; await library(); await click(rowDelete());
    mocks.deleteDraft.mockRejectedValueOnce(new Error("The draft changed. Refresh files before deleting."));
    await click(confirmDelete());
    expect(document.body.textContent).toContain("The draft changed. Refresh files before deleting.");
    expect(rowDelete()).not.toBeNull(); expect(mocks.invalidate).not.toHaveBeenCalled();
    mocks.deleteDraft.mockResolvedValueOnce({ id: ID, deleted: true });
    await click(button("Retry delete draft"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(mocks.deleteDraft).toHaveBeenCalledTimes(2);
    expect(mocks.deleteDraft).toHaveBeenLastCalledWith({ id: ID, revision: 4 });
    expect(mocks.invalidate).toHaveBeenCalledOnce(); expect(rowDelete()).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain('Draft “Synthetic file” deleted.');
    expect(document.activeElement).toBe(button("Refresh files"));
    for (const mutation of [mocks.save, mocks.generate, mocks.send, mocks.create]) expect(mutation).not.toHaveBeenCalled();
  });
  it("locks all library actions and prevents repeated submission during deletion and refresh cleanup", async () => {
    mocks.list = [unused()]; await library(); await click(rowDelete());
    const deletion = deferred<{ id: string; deleted: true }>(); const cleanup = deferred<void>();
    mocks.deleteDraft.mockReturnValueOnce(deletion.promise); mocks.invalidate.mockReturnValueOnce(cleanup.promise);
    await click(confirmDelete()); await click(button("Deleting…"));
    expect(mocks.deleteDraft).toHaveBeenCalledTimes(1);
    for (const label of ["Cancel", "My files", "Team completed", "Refresh files", "New Total Loss file"]) expect(button(label).disabled).toBe(true);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Search saved files"]')!.disabled).toBe(true);
    await click(button("Cancel")); expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await act(async () => deletion.resolve({ id: ID, deleted: true }));
    expect(button("Cancel").disabled).toBe(true);
    await act(async () => cleanup.resolve());
    expect(button("Refresh files").disabled).toBe(false);
    expect(mocks.deleteDraft).toHaveBeenCalledTimes(1);
  });
  it("reports successful deletion separately from refresh failure and never resurrects the stale row", async () => {
    mocks.list = [unused()]; await library(); await click(rowDelete());
    mocks.deleteDraft.mockResolvedValueOnce({ id: ID, deleted: true }); mocks.invalidate.mockRejectedValueOnce(new Error("Synthetic refresh failure"));
    await click(confirmDelete());
    expect(rowDelete()).toBeNull(); expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("deleted. Refresh files to update the rest of the library.");
    expect(button("Retry delete draft")).toBeUndefined();
    await click(button("Refresh files")); await library();
    expect(rowDelete()).toBeNull(); expect(mocks.deleteDraft).toHaveBeenCalledOnce();
  });
  it("fences a late deletion response after switching identity", async () => {
    mocks.list = [unused()]; await library(); await click(rowDelete());
    const deletion = deferred<{ id: string; deleted: true }>(); mocks.deleteDraft.mockReturnValueOnce(deletion.promise);
    await click(confirmDelete());
    mocks.user = { id: 2, role: "user", handlerProfileId: 92 }; mocks.list = []; await library();
    await act(async () => deletion.resolve({ id: ID, deleted: true }));
    expect(mocks.invalidate).not.toHaveBeenCalled(); expect(container.textContent).not.toContain('Draft “Synthetic file” deleted.');
    expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(mocks.open).not.toHaveBeenCalled();
  });
});


describe("Total Loss required field checkpoint", () => {
  it.each(["missing", "null", "version", "versionId", "sha256", "sourceRevision", "confirmedByUserId", "confirmedAt"] as const)("rejects a %s server checkpoint after an explicit final-field action", async invalid => {
    mocks.data = sample(true);
    const generate = mocks.generate.getMockImplementation()!;
    mocks.generate.mockImplementationOnce(async input => {
      const next = await generate(input) as AvowDocument;
      const checkpoint = next.currentVersion!.tlFieldCheckpoint!;
      if (invalid === "missing") delete next.currentVersion!.tlFieldCheckpoint;
      else if (invalid === "null") Object.assign(next.currentVersion!, { tlFieldCheckpoint: null });
      else if (invalid === "version") Object.assign(checkpoint, { version: 2 });
      else if (invalid === "versionId") checkpoint.versionId = ID;
      else if (invalid === "sha256") checkpoint.sha256 = "d".repeat(64);
      else if (invalid === "sourceRevision") checkpoint.sourceRevision += 1;
      else if (invalid === "confirmedByUserId") checkpoint.confirmedByUserId = 0;
      else checkpoint.confirmedAt = 0;
      return next;
    });
    await render();
    await click(button("2 · Recipients & fields"));
    await click(button("Continue to review"));
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4, finalizeFields: true });
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(Array.from(container.querySelectorAll('[role="alert"]')).some(node => node.textContent?.includes("The server did not confirm the required fields for this PDF."))).toBe(true);
    expect(container.textContent).not.toContain("Fields saved and final preview generated");
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(review().disabled).toBe(true); expect(review().checked).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("requires the same field action for a handler without consulting or writing browser storage", async () => {
    mocks.user = { id: 2, role: "user", handlerProfileId: 9 };
    mocks.data = sample(true);
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => "true");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await render();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await readyToSend();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4, finalizeFields: true });
    expect(mocks.data!.currentVersion!.tlFieldCheckpoint?.confirmedByUserId).toBe(2);
    expect(getItem).not.toHaveBeenCalled(); expect(setItem).not.toHaveBeenCalled();
    await render(null);
    await render(ID);
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(review().checked).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(getItem).not.toHaveBeenCalled(); expect(setItem).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(["solo", "co-owner", "representative"])("lands a generated %s working packet at the prominent required field step", async profile => {
    mocks.data = profile === "co-owner" ? coOwnedSample() : sample(true);
    if (profile === "representative") {
      mocks.data.draft.tl!.poaRepresentativeEmail = "representative@example.invalid";
      mocks.data.currentVersion!.suggestedFields!.push(...(["signature", "date", "text"] as const).map((type, index) => ({ type, page: 3, x: 10 + index * 25, y: 90, width: 20, height: 4, required: true, label: `POA Representative ${type}` })));
    }
    mocks.data.draft.fields = [];
    await render();
    await click(button("Continue to step 2"));
    expect(button("2 · Recipients & fields").textContent).toBe("2 · Recipients & fields");
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    const checkpoint = container.querySelector('[aria-label="Required field checkpoint"]')!;
    expect(checkpoint.textContent).toContain("Continue to review");
    expect(container.textContent).toContain("The server must confirm its required fields; Save draft alone does not complete this step.");
    expect(checkpoint.querySelector('[role="status"]')?.textContent).toContain("needs a required");
    expect(checkpoint.compareDocumentPosition(container.querySelector('[data-testid="field-editor"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button("Continue to review").disabled).toBe(true);
    await click(button("Add suggested TL signature fields"));
    expect(mocks.field!.fields.length).toBe(profile === "co-owner" ? 16 : profile === "representative" ? 11 : 8);
    expect(button("Continue to review").disabled).toBe(false);
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4 });
    expect(mocks.data!.currentVersion!.tlFieldCheckpoint).toBeUndefined();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(container.textContent).toContain("Working PDF only — required field step unfinished.");
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it("saves suggested fields and custom extras before generating the exact final version, then requires its render and review", async () => {
    mocks.data = sample(true);
    mocks.data.draft.fields = [];
    await render();
    await click(button("Continue to step 2"));
    const working = mocks.data!.currentVersion!;
    await click(button("Add suggested TL signature fields"));
    const extra = { ...mocks.field!.fields[0], id: "custom-extra", type: "initials" as const, page: 4, label: "Custom extra initials" };
    await act(async () => mocks.field!.onChange([...mocks.field!.fields, extra]));
    const pending = structuredClone(mocks.field!.fields);
    await click(button("Continue to review"));
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0][0].draft.fields).toEqual(pending);
    expect(mocks.save.mock.calls[0][0].draft.fields).toContainEqual(extra);
    expect(mocks.generate).toHaveBeenLastCalledWith({ id: ID, revision: 6, finalizeFields: true });
    expect(mocks.data!.versions).toContainEqual(working);
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Fields saved and final preview generated");
    expect(review().disabled).toBe(true);
    expect(mocks.pdf!.src).toBe(mocks.data!.currentVersion!.url);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review());
    await click(button("Send with AvowPrint"));
    await click(button("Send signing request"));
    expect(mocks.send).toHaveBeenCalledWith({ id: ID, revision: 7, versionId: mocks.data!.currentVersion!.id, sha256: mocks.data!.currentVersion!.sha256 });
  });

  it("blocks saved old TL previews and cannot bypass the field step by generating from Review", async () => {
    mocks.data = sample(true);
    await render();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    await click(review());
    expect(review().checked).toBe(false);
    expect(button("Generate & preview")).toBeUndefined();
    expect(button("Continue to step 2")).toBeUndefined();
    expect(button("Continue to review")).toBeUndefined();
    expect(mocks.generate).not.toHaveBeenCalled();
    await click(button("2 · Recipients & fields"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("Go to required Place fields step"));
    await click(button("Continue to review"));
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(review().disabled).toBe(true);
  });

  it("Save file alone does not finish field placement", async () => {
    mocks.data = sample(true);
    mocks.data.draft.fields = [];
    await render();
    await click(button("2 · Recipients & fields"));
    await click(button("Add suggested TL signature fields"));
    await click(button("Save draft"));
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it.each(["blank", "partial"])("keeps standalone %s recipient previews available before placing fields", async completeness => {
    mocks.data = sample();
    mocks.data.draft.fields = [];
    if (completeness === "blank") mocks.data.draft.recipients = [];
    else mocks.data.draft.recipients[0] = { ...mocks.data.draft.recipients[0], name: "", email: "" };
    await render();
    expect(button("Continue to step 2").disabled).toBe(false);
    await click(button("Continue to step 2"));
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[data-testid="field-editor"]')).not.toBeNull();
    expect(mocks.field!.disabled).toBe(true);
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 4 });
    expect(mocks.data!.currentVersion!.tlFieldCheckpoint).toBeUndefined();
    expect(container.textContent).not.toContain("required field step unfinished");
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it("invalidates final-field proof on a reverted money change and ignores the retired preview callback", async () => {
    mocks.data = sample(true);
    await render();
    await readyToSend();
    const oldPdf = mocks.pdf!;
    await click(button("1 · Add document"));
    const original = mocks.tl!.value;
    await act(async () => {
      mocks.tl!.onChange({ ...original, adjustedValue: "9999.00" });
      mocks.tl!.onChange(original);
      oldPdf.onFirstPageRendered();
    });
    expect(container.textContent).not.toContain("Unsaved changes");
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it("rechecks the required checkpoint in an already-open Send confirmation after a same-tick field edit", async () => {
    mocks.data = sample(true);
    await render();
    await readyToSend();
    await click(button("2 · Recipients & fields"));
    await click(button("Send with AvowPrint"));
    const staleConfirm = button("Send signing request");
    await act(async () => {
      mocks.field!.onChange(mocks.field!.fields.map((field, index) => index ? field : { ...field, x: field.x + 1 }));
      staleConfirm.click();
    });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(button("Send signing request").disabled).toBe(true);
  });

  it("clears final-field proof when the native account remounts the same TL file", async () => {
    mocks.data = sample(true);
    await render();
    await readyToSend();
    expect(mocks.data!.currentVersion!.tlFieldCheckpoint?.versionId).toBe(mocks.data!.currentVersion!.id);
    mocks.user = { id: 2, role: "user", handlerProfileId: null };
    await render();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });
});


describe("Total Loss current-generation field source", () => {
  it.each(["money", "source"])("requires a rebuilt working PDF after a %s change before finalizing fields", async changed => {
    mocks.data = sample(true);
    await render();
    await readyToSend();
    await click(button("1 · Add document"));
    await act(async () => {
      const p = mocks.tl!;
      if (changed === "money") p.onChange({ ...p.value, adjustedValue: "3000.00" });
      else { p.onChange({ ...p.value, unavailable: { ...p.value.unavailable, license: "" } }); p.onAttachmentsChange({ ...p.attachments, license: ["original"] }); }
    });
    await click(button("2 · Recipients & fields"));
    expect(button("Continue to review").disabled).toBe(true);
    expect(button("Continue to step 2")).toBeUndefined();
    expect(container.querySelector('#avow-field-review-status')?.textContent).toContain("Return to Step 1 and choose Continue to step 2");
    await click(button("1 · Add document"));
    await click(button("Continue to step 2"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(button("Continue to review").disabled).toBe(false);
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not confirm the field checkpoint if final PDF generation fails", async () => {
    mocks.data = sample(true);
    await render();
    await click(button("2 · Recipients & fields"));
    mocks.generate.mockRejectedValueOnce(new Error("Synthetic generation conflict"));
    await click(button("Continue to review"));
    expect(container.textContent).toContain("Synthetic generation conflict");
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });
});

describe("never-sent generated drafts and packet-source recovery", () => {
  it.each([false, true])("allows a generated never-sent %s file to be deleted from its editor", async tl => {
    mocks.data = { ...sample(tl), canDeleteDraft: true };
    const onBack = vi.fn();
    await act(async () => root.render(<AvowWorkspace kind={tl ? "total_loss" : "standalone"} id={ID} onOpen={mocks.open} onBack={onBack} />));
    expect(button("Delete draft").disabled).toBe(false);
    await click(button("Delete draft"));
    expect(document.body.textContent).toContain("including generated previews");
    await click(button("Cancel"));
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
    await click(button("Delete draft"));
    mocks.deleteDraft.mockResolvedValueOnce({ id: ID, deleted: true });
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(node => node.textContent === "Delete draft")!);
    expect(mocks.deleteDraft).toHaveBeenCalledOnce();
    expect(mocks.deleteDraft).toHaveBeenLastCalledWith({ id: ID, revision: 4 });
    expect(onBack).toHaveBeenCalledOnce();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(["total_loss", "standalone"] as const)("allows generated never-sent %s library deletion without opening the file", async kind => {
    mocks.list = [{ ...sample(kind === "total_loss"), canDeleteDraft: true }];
    await act(async () => root.render(<AvowWorkspace kind={kind} onOpen={mocks.open} onBack={() => {}} />));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Delete draft: Synthetic file"]')!;
    expect(trigger.disabled).toBe(false);
    await click(trigger);
    mocks.deleteDraft.mockResolvedValueOnce({ id: ID, deleted: true });
    await click(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find(node => node.textContent === "Delete draft")!);
    expect(mocks.deleteDraft).toHaveBeenCalledOnce();
    expect(mocks.deleteDraft).toHaveBeenLastCalledWith({ id: ID, revision: 4 });
    expect(container.querySelector('[aria-label="Delete draft: Synthetic file"]')).toBeNull();
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.queries.get).not.toHaveBeenCalled();
  });

  it("immediately protects the editor after a signing request is created despite a stale deletion hint", async () => {
    mocks.data = { ...sample(), canDeleteDraft: true };
    await render();
    expect(button("Delete draft").disabled).toBe(false);
    await readyToSend();
    mocks.send.mockResolvedValueOnce(request());
    mocks.invalidate.mockRejectedValueOnce(new Error("Synthetic history refresh unavailable"));
    await click(button("Send with AvowPrint"));
    await click(button("Send signing request"));
    expect(button("Delete draft")).toBeUndefined();
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
    await click(button("Prepare a new version"));
    await click(button("1 · Add document"));
    await change(labelInput("File title"), "Later unsent edits");
    expect(button("Delete draft")).toBeUndefined();
    expect(labelInput("File title").value).toBe("Later unsent edits");
  });

  it("keeps a request-free send rejection deletable", async () => {
    mocks.data = { ...sample(), canDeleteDraft: true };
    await render(); await readyToSend();
    mocks.send.mockRejectedValueOnce(new Error("Required recipient details are missing. No request was created."));
    await click(button("Send with AvowPrint")); await click(button("Send signing request"));
    expect(document.body.textContent).toContain("No request was created");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(mocks.refetch).toHaveBeenCalled();
    expect(button("Delete draft").disabled).toBe(false);
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });

  it("discovers a retained request after an ambiguous send failure before offering draft deletion", async () => {
    mocks.data = { ...sample(), canDeleteDraft: true };
    await render(); await readyToSend();
    mocks.send.mockRejectedValueOnce(new Error("Synthetic response connection interrupted"));
    mocks.refetch.mockImplementationOnce(async () => { mocks.history = [request()]; return { data: mocks.history }; });
    await click(button("Send with AvowPrint")); await click(button("Send signing request"));
    await render();
    expect(mocks.refetch).toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(button("Delete draft")).toBeUndefined();
    expect(button("Send with AvowPrint")).toBeUndefined();
    expect(button("Prepare a new version")).toBeDefined();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledOnce();
  });

  it("reviews packet sources after a render failure without reloading, saving, or losing later edits", async () => {
    mocks.data = { ...sample(true), canDeleteDraft: true };
    mocks.data.draft.attachments.ccc = ["retained-ccc"];
    mocks.data.draft.tl!.unavailable.ccc = "";
    mocks.data.assets.push({ ...mocks.data.assets[0], id: "retained-ccc", slot: "ccc", filename: "ccc.pdf" });
    const retainedDraft = structuredClone(mocks.data.draft);
    const retainedVersion = mocks.data.currentVersion;
    await render();
    await click(button("2 · Recipients & fields"));
    mocks.generate.mockRejectedValueOnce(new Error("AvowPrint: Attachment ccc.pdf: Unsupported active PDF action or annotation; obtain a reviewed static original. The total-loss packet could not be rendered; no frozen version was replaced."));
    await click(button("Continue to review"));
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(button("Delete draft").disabled).toBe(false);
    expect(mocks.data.currentVersion).toBe(retainedVersion);
    await click(button("1 · Add document"));
    await change(labelInput("File title"), "Keep these unsaved edits");
    await click(button("2 · Recipients & fields"));
    const confirm = vi.spyOn(window, "confirm");
    mocks.save.mockClear(); mocks.refetch.mockClear();
    await click(button("Review packet sources"));
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(container.querySelector('[aria-label="CCC source"]'));
    expect(labelInput("File title").value).toBe("Keep these unsaved edits");
    expect(mocks.tl!.attachments).toEqual(retainedDraft.attachments);
    expect(mocks.tl!.value).toEqual(retainedDraft.tl);
    expect(mocks.refetch).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });
});


describe("sent-file status-first landing", () => {
  it.each(["active", "completing", "completed", "declined", "voided"] as const)("opens %s sent history instead of setup despite a stale deletion hint", async status => {
    mocks.data = { ...sample(true), canDeleteDraft: true };
    const r = request(); r.status = status; r.expiresAt = Date.now() + 600000;
    r.recipients[0] = { ...r.recipients[0], viewedAt: 123456, signedAt: status === "completed" ? 234567 : undefined, status: status === "completed" ? "signed" : "viewed" };
    mocks.history = [r];
    const before = structuredClone(mocks.data);
    await render();
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="tl-form"]')).toBeNull();
    for (const label of ["Delete draft", "Save draft", "Generate & preview", "Send with AvowPrint", "1 · Add document"]) expect(button(label)).toBeUndefined();
    expect(container.textContent).toContain("Signing document opened");
    expect(container.textContent).toContain("Email opened");
    expect(container.textContent).toContain("Not tracked. Opening the signing link is recorded separately.");
    expect(mocks.data).toEqual(before);
    for (const mutation of [mocks.save, mocks.generate, mocks.send, mocks.deleteDraft, mocks.resend, mocks.retry]) expect(mutation).not.toHaveBeenCalled();
  });

  it.each(["total_loss", "standalone"] as const)("keeps a newer unsent %s draft status-first and undeletable", async kind => {
    mocks.data = sample(kind === "total_loss");
    mocks.history = [request()];
    mocks.data = { ...mocks.data, canDeleteDraft: false, currentVersion: null, status: "draft" };
    await render();
    expect(button("Prepare a new version")).toBeDefined();
    expect(button("Delete draft")).toBeUndefined();
    await click(button("Prepare a new version"));
    await change(labelInput("File title"), "Preserved later unsent draft");
    const title = labelInput("File title");
    await click(button("View signing status"));
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(button("Delete draft")).toBeUndefined();
    await click(button("Prepare a new version"));
    expect(labelInput("File title").value).toBe("Preserved later unsent draft");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(title.isConnected).toBe(false);
    for (const mutation of [mocks.save, mocks.generate, mocks.send, mocks.deleteDraft]) expect(mutation).not.toHaveBeenCalled();
  });

  it("does not expose setup or deletion while only cached request history is available", async () => {
    mocks.data = { ...sample(true), canDeleteDraft: true };
    mocks.historyFetched = false;
    await render();
    expect(container.textContent).toContain("Checking signing requests");
    expect(button("Delete draft")).toBeUndefined();
    expect(button("Continue to step 2")).toBeUndefined();
    mocks.history = [request()]; mocks.historyFetched = true; await render();
    expect(container.querySelector('[data-testid="tl-form"]')).toBeNull();
    expect(button("Prepare a new version")).toBeDefined();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });

  it("hides a sent-library delete action even when its summary capability is stale", async () => {
    mocks.data = sample(true);
    mocks.list = [{ ...mocks.data, canDeleteDraft: true, signing: { awaitingSignatures: true, latestRequest: { id: OTHER, status: "active", versionNumber: 1, createdAt: 1, expiresAt: Date.now() + 600000, isCurrentVersion: true } } } as AvowDocument];
    await render(null);
    expect(container.querySelector('[aria-label="Delete draft: Synthetic file"]')).toBeNull();
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Open file: Synthetic file"]')!);
    expect(mocks.open).toHaveBeenCalledWith(ID);
    mocks.history = [request()]; await render(ID);
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="tl-form"]')).toBeNull();
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
  });
});

describe.each(["total_loss", "standalone"] as const)("%s protected library-to-editor flow", kind => {
  it.each([
    ["awaiting signatures", "active", false],
    ["completed", "completed", false],
    ["older sent request and newer draft", "active", true],
    ["older completed request and newer draft", "completed", true],
  ] as const)("omits deletion for %s despite canDeleteDraft true", async (_label, status, newerDraft) => {
    mocks.data = { ...sample(kind === "total_loss"), canDeleteDraft: true };
    const sent = { ...request(), status, expiresAt: Date.now() + 600000 };
    mocks.history = [sent];
    if (newerDraft) mocks.data = { ...mocks.data, status: "draft", currentVersion: null };
    const signing = {
      awaitingSignatures: status === "active",
      latestRequest: { id: sent.id, status, versionNumber: sent.versionNumber, createdAt: sent.createdAt, expiresAt: sent.expiresAt, isCurrentVersion: !newerDraft },
      ...(status === "completed" ? { latestCompleted: { id: sent.id, versionNumber: sent.versionNumber, completedAt: 123456 } } : {}),
    };
    mocks.list = [{ ...mocks.data, signing } as AvowDocument];
    const original = structuredClone(mocks.data);
    await act(async () => root.render(<AvowWorkspace kind={kind} onOpen={mocks.open} onBack={() => {}} />));
    expect(mocks.queries.list).toHaveBeenCalledWith({ kind, query: undefined, scope: "my_files" }, { retry: false });
    expect(container.querySelectorAll(".avow-file-row")).toHaveLength(1);
    expect(container.querySelector('[aria-label^="Delete draft:"]')).toBeNull();
    expect(button("Delete draft")).toBeUndefined();
    expect(container.textContent).toContain("Sent-file history is retained; this file cannot be deleted.");
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Open file: Synthetic file"]')!);
    expect(mocks.open).toHaveBeenCalledWith(ID);
    await act(async () => root.render(<AvowWorkspace kind={kind} id={ID} onOpen={mocks.open} onBack={() => {}} />));
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(button("Delete draft")).toBeUndefined();
    await click(button("Prepare a new version"));
    expect(button("Save draft")).toBeDefined();
    expect(button("Delete draft")).toBeUndefined();
    await click(button("View signing status"));
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    expect(button("Delete draft")).toBeUndefined();
    expect(mocks.data).toEqual(original);
    for (const mutation of [mocks.deleteDraft, mocks.save, mocks.generate, mocks.send]) expect(mutation).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});


describe("native scratch composition integration", () => {
  async function write(body: string) {
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('textarea[name="compositionBody"]')).toBeTruthy();
    });
    const input = container.querySelector<HTMLTextAreaElement>('textarea[name="compositionBody"]')!;
    expect(input).toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, body);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  it("saves exact text through native generation and requires fresh review after another wording edit", async () => {
    const original = structuredClone(mocks.data!);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await render(); await click(button("Write from scratch"));
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(container.querySelector('input[type="file"]')).toBeTruthy();
    const body = "First paragraph.\n\n  Second paragraph with exact spaces.  ";
    await write(body); expect(button("Continue to step 2").disabled).toBe(false);
    await click(button("Continue to step 2"));
    expect(mocks.save.mock.calls[0][0].draft).toMatchObject({ composition: { body }, attachments: { document: original.draft.attachments.document }, recipients: original.draft.recipients, fields: original.draft.fields });
    expect(mocks.data!.draft.composition?.body).toBe(body);
    expect(mocks.data!.versions).toContainEqual(original.currentVersion);
    expect(mocks.data!.assets).toEqual(original.assets);
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    await click(button("3 · Review & send"));
    expect(review().disabled).toBe(true); await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review()); expect(button("Send with AvowPrint").disabled).toBe(false);
    await click(button("1 · Add document")); await write(body + "Changed wording.");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("3 · Review & send")); expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("adds a written cover without replacing uploaded sources or requesting replacement approval", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const original = structuredClone(mocks.data!);
    await render(); await click(button("Write from scratch"));
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector('textarea[name="compositionBody"]')).toBeTruthy();
    });
    expect(container.querySelector('input[type="file"]')).toBeTruthy();
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.data!.draft.composition).toBeUndefined();
    expect(mocks.data!.draft.attachments.document).toEqual(original.draft.attachments.document);
    expect(button("Save draft").disabled).toBe(false);
  });
  it("removes composition only after confirmed Remove written cover selection and preserves native history", async () => {
    mocks.data!.draft.composition = { body: "Independent template wording." };
    mocks.data!.draft.attachments.document = [];
    const original = structuredClone(mocks.data!);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await render(); await click(button("Remove written cover"));
    expect(container.querySelector<HTMLTextAreaElement>('textarea[name="compositionBody"]')!.value).toBe(original.draft.composition!.body);
    confirm.mockReturnValue(true); await click(button("Remove written cover"));
    expect(container.querySelector('textarea[name="compositionBody"]')).toBeNull();
    expect(button("Continue to step 2").disabled).toBe(true); await click(button("Save draft"));
    const saved = mocks.save.mock.calls[0][0].draft;
    expect(Object.prototype.hasOwnProperty.call(saved, "composition")).toBe(false);
    expect(saved.recipients).toEqual(original.draft.recipients); expect(saved.fields).toEqual(original.draft.fields);
    expect(mocks.data!.versions).toEqual(original.versions); expect(mocks.data!.assets).toEqual(original.assets);
    expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("native ordered sources and workflow generation readiness", () => {
  const workflow = () => ({ id: "10000000-0000-4000-8000-000000000001", revision: 1, name: "Agreement workflow", steps: [{ id: "agreement", label: "Agreement", required: true, assetIds: [] as string[] }] });
  it("blocks generation for a missing required step, then uses the assigned selected source", async () => {
    mocks.data!.draft.workflow = workflow();
    await render();
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(container.textContent).toContain("Agreement: Add at least one attachment");
    const assignment = container.querySelector<HTMLSelectElement>('[aria-label="Document packet sources"] select')!;
    await change(assignment, "agreement");
    expect(button("Continue to step 2").disabled).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("Continue to step 2"));
    expect(mocks.save.mock.calls[0][0].draft.workflow.steps[0].assetIds).toEqual(["original"]);
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    await click(button("3 · Review & send"));
    expect(review().disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered()); await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
  });
  it("invalidates review on reordered source PDFs without changing an earlier version", async () => {
    const other = { ...mocks.data!.assets[0], id: "second", filename: "second.pdf" };
    mocks.data!.assets.push(other); mocks.data!.draft.attachments.document.push(other.id);
    const original = structuredClone(mocks.data!);
    await render(); await readyToSend();
    await click(button("1 · Add document"));
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Move second.pdf up"]')!);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("Save draft"));
    expect(mocks.save.mock.calls[0][0].draft.attachments.document).toEqual(["second", "original"]);
    expect(mocks.data!.versions).toEqual(original.versions);
    await click(button("3 · Review & send"));
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("uploads multiple PDFs through explicit append transport and keeps the written cover and original source", async () => {
    mocks.data!.draft.composition = { body: "Written cover stays first." };
    const original = structuredClone(mocks.data!);
    const additions = ["two", "three"].map(id => ({ ...original.assets[0], id, filename: `${id}.pdf` }));
    const uploaded = { ...original, revision: 5, currentVersion: null, status: "draft", assets: [...original.assets, ...additions], draft: { ...original.draft, attachments: { ...original.draft.attachments, document: ["original", "two", "three"] } } };
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => uploaded });
    await render();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.multiple).toBe(true);
    const files = [new File(["two"], "two.pdf", { type: "application/pdf" }), new File(["three"], "three.pdf", { type: "application/pdf" })];
    await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: files }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(mocks.fetch).toHaveBeenCalledOnce();
    const options = mocks.fetch.mock.calls[0][1];
    expect(options.credentials).toBe("same-origin"); expect(options.body.get("append")).toBe("true");
    expect(options.body.get("revision")).toBe("4"); expect(options.body.getAll("files").map((file: File) => file.name)).toEqual(["two.pdf", "three.pdf"]);
    expect(mocks.data!.draft.composition).toEqual(original.draft.composition);
    expect(mocks.data!.draft.attachments.document).toEqual(["original"]); // query fixture is not mutated by the hook
    const rows = Array.from(container.querySelectorAll('[aria-label="Packet order"] ol > li'));
    expect(rows).toHaveLength(3);
    expect(rows.map(row => row.querySelector("p")!.textContent)).toEqual([`1. ${original.assets[0].filename}`, "2. two.pdf", "3. three.pdf"]);
    expect(Array.from(container.querySelectorAll("textarea")).map(textarea => textarea.value)).toContain("Written cover stays first.");
    expect(mocks.data!.versions).toEqual(original.versions); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([
    ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/octet-stream"],
    ["doc", "application/msword", "application/msword"],
  ])("uploads a Claims %s release without replacing PDF originals and requires fresh generated field review before Send (browser MIME %s/%s)", async (extension, mime, browserMime) => {
    const original = structuredClone(mocks.data!);
    const addition = { ...original.assets[0], id: "word-release", filename: `carrier-release.${extension}`, mimeType: mime, pages: 2 };
    const uploaded = { ...original, revision: 5, currentVersion: null, status: "draft", assets: [...original.assets, addition], draft: { ...original.draft, attachments: { ...original.draft.attachments, document: ["original", addition.id] } } } as AvowDocument;
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => { mocks.data = uploaded; return uploaded; } });
    await render(); const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toContain(".doc,application/msword"); expect(input.accept).toContain(".docx"); expect(input.accept).toContain(".pdf"); expect(input.accept).not.toContain("image/");
    expect(container.textContent).toContain("Word files are converted to PDF with the original retained");
    expect(container.textContent).toContain("Review the converted layout before sending");
    await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: [new File(["synthetic Word source"], addition.filename, { type: browserMime })] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(mocks.fetch).toHaveBeenCalledOnce(); const options = mocks.fetch.mock.calls[0][1];
    expect(options.credentials).toBe("same-origin"); expect(options.body.get("append")).toBe("true"); expect(options.body.get("revision")).toBe("4");
    expect(options.body.getAll("files").map((file: File) => file.name)).toEqual([addition.filename]);
    expect(container.textContent).toContain("Word original"); expect(container.textContent).toContain(original.assets[0].filename);
    expect(mocks.data!.versions).toEqual(original.versions); expect(mocks.generate).not.toHaveBeenCalled();
    await click(button("Continue to step 2")); expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(mocks.field!.disabled).toBe(false); expect(button("Send with AvowPrint").disabled).toBe(true);
    const fields = mocks.field!.fields.map(field => ({ ...field, x: field.x + 1 }));
    await act(async () => mocks.field!.onChange(fields)); await click(button("Continue to review"));
    expect(mocks.save.mock.calls.at(-1)![0].draft.fields).toEqual(fields);
    expect(mocks.data!.assets).toEqual(uploaded.assets); expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("3 · Review & send")); expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered()); expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review()); expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.setup).not.toHaveBeenCalled(); expect(mocks.driveChoose).not.toHaveBeenCalled();
  });
  it.each([["macro.docm", "application/vnd.ms-word.document.macroEnabled.12"], ["image.png", "image/png"]])("rejects unsupported Claims source %s before upload", async (filename, type) => {
    await render(); const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: [new File(["synthetic"], filename, { type })] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("not a supported PDF, DOC or DOCX file");
    expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("company-only native Drive integration", () => {
  it("keeps independently admitted native admins on company-only sender guidance", async () => {
    mocks.readiness = { ...mocks.readiness!, senderReady: false, sealReady: false };
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin claimsAccess companyWorkspace />));
    expect(container.textContent).not.toContain("Native signing setup");
    await click(button("2 · Recipients & fields"));
    expect(container.querySelector('a[href="/rental-handoff"]')).toBeNull();
    expect(container.textContent).not.toContain("Manage the shared Gmail sender");
    expect(container.textContent).toContain("Ask the company owner to connect the shared email sender.");
    expect(button("Set up native seal")).toBeTruthy();
    expect(mocks.setup).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  async function companyEditor() {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace />));
  }
  async function prepareSelection() {
    await click(button("Import from Drive"));
    expect(container.querySelector('[aria-label="Selected file review"]')).toBeTruthy();
  }
  it("mounts genuine Drive preparation only for the company sender editor and admits DOCX/image choices", async () => {
    await render();
    expect(container.textContent).not.toContain("Import from Google Drive");
    expect(mocks.driveReadiness).not.toHaveBeenCalled();
    await companyEditor();
    expect(container.textContent).toContain("Import from Google Drive");
    expect(mocks.driveReadiness).toHaveBeenCalledOnce();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toContain(".docx"); expect(input.accept).toContain("image/png");
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires selected-file acceptance then appends once, retains cover/history, and confirms import across native busy transitions", async () => {
    mocks.data!.draft.composition = { body: "Retained written cover." };
    const original = structuredClone(mocks.data!);
    const addition = { ...original.assets[0], id: "drive-source", filename: "drive-original.pdf" };
    const uploaded = { ...original, revision: 5, currentVersion: null, status: "draft", assets: [...original.assets, addition], draft: { ...original.draft, attachments: { ...original.draft.attachments, document: ["original", "drive-source"] } } };
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => uploaded });
    await companyEditor(); await prepareSelection();
    expect(mocks.fetch).not.toHaveBeenCalled();
    await click(button("Import selected file"));
    expect(mocks.fetch).toHaveBeenCalledOnce();
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toBe(`/api/avowprint/documents/${ID}/assets`);
    expect(options.credentials).toBe("same-origin"); expect(options.body.get("slot")).toBe("document");
    expect(options.body.get("append")).toBe("true"); expect(options.body.get("revision")).toBe("4");
    expect(options.body.getAll("files").map((file: File) => file.name)).toEqual(["drive-original.pdf"]);
    expect(container.textContent).toContain("File imported. Review it in the editor before continuing.");
    expect(container.textContent).not.toContain("Import could not be confirmed");
    expect(Array.from(container.querySelectorAll("textarea")).map(node => node.value)).toContain("Retained written cover.");
    expect(container.textContent).toContain("drive-original.pdf");
    expect(mocks.data!.versions).toEqual(original.versions); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("blocks another import after uncertain native upload and does not unlock on a void saved-file reload", async () => {
    await companyEditor(); await prepareSelection(); await click(button("Import selected file"));
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Import could not be confirmed");
    expect(button("Import from Drive").disabled).toBe(true);
    const driveSource = container.querySelector<HTMLElement>("[data-avow-drive-source]")!;
    await click(button("2 · Recipients & fields")); expect(driveSource.hidden).toBe(true);
    await click(button("1 · Add document"));
    expect(container.querySelector("[data-avow-drive-source]")).toBe(driveSource);
    expect(driveSource.hidden).toBe(false); expect(button("Import from Drive").disabled).toBe(true);
    await click(button("Reload saved files"));
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(button("Import from Drive").disabled).toBe(true);
    expect(mocks.fetch).toHaveBeenCalledOnce(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("shows unavailable Google setup without advertising an enabled connection or importing", async () => {
    mocks.driveReadiness.mockResolvedValue({ configured: false, connected: false });
    await companyEditor();
    expect(container.textContent).toContain("Setup required"); expect(button("Connect Google Drive").disabled).toBe(true);
    expect(mocks.driveChoose).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("keeps company sent status and completed copies free of source import controls", async () => {
    mocks.history = [request()];
    await companyEditor();
    expect(container.querySelector('[aria-label="Sent file signing status"]')).toBeTruthy();
    expect(container.textContent).not.toContain("Import from Google Drive");
    expect(mocks.driveReadiness).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
});

describe("company Prepare, Place fields and final PDF sequence", () => {
  async function company() {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace />));
  }
  const fieldPreparation = () => container.querySelector('[aria-label="Company field preparation"]')!;
  async function realFields(companyMode = true, pageSize?: { width: number; height: number }) {
    mocks.realFieldEditor = true;
    vi.stubGlobal("IntersectionObserver", class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
    const width = pageSize?.width ?? (mocks.data!.kind === "total_loss" ? 800 : 600);
    const height = pageSize?.height ?? (mocks.data!.kind === "total_loss" ? 1000 : 800);
    const pdf = {
      numPages: mocks.data!.currentVersion!.pages,
      getPage: vi.fn(async () => ({
        view: [0, 0, width, height], userUnit: 1,
        getViewport: () => ({ width, height, rotation: 0, transform: [1, 0, 0, -1, 0, height] }),
        render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
        getTextContent: async () => ({ items: [{ str: "Signature: ________", width: 360, height: 12, transform: [12, 0, 0, 12, 60, 700], dir: "ltr" }] }),
      })),
    };
    mocks.loadPdf.mockResolvedValue({ promise: Promise.resolve(pdf), destroy: vi.fn().mockResolvedValue(undefined) });
    mocks.fetch.mockResolvedValue({ ok: true, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(8) });
    if (companyMode) { await company(); await click(button("Continue to step 2")); }
    else { await render(); await click(button("2 · Recipients & fields")); }
    for (let count = 0; count < 100 && (container.querySelectorAll('[role="application"]').length !== pdf.numPages || button("Place Signature field")?.disabled); count++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 2)); });
    expect(container.querySelectorAll('[role="application"]')).toHaveLength(pdf.numPages);
    for (const element of Array.from(container.querySelectorAll('[role="application"]'))) {
      vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 100, top: 100, right: 700, bottom: 900, width: 600, height: 800 } as DOMRect);
    }
    return pdf;
  }
  it.each(["manual", "suggested"] as const)("enables Continue immediately after actual %s field placement and saves/generates the exact Step 3 PDF", async mode => {
    mocks.data!.draft.fields = [];
    const initial = structuredClone(mocks.data!);
    await realFields();
    expect(button("Continue to review").disabled).toBe(true);
    expect(fieldPreparation().textContent).toContain("Synthetic Claimant needs a required signature field.");
    expect(mocks.pdf).toBeNull();
    if (mode === "manual") {
      await click(container.querySelector<HTMLButtonElement>('[aria-label="Place Signature field"]')!);
    } else {
      const analysis = Array.from(container.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent === "Analyze document (experimental)")!;
      analysis.open = true;
      await click(button("Analyze document"));
      for (let count = 0; count < 100 && !button("Apply suggested fields"); count++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 2)); });
      expect(button("Continue to review").disabled).toBe(true);
      await click(button("Apply suggested fields"));
    }
    const fields = structuredClone(mocks.field!.fields);
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.every(field => field.recipientId === "signer" && field.type === "signature" && field.required)).toBe(true);
    expect(button("Continue to review").disabled).toBe(false);
    expect(fieldPreparation().textContent).toContain("Ready to review");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    if (mode === "manual") {
      await click(container.querySelector<HTMLInputElement>("#avow-inspector-required")!);
      expect(button("Continue to review").disabled).toBe(true);
      expect(fieldPreparation().textContent).toContain("Synthetic Claimant needs a required signature field.");
      await click(container.querySelector<HTMLInputElement>("#avow-inspector-required")!);
      expect(button("Continue to review").disabled).toBe(false);
    }
    expect(mocks.pdf).toBeNull();
    await click(button("Continue to review"));
    expect(mocks.save).toHaveBeenCalledWith({ id: ID, revision: 4, title: initial.title, claimNumber: null, draft: { ...initial.draft, fields } });
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.pdf!.src).toBe(mocks.data!.currentVersion!.url);
    expect(mocks.data!.draft.fields).toEqual(fields);
    expect(mocks.data!.versions).toContainEqual(initial.currentVersion);
    expect(mocks.data!.assets).toEqual(initial.assets);
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([false, true])("shares the actual opt-in Analyze editor with Claims total-loss=%s without replacing native gates", async totalLoss => {
    mocks.data = sample(totalLoss);
    mocks.data.draft.fields = [];
    const sources = structuredClone(mocks.data.draft.attachments);
    const recipients = structuredClone(mocks.data.draft.recipients);
    const pdf = await realFields(false);
    expect(mocks.field!.companyWorkspace).toBe(true); expect(mocks.field!.suggestFields).toBe(true);
    expect(container.querySelectorAll('[role="application"]')).toHaveLength(pdf.numPages);
    expect(button("Next")).toBeUndefined();
    const analysis = Array.from(container.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent === "Analyze document (experimental)")!;
    expect(analysis.open).toBe(false);
    analysis.open = true;
    await click(button("Analyze document"));
    for (let count = 0; count < 100 && !button("Apply suggested fields"); count++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 2)); });
    expect(mocks.field!.fields).toEqual([]);
    await click(button("Apply suggested fields"));
    const generic = structuredClone(mocks.field!.fields);
    expect(generic).toHaveLength(pdf.numPages);
    expect(generic.every(field => field.type === "signature" && field.recipientId === "signer")).toBe(true);
    expect(mocks.field!.recipients).toEqual(recipients);
    expect(mocks.data!.draft.attachments).toEqual(sources);
    if (totalLoss) {
      expect(button("Continue to review").disabled).toBe(true);
      expect(container.querySelector("#avow-field-review-status")?.textContent).toContain("Claimant needs a required");
      await click(button("Add suggested TL signature fields"));
      expect(generic.every(field => mocks.field!.fields.some(current => current.id === field.id))).toBe(true);
      expect(button("Continue to review").disabled).toBe(false);
      await click(button("Continue to review"));
      expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5, finalizeFields: true });
      expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
      expect(mocks.data!.currentVersion!.tlFieldCheckpoint?.versionId).toBe(mocks.data!.currentVersion!.id);
    } else {
      const description = button("Continue to review").getAttribute("aria-describedby");
      expect(description).toBe("avow-field-review-status");
      await click(button("Continue to review"));
      expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
      expect(mocks.data!.currentVersion!.tlFieldCheckpoint).toBeUndefined();
      await click(button("3 · Review & send"));
    }
    expect(mocks.pdf!.renderPageOverlay).toBeTypeOf("function");
    expect(review().disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered()); await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(["solo", "co-owner", "co-owner and representative", "native default signatures"] as const)("continues after actual manual-only TL placement for %s without suggested IDs, labels or exact box sizes", async profile => {
    const nativeDefaults = profile === "native default signatures";
    mocks.data = profile === "solo" || nativeDefaults ? sample(true) : coOwnedSample();
    if (nativeDefaults) mocks.data.currentVersion!.suggestedFields = mocks.data.currentVersion!.suggestedFields!.map(area => area.page === 3 ? { ...area, x: (area.type === "date" ? 219.6 : 46.01) / 612 * 100, y: (792 - 106.04 - 15.84) / 792 * 100, width: (area.type === "date" ? 72.72 : 160.63) / 612 * 100, height: 15.84 / 792 * 100 } : { ...area, x: (area.type === "date" ? 402.9 : 54) / 612 * 100, y: (area.type === "name" ? 560 : 527) / 792 * 100, width: (area.type === "date" ? 155.1 : 332.3) / 612 * 100, height: (area.type === "name" ? 18 : 19) / 792 * 100 });
    if (profile === "co-owner and representative") {
      mocks.data.draft.tl!.poaRepresentativeEmail = "representative@example.invalid";
      mocks.data.currentVersion!.suggestedFields!.push(...(["signature", "date", "text"] as const).map((type, index) => ({ type, page: 3, x: 10 + index * 25, y: 90, width: 20, height: 4, required: true, label: `POA Representative ${type}` })));
      mocks.data.draft = syncTLOwnerRecipients(mocks.data.draft);
    }
    const custom: AvowField = { id: "retained-custom", recipientId: "signer", type: "initials", page: 4, x: 10, y: 10, width: 8, height: 3, required: false, label: "Custom attachment initials" };
    mocks.data.draft.fields = [custom];
    const initial = structuredClone(mocks.data);
    const areas = initial.currentVersion!.suggestedFields!;
    await realFields(false, nativeDefaults ? { width: 612, height: 792 } : undefined);
    expect(button("Continue to review").disabled).toBe(true);
    for (const [index, area] of Array.from(areas.entries())) {
      const recipientId = /representative/i.test(area.label) ? "poa-representative" : /co-owner/i.test(area.label) ? "co-owner" : "signer";
      await change(container.querySelector<HTMLSelectElement>("#avow-recipient")!, recipientId);
      await click(button(`Place ${area.type[0].toUpperCase() + area.type.slice(1)} field`));
      // Use the real editor's precise-position controls. Generic manual fields
      // use contained boxes or an unchanged default signature at the genuine
      // baseline; neither requires an exact copy of the renderer's rectangle.
      const precise = container.querySelector<HTMLInputElement>("#avow-x")!.closest("details")!;
      precise.open = true;
      await change(container.querySelector<HTMLInputElement>("#avow-position-page")!, String(area.page));
      const defaultSignature = nativeDefaults && area.type === "signature";
      if (!defaultSignature) {
        await change(container.querySelector<HTMLInputElement>("#avow-width")!, String(area.width - 2));
        await change(container.querySelector<HTMLInputElement>("#avow-height")!, String(nativeDefaults ? area.height - 0.2 : area.height - 1));
      }
      const x = area.x + 1, y = defaultSignature ? area.y + area.height - 24 / 792 * 100 : area.y + (nativeDefaults ? 0.2 : 1);
      await change(container.querySelector<HTMLInputElement>("#avow-x")!, String(x));
      await change(container.querySelector<HTMLInputElement>("#avow-y")!, String(y));
      expect(mocks.field!.fields[index + 1]).toMatchObject({ recipientId, type: area.type, page: area.page, x, y, width: defaultSignature ? 120 / 612 * 100 : area.width - 2, height: defaultSignature ? 24 / 792 * 100 : nativeDefaults ? area.height - 0.2 : area.height - 1, required: true, label: `${area.type[0].toUpperCase() + area.type.slice(1)} field` });
      expect(mocks.field!.fields[index + 1].id).toMatch(/^field-/);
      if (index < areas.length - 1) expect(button("Continue to review").disabled).toBe(true);
    }
    expect(button("Continue to review").disabled).toBe(false);
    expect(container.querySelector("#avow-field-review-status")?.textContent).toContain("Ready to review");
    // An optional or misplaced last execution field still blocks continuation.
    await click(container.querySelector<HTMLInputElement>("#avow-inspector-required")!);
    expect(button("Continue to review").disabled).toBe(true);
    await click(container.querySelector<HTMLInputElement>("#avow-inspector-required")!);
    const last = areas[areas.length - 1];
    await change(container.querySelector<HTMLInputElement>("#avow-y")!, String(last.y + last.height));
    expect(button("Continue to review").disabled).toBe(true);
    await change(container.querySelector<HTMLInputElement>("#avow-y")!, String(last.y + (nativeDefaults ? 0.2 : 1)));
    expect(button("Continue to review").disabled).toBe(false);
    const fields = structuredClone(mocks.field!.fields);
    expect(fields).toContainEqual(custom);
    expect(fields.slice(1).every(field => !areas.some(area => field.label === area.label))).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    await click(button("Continue to review"));
    expect(mocks.save).toHaveBeenCalledWith({ id: ID, revision: initial.revision, title: initial.title, claimNumber: initial.claimNumber, draft: { ...initial.draft, fields } });
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: initial.revision + 1, finalizeFields: true });
    expect(mocks.data!.draft.fields).toEqual(fields);
    expect(mocks.data!.assets).toEqual(initial.assets);
    expect(mocks.data!.versions).toContainEqual(initial.currentVersion);
    const final = mocks.data!.currentVersion!;
    expect(final.tlFieldCheckpoint).toMatchObject({ version: 1, versionId: final.id, sha256: final.sha256, sourceRevision: initial.revision + 1 });
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.pdf!.src).toBe(final.url);
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(false); expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  }, 15000);
  it.each([
    ["no fields", "Synthetic Claimant needs a required signature field."],
    ["optional signature", "Synthetic Claimant needs a required signature field."],
    ["automatic name/date only", "Synthetic Claimant needs a required signature field."],
    ["second signer", "Second Signer needs a required signature field."],
    ["unfinished copy", "Recipient 2 (copy only): Enter a valid email address"],
    ["recipient whitespace", "Remove spaces before or after the email address"],
    ["wrong page", "A field is outside this PDF."],
    ["copy assigned field", "Every field must belong to a signing recipient"],
    ["duplicate field", "Field IDs must be unique."],
    ["invalid geometry", "Review the signing fields"],
  ])("keeps %s blocked with the actionable reason beside Continue, without saving or generating", async (kind, message) => {
    const draft = mocks.data!.draft;
    if (kind === "no fields") draft.fields = [];
    if (kind === "optional signature") draft.fields[0].required = false;
    if (kind === "automatic name/date only") draft.fields = ["name", "date"].map((type, index) => ({ ...draft.fields[0], id: `auto-${index}`, type: type as "name" | "date" }));
    if (kind === "second signer") draft.recipients.push({ ...draft.recipients[0], id: "second", name: "Second Signer", email: "second@example.invalid", order: 2 });
    if (kind === "unfinished copy" || kind === "copy assigned field") draft.recipients.push({ ...draft.recipients[0], id: "copy", role: "cc", name: "Copy Recipient", email: kind === "unfinished copy" ? "" : "copy@example.invalid" });
    if (kind === "recipient whitespace") draft.recipients[0].email += " ";
    if (kind === "wrong page") draft.fields[0].page = 3;
    if (kind === "copy assigned field") draft.fields.push({ ...draft.fields[0], id: "copy-field", recipientId: "copy" });
    if (kind === "duplicate field") draft.fields.push({ ...draft.fields[0] });
    if (kind === "invalid geometry") draft.fields[0].x = 99;
    const initial = structuredClone(mocks.data!);
    await company(); await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(true);
    const status = fieldPreparation().querySelector('[role="status"]');
    expect(status?.textContent).toContain(message);
    expect(button("Continue to review").getAttribute("aria-describedby")).toBe(status?.id);
    expect(status?.closest("details")).toBeNull();
    await click(button("Continue to review"));
    expect(mocks.data).toEqual(initial);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("accepts valid CC and optional initials without requiring manual name/date fields or an extra save", async () => {
    mocks.data!.draft.recipients.push({ ...mocks.data!.draft.recipients[0], id: "copy", name: "Copy Recipient", email: "copy@example.invalid", role: "cc" });
    mocks.data!.draft.fields.push({ ...mocks.data!.draft.fields[0], id: "optional-initials", type: "initials", required: false, page: 2 });
    await company(); await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(false);
    expect(fieldPreparation().textContent).toContain("Ready to review");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    await click(button("Continue to review"));
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.data!.draft.fields.find(field => field.type === "initials")?.required).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("explains stale title/source inputs next to Continue and explicitly returns to Step 1 to refresh", async () => {
    await company(); await click(button("Continue to step 2"));
    await click(button("1 · Add document")); await change(labelInput("File title"), "Changed source title");
    await click(button("3 · Review & send")); await click(button("Go to Place fields"));
    expect(button("Continue to review").disabled).toBe(true);
    expect(fieldPreparation().textContent).toContain("Return to Step 1");
    expect(fieldPreparation().textContent).toContain("refresh the working PDF");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    await click(button("Return to Add document"));
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(false);
    expect(mocks.generate).toHaveBeenCalledOnce(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps pending fields and contacts eligible after Save draft clears currentVersion, without adopting a background query", async () => {
    await company(); await click(button("Continue to step 2"));
    const fields = [{ ...mocks.field!.fields[0], x: 25 }];
    await act(async () => mocks.field!.onChange(fields));
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Updated Signer");
    await change(container.querySelector<HTMLSelectElement>('[aria-label="Recipients and routing"] select')!, "parallel");
    expect(button("Continue to review").disabled).toBe(false);
    await click(button("Save draft"));
    expect(mocks.data!.currentVersion).toBeNull();
    expect(mocks.field!.fields).toEqual(fields);
    expect(button("Continue to review").disabled).toBe(false);
    mocks.data = { ...sample(), revision: 100 };
    await company();
    expect(mocks.field!.fields).toEqual(fields);
    expect(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!.value).toBe("Updated Signer");
    await click(button("Continue to review"));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("lets the sender remove an unused incomplete copy row and continue without dropping a signer's fields", async () => {
    mocks.data!.draft.recipients.push({ ...mocks.data!.draft.recipients[0], id: "copy", role: "cc", name: "", email: "" });
    const fields = structuredClone(mocks.data!.draft.fields);
    await company(); await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(true);
    expect(fieldPreparation().textContent).toContain("Recipient 2 (copy only)");
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Remove recipient 2"]')!);
    expect(mocks.field!.fields).toEqual(fields);
    expect(button("Continue to review").disabled).toBe(false);
    await click(button("Continue to review"));
    expect(mocks.save.mock.calls[0][0].draft.recipients).toHaveLength(1);
    expect(mocks.save.mock.calls[0][0].draft.fields).toEqual(fields);
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires a separate required signature for each signer while retaining optional and copy-only recipients", async () => {
    mocks.data!.draft.recipients.push({ ...mocks.data!.draft.recipients[0], id: "second", name: "Second Signer", email: "second@example.invalid", order: 2 });
    await company(); await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(true);
    expect(fieldPreparation().textContent).toContain("Second Signer needs a required signature field.");
    await act(async () => mocks.field!.onChange([...mocks.field!.fields, { ...mocks.field!.fields[0], id: "second-signature", recipientId: "second", required: false }]));
    expect(button("Continue to review").disabled).toBe(true);
    await act(async () => mocks.field!.onChange(mocks.field!.fields.map(field => ({ ...field, required: true }))));
    expect(button("Continue to review").disabled).toBe(false);
    await click(button("Continue to review"));
    expect(mocks.data!.draft.fields.map(field => field.recipientId)).toEqual(["signer", "second"]);
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("explains the busy lock beside Continue, saves once, and waits for the confirmed generated PDF before Step 3", async () => {
    const original = structuredClone(mocks.data!);
    await company(); await click(button("Continue to step 2"));
    const fields = [{ ...mocks.field!.fields[0], x: 40 }];
    await act(async () => mocks.field!.onChange(fields));
    const saved: AvowDocument = { ...original, revision: 5, currentVersion: null, draft: { ...original.draft, fields } };
    const saveGate = deferred<AvowDocument>();
    const generateGate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(saveGate.promise); mocks.generate.mockReturnValueOnce(generateGate.promise);
    const next = button("Continue to review");
    await act(async () => { next.click(); next.click(); });
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled();
    expect(button("Preparing review…").disabled).toBe(true);
    expect(fieldPreparation().querySelector('[role="status"]')?.textContent).toContain("Please wait");
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    await act(async () => saveGate.resolve(saved));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    const version = { ...original.currentVersion!, id: OTHER, number: 2, revision: 6 };
    await act(async () => generateGate.resolve({ ...saved, revision: 6, currentVersion: version, versions: [version, ...original.versions] }));
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.pdf!.src).toBe(version.url);
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  async function finalReview() {
    await click(button("2 · Recipients & fields"));
    await click(button("Continue to review"));
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(review().disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
  }
  it.each(["missing", "unfinished"])("opens Place fields after working generation with %s recipients, not Review PDF", async contacts => {
    mocks.data!.draft.fields = [];
    mocks.data!.currentVersion = null;
    mocks.data!.draft.recipients = contacts === "missing" ? [] : [{ ...mocks.data!.draft.recipients[0], name: "", email: "" }];
    await company();
    expect(container.querySelector('[aria-label="Recipients and routing required"]')).toBeNull();
    await click(button("Continue to step 2"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("false");
    expect(container.querySelector('[data-testid="field-editor"]')).not.toBeNull();
    expect(button("Continue to review").disabled).toBe(true);
    expect(mocks.generate.mock.calls[0][0]).not.toHaveProperty("finalizeFields");
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("shows one clear company sequence and reuses an unchanged server-confirmed PDF without another generation", async () => {
    const original = structuredClone(mocks.data!);
    await company();
    expect(Array.from(container.querySelectorAll('[role="tab"]')).map(tab => tab.textContent)).toEqual(["1 · Add document", "2 · Recipients & fields", "3 · Review & send"]);
    expect(button("Generate & preview")).toBeUndefined();
    expect(button("Save draft").disabled).toBe(true);
    expect(container.querySelector('[aria-label="Recipients and routing"]')).toBeNull();
    expect(container.textContent).not.toContain("Before sending");
    expect(button("Continue to step 2").textContent?.trim()).toBe("Continue");
    expect(container.querySelector("#avow-company-prepare-status")?.classList.contains("sr-only")).toBe(true);
    expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
    await click(button("Continue to step 2"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('[aria-label="Recipients and routing"]')).not.toBeNull();
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(button("2 · Recipients & fields"));
    expect(mocks.data).toEqual(original);
    expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps drop/select, writing and persistent Drive preparation in a single compact source card", async () => {
    await company();
    const card = container.querySelector('[aria-label="Document packet sources"]')!;
    expect(container.querySelector('[aria-label="Document source"]')).toBeNull();
    expect(card.contains(button("Write from scratch"))).toBe(true);
    expect(card.contains(button("Continue to step 2"))).toBe(true);
    expect(card.querySelector('[data-avow-drive-source]')).not.toBeNull();
    const limits = Array.from(card.querySelectorAll("details")).find(item => item.querySelector("summary")?.getAttribute("aria-label") === "File formats and limits")!;
    expect(limits.open).toBe(false);
    expect(limits.textContent).toContain("server verifies file contents");
    await click(button("Write from scratch"));
    expect(card.querySelector("textarea")).not.toBeNull();
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(card.textContent).toContain("synthetic-original.pdf");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    const drive = card.querySelector('[data-avow-drive-source]');
    await click(button("Remove written cover"));
    await click(button("Continue to step 2"));
    expect(container.querySelector('[data-avow-drive-source]')).toBe(drive);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("overlays final company fields only on the exact current PDF proof and revokes overlays after edits", async () => {
    await company();
    await click(button("3 · Review & send"));
    expect(mocks.pdf!.renderPageOverlay).toBeUndefined();
    await finalReview();
    const overlay = mocks.pdf!.renderPageOverlay!({ pageNumber: 1 }) as React.ReactElement<{ pageNumber: number; fields: AvowField[]; recipients: AvowDraft["recipients"] }>;
    expect(React.isValidElement(overlay)).toBe(true);
    expect(overlay.props.pageNumber).toBe(1);
    expect(overlay.props.fields).toEqual(mocks.data!.draft.fields);
    expect(overlay.props.recipients).toEqual(mocks.data!.draft.recipients);
    expect(mocks.pdf!.src).toBe(mocks.data!.currentVersion!.url);
    const technical = Array.from(container.querySelectorAll("details")).find(item => item.querySelector("summary")?.textContent === "Version details")!;
    expect(technical.open).toBe(false);
    expect(technical.textContent).toContain(mocks.data!.currentVersion!.sha256);
    expect(technical.textContent).toContain("Read-only overlays");
    const frozenVersion = structuredClone(mocks.data!.currentVersion);
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Changed overlay signer");
    expect(mocks.pdf!.renderPageOverlay).toBeUndefined();
    expect(review().disabled).toBe(true); expect(review().checked).toBe(false);
    expect(mocks.data!.currentVersion).toEqual(frozenVersion);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([false, true])("shares exact-current read-only review overlays safely with Claims total-loss=%s", async totalLoss => {
    mocks.data = sample(totalLoss);
    await render(); await readyToSend();
    const overlay = mocks.pdf!.renderPageOverlay!({ pageNumber: 1 }) as React.ReactElement<{ fields: AvowField[]; recipients: AvowDraft["recipients"] }>;
    expect(React.isValidElement(overlay)).toBe(true);
    expect(overlay.props.fields).toEqual(mocks.data!.draft.fields);
    expect(overlay.props.recipients).toEqual(mocks.data!.draft.recipients);
    expect(container.textContent).toContain("Read-only overlays");
    const frozen = structuredClone(mocks.data!.currentVersion);
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Changed native signer");
    expect(mocks.pdf!.renderPageOverlay).toBeUndefined();
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    expect(mocks.data!.currentVersion).toEqual(frozen);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("saves a changed draft before generating Step 2, singleflights duplicate Continue clicks, and preserves source order", async () => {
    await company();
    await change(labelInput("File title"), "Changed synthetic title");
    const original = structuredClone(mocks.data!);
    const saved = { ...original, title: "Changed synthetic title", revision: 5, currentVersion: null };
    const saveGate = deferred<AvowDocument>();
    const generateGate = deferred<AvowDocument>();
    mocks.save.mockReturnValueOnce(saveGate.promise);
    mocks.generate.mockReturnValueOnce(generateGate.promise);
    const next = button("Continue to step 2");
    await act(async () => { next.click(); next.click(); });
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled();
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    expect(button("Preparing document…").disabled).toBe(true);
    expect(mocks.save.mock.calls[0][0]).toMatchObject({ revision: 4, title: saved.title, draft: original.draft });
    await act(async () => saveGate.resolve(saved));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    const version = { ...original.currentVersion!, id: OTHER, revision: 6 };
    await act(async () => generateGate.resolve({ ...saved, revision: 6, currentVersion: version, versions: [version, ...original.versions] }));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(mocks.field!.fields).toEqual(original.draft.fields);
    expect(mocks.field!.suggestFields).toBe(true); expect(mocks.field!.companyWorkspace).toBe(true);
    expect(mocks.save.mock.calls[0][0].draft.attachments.document).toEqual(["original"]);
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("keeps failed or uncertain working generation in Step 1 without automatically retrying", async () => {
    mocks.data!.currentVersion = null;
    mocks.generate.mockRejectedValueOnce(new Error("Synthetic uncertain generation response"));
    await company(); await click(button("Continue to step 2"));
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).toContain("Synthetic uncertain generation response");
    expect(mocks.generate).toHaveBeenCalledOnce(); expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.field).toBeNull();
  });
  it("shows immediate drag/drop feedback, uploads original files once, and waits for confirmed source state before Continue", async () => {
    const original = structuredClone(mocks.data!);
    const gate = deferred<Response>();
    mocks.fetch.mockReturnValueOnce(gate.promise);
    const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
    const buffer = vi.spyOn(File.prototype, "arrayBuffer");
    await company();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const files = [new File(["two-original-bytes"], "two.pdf", { type: "application/pdf" }), new File(["three-original-bytes"], "three.pdf", { type: "application/pdf" })];
    await act(async () => {
      const drop = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(drop, "dataTransfer", { value: { files } });
      input.parentElement!.dispatchEvent(drop);
      input.parentElement!.dispatchEvent(drop);
    });
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Uploading…");
    expect(button("Preparing document…").disabled).toBe(true);
    expect(container.querySelectorAll('[aria-label="Packet order"] li')).toHaveLength(1);
    expect(read).not.toHaveBeenCalled(); expect(buffer).not.toHaveBeenCalled();
    const body = mocks.fetch.mock.calls[0][1].body;
    expect(body.get("append")).toBe("true"); expect(body.get("revision")).toBe("4");
    expect(body.getAll("files").map((file: File) => file.name)).toEqual(["two.pdf", "three.pdf"]);
    const additions = ["two", "three"].map(id => ({ ...original.assets[0], id, filename: `${id}.pdf` }));
    await act(async () => gate.resolve({ ok: true, json: async () => ({ ...original, revision: 5, currentVersion: null, assets: [...original.assets, ...additions], draft: { ...original.draft, attachments: { ...original.draft.attachments, document: ["original", "two", "three"] } } }) } as Response));
    expect(container.querySelectorAll('[aria-label="Packet order"] li')).toHaveLength(3);
    expect(button("Continue to step 2").disabled).toBe(false);
    expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.refetch).not.toHaveBeenCalled(); expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps recipient editing in company Step 2 without a repeated instruction card", async () => {
    mocks.data!.draft.recipients[0].email = "";
    await company(); await click(button("Continue to step 2"));
    expect(mocks.field!.disabled).toBe(true);
    expect(button("Continue to review").disabled).toBe(true);
    await click(button("Collapse recipient 1: Synthetic Claimant"));
    await click(button("Edit recipient 1: Synthetic Claimant"));
    await act(async () => container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 email"]')!.focus());
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(container.querySelector('[aria-label="Recipient 1 email"]'));
    expect(container.querySelector('[aria-label="Recipients required before fields"]')).toBeNull();
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 email"]')!, "reviewer@example.invalid");
    expect(mocks.field!.disabled).toBe(false);
    expect(mocks.field!.suggestFields).toBe(true); expect(mocks.field!.companyWorkspace).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not advance or mutate an empty document through Continue or the Step 2 tab", async () => {
    mocks.data!.draft.attachments.document = [];
    mocks.data!.currentVersion = null;
    await company();
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(button("2 · Recipients & fields").disabled).toBe(true);
    await click(button("Continue to step 2")); await click(button("2 · Recipients & fields"));
    expect(button("1 · Add document").getAttribute("aria-selected")).toBe("true");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("saves uploaded source order, pending fields, contacts and routing into a fresh exact PDF before review and Send", async () => {
    const original = structuredClone(mocks.data!);
    const addition = { ...original.assets[0], id: "second", filename: "second.pdf" };
    const uploaded = { ...original, revision: 5, currentVersion: null, status: "draft", assets: [...original.assets, addition], draft: { ...original.draft, attachments: { ...original.draft.attachments, document: ["original", "second"] } } };
    mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => { mocks.data = uploaded as AvowDocument; return uploaded; } });
    await company();
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await act(async () => { Object.defineProperty(input, "files", { configurable: true, value: [new File(["sample"], "second.pdf", { type: "application/pdf" })] }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(mocks.fetch.mock.calls[0][1].body.get("append")).toBe("true");
    await click(container.querySelector<HTMLButtonElement>('[aria-label="Move second.pdf up"]')!);
    await click(button("Continue to step 2"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    const fields = [{ ...mocks.field!.fields[0], x: 32, label: "Sample agreement signature" }];
    await act(async () => mocks.field!.onChange(fields));
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Example Employee");
    await change(container.querySelector<HTMLSelectElement>('[aria-label="Recipients and routing"] select')!, "parallel");
    await finalReview();
    expect(mocks.data!.draft).toMatchObject({ fields, routing: "parallel", recipients: [{ name: "Example Employee" }], attachments: { document: ["second", "original"] } });
    expect(mocks.data!.versions).toContainEqual(original.currentVersion);
    expect(mocks.data!.assets).toEqual(uploaded.assets);
    for (const call of mocks.generate.mock.calls) expect(call[0]).not.toHaveProperty("finalizeFields");
    await click(button("Send with AvowPrint"));
    expect(mocks.send).not.toHaveBeenCalled();
    expect(button("Send signing request").disabled).toBe(false);
  });
  it.each(["field", "recipient", "routing"])("revokes exact review and stale Send after a %s edit", async edit => {
    await company(); await finalReview();
    await click(button("Send with AvowPrint")); const stale = button("Send signing request");
    await click(button("Cancel"));
    if (edit === "field") { await click(button("2 · Recipients & fields")); await act(async () => mocks.field!.onChange([{ ...mocks.field!.fields[0], x: 35 }])); }
    if (edit === "recipient") await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Changed Example");
    if (edit === "routing") await change(container.querySelector<HTMLSelectElement>('[aria-label="Recipients and routing"] select')!, "parallel");
    await act(async () => stale.click());
    expect(button("Send with AvowPrint").disabled).toBe(true); expect(mocks.send).not.toHaveBeenCalled();
    await click(button("3 · Review & send")); expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
  });
  it("keeps failed field regeneration and PDF render errors fail-closed", async () => {
    await company(); await click(button("2 · Recipients & fields"));
    mocks.generate.mockRejectedValueOnce(new Error("Synthetic generation unavailable"));
    await click(button("Continue to review"));
    expect(button("2 · Recipients & fields").getAttribute("aria-selected")).toBe("true");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await finalReview();
    await act(async () => mocks.pdf!.onPreviewError());
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("native signature-size proof and in-place recovery", () => {
  const minimumErrors = [
    "AvowPrint: Signature fields need at least 150 by 15.5 PDF points for a readable AvowPrint record.",
    "AvowPrint: Signature fields need at least 60 by 12 PDF points for a readable AvowPrint record.",
  ];
  const proof = (field = mocks.field!): AvowFieldSizeValidation => ({ src: field.src, fieldsKey: JSON.stringify(field.fields), pending: false, issues: [] });
  const status = () => container.querySelector("#avow-field-review-status")?.textContent ?? container.textContent;
  async function open(variant: "company" | "standalone" | "total_loss" = "company") {
    mocks.data = sample(variant === "total_loss");
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={variant !== "company"} companyWorkspace={variant === "company"} />));
  }
  async function fields(variant: "company" | "standalone" | "total_loss" = "company") {
    await click(button(variant === "company" ? "2 · Recipients & fields" : "2 · Recipients & fields"));
  }
  async function report(snapshot: AvowFieldSizeValidation) {
    await act(async () => mocks.field!.onSizeValidation!(snapshot));
  }
  async function reviewed(variant: "company" | "standalone" | "total_loss") {
    await fields(variant);
    if (variant === "company") await click(button("Continue to review"));
    else if (variant === "total_loss") await click(button("Continue to review"));
    else await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
  }

  it("blocks unknown, pending and undersized current-PDF states, naming the field/page and height-only repair", async () => {
    mocks.sizeValidationMode = "unknown";
    await open(); await fields();
    expect(button("Continue to review").disabled).toBe(true);
    expect(status()).toContain("current PDF");
    await report({ ...proof(), pending: true });
    expect(button("Continue to review").disabled).toBe(true);
    expect(status()).toContain("Checking signature sizes");
    const small = [{ ...mocks.field!.fields[0], page: 2, height: 1, label: "Agreement signature" }];
    await act(async () => mocks.field!.onChange(small));
    await report({ ...proof(), issues: [{ fieldId: small[0].id, page: 2, message: "The signature is too short. Enlarge its height in Place fields." }] });
    expect(button("Continue to review").disabled).toBe(true);
    expect(status()).toContain("Page 2 · Agreement signature");
    expect(status()).toContain("Enlarge its height");
    expect(status()).not.toContain("too narrow");
    await click(button("Continue to review"));
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });

  it("does not let stale field callbacks or same-tick old Continue handlers enable a changed field set", async () => {
    mocks.sizeValidationMode = "manual";
    await open(); await fields();
    const oldEditor = mocks.field!;
    const oldProof = proof(oldEditor);
    await report(oldProof);
    const oldContinue = button("Continue to review");
    expect(oldContinue.disabled).toBe(false);
    const changed = [{ ...oldEditor.fields[0], height: 1 }];
    await act(async () => {
      oldEditor.onChange(changed);
      oldEditor.onSizeValidation!(oldProof);
      oldContinue.click();
    });
    expect(button("Continue to review").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    await report({ ...proof(), issues: [{ fieldId: changed[0].id, page: 1, message: "Enlarge this signature's height." }] });
    expect(button("Continue to review").disabled).toBe(true);
    const repaired = [{ ...changed[0], height: 4 }];
    await act(async () => mocks.field!.onChange(repaired));
    expect(button("Continue to review").disabled).toBe(true);
    await report(proof());
    expect(button("Continue to review").disabled).toBe(false);
    mocks.sizeValidationMode = "automatic";
    await click(button("Continue to review"));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.save.mock.calls[0][0].draft.fields).toEqual(repaired);
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: 5 });
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(review().disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(["company", "total_loss"] as const)("checks the generated %s final PDF's actual source before Step 3 and ignores the old source's valid callback", async variant => {
    mocks.sizeValidationMode = "manual";
    await open(variant); await fields(variant);
    const oldEditor = mocks.field!;
    const oldProof = proof(oldEditor);
    await report(oldProof);
    const finalAction = variant === "company" ? "Continue to review" : "Continue to review";
    const fieldTab = variant === "company" ? "2 · Recipients & fields" : "2 · Recipients & fields";
    const reviewTab = variant === "company" ? "3 · Review & send" : "3 · Review & send";
    await click(button(finalAction));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.field!.src).not.toBe(oldEditor.src);
    expect(button(fieldTab).getAttribute("aria-selected")).toBe("true");
    expect(button(finalAction).disabled).toBe(true);
    await act(async () => oldEditor.onSizeValidation!(oldProof));
    expect(button(finalAction).disabled).toBe(true);
    await report({ ...proof(), pending: true });
    expect(status()).toContain("Checking signature sizes");
    await report(proof());
    expect(button(reviewTab).getAttribute("aria-selected")).toBe("true");
    expect(mocks.generate).toHaveBeenCalledOnce(); expect(mocks.save).not.toHaveBeenCalled();
    await act(async () => mocks.pdf!.onFirstPageRendered()); await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    await fields(variant);
    await click(button(reviewTab));
    expect(review().checked).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it("blocks an already-open Send and review after a pending callback, and provides a route back from unknown review", async () => {
    await open(); await reviewed("company");
    await click(button("Send with AvowPrint"));
    const staleSend = button("Send signing request");
    const snapshot = proof();
    await act(async () => {
      mocks.field!.onSizeValidation!({ ...snapshot, pending: true });
      staleSend.click();
    });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(button("Send signing request").disabled).toBe(true);
    await click(button("Cancel"));
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    expect(button("Check signature fields")).toBeTruthy();
    mocks.sizeValidationMode = "manual";
    await click(button("Check signature fields"));
    await report(proof());
    await click(button("3 · Review & send"));
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.generate).toHaveBeenCalledOnce();
  });

  it.each(["company", "standalone", "total_loss"] as const)("blocks %s Send without any matching current-PDF size proof", async variant => {
    mocks.sizeValidationMode = "unknown";
    await open(variant);
    await click(button(variant === "company" ? "3 · Review & send" : "3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(container.textContent).toContain("Visit Place fields");
    await click(button("Check signature fields"));
    expect(mocks.field!.onSizeValidation).toBeTypeOf("function");
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });

  it.each(["company", "standalone", "total_loss"] as const)("catches an actually undersized %s signature before review/send without auto-enlarging", async variant => {
    await open(variant);
    const initial = structuredClone(mocks.data!);
    if (variant === "total_loss") mocks.sizePageCrops[mocks.data!.currentVersion!.url] = Array.from({ length: 7 }, () => ({ width: 800, height: 300 }));
    await fields(variant);
    // A slightly shorter TL box still sits at its mandatory native signing line,
    // but is physically too short on these actual small-page fixtures.
    const small = mocks.field!.fields.map(field => field.type === "signature" ? { ...field, height: variant === "total_loss" ? 3.99 : 1 } : field);
    await act(async () => mocks.field!.onChange(small));
    if (variant === "company") expect(button("Continue to review").disabled).toBe(true);
    if (variant === "total_loss") expect(button("Continue to review").disabled).toBe(true);
    expect(container.textContent).toContain("too short");
    expect(container.textContent).not.toContain("too narrow");
    expect(mocks.field!.fields).toEqual(small);
    expect(mocks.data).toEqual(initial);
    await click(button(variant === "company" ? "3 · Review & send" : "3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().disabled).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each((["company", "standalone", "total_loss"] as const).flatMap(variant => minimumErrors.map(minimumError => ({ variant, minimumError }))))("recovers definitive $variant rejection '$minimumError' in place, retaining pending recipients/fields without another operation", async ({ variant, minimumError }) => {
    await open(variant); await reviewed(variant);
    mocks.send.mockRejectedValueOnce(new Error(minimumError));
    await click(button("Send with AvowPrint")); await click(button("Send signing request"));
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.refetch).not.toHaveBeenCalled(); expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("No invitations were sent");
    expect(container.textContent).not.toContain("uncertain");
    expect(button("Send with AvowPrint").disabled).toBe(true);
    const frozen = structuredClone(mocks.data!);
    const saveCount = mocks.save.mock.calls.length;
    const generationCount = mocks.generate.mock.calls.length;
    await change(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!, "Pending corrected name");
    await click(button("Adjust signature fields"));
    const repaired = mocks.field!.fields.map(field => field.type === "signature" ? { ...field, height: field.height + 1 } : field);
    await act(async () => mocks.field!.onChange(repaired));
    await click(button("Adjust signature fields"));
    expect(mocks.field!.fields).toEqual(repaired);
    expect(mocks.field!.recipients[0].name).toBe("Pending corrected name");
    expect(container.querySelector<HTMLInputElement>('[aria-label="Recipient 1 full name"]')!.value).toBe("Pending corrected name");
    expect(mocks.data).toEqual(frozen);
    expect(mocks.save).toHaveBeenCalledTimes(saveCount); expect(mocks.generate).toHaveBeenCalledTimes(generationCount);
    expect(mocks.send).toHaveBeenCalledOnce(); expect(mocks.refetch).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
    await click(button(variant === "company" ? "3 · Review & send" : "3 · Review & send"));
    expect(review().checked).toBe(false); expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
  });

  it.each([
    "Synthetic network response unavailable",
    "Signature fields need at least 150 by 12 PDF points for a readable AvowPrint record.",
    "Signature fields need at least 60 by 15.5 PDF points for a readable AvowPrint record.",
    "Signature fields need at least 61 by 12 PDF points for a readable AvowPrint record.",
  ])("keeps unknown Send failure '%s' on the existing uncertain-history path", async message => {
    await open(); await reviewed("company");
    mocks.send.mockRejectedValueOnce(new Error(message));
    await click(button("Send with AvowPrint")); await click(button("Send signing request"));
    expect(mocks.send).toHaveBeenCalledOnce(); expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(button("Adjust signature fields")).toBeUndefined();
    expect(container.textContent).toContain(message);
    expect(container.textContent).not.toContain("No invitations were sent");
  });
});


describe("native field-step status parity", () => {
  it("describes the Total Loss final action and gives Step 1 Continue recovery after packet changes", async () => {
    mocks.data = sample(true);
    await render(); await click(button("2 · Recipients & fields"));
    const action = button("Continue to review");
    const id = action.getAttribute("aria-describedby");
    expect(id).toBe("avow-field-review-status");
    expect(container.querySelector(`#${id}`)?.textContent).toContain("Ready to review");
    await click(button("1 · Add document"));
    await act(async () => mocks.tl!.onChange({ ...mocks.tl!.value, adjustedValue: "3000" }));
    await click(button("2 · Recipients & fields"));
    expect(button("Continue to review").disabled).toBe(true);
    const message = container.querySelector("#avow-field-review-status")?.textContent;
    expect(message).toContain("Return to Step 1");
    expect(message).toContain("Continue to step 2");
    expect(message).not.toContain("Generate & preview");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([false, true])("shows the existing persistence-schema blocker in Claims total-loss=%s", async totalLoss => {
    mocks.data = sample(totalLoss);
    mocks.data.draft.fields[0].x = 99;
    await render(); await click(button("2 · Recipients & fields"));
    const status = container.querySelector("#avow-field-review-status");
    expect(status?.textContent).toContain("Review the signing fields");
    expect(status?.closest("details")).toBeNull();
    if (totalLoss) expect(button("Continue to review").disabled).toBe(true);
    await click(button("3 · Review & send"));
    await act(async () => mocks.pdf!.onFirstPageRendered());
    await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("company access metadata stays outside document editing", () => {
  async function company() {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace companyUserId={7} />));
  }
  const privacy = () => container.querySelector<HTMLInputElement>("[data-company-privacy]")!;
  it("confirms confidentiality without auto-saving unsaved title, sources, recipients or fields", async () => {
    mocks.privacy.available = true;
    const saved = structuredClone(mocks.data!);
    await company(); await change(labelInput("File title"), "Unsaved company title");
    await click(privacy()); await click(button("Make confidential"));
    expect(mocks.privacySave).toHaveBeenCalledWith({ id: ID, confidential: true, revision: 2, confirmed: true });
    expect(labelInput("File title").value).toBe("Unsaved company title");
    expect(container.textContent).toContain("Unsaved changes");
    expect(mocks.data).toEqual(saved);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("preserves an exact reviewed PDF and enabled Send across a separate privacy change", async () => {
    mocks.privacy.available = true;
    await company(); await click(button("Continue to step 2")); await click(button("Continue to review"));
    await act(async () => mocks.pdf!.onFirstPageRendered()); await click(review());
    expect(button("Send with AvowPrint").disabled).toBe(false);
    const frozen = structuredClone(mocks.data!);
    mocks.save.mockClear(); mocks.generate.mockClear();
    await click(privacy()); await click(button("Make confidential"));
    expect(review().checked).toBe(true); expect(button("Send with AvowPrint").disabled).toBe(false);
    expect(mocks.data).toEqual(frozen);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("does not mount company privacy on Claims standalone or Total Loss files", async () => {
    for (const totalLoss of [false, true]) {
      mocks.data = { ...sample(totalLoss), id: totalLoss ? OTHER : ID };
      await render(mocks.data.id);
      expect(privacy()).toBeNull();
      expect(container.querySelector('[aria-label="Company file visibility"]')).toBeNull();
    }
    expect(mocks.privacyQuery).not.toHaveBeenCalled();
  });
});

describe("concise send confirmation presentation", () => {
  it("shows the exact version and recipients while keeping technical detail collapsed and attachment warning visible", async () => {
    await render(); await readyToSend(); await click(button("Send with AvowPrint"));
    const modal = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(modal.querySelector('[data-slot="dialog-title"]')?.textContent).toBe("Ready to send?");
    expect(modal.querySelector('[aria-label="Version to send"]')?.textContent).toContain(mocks.data!.title);
    const version = mocks.data!.currentVersion!;
    expect(modal.querySelector('[aria-label="Version to send"]')?.textContent).toContain(`Version ${version.number} · ${version.pages} ${version.pages === 1 ? "page" : "pages"} ·`);
    expect(modal.querySelector('[aria-label="Recipients to notify"]')?.textContent).toContain("claimant@example.invalid");
    const technical = modal.querySelector("details")!;
    expect(technical.open).toBe(false);
    expect(technical.textContent).toContain(mocks.data!.currentVersion!.sha256);
    expect(technical.textContent).toContain("no-changes-allowed digital certification");
    const warning = modal.querySelector('[role="note"]')!;
    expect(warning.textContent).toContain("20 MB");
    expect(warning.textContent).toContain("saved for download");
    expect(warning.textContent).toContain("email-delivery error");
    expect(warning.closest("details")).toBeNull();
    expect(button("Send signing request").disabled).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
    await click(button("Cancel")); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps the reviewed revision and source CAS payload and singleflights repeated Send clicks", async () => {
    await render(); await readyToSend(); await click(button("Send with AvowPrint"));
    const expected = { id: ID, revision: mocks.data!.revision, versionId: mocks.data!.currentVersion!.id, sha256: mocks.data!.currentVersion!.sha256 };
    const pending = deferred<{ avowId: string }>(); mocks.send.mockReturnValueOnce(pending.promise);
    const send = button("Send signing request");
    await act(async () => { send.click(); send.click(); });
    expect(mocks.send).toHaveBeenCalledOnce(); expect(mocks.send).toHaveBeenCalledWith(expected);
    expect(button("Cancel").disabled).toBe(true);
    expect(document.querySelector('[role="dialog"] [data-slot="dialog-close"]')).toBeNull();
    await act(async () => pending.resolve({ avowId: "AVOW-FICTIONAL" }));
    expect(mocks.send).toHaveBeenCalledOnce();
  });
});


describe("company preparation guidance and source choices", () => {
  it("keeps three defined steps and explains disabled Continue at the action", async () => {
    mocks.data!.draft.attachments.document = [];
    mocks.data!.currentVersion = null;
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace companyUserId={7} />));
    const steps = container.querySelector(".company-preparation__steps")!;
    expect(steps.querySelectorAll('[role="tab"]')).toHaveLength(3);
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe("1 · Add document");
    const next = button("Continue to step 2");
    expect(next.disabled).toBe(true);
    expect(next.getAttribute("aria-describedby")).toBe("avow-company-prepare-status");
    expect(container.querySelector("#avow-company-prepare-status")?.textContent).toContain("Upload files, choose Write, or import from Drive to continue.");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("offers recognizable short Upload, Write and authentic Google Drive actions with accessible labels", async () => {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace companyUserId={7} />));
    const upload = button("Choose files to upload");
    const write = button("Write from scratch");
    expect(upload.textContent?.trim()).toBe("Upload"); expect(write.textContent?.trim()).toBe("Write");
    expect(upload.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(write.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const drive = container.querySelector('summary[aria-label="Import from Google Drive"]')!;
    expect(drive.getAttribute("title")).toBe("Import from Google Drive");
    expect(drive.querySelector("img")?.getAttribute("src")).toBe("/avowprint-google-drive.png");
    expect(drive.textContent).toBe("Drive");
    await click(write);
    expect(container.querySelector("#avow-company-prepare-status")?.textContent).toContain("Write your document text, or remove the written cover to continue.");
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  });
});


describe("company compact preparation header and recipient rail", () => {
  async function company() {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace companyUserId={7} />));
  }
  it("keeps title/privacy above the steps, hides competing preparation actions and retains accessible draft deletion", async () => {
    mocks.data!.canDeleteDraft = true;
    await company();
    const metadata = container.querySelector('[aria-label="Company document details"]')!;
    const title = labelInput("File title");
    expect(metadata.contains(title)).toBe(true);
    expect(metadata.querySelector('[aria-label="Company file visibility"]')).not.toBeNull();
    expect(metadata.compareDocumentPosition(container.querySelector(".company-preparation__steps")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button("Send with AvowPrint").hidden).toBe(true);
    expect(button("Save draft").hidden).toBe(true);
    const remove = button("Delete draft");
    expect(remove.getAttribute("aria-label")).toBe("Delete draft");
    expect(remove.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    await click(remove); expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Delete this draft?");
    await click(button("Cancel")); expect(mocks.deleteDraft).not.toHaveBeenCalled();
    await click(button("Continue to step 2"));
    expect(labelInput("File title")).toBe(title);
    expect(button("Send with AvowPrint").hidden).toBe(true);
    await click(button("Continue to review"));
    expect(button("Send with AvowPrint").hidden).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("puts mobile recipients before fields and synchronizes only the future-field signer selection", async () => {
    mocks.data!.draft.recipients.push({ id: "second", name: "Second signer", email: "second@example.invalid", role: "signer", order: 2, authentication: "email" });
    await company(); await click(button("Continue to step 2"));
    const sidebar = container.querySelector(".company-avow-recipient-rail")!;
    const fields = container.querySelector('[data-testid="field-editor"]')!;
    const steps = container.querySelector(".company-preparation__steps")!;
    expect(steps.compareDocumentPosition(sidebar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sidebar.compareDocumentPosition(fields) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sidebar.className).toContain("xl:col-start-2");
    await click(button("Expand recipients"));
    const frozen = structuredClone(mocks.data!);
    await click(button("Assign new fields to Second signer"));
    expect(mocks.field!.selectedRecipientId).toBe("second");
    expect(mocks.data).toEqual(frozen);
    await act(async () => mocks.field!.onSelectedRecipientChange!("signer"));
    expect(button("Assign new fields to Synthetic Claimant").getAttribute("aria-pressed")).toBe("true");
    expect(mocks.data).toEqual(frozen);
    expect(mocks.save).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });
});


describe("company simplified stages", () => {
  async function company() { await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace companyUserId={7} />)); }
  it("removes visible raw IDs and repeated field cards while preserving data and one review action", async () => {
    const original = structuredClone(mocks.data!);
    await company();
    expect(container.textContent).not.toContain(original.avowId);
    await click(button("Continue to step 2"));
    expect(container.querySelector('[aria-label="Recipients required before fields"]')).toBeNull();
    expect(container.textContent).not.toContain("Place fields only for the assigned signer");
    expect(container.textContent).not.toContain("Name and Date fields fill automatically");
    expect(container.textContent).not.toContain("Before sending");
    expect(Array.from(container.querySelectorAll("button")).filter(item => item.textContent?.trim() === "Continue to review")).toHaveLength(1);
    const status=container.querySelector("#avow-field-review-status")!;
    expect(button("Continue to review").getAttribute("aria-describedby")).toBe(status.id);
    const setup=Array.from(container.querySelectorAll("details")).find(item=>item.querySelector("summary")?.textContent?.includes("Signing setup"))!;
    expect(setup.open).toBe(false);
    expect(mocks.data).toEqual(original);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("retains an actionable field blocker next to the disabled review action instead of duplicating errors", async () => {
    mocks.data!.draft.fields=[];
    await company(); await click(button("Continue to step 2"));
    expect(button("Continue to review").disabled).toBe(true);
    const status=container.querySelector("#avow-field-review-status")!;
    expect(status.textContent).toContain("needs a required signature field");
    expect(status.classList.contains("sr-only")).toBe(false);
    expect(status.closest("details")).toBeNull();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("compact editor parity across company, standalone and Total Loss", () => {
  const variants = ["company", "standalone", "total_loss"] as const;
  async function open(variant: typeof variants[number]) {
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin claimsAccess={variant !== "company"} companyWorkspace={variant === "company"} companyUserId={variant === "company" ? 7 : undefined} />));
  }
  it.each(variants)("uses compact metadata, icons and three clear steps in %s without granting company source permissions", async variant => {
    mocks.data = sample(variant === "total_loss");
    mocks.data!.avowId = "AVOW-11111111-1111-4111-8111-111111111111";
    mocks.data!.claimNumber = "SYNTHETIC-REFERENCE";
    const original = structuredClone(mocks.data!);
    await open(variant);
    const editor = container.querySelector<HTMLElement>('.avow-compact-editor')!;
    expect(editor.dataset.avowVariant).toBe(variant);
    expect(container.textContent).not.toContain(original.avowId);
    expect(editor.querySelector('.avow-editor__toolbar')?.textContent).toContain("Version 1 · Saved");
    const steps = Array.from(editor.querySelectorAll('[role="tab"]'));
    expect(steps.map(step => step.textContent)).toEqual(["1 · Add document", "2 · Recipients & fields", "3 · Review & send"]);
    expect(steps.every(step => !!step.querySelector('svg[aria-hidden="true"]'))).toBe(true);
    expect(button("Generate & preview")).toBeUndefined();
    expect(button("Save draft").querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(button("Send with AvowPrint").hidden).toBe(true);
    expect(button("Continue to step 2").textContent?.trim()).toBe("Continue");
    expect(button("Continue to step 2").querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const metadata = editor.querySelector(variant === "total_loss" ? '[aria-label="File title and signing email subject"]' : variant === "company" ? '[aria-label="Company document details"]' : '[aria-label="Document details"]')!;
    expect(metadata.compareDocumentPosition(editor.querySelector('[role="tablist"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(labelInput("File title").value).toBe(original.title);
    if (variant !== "total_loss") {
      const card = editor.querySelector('.company-preparation__sources')!;
      expect(button("Write from scratch").closest('.company-preparation__sources')).toBe(card);
      expect(button("Choose files to upload").closest('.company-preparation__sources')).toBe(card);
      expect(button("Write from scratch").querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      expect(button("Choose files to upload").querySelector('svg[aria-hidden="true"]')).not.toBeNull();
      const upload = card.querySelector<HTMLInputElement>('input[type="file"]')!;
      expect(upload.accept.includes("image/")).toBe(variant === "company");
      expect(upload.accept).toContain(".docx");
    } else {
      expect(mocks.tl!.value).toEqual(original.draft.tl);
      expect(mocks.tl!.attachments).toEqual(original.draft.attachments);
      expect(mocks.tl!.assets).toEqual(original.assets);
      expect(mocks.tl!.prefill).toBeTruthy();
      expect(editor.querySelector('[data-avow-signing-subject]')?.textContent).toBe("AvowPrint: Synthetic file");
    }
    if (variant !== "company") {
      expect(editor.querySelector('[aria-label="Import from Google Drive"]')).toBeNull();
      expect(editor.querySelector('[aria-label="Company file visibility"]')).toBeNull();
      expect(mocks.driveReadiness).not.toHaveBeenCalled();
      expect(mocks.privacyQuery).not.toHaveBeenCalled();
      if (variant === "standalone") expect(labelInput("Claim reference (optional)").value).toBe("SYNTHETIC-REFERENCE");
    }
    expect(mocks.data).toEqual(original);
    for (const operation of [mocks.save, mocks.generate, mocks.send, mocks.fetch]) expect(operation).not.toHaveBeenCalled();
  });
  it.each(variants)("uses a defined compact recipient rail and shares only future-field selection in %s", async variant => {
    mocks.data = sample(variant === "total_loss");
    mocks.data.draft.routing = "mixed";
    mocks.data.draft.recipients.push({ ...mocks.data.draft.recipients[0], id: "second-signer", name: "Second Signer", email: "second@example.invalid", order: 3 }, { ...mocks.data.draft.recipients[0], id: "explicit-copy", name: "Copy Recipient", email: "copy@example.invalid", role: "cc", order: 7 });
    const original = structuredClone(mocks.data!);
    await open(variant); await click(button("2 · Recipients & fields"));
    const rail = container.querySelector<HTMLElement>('[aria-label="Recipient sidebar"]')!;
    expect(rail.classList.contains("avow-compact-recipient-rail")).toBe(true);
    expect(rail.querySelector('.company-recipients')).not.toBeNull();
    expect(rail.compareDocumentPosition(container.querySelector('[data-testid="field-editor"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const setup = Array.from(rail.querySelectorAll('details')).find(item => item.querySelector('summary')?.textContent?.includes("Signing setup"))!;
    expect(setup.open).toBe(false);
    expect(setup.querySelector('summary')?.textContent).toContain("Ready");
    expect(rail.querySelector('[aria-label="Automatic completion copy"]')?.textContent).toContain("Completed copy to");
    await click(button("Expand recipients"));
    await click(button("Assign new fields to Second Signer"));
    expect(mocks.field!.selectedRecipientId).toBe("second-signer");
    await act(async () => mocks.field!.onSelectedRecipientChange!("signer"));
    expect(mocks.field!.selectedRecipientId).toBe("signer");
    expect(mocks.field!.fields).toEqual(original.draft.fields);
    expect(mocks.field!.recipients).toEqual(original.draft.recipients);
    expect(container.querySelector<HTMLSelectElement>('[aria-label="Signing order"]')?.value).toBe("mixed");
    const copyPosition = original.draft.recipients.findIndex(recipient => recipient.id === "explicit-copy") + 1;
    const secondPosition = original.draft.recipients.findIndex(recipient => recipient.id === "second-signer") + 1;
    expect(container.querySelector<HTMLSelectElement>(`[aria-label="Recipient ${copyPosition} role"]`)?.value).toBe("cc");
    expect(container.querySelector<HTMLInputElement>(`[aria-label="Recipient ${secondPosition} stage"]`)?.value).toBe("3");
    expect(mocks.data).toEqual(original);
    for (const operation of [mocks.save, mocks.generate, mocks.send]) expect(operation).not.toHaveBeenCalled();
  });
  it.each(variants)("has one actionable field status and Continue to review in %s without duplicate validation cards", async variant => {
    mocks.data = sample(variant === "total_loss");
    mocks.data.draft.fields = [];
    await open(variant); await click(button("2 · Recipients & fields"));
    const actions = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(item => item.textContent?.trim() === "Continue to review");
    expect(actions).toHaveLength(1);
    expect(actions[0].disabled).toBe(true);
    expect(actions[0].getAttribute("aria-describedby")).toBe("avow-field-review-status");
    const status = container.querySelector('#avow-field-review-status')!;
    expect(status.textContent).toContain("needs a required signature field");
    expect(status.classList.contains("sr-only")).toBe(false);
    expect(status.closest('details')).toBeNull();
    expect(container.querySelector('[aria-label="Recipients required before fields"]')).toBeNull();
    expect(container.textContent).not.toContain("Before sending");
    await click(actions[0]);
    for (const operation of [mocks.save, mocks.generate, mocks.send]) expect(operation).not.toHaveBeenCalled();
  });
  it.each(variants)("generates and reviews the exact final version in %s with a real checkpoint only for Total Loss", async variant => {
    mocks.data = sample(variant === "total_loss");
    const original = structuredClone(mocks.data!);
    await open(variant); await click(button("2 · Recipients & fields"));
    await click(button("Continue to review"));
    expect(mocks.generate).toHaveBeenCalledOnce();
    expect(mocks.generate).toHaveBeenCalledWith({ id: ID, revision: original.revision, ...(variant === "total_loss" ? { finalizeFields: true } : {}) });
    expect(button("3 · Review & send").getAttribute("aria-selected")).toBe("true");
    expect(mocks.pdf!.src).toBe(mocks.data!.currentVersion!.url);
    expect(mocks.pdf!.renderPageOverlay).toBeTypeOf("function");
    expect(mocks.data!.currentVersion!.tlFieldCheckpoint?.versionId).toBe(variant === "total_loss" ? mocks.data!.currentVersion!.id : undefined);
    expect(mocks.data!.versions).toContainEqual(original.currentVersion);
    expect(mocks.data!.assets).toEqual(original.assets);
    const details = container.querySelector('[aria-label="Frozen version"] details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain(mocks.data!.currentVersion!.sha256);
    expect(container.textContent).not.toContain(original.avowId);
    expect(review().disabled).toBe(true);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await act(async () => mocks.pdf!.onFirstPageRendered());
    expect(review().checked).toBe(false);
    expect(button("Send with AvowPrint").disabled).toBe(true);
    await click(review()); await click(button("Send with AvowPrint"));
    const confirmation = document.querySelector('[role="dialog"]')!;
    expect(confirmation.textContent).toContain("Version 2");
    expect(confirmation.textContent).toContain("Synthetic Claimant");
    expect(confirmation.textContent).toContain("20 MB");
    expect((confirmation.querySelector('details') as HTMLDetailsElement).open).toBe(false);
    if (variant === "total_loss") expect(confirmation.textContent).toContain("Signing email subject: AvowPrint: Synthetic file");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each(variants)("hides document and request identifiers on sent %s status while preserving stored evidence and claim identity", async variant => {
    mocks.data = sample(variant === "total_loss");
    mocks.data.claimNumber = "VISIBLE-CLAIM-REFERENCE";
    mocks.history = [request()];
    const original = structuredClone(mocks.data!);
    const history = structuredClone(mocks.history);
    await open(variant);
    const status = container.querySelector('[aria-label="Sent file signing status"]')!;
    expect(status.textContent).toContain(original.title);
    expect(status.textContent).toContain("VISIBLE-CLAIM-REFERENCE");
    const visible = status.cloneNode(true) as HTMLElement;
    for (const details of Array.from(visible.querySelectorAll<HTMLDetailsElement>('details:not([open])'))) {
      const summary = details.querySelector('summary');
      details.replaceChildren(...(summary ? [summary] : []));
    }
    expect(visible.textContent).not.toContain(original.avowId);
    expect(visible.textContent).not.toContain(history[0].avowId);
    const evidence = Array.from(status.querySelectorAll<HTMLDetailsElement>('details')).find(item => item.querySelector('summary')?.textContent === "Audit events & seal")!;
    expect(evidence.open).toBe(false);
    expect(evidence.textContent).toContain(history[0].avowId);
    expect(evidence.textContent).toContain(history[0].id);
    expect(status.textContent).toContain("Version 1");
    expect(evidence.textContent).toContain(history[0].sourceSha256);
    expect(mocks.data).toEqual(original);
    expect(mocks.history).toEqual(history);
    expect(button("Delete draft")).toBeUndefined();
    for (const operation of [mocks.save, mocks.generate, mocks.send]) expect(operation).not.toHaveBeenCalled();
  });
  it("loads only bounded screen-only shared editor styles, not the company shell", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync("client/src/components/avowprint/AvowCompactEditor.css", "utf8");
    const source = readFileSync("client/src/pages/AvowPrint.tsx", "utf8");
    expect(source).toContain('import "@/components/avowprint/AvowCompactEditor.css"');
    expect(source).not.toContain('import "@/components/avowprint/CompanyAvowWorkspace.css"');
    expect(css).toContain("@media screen");
    expect(css).toContain(".avow-compact-editor--native .company-preparation__choices");
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(css).toContain('.avow-compact-editor .avow-compact-recipient-rail');
    expect(css).toContain('[aria-label="Total loss packet form"]');
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).not.toContain(".company-workspace");
    expect(css).not.toContain("@import");
    expect(css).not.toContain("@media print");
  });
});

describe("fresh company document handoff wiring", () => {
  it.each(["draft", "sent"] as const)("mounts privacy once only after delayed fresh signing history admits the exact %s handoff", async kind => {
    const initial = { ...sample(), title: "Fresh company admission", canDeleteDraft: true };
    const retained = request();
    mocks.data = null;
    mocks.fetched = false;
    mocks.historyFetched = false;
    mocks.history = [retained]; // Cached history is not proof of a retained request.
    mocks.privacy.available = true;
    const editor = <AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace companyUserId={1} initialDocument={initial} />;
    await act(async () => root.render(editor));
    expect(container.textContent).toContain("Checking signing requests before opening this file…");
    expect(container.querySelector('[aria-label="Company file visibility"]')).toBeNull();
    expect(mocks.privacyQuery).not.toHaveBeenCalled();
    expect(mocks.privacyMount).not.toHaveBeenCalled();
    await act(async () => root.render(React.cloneElement(editor)));
    expect(mocks.privacyMount).not.toHaveBeenCalled();

    mocks.historyFetched = true;
    mocks.history = kind === "sent" ? [retained] : [];
    await act(async () => root.render(React.cloneElement(editor)));
    expect(container.querySelector('[aria-label="Company file visibility"]')).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>("[data-company-privacy]")?.disabled).toBe(false);
    expect(mocks.privacyMount).toHaveBeenCalledOnce();
    expect(mocks.privacyMount).toHaveBeenCalledWith({ id: ID }, expect.objectContaining({ enabled: true, refetchOnMount: "always" }));
    if (kind === "sent") {
      expect(button("Prepare a new version")).toBeDefined();
      // A real retained request keeps visibility usable during a later history wait.
      mocks.historyFetched = false;
    } else {
      expect(labelInput("File title").value).toBe(initial.title);
      await change(labelInput("File title"), "Unsaved admitted draft");
    }
    await act(async () => root.render(React.cloneElement(editor)));
    expect(container.querySelector('[aria-label="Company file visibility"]')).not.toBeNull();
    expect(mocks.privacyMount).toHaveBeenCalledOnce();
    expect(mocks.queries.get.mock.calls.length).toBeGreaterThan(0);
    expect(mocks.queries.get.mock.calls.every(([input, options]) => input.id === ID && options.enabled === false)).toBe(true);
    for (const operation of [mocks.refetch, mocks.save, mocks.generate, mocks.send, mocks.privacySave, mocks.fetch]) expect(operation).not.toHaveBeenCalled();
  });

  it("keeps company privacy usable when fresh signing history fails for an exact handoff", async () => {
    const initial = sample();
    mocks.data = null;
    mocks.fetched = false;
    mocks.historyFetched = false;
    mocks.historyError = new Error("Synthetic signing history failure");
    mocks.privacy.available = true;
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace companyUserId={1} initialDocument={initial} />));
    expect(container.textContent).toContain("Synthetic signing history failure");
    expect(container.textContent).not.toContain("Checking signing requests before opening this file…");
    expect(mocks.privacyMount).toHaveBeenCalledOnce();
    await click(container.querySelector<HTMLInputElement>("[data-company-privacy]")!);
    expect(button("Make confidential")).toBeDefined();
    await click(button("Cancel"));
    expect(mocks.privacyMount).toHaveBeenCalledOnce();
    expect(mocks.queries.get.mock.calls.every(([, options]) => options.enabled === false)).toBe(true);
    for (const operation of [mocks.refetch, mocks.save, mocks.generate, mocks.send, mocks.privacySave, mocks.fetch]) expect(operation).not.toHaveBeenCalled();
  });

  it("opens the handoff without waiting for the duplicate native query, preserves edits across prop changes and still waits for fresh signing history", async () => {
    const initial = { ...sample(), title: "Fresh company file", canDeleteDraft: true };
    mocks.data = { ...sample(), title: "Private old native cache" };
    mocks.fetched = false;
    mocks.getError = new Error("Prior native query failure must not veto handoff");
    mocks.historyFetched = false;
    mocks.history = [{ ...request(), title: "Cached signing history must remain hidden" }];
    const editor = (document: AvowDocument) => <AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace companyUserId={1} initialDocument={document} />;
    await act(async () => root.render(editor(initial)));
    expect(container.textContent).toContain("Checking signing requests before opening this file…");
    expect(mocks.queries.get).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false }));
    expect(container.textContent).not.toContain("Private old native cache");
    expect(container.textContent).not.toContain("Prior native query failure must not veto handoff");
    expect(container.textContent).not.toContain("Cached signing history must remain hidden");
    expect(button("Delete draft")).toBeUndefined();
    mocks.historyFetched = true; mocks.history = [];
    await act(async () => root.render(editor(initial)));
    expect(labelInput("File title").value).toBe(initial.title);
    await change(labelInput("File title"), "Keep my unsaved company title");
    await act(async () => root.render(editor({ ...initial, title: "Background company result", revision: 99 })));
    expect(labelInput("File title").value).toBe("Keep my unsaved company title");
    expect(container.textContent).toContain("Unsaved changes");
    expect(mocks.refetch).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("rejects a mismatched handoff and retains the native fetched-after-mount gate", async () => {
    mocks.fetched = false;
    await act(async () => root.render(<AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} companyWorkspace initialDocument={{ ...sample(), id: OTHER, title: "Wrong handoff" }} />));
    expect(container.textContent).toContain("Opening your saved file…");
    expect(container.textContent).not.toContain("Wrong handoff");
    expect(mocks.queries.get).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: true }));
  });

  it("saved-status recovery performs a fresh read without discarding inputs or silently accepting a conflicting company draft", async () => {
    const initial = { ...sample(), title: "Initial company admission" };
    const editor = <AvowEditor id={ID} onBack={() => {}} nativeAdmin={false} claimsAccess={false} companyWorkspace initialDocument={initial} />;
    mocks.fetched = false;
    await act(async () => root.render(editor));
    await change(labelInput("File title"), "Unsaved reload recovery");
    mocks.save.mockRejectedValueOnce(new Error("Synthetic save conflict"));
    await click(button("2 · Recipients & fields"));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("Synthetic save conflict");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const gate = deferred<{ data: AvowDocument }>();
    mocks.refetch.mockReturnValueOnce(gate.promise);
    await click(button("Check saved status · keep my inputs"));
    expect(mocks.refetch).toHaveBeenCalledOnce();
    expect(labelInput("File title").value).toBe("Unsaved reload recovery");
    await act(async () => gate.resolve({ data: { ...initial, title: "Fresh native reload", revision: 8 } }));
    expect(labelInput("File title").value).toBe("Unsaved reload recovery");
    expect(confirm).not.toHaveBeenCalled();
    expect(button("Continue to step 2").disabled).toBe(true);
    expect(container.textContent).toContain("Fresh native reload");
    await click(button("Use reviewed saved draft"));
    expect(confirm).toHaveBeenCalledOnce();
    expect(labelInput("File title").value).toBe("Unsaved reload recovery");
    await click(button("Keep my current inputs"));
    expect(labelInput("File title").value).toBe("Unsaved reload recovery");
    expect(mocks.save).toHaveBeenCalledOnce(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.queries.get).toHaveBeenLastCalledWith({ id: ID }, expect.objectContaining({ enabled: false }));
    expect(mocks.refetch).toHaveBeenCalledOnce();
  });
});


describe("legacy native detail Back chooses the loaded document library", () => {
  const mutations = () => [mocks.save, mocks.generate, mocks.send, mocks.deleteDraft, mocks.create, mocks.setup, mocks.fetch];
  const getMounts = () => mocks.queryMount.mock.calls.filter(([key]) => key === "get");

  it.each([true, false])("uses actual loaded TL kind %s without redirecting or adding a document read", async tl => {
    mocks.routeId = ID; mocks.data = sample(tl);
    const saved = structuredClone(mocks.data);
    await act(async () => root.render(<AvowPrint />));
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(getMounts()).toEqual([["get", ID]]);
    expect(mocks.queries.list).not.toHaveBeenCalled();
    expect(container.querySelector('[data-avow-variant]')?.getAttribute("data-avow-variant")).toBe(tl ? "total_loss" : "standalone");
    await click(button(tl ? "Total Loss file library" : "Saved files"));
    expect(mocks.navigate.mock.calls).toEqual([[tl ? "/doc-generator?tab=tl-settlement" : "/avowprint"]]);
    expect(mocks.data).toEqual(saved);
    expect(getMounts()).toEqual([["get", ID]]);
    expect(mocks.refetch).not.toHaveBeenCalled();
    mutations().forEach(fn => expect(fn).not.toHaveBeenCalled());
    if (tl) {
      mocks.search = "tab=tl-settlement"; mocks.list = [saved];
      await act(async () => root.render(<TotalLossWorkspace />));
      expect(container.querySelector("h1")?.textContent).toBe("Total Loss file library");
      expect(container.querySelector('[aria-label="Open file: Synthetic file"]')).not.toBeNull();
      expect(mocks.queries.list.mock.calls.at(-1)?.[0]).toEqual({ kind: "total_loss", query: undefined, scope: "my_files" });
      expect(getMounts()).toEqual([["get", ID]]);
      mutations().forEach(fn => expect(fn).not.toHaveBeenCalled());
    }
  });

  it("keeps dirty TL title and specialist input mounted on cancelled Back, then opens its correct library only on confirmation", async () => {
    mocks.routeId = ID; mocks.data = sample(true);
    const saved = structuredClone(mocks.data);
    await act(async () => root.render(<AvowPrint />));
    const editor = container.querySelector('[data-avow-variant="total_loss"]');
    await change(labelInput("File title"), "Unsaved legacy packet title");
    await act(async () => mocks.tl!.onChange({ ...mocks.tl!.value, edits: { opening: "Unsaved specialist wording" } }));
    expect(container.textContent).toContain("Unsaved changes");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click(button("Total Loss file library"));
    expect(confirm.mock.calls).toEqual([["Leave without saving these changes? Your earlier saved versions will remain unchanged."]]);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(container.querySelector('[data-avow-variant="total_loss"]')).toBe(editor);
    expect(labelInput("File title").value).toBe("Unsaved legacy packet title");
    expect(mocks.tl!.value.edits).toEqual({ opening: "Unsaved specialist wording" });
    expect(getMounts()).toEqual([["get", ID]]);
    confirm.mockReturnValue(true);
    await click(button("Total Loss file library"));
    expect(mocks.navigate.mock.calls).toEqual([["/doc-generator?tab=tl-settlement"]]);
    expect(mocks.data).toEqual(saved);
    expect(getMounts()).toEqual([["get", ID]]);
    expect(mocks.refetch).not.toHaveBeenCalled();
    mutations().forEach(fn => expect(fn).not.toHaveBeenCalled());
  });

  it("chooses the TL library from retained sent-file status as well as the editable preparation screen", async () => {
    mocks.routeId = ID; mocks.data = sample(true); mocks.history = [request()];
    await act(async () => root.render(<AvowPrint />));
    expect(container.querySelector('[aria-label="Sent file signing status"]')).not.toBeNull();
    await click(button("Total Loss file library"));
    expect(mocks.navigate.mock.calls).toEqual([["/doc-generator?tab=tl-settlement"]]);
    expect(getMounts()).toEqual([["get", ID]]);
    mutations().forEach(fn => expect(fn).not.toHaveBeenCalled());
  });

  it.each(["impersonating", "signed out"])("does not use a legacy TL route to bypass %s native admission", async blocked => {
    mocks.routeId = ID; mocks.data = sample(true);
    if (blocked === "impersonating") mocks.impersonating = true; else mocks.user = null;
    await act(async () => root.render(<AvowPrint />));
    expect(container.querySelector('[data-avow-variant]')).toBeNull();
    expect(getMounts()).toEqual([]);
    expect(mocks.navigate).not.toHaveBeenCalled();
    mutations().forEach(fn => expect(fn).not.toHaveBeenCalled());
  });
});
