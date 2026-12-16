import { describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import express from "express";
import { createServer } from "node:http";
import {
  emptyAttachments,
  initialTLDraft,
  addSuggestedTLOwnerFields,
  type AvowDraft,
  type AvowField,
  type AvowRecipient,
} from "../shared/avowprint";
import { AVOW_CONSENT } from "../shared/avowprintNative";
import { syncTLHandlerCopyRecipients } from "../shared/tlHandlerCopies";
import {
  type AvowDocumentRow,
  type AvowVersionRow,
} from "../drizzle/avowprintSchema";
import type {
  AvowSigningRequestRow,
  AvowSigningRecipientRow,
  AvowSigningSubmissionRow,
  AvowSigningEventRow,
  AvowSigningKeyRow,
  AvowSigningDeliveryRow,
} from "../drizzle/avowprintSigningSchema";
import { decryptAvowBytes, encryptAvowBytes, sha256 } from "./avowprintService";
import {
  createAvowPrintSigningService,
  createAvowPublicLimiter,
  avowPublicOrigin,
  assertAvowNativeOrigin,
  type AvowSigningRepository,
  type AvowSealInput,
  type AvowSigningDependencies,
} from "./avowprintSigningService";
import { registerAvowPrintSigningApi } from "./avowprintSigningApi";
vi.mock("./storage", () => ({ storageGetSignedUrl: async (key: string) => `https://co-owner-assets.test/${key}` }));
const copy = <T>(v: T): T => structuredClone(v);
const owner = {
  user: { id: 7, name: "Owner", role: "user" },
  req: { headers: {} },
};
const admin = {
  user: { id: 9, name: "Admin", role: "admin" },
  req: { headers: {} },
};
const access = {
  req: {
    ip: "192.0.2.11",
    headers: {
      "user-agent": "Native signing test",
      "x-forwarded-for": "203.0.113.88",
    },
  },
};
const secret = "isolated-test-master-secret-not-a-production-key";
type State = {
  documents: AvowDocumentRow[];
  versions: AvowVersionRow[];
  requests: AvowSigningRequestRow[];
  recipients: AvowSigningRecipientRow[];
  submissions: AvowSigningSubmissionRow[];
  events: AvowSigningEventRow[];
  keys: AvowSigningKeyRow[];
  deliveries: AvowSigningDeliveryRow[];
};
function memoryRepository(initial: State) {
  let state = copy(initial);
  let queue = Promise.resolve();
  const find = <T>(rows: T[], predicate: (r: T) => boolean) =>
    copy(rows.find(predicate));
  const insert = <T extends { id: string }>(rows: T[], row: T) => {
    if (rows.some(r => r.id === row.id)) throw new Error("duplicate");
    rows.push(copy(row));
  };
  const repo: AvowSigningRepository = {
    transaction: async fn => {
      let release!: () => void;
      const previous = queue;
      queue = new Promise<void>(r => {
        release = r;
      });
      await previous;
      const backup = copy(state);
      try {
        return await fn(repo);
      } catch (e) {
        state = backup;
        throw e;
      } finally {
        release();
      }
    },
    document: async id => find(state.documents, r => r.id === id),
    version: async id => find(state.versions, r => r.id === id),
    ownerEmail: async () => "owner@example.test",
    request: async id => find(state.requests, r => r.id === id),
    requests: async id => copy(state.requests.filter(r => r.documentId === id)),
    forVersion: async (id, v) =>
      find(state.requests, r => r.documentId === id && r.versionId === v),
    token: async hash => find(state.recipients, r => r.tokenHash === hash),
    recipients: async id =>
      copy(state.recipients.filter(r => r.requestId === id)),
    submissions: async id =>
      copy(state.submissions.filter(r => r.requestId === id)),
    events: async id => copy(state.events.filter(r => r.requestId === id)),
    deliveries: async id =>
      copy(state.deliveries.filter(r => r.requestId === id)),
    key: async id =>
      copy(id ? state.keys.find(r => r.id === id) : state.keys[0]),
    insertRequest: async r => {
      if (
        state.requests.some(
          x => x.documentId === r.documentId && x.versionId === r.versionId
        )
      )
        throw new Error("duplicate version");
      insert(state.requests, r);
    },
    insertRecipient: async r => {
      if (state.recipients.some(x => x.tokenHash === r.tokenHash))
        throw new Error("duplicate token");
      if (state.recipients.some(x => x.requestId === r.requestId && x.recipientId === r.recipientId))
        throw new Error("duplicate recipient");
      insert(state.recipients, r);
    },
    insertSubmission: async r => {
      if (
        state.submissions.some(
          x => x.requestId === r.requestId && x.recipientId === r.recipientId
        )
      )
        throw new Error("immutable duplicate");
      insert(state.submissions, r);
    },
    insertEvent: async r => insert(state.events, r),
    insertKey: async r => insert(state.keys, r),
    insertDelivery: async r => {
      if (
        state.deliveries.some(
          x =>
            x.requestId === r.requestId &&
            x.recipientId === r.recipientId &&
            x.kind === r.kind
        )
      )
        throw new Error("duplicate delivery");
      insert(state.deliveries, r);
    },
    patchRequest: async (id, p) => {
      Object.assign(state.requests.find(r => r.id === id)!, copy(p));
    },
    patchRecipient: async (id, p) => {
      Object.assign(state.recipients.find(r => r.id === id)!, copy(p));
    },
    patchDelivery: async (id, p) => {
      Object.assign(state.deliveries.find(r => r.id === id)!, copy(p));
    },
  };
  return { repo, state: () => state };
}
async function fixture(
  options: {
    routing?: AvowDraft["routing"];
    pages?: number;
    orders?: number[];
    cc?: boolean;
    noKey?: boolean;
    dependencies?: Partial<AvowSigningDependencies>;
    pageSizes?: Array<[number, number]>;
    cropBoxes?: Record<number, [number, number, number, number]>;
    fieldGeometry?: Partial<Pick<AvowField, "page" | "x" | "y" | "width" | "height">>;
  } = {}
) {
  let now = Date.UTC(2026, 11, 8, 1);
  const pdf = await PDFDocument.create();
  const pageCount = options.pageSizes?.length ?? options.pages ?? 1;
  for (let index = 0; index < pageCount; index++) {
    const page = pdf.addPage(options.pageSizes?.[index] ?? [612, 792]);
    const crop = options.cropBoxes?.[index + 1];
    if (crop) page.setCropBox(...crop);
  }
  const original = Buffer.from(await pdf.save());
  const rr: AvowRecipient[] = (options.orders ?? [1]).map((order, i) => ({
    id: `r${i}`,
    name: `Signer ${i}`,
    email: `signer${i}@example.test`,
    role: "signer",
    order,
    authentication: "email",
  }));
  if (options.cc)
    rr.push({
      id: "copy",
      name: "Private Copy",
      email: "copy@example.test",
      role: "cc",
      order: 100,
      authentication: "email",
    });
  const fields: AvowField[] = rr
    .filter(r => r.role === "signer")
    .map((r, i) => ({
      id: `signature${i}`,
      recipientId: r.id,
      type: "signature",
      page: 1,
      x: 10,
      y: 10 + i * 15,
      width: 50,
      height: 8,
      required: true,
      label: "Signature",
      ...options.fieldGeometry,
    }));
  const draft: AvowDraft = {
    tl: null,
    recipients: rr,
    fields,
    routing: options.routing ?? "sequential",
    attachments: emptyAttachments(),
  };
  const documentId = randomUUID(),
    versionId = randomUUID(),
    sourceKey = "avowprint-private/original.avowenc";
  const manifest = {
    build: "test",
    draft: copy(draft),
    title: "Frozen document",
    claimNumber: "FULL-CLAIM-01999",
    kind: "standalone" as const,
    sourceRevision: 1,
    attachments: [],
    suggestedFields: [],
  };
  const doc: AvowDocumentRow = {
    id: documentId,
    avowId: "AVOW-2026-A1B2C3D4E5",
    ownerUserId: 7,
    title: manifest.title,
    claimNumber: manifest.claimNumber,
    kind: "standalone",
    draft,
    revision: 2,
    currentVersionId: versionId,
    createdAt: now,
    updatedAt: now,
  };
  const version: AvowVersionRow = {
    id: versionId,
    documentId,
    number: 1,
    revision: 2,
    filename: "frozen.pdf",
    mimeType: "application/pdf",
    size: original.length,
    pages: pageCount,
    sha256: sha256(original),
    storageKey: sourceKey,
    manifest,
    inputSha256: sha256(JSON.stringify(manifest)),
    createdByUserId: 7,
    createdAt: now,
  };
  const keyId = "00000000-0000-4000-8000-000000000001",
    material = Buffer.from(
      JSON.stringify({
        p12: Buffer.from("fake-p12").toString("base64"),
        passphrase: "not-a-live-key",
      })
    );
  const key: AvowSigningKeyRow = {
    id: keyId,
    encrypted: encryptAvowBytes(material, keyId, secret).toString("base64"),
    materialSha256: sha256(material),
    materialSize: material.length,
    certificatePem: "PUBLIC CERTIFICATE",
    fingerprint: "a".repeat(64),
    trust: "self-issued",
    createdAt: now,
    expiresAt: now + 366 * 86400000,
    createdByUserId: 9,
  };
  const memory = memoryRepository({
    documents: [doc],
    versions: [version],
    requests: [],
    recipients: [],
    submissions: [],
    events: [],
    keys: options.noKey ? [] : [key],
    deliveries: [],
  });
  const storage = new Map([
    [sourceKey, encryptAvowBytes(original, versionId, secret)],
  ]);
  const notify = vi.fn(
    async (_input: Parameters<AvowSigningDependencies["notify"]>[0]) => ({
      messageId: randomUUID(),
    })
  );
  const sealed = Buffer.from("%PDF-isolated-retained-sealed-output");
  const assemble = vi.fn(async (_input: AvowSealInput) => ({
    bytes: sealed,
    pages: 2,
    sha256: sha256(sealed),
    certificateFingerprint: key.fingerprint,
  }));
  const validatePdf = vi.fn(async () => ({ pages: 1 }));
  const notificationReadiness = vi.fn(async () => ({
    ready: true,
    email: "sender@example.test",
  }));
  const makeCertificate = vi.fn(async () => ({
    p12: Buffer.from("isolated-generated-p12"),
    passphrase: "test-only",
    certificatePem: "PUBLIC CERTIFICATE",
    fingerprint: key.fingerprint,
    expiresAt: key.expiresAt,
  }));
  const service = createAvowPrintSigningService({
    repository: async () => memory.repo,
    now: () => now,
    secret: () => secret,
    origin: () => "https://synthetic.test",
    notify,
    assemble,
    validatePdf,
    notificationReadiness,
    makeCertificate,
    put: async (key, bytes) => {
      storage.set(key, Buffer.from(bytes));
      return { key };
    },
    read: async key => {
      const b = storage.get(key);
      if (!b) throw new Error("missing");
      return Buffer.from(b);
    },
    ...options.dependencies,
  });
  const sendInput = {
    id: documentId,
    revision: 2,
    versionId,
    sha256: version.sha256,
  };
  const token = (id: string) => {
    const r = memory.state().recipients.find(r => r.recipientId === id)!;
    return decryptAvowBytes(
      Buffer.from(r.tokenEncrypted, "base64"),
      `token:${r.id}`,
      secret,
      r.tokenHash,
      43
    ).toString();
  };
  const submit = (id: string, values?: Record<string, string | boolean>) => ({
    token: token(id),
    sourceSha256: version.sha256,
    consent: true as const,
    values: values ?? { [`signature${id.slice(1)}`]: `Signer ${id.slice(1)}` },
    timeZone: "America/New_York",
  });
  return {
    service,
    ...memory,
    storage,
    notify,
    assemble,
    validatePdf,
    notificationReadiness,
    makeCertificate,
    original,
    sealed,
    doc,
    version,
    sendInput,
    token,
    submit,
    clock: (v: number) => {
      now = v;
    },
    now: () => now,
  };
}

describe("native signature physical-size boundary", () => {
  it.each([
    { name: "wide untouched-style suggestion with insufficient height", width: 504, height: 11.99, pageSizes: [[612, 792]] as Array<[number, number]>, page: 1, cropBoxes: undefined },
    { name: "insufficient width on Letter", width: 59.99, height: 30, pageSizes: [[612, 792]] as Array<[number, number]>, page: 1, cropBoxes: undefined },
    { name: "insufficient height on a small page", width: 170, height: 11.99, pageSizes: [[300, 400]] as Array<[number, number]>, page: 1, cropBoxes: undefined },
    { name: "uses the later page rather than the first page", width: 59.99, height: 20, pageSizes: [[612, 792], [300, 400]] as Array<[number, number]>, page: 2, cropBoxes: undefined },
    { name: "uses the CropBox rather than the MediaBox", width: 59.99, height: 20, pageSizes: [[612, 792]] as Array<[number, number]>, page: 1, cropBoxes: { 1: [40, 50, 300, 400] as [number, number, number, number] } },
  ])("rejects $name before request, token, event or email retention", async ({ width, height, pageSizes, page, cropBoxes }) => {
    const [pageWidth, pageHeight] = cropBoxes?.[page]?.slice(2) ?? pageSizes[page - 1];
    const f = await fixture({ pageSizes, cropBoxes, fieldGeometry: { page, width: width / pageWidth * 100, height: height / pageHeight * 100 } });
    const before = copy(f.state());
    const storedBefore = [...f.storage.entries()].map(([key, value]) => [key, value.toString("base64")]);
    await expect(f.service.send(owner, f.sendInput)).rejects.toThrow("Signature fields need at least 60 by 12 PDF points");
    expect(f.state()).toEqual(before);
    expect(f.state().requests).toEqual([]);
    expect(f.state().recipients).toEqual([]);
    expect(f.state().events).toEqual([]);
    expect(f.state().deliveries).toEqual([]);
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.assemble).not.toHaveBeenCalled();
    expect([...f.storage.entries()].map(([key, value]) => [key, value.toString("base64")])).toEqual(storedBefore);
  });

  it.each([
    { name: "Letter", size: [612, 792] as [number, number], crop: undefined },
    { name: "A4", size: [595.28, 841.89] as [number, number], crop: undefined },
    { name: "small page", size: [300, 400] as [number, number], crop: undefined },
    { name: "cropped page", size: [612, 792] as [number, number], crop: [40, 50, 300, 400] as [number, number, number, number] },
  ])("accepts the exact native minimum on $name without changing frozen geometry", async ({ size, crop }) => {
    const [width, height] = crop?.slice(2) ?? size;
    const f = await fixture({ pageSizes: [size], cropBoxes: crop ? { 1: crop } : undefined, fieldGeometry: { width: 60 / width * 100, height: 12 / height * 100 } });
    const frozenFields = copy(f.doc.draft.fields);
    const originalHash = sha256(f.original);
    const sent = await f.service.send(owner, f.sendInput);
    expect(sent.fields).toEqual(frozenFields);
    expect(f.state().requests).toHaveLength(1);
    expect(f.state().recipients).toHaveLength(1);
    expect(f.state().requests[0].snapshot.signatureAppearance).toBe("compact-v2");
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(sha256(f.original)).toBe(originalHash);
    expect(f.assemble).not.toHaveBeenCalled();
  });
});

describe("read-only private invitation recovery", () => {
  it("checks an active capability without recording authentication, viewing, signing or delivery", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    const before = copy(f.state());
    const result = await f.service.check(access, { token: f.token("r0") });
    expect(result.canSign).toBe(true);
    expect(result.recipient.status).toBe("invited");
    expect(f.state()).toEqual(before);
    expect(JSON.stringify(result)).not.toMatch(/tokenHash|tokenEncrypted|storageKey|snapshot|p12|passphrase/);
  });
  it("returns the remaining signer after an earlier signature without changing frozen state", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] });
    await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const before = copy(f.state());
    const result = await f.service.check(access, { token: f.token("r1") });
    expect(result.canSign).toBe(true);
    expect(result.status).toBe("active");
    expect(f.state()).toEqual(before);
    expect(f.state().submissions).toHaveLength(1);
  });
  it.each(["revoked", "expired", "voided", "wrong"])("denies %s capabilities without writing evidence", async mode => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    const token = f.token("r0");
    if (mode === "revoked") f.state().recipients[0].revokedAt = f.now();
    if (mode === "expired") f.clock(f.state().requests[0].expiresAt);
    if (mode === "voided") f.state().requests[0].status = "voided";
    const before = copy(f.state());
    await expect(f.service.check(access, { token: mode === "wrong" ? "z".repeat(43) : token })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.state()).toEqual(before);
  });
});

describe("native authorization and readiness", () => {
  it.each([
    null,
    { id: 7, role: "user", isCron: true },
    { id: 7, role: "user", impersonating: true },
    { id: 9, role: "admin", handlerProfileId: 2 },
  ])("denies non-native actor %j", async user => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail");
    await expect(f.service.readiness({ user })).rejects.toMatchObject({
      code: user ? "FORBIDDEN" : "UNAUTHORIZED",
    });
    expect(lookup).not.toHaveBeenCalled();
  });
  it("denies preview header and deny-only browser cookie", async () => {
    const f = await fixture();
    for (const headers of [
      { "x-impersonate-handler-id": "8" },
      { cookie: "session=x; whip_handler_preview=1; other=x" },
    ])
      await expect(
        f.service.send({ ...owner, req: { headers } }, f.sendInput)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("allows native owner/admin and denies unrelated users without hosted-provider gate", async () => {
    const f = await fixture();
    expect(await f.service.readiness(owner)).toMatchObject({
      enabled: true,
      trust: "self-issued",
      sealReady: true,
      senderReady: true,
    });
    await expect(
      f.service.send({ ...owner, user: { id: 13, role: "user" } }, f.sendInput)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await f.service.send(owner, f.sendInput);
    expect(
      await f.service.requests(admin, { documentId: f.doc.id })
    ).toHaveLength(1);
  });
  it("requires explicit admin setup and generates no import/readiness/send key", async () => {
    const f = await fixture({ noKey: true });
    expect((await f.service.readiness(owner)).enabled).toBe(false);
    await expect(
      f.service.initializeSeal(owner, { confirm: true })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    expect(f.makeCertificate).not.toHaveBeenCalled();
    expect(
      (await f.service.initializeSeal(admin, { confirm: true })).sealReady
    ).toBe(true);
    await f.service.initializeSeal(admin, { confirm: true });
    expect(f.makeCertificate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.state().keys)).not.toContain("test-only");
    expect(JSON.stringify(await f.service.readiness(owner))).not.toMatch(
      /p12|passphrase|encrypted/
    );
  });
  it("uses actual sender and seal capabilities", async () => {
    const f = await fixture();
    f.notificationReadiness.mockResolvedValueOnce({
      ready: false,
      email: null as any,
    });
    expect((await f.service.readiness(owner)).enabled).toBe(false);
    f.state().keys[0].encrypted = "corrupt";
    expect((await f.service.readiness(owner)).sealReady).toBe(false);
  });
  it.each([owner, admin])("reports account $user.id completion email separately from the shared From mailbox without writes", async requester => {
    const f = await fixture();
    const email = `requester${requester.user.id}@example.test`;
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockImplementation(async id => id === requester.user.id ? email : "document.owner@example.test");
    const before = copy(f.state());
    const ready = await f.service.readiness({
      ...requester,
      user: { ...requester.user, email: "untrusted.context@example.test" },
      workspaceUser: { id: 91, email: "other.workspace@example.test", avowGoogleVerified: true },
    });
    expect(ready).toMatchObject({ enabled: true, sealReady: true, senderReady: true, senderEmail: "sender@example.test", completionCopyEmail: email, completionCopyReady: true, reasons: [] });
    expect(lookup.mock.calls).toEqual([[requester.user.id]]);
    expect(f.state()).toEqual(before);
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.assemble).not.toHaveBeenCalled();
  });
  it.each([null, "", "not-an-email", " account@example.test ", "account@example.test\r\n"])("exposes missing/invalid account email %j early but keeps infrastructure readiness and strict Send", async email => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockImplementation(async id => id === admin.user.id ? email : "owner@example.test");
    const requester = { ...admin, user: { ...admin.user, email: "context.fallback@example.test" } };
    const before = copy(f.state());
    const ready = await f.service.readiness(requester);
    expect(ready).toMatchObject({ enabled: true, sealReady: true, senderReady: true, senderEmail: "sender@example.test", completionCopyEmail: null, completionCopyReady: false });
    expect(ready.reasons).toEqual(["The requesting account needs a valid email address for automatic completion notifications."]);
    await expect(f.service.send(requester, f.sendInput)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: ready.reasons[0] });
    expect(lookup.mock.calls.every(([id]) => id === admin.user.id)).toBe(true);
    expect(f.state()).toEqual(before);
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("keeps account lookup errors private and independent of seal and From readiness", async () => {
    const f = await fixture();
    vi.spyOn(f.repo, "ownerEmail").mockRejectedValue(new Error("synthetic private lookup detail"));
    const before = copy(f.state());
    const ready = await f.service.readiness(owner);
    expect(ready).toMatchObject({ enabled: true, sealReady: true, senderReady: true, completionCopyReady: false, completionCopyEmail: null });
    expect(ready.reasons).toHaveLength(1);
    expect(JSON.stringify(ready)).not.toContain("synthetic private lookup detail");
    expect(f.state()).toEqual(before);
  });
  it("keeps account copy readiness independent of notification sender availability", async () => {
    const f = await fixture();
    f.notificationReadiness.mockResolvedValueOnce({ ready: false, email: null as any });
    expect(await f.service.readiness(owner)).toMatchObject({ enabled: false, senderReady: false, senderEmail: null, completionCopyEmail: "owner@example.test", completionCopyReady: true });
  });
  it.each(["completionCopyEmail", "completionCopyReady", "senderEmail"])("rejects client %s instead of accepting a completion-copy override", async field => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail");
    const before = copy(f.state());
    await expect(f.service.send(owner, { ...f.sendInput, [field]: field === "completionCopyReady" ? true : "client@example.test" } as any)).rejects.toBeDefined();
    expect(lookup).not.toHaveBeenCalled();
    expect(f.state()).toEqual(before);
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("does not look up completion account email when application admission is denied", async () => {
    const f = await fixture({ dependencies: { permissions: {
      applications: async () => ({ claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false }),
      scope: async () => false,
      resource: async () => {},
    } } });
    const lookup = vi.spyOn(f.repo, "ownerEmail");
    await expect(f.service.readiness(owner)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(lookup).not.toHaveBeenCalled();
  });
  it("revalidates account email inside Send even after readiness found a valid address", async () => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockResolvedValueOnce("account@example.test").mockResolvedValueOnce(null);
    const before = copy(f.state());
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "PRECONDITION_FAILED", message: "The requesting account needs a valid email address for automatic completion notifications." });
    expect(lookup.mock.calls).toEqual([[owner.user.id], [owner.user.id]]);
    expect(f.state()).toEqual(before);
    expect(f.notify).not.toHaveBeenCalled();
  });
});
describe("frozen send and private token lifecycle", () => {
  it.each([
    { label: "blank signer", target: 0, patch: { name: "", email: "" } },
    { label: "partial signer", target: 0, patch: { name: "Synthetic", email: "synthetic@" } },
    { label: "invalid copy", target: 1, patch: { email: "not-an-email" } },
    { label: "blank copy", target: 1, patch: { name: "", email: "" } },
    { label: "spaced name", target: 0, patch: { name: " Signer 0 " } },
    { label: "spaced email", target: 0, patch: { email: " signer0@example.test " } },
    { label: "unsafe name", target: 0, patch: { name: "Signer\nInjected" } },
    { label: "unsupported authentication", target: 0, patch: { authentication: "sms" } },
    { label: "unsupported token", target: 0, patch: { token: "invented" } },
  ])("blocks $label with actionable row message before request/token/email writes", async ({ target, patch }) => {
    const f = await fixture({ cc: true });
    Object.assign(f.state().versions[0].manifest.draft.recipients[target], patch);
    f.state().documents[0].draft = copy(f.state().versions[0].manifest.draft);
    const before = copy(f.state().versions[0]);
    let caught: any;
    try { await f.service.send(owner, f.sendInput); } catch (error) { caught = error; }
    expect(caught?.code).toBe("BAD_REQUEST"); expect(caught?.message).toContain(`Recipient ${target + 1}`);
    expect(caught?.message).not.toMatch(/\"code\"|\"path\"|invalid_format|invalid_value/);
    expect(f.state().requests).toHaveLength(0); expect(f.state().recipients).toHaveLength(0); expect(f.state().deliveries).toHaveLength(0);
    expect(f.notify).not.toHaveBeenCalled(); expect(f.validatePdf).not.toHaveBeenCalled();
    expect(f.state().versions[0]).toEqual(before);
  });

  it("requires a freshly reviewed canonical contact snapshot, sends that exact snapshot, and preserves it after later draft edits", async () => {
    const f = await fixture({ cc: true });
    const reviewed = copy(f.state().versions[0]);
    f.state().documents[0].draft.recipients[0].email = "corrected@example.test";
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.notify).not.toHaveBeenCalled();
    // Synthetic fresh generation: a distinct immutable source version captures
    // exactly the explicit correction. No production source/provider is used.
    const fresh = copy(reviewed); fresh.id = randomUUID(); fresh.number = 2; fresh.revision = 3; fresh.manifest.sourceRevision = 2;
    fresh.manifest.draft = copy(f.state().documents[0].draft); fresh.inputSha256 = sha256(JSON.stringify(fresh.manifest));
    fresh.storageKey = "avowprint-private/synthetic-fresh.avowenc";
    f.storage.set(fresh.storageKey, encryptAvowBytes(f.original, fresh.id, secret));
    f.state().versions.push(fresh); f.state().documents[0].currentVersionId = fresh.id; f.state().documents[0].revision = 3;
    const input = { ...f.sendInput, versionId: fresh.id, revision: 3 };
    const sent = await f.service.send(owner, input);
    expect(f.state().requests[0].snapshot.recipients).toEqual(fresh.manifest.draft.recipients);
    expect(f.state().requests[0].snapshot.source).toEqual(fresh);
    expect(sent.recipients.map(({ status, delivery, ...r }) => [r.id, r.name, r.email, r.role])).toEqual(fresh.manifest.draft.recipients.map(r => [r.id, r.name, r.email, r.role]));
    expect(f.state().versions[0]).toEqual(reviewed);
    const frozenRequest = copy(f.state().requests[0]);
    f.state().documents[0].draft.recipients[0].name = "Later unfinished"; f.state().documents[0].draft.recipients[0].email = "later@";
    expect((await f.service.send(owner, input)).id).toBe(sent.id);
    expect(f.state().requests[0]).toEqual(frozenRequest); expect(f.state().versions[0]).toEqual(reviewed);
    expect(f.notify).toHaveBeenCalledTimes(1);
  });

  it("sends once under concurrency and never leaks tokens, keys or storage metadata", async () => {
    const f = await fixture();
    const [a, b] = await Promise.all([
      f.service.send(owner, f.sendInput),
      f.service.send(owner, f.sendInput),
    ]);
    expect(a.id).toBe(b.id);
    expect(f.state().requests).toHaveLength(1);
    expect(f.notify).toHaveBeenCalledTimes(1);
    const t = f.token("r0");
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(f.state())).not.toContain(t);
    expect(JSON.stringify(a)).not.toContain(t);
    expect(JSON.stringify(a)).not.toMatch(
      /tokenHash|tokenEncrypted|storageKey|p12|passphrase/
    );
    expect(f.notify.mock.calls[0][0].text).toContain(
      `/avowprint/sign#token=${t}`
    );
    expect(f.state().requests[0].snapshot.consent).toEqual({
      version: "2026-12-07-v1",
      text: AVOW_CONSENT,
      sha256: sha256(AVOW_CONSENT),
    });
  });
  it.each(["revision", "hash", "version", "manifest", "draft"])(
    "rejects altered %s without dispatch",
    async attack => {
      const f = await fixture(),
        input = { ...f.sendInput };
      if (attack === "revision") input.revision = 1;
      if (attack === "hash") input.sha256 = "0".repeat(64);
      if (attack === "version") input.versionId = randomUUID();
      if (attack === "manifest")
        f.state().versions[0].manifest.title = "tampered";
      if (attack === "draft")
        f.state().documents[0].draft.recipients[0].email =
          "changed@example.test";
      await expect(f.service.send(owner, input)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      expect(f.notify).not.toHaveBeenCalled();
      expect(f.state().requests).toHaveLength(0);
    }
  );
  it("rejects unsupported PDF, missing signature, overlap and out of bounds before dispatch", async () => {
    for (const mode of ["unsupported", "missing", "overlap", "outofbounds"]) {
      const f = await fixture();
      if (mode === "unsupported")
        f.validatePdf.mockRejectedValueOnce(new Error("active PDF"));
      if (mode === "missing") f.state().versions[0].manifest.draft.fields = [];
      if (mode === "overlap")
        f.state().versions[0].manifest.draft.fields.push({
          ...f.state().versions[0].manifest.draft.fields[0],
          id: "overlap",
        });
      if (mode === "outofbounds")
        f.state().versions[0].manifest.draft.fields[0].page = 2;
      f.state().documents[0].draft = copy(f.state().versions[0].manifest.draft);
      await expect(f.service.send(owner, f.sendInput)).rejects.toBeDefined();
      expect(f.notify).not.toHaveBeenCalled();
    }
  });
  it("retains original bytes and does not adopt later edits", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    f.state().documents[0].draft.recipients[0].email = "later@example.test";
    f.state().documents[0].draft.fields = [];
    f.state().documents[0].revision++;
    expect(
      (await f.service.publicDocument(access, { token: f.token("r0") })).bytes
    ).toEqual(f.original);
    const opened = await f.service.open(access, { token: f.token("r0") });
    expect(opened.recipient.email).toBe("signer0@example.test");
    expect(opened.fields).toHaveLength(1);
    expect((await f.service.send(owner, f.sendInput)).id).toBe(row.id);
    expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("denies invalid, expired and revoked tokens", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    for (const token of [randomBytes(32).toString("base64url"), "!".repeat(43)])
      await expect(f.service.open(access, { token })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    const token = f.token("r0");
    f.state().recipients[0].revokedAt = f.now();
    await expect(
      f.service.publicDocument(access, { token })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    f.state().recipients[0].revokedAt = null;
    f.clock(f.state().requests[0].expiresAt);
    await expect(
      f.service.submit(access, f.submit("r0"))
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
describe("routing and private CC access", () => {
  it.each(["sequential", "parallel", "mixed"] as const)(
    "respects %s stages, assignment and CC completion only",
    async routing => {
      const f = await fixture({ routing, orders: [1, 1, 2], cc: true });
      const row = await f.service.send(owner, f.sendInput);
      const expected =
        routing === "sequential"
          ? ["r0"]
          : routing === "parallel"
            ? ["r0", "r1", "r2"]
            : ["r0", "r1"];
      expect(row.nextRecipientIds).toEqual(expected);
      const last = await f.service.open(access, { token: f.token("r2") });
      expect(last.canSign).toBe(routing === "parallel");
      expect(JSON.stringify(last)).not.toMatch(/signer0@|signer1@|copy@/);
      expect(last.waitingFor).toEqual(
        expected.filter(id => id !== "r2").map(id => `Signer ${id.slice(1)}`)
      );
      if (routing !== "parallel")
        await expect(
          f.service.submit(access, f.submit("r2"))
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await f.service.submit(access, f.submit("r0"));
      expect(
        (await f.service.open(access, { token: f.token("r1") })).canSign
      ).toBe(true);
      await f.service.submit(access, f.submit("r1"));
      expect(
        (await f.service.open(access, { token: f.token("r2") })).canSign
      ).toBe(true);
      const t = f.token("copy");
      expect((await f.service.open(access, { token: t })).fields).toEqual([]);
      await expect(
        f.service.submit(access, { ...f.submit("r2"), token: t })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        f.service.publicDocument(access, { token: t })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect((await f.service.submit(access, f.submit("r2"))).completed).toBe(
        true
      );
      expect(f.assemble).toHaveBeenCalledTimes(1);
      expect(f.assemble.mock.calls[0][0].submissions).toHaveLength(3);
      expect(
        (await f.service.publicDocument(access, { token: t, completed: true }))
          .bytes
      ).toEqual(f.sealed);
      expect(
        f.notify.mock.calls.filter(([m]) => m.to === "copy@example.test")
      ).toHaveLength(1);
      const completions = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
      expect(completions.map(([m]) => m.to).sort()).toEqual([
        "copy@example.test", "owner@example.test", "signer0@example.test",
        "signer1@example.test", "signer2@example.test",
      ]);
      expect(completions.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    }
  );
  it("orders equal sequential stages by stable signer index", async () => {
    const f = await fixture({ orders: [2, 1, 1] });
    expect((await f.service.send(owner, f.sendInput)).nextRecipientIds).toEqual(
      ["r1"]
    );
    await f.service.submit(access, f.submit("r1"));
    expect(
      (await f.service.requests(owner, { documentId: f.doc.id }))[0]
        .nextRecipientIds
    ).toEqual(["r2"]);
  });
});

describe("guarded submission receipt fast path", () => {
  const gate = () => {
    let release!: () => void;
    const promise = new Promise<void>(resolve => { release = resolve; });
    return { promise, release };
  };

  it.each(["accepted", "uncertain"] as const)(
    "returns a committed signed receipt with no post-commit repository calls when remaining invitations are %s",
    async status => {
      let repository!: AvowSigningRepository;
      let committed = false;
      const postCommitCalls: string[] = [];
      const f = await fixture({
        routing: "parallel", orders: [1, 1],
        dependencies: { repository: async () => {
          if (committed) { postCommitCalls.push("repository"); throw new Error("post-commit repository access"); }
          return repository;
        } },
      });
      repository = f.repo;
      await f.service.send(owner, f.sendInput);
      const remaining = f.state().deliveries.find(d => d.recipientId === "r1")!;
      remaining.status = status;
      // A failed invitation for the now-signed recipient is no longer runnable.
      f.state().deliveries.find(d => d.recipientId === "r0")!.status = "failed";
      const input = f.submit("r0");
      const commitReached = gate(), commitRelease = gate();
      const transact = f.repo.transaction.bind(f.repo);
      repository = new Proxy(f.repo, { get(target, property, receiver) {
        const operation = Reflect.get(target, property, receiver);
        if (typeof operation !== "function") return operation;
        return (...args: unknown[]) => {
          if (committed) { postCommitCalls.push(String(property)); throw new Error(`post-commit ${String(property)}`); }
          return Reflect.apply(operation, target, args);
        };
      } });
      let waitForCommit = true;
      const transactions = vi.spyOn(f.repo, "transaction").mockImplementation(async fn => {
        const result = await transact(() => fn(repository));
        if (waitForCommit) {
          commitReached.release();
          await commitRelease.promise;
        }
        committed = true;
        return result;
      });
      let settled = false;
      const submission = f.service.submit(access, input).finally(() => { settled = true; });
      try {
        await commitReached.promise;
        expect(f.state().submissions).toHaveLength(1);
        expect(f.state().recipients[0].signer.status).toBe("signed");
        expect(settled).toBe(false);
      } finally {
        commitRelease.release();
      }
      const receipt = await submission;
      expect(receipt).toMatchObject({
        status: "active", completed: false, canSign: false,
        recipient: { id: "r0", status: "signed", signedAt: f.now() },
        waitingFor: ["Signer 1"],
      });
      expect(transactions).toHaveBeenCalledTimes(1);
      expect(postCommitCalls).toEqual([]);
      expect(f.assemble).not.toHaveBeenCalled();
      expect(f.notify).toHaveBeenCalledTimes(2);
      expect(remaining.status).toBe(status);
      const evidence = copy(f.state().submissions);
      const signedEvents = copy(f.state().events.filter(e => e.type === "signed"));

      // Exact retries use persisted signed status/time, without more evidence or work.
      committed = false;
      waitForCommit = false;
      f.clock(f.now() + 1000);
      expect(await f.service.submit(access, input)).toEqual(receipt);
      expect(transactions).toHaveBeenCalledTimes(2);
      expect(postCommitCalls).toEqual([]);
      for (const changed of [
        { ...input, values: { signature0: "Replacement" } },
        { ...input, timeZone: "UTC" },
      ]) {
        committed = false;
        await expect(f.service.submit(access, changed)).rejects.toMatchObject({ code: "CONFLICT" });
      }
      expect(f.state().submissions).toEqual(evidence);
      expect(f.state().events.filter(e => e.type === "signed")).toEqual(signedEvents);
      expect(f.assemble).not.toHaveBeenCalled();
      expect(f.notify).toHaveBeenCalledTimes(2);
    }
  );

  it.each(["pending", "failed"] as const)("flushes an eligible %s invitation before returning", async status => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] });
    await f.service.send(owner, f.sendInput);
    const delivery = f.state().deliveries.find(d => d.recipientId === "r1")!;
    delivery.status = status;
    const attempts = delivery.attempts;
    const receipt = await f.service.submit(access, f.submit("r0"));
    expect(receipt).toMatchObject({ completed: false, recipient: { status: "signed" } });
    expect(delivery.status).toBe("accepted");
    expect(delivery.attempts).toBe(attempts + 1);
    expect(f.notify).toHaveBeenCalledTimes(3);
    expect(f.notify.mock.lastCall![0].to).toBe("signer1@example.test");
    expect(f.assemble).not.toHaveBeenCalled();
  });

  it("awaits the newly activated sequential invitation, then leaves exact duplicates idempotent", async () => {
    const f = await fixture({ orders: [1, 2] });
    await f.service.send(owner, f.sendInput);
    const entered = gate(), release = gate();
    f.notify.mockImplementationOnce(async () => {
      entered.release();
      await release.promise;
      return { messageId: randomUUID() };
    });
    let settled = false;
    const input = f.submit("r0");
    const submission = f.service.submit(access, input).finally(() => { settled = true; });
    try {
      await entered.promise;
      expect(f.state().submissions).toHaveLength(1);
      expect(f.state().recipients.find(r => r.recipientId === "r1")!.signer.status).toBe("invited");
      expect(f.state().deliveries.find(d => d.recipientId === "r1")!.status).toBe("uncertain");
      expect(settled).toBe(false);
      expect(f.assemble).not.toHaveBeenCalled();
    } finally {
      release.release();
    }
    expect(await submission).toMatchObject({ completed: false, recipient: { status: "signed" } });
    expect(f.state().deliveries.find(d => d.recipientId === "r1")!.status).toBe("accepted");
    const evidence = copy(f.state().submissions);
    await f.service.submit(access, input);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.notify).toHaveBeenCalledTimes(2);
    expect(f.notify.mock.calls.every(([m]) => !m.pdfAttachment)).toBe(true);
  });

  it("retries finalization for an exact final-signer resubmission after assembly failure", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] });
    await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const input = f.submit("r1");
    f.assemble.mockRejectedValueOnce(new Error("synthetic seal failure"));
    expect(await f.service.submit(access, input)).toMatchObject({ status: "completing", completed: false, recipient: { status: "signed" } });
    const evidence = copy(f.state().submissions);
    expect(evidence).toHaveLength(2);
    expect(f.state().requests[0].completed).toBeNull();
    expect(f.state().requests[0].audit).toBeNull();
    expect(f.state().deliveries.every(d => d.kind === "invitation")).toBe(true);
    expect(await f.service.submit(access, input)).toMatchObject({ status: "completed", completed: true });
    expect(f.state().submissions).toEqual(evidence);
    expect(f.assemble).toHaveBeenCalledTimes(2);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
    expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment)).toHaveLength(3);
  });

  it("awaits final sealing and retained-PDF email attachments, with concurrent exact retries completing only once", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1], cc: true });
    await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const assemblyEntered = gate(), assemblyRelease = gate();
    const mailEntered = gate(), mailRelease = gate();
    f.assemble.mockImplementationOnce(async () => {
      assemblyEntered.release();
      await assemblyRelease.promise;
      return { bytes: f.sealed, pages: 2, sha256: sha256(f.sealed), certificateFingerprint: "a".repeat(64) };
    });
    f.notify.mockImplementationOnce(async () => {
      mailEntered.release();
      await mailRelease.promise;
      return { messageId: randomUUID() };
    });
    let settled = false;
    const submission = f.service.submit(access, f.submit("r1")).finally(() => { settled = true; });
    try {
      await assemblyEntered.promise;
      expect(f.state().submissions).toHaveLength(2);
      expect(f.state().requests[0].status).toBe("completing");
      expect(settled).toBe(false);
      assemblyRelease.release();
      await mailEntered.promise;
      expect(f.state().requests[0]).toMatchObject({ status: "completed", certificateFingerprint: "a".repeat(64) });
      expect(f.state().requests[0].completed).toBeTruthy();
      expect(f.state().requests[0].audit).toBeTruthy();
      expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
      expect(f.state().deliveries.filter(d => d.kind !== "invitation")).toHaveLength(4);
      expect(f.notify.mock.lastCall![0].pdfAttachment!.bytes).toEqual(f.sealed);
      expect(settled).toBe(false);
    } finally {
      assemblyRelease.release();
      mailRelease.release();
    }
    expect(await submission).toMatchObject({ status: "completed", completed: true, recipient: { status: "signed" } });
    const evidence = copy(f.state().submissions);
    const attempts = f.notify.mock.calls.length;
    await Promise.all([
      f.service.submit(access, f.submit("r1")),
      f.service.submit(access, f.submit("r1")),
      f.service.submit(access, f.submit("r0")),
    ]);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.assemble).toHaveBeenCalledTimes(1);
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    const attachments = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(attachments.map(([m]) => m.to).sort()).toEqual([
      "copy@example.test", "owner@example.test", "signer0@example.test", "signer1@example.test",
    ]);
    expect(attachments.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.state().deliveries.every(d => d.status === "accepted")).toBe(true);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
  });
});

describe("completed packet email attachments", () => {
  it.each([
    { flow: "company", company: true, requester: owner },
    { flow: "Claims standalone", company: false, requester: owner },
    { flow: "Claims admin requester", company: false, requester: admin },
  ])("automatically emails the $flow requesting account one exact sealed copy with no self-CC", async ({ company, requester }) => {
    const crypto = await import("./avowprintSeal");
    const scopes = new Set<string>();
    const permissions = {
      scope: vi.fn(async (id: string) => scopes.has(id)),
      applications: vi.fn(async () => ({ claimsDesk: !company, workspace: company, workspaceAdmin: false, companyOwner: false })),
      resource: vi.fn(async () => {}),
    };
    const f = await fixture({ noKey: true, orders: [1, 2], dependencies: { permissions, makeCertificate: crypto.makeSelfIssuedAvowCertificate, validatePdf: crypto.validateAvowSignablePdf, assemble: crypto.assembleAvowCompletion } });
    if (company) permissions.applications.mockResolvedValueOnce({ claimsDesk: true, workspace: true, workspaceAdmin: false, companyOwner: false });
    await f.service.initializeSeal(admin, { confirm: true });
    if (company) scopes.add(f.doc.id);
    const context = { ...requester, user: { ...requester.user, email: "untrusted.context@example.test", ...(company ? { avowGoogleVerified: true as const } : {}) } };
    let accountEmail = `requester${requester.user.id}@example.test`;
    const frozenEmail = accountEmail;
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockImplementation(async id => id === requester.user.id ? accountEmail : "document.owner@example.test");
    expect(await f.service.readiness(context)).toMatchObject({ enabled: true, completionCopyEmail: frozenEmail, completionCopyReady: true, senderEmail: "sender@example.test" });
    const sent = await f.service.send(context, f.sendInput);
    const snapshot = copy(f.state().requests[0].snapshot), version = copy(f.state().versions[0]);
    expect(snapshot.senderEmail).toBe(frozenEmail);
    expect(snapshot.signatureAppearance).toBe("compact-v2");
    expect(snapshot.recipients.every(r => r.role === "signer" && r.email !== frozenEmail)).toBe(true);
    expect(f.state().requests[0].ownerUserId).toBe(owner.user.id);
    expect(f.notify.mock.calls.every(([message]) => !message.pdfAttachment)).toBe(true);
    accountEmail = "changed.profile@example.test";
    expect((await f.service.readiness(context)).completionCopyEmail).toBe(accountEmail);
    lookup.mockClear();
    expect((await f.service.submit(access, f.submit("r0"))).status).toBe("active");
    expect(f.notify.mock.calls.every(([message]) => !message.pdfAttachment)).toBe(true);
    expect((await f.service.submit(access, f.submit("r1"))).status).toBe("completed");
    const artifact = await f.service.ownerArtifact(context, { id: sent.id, kind: "completed" });
    expect(artifact.bytes.toString("latin1").match(/\/ByteRange\b/g)).toHaveLength(1);
    expect(artifact.sha256).toBe(sha256(artifact.bytes));
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.map(([message]) => message.to).sort()).toEqual([frozenEmail, "signer0@example.test", "signer1@example.test"].sort());
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(artifact.bytes))).toBe(true);
    const senderCopy = copies.find(([message]) => message.to === frozenEmail)![0];
    expect(senderCopy.text).toContain(company ? `https://avowprint.drivewhip.com/avowprint/workspace/${f.doc.id}` : `https://synthetic.test/avowprint/${f.doc.id}`);
    expect(f.state().deliveries.filter(d => d.kind === "sender_completion")).toMatchObject([{ recipientId: "sender", status: "accepted", attempts: 1 }]);
    const attempts = f.notify.mock.calls.length;
    await Promise.all([f.service.send(context, f.sendInput), f.service.retryDelivery(context, { id: sent.id }), f.service.submit(access, f.submit("r1"))]);
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    expect(lookup).not.toHaveBeenCalled();
    expect(f.state().requests[0].snapshot).toEqual(snapshot);
    expect(f.state().versions[0]).toEqual(version);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
  }, 30000);

  it.each(["accepted", "failed", "uncertain"] as const)("preserves automatic sender %s semantics through concurrent retry/replay after account email disappears", async initialStatus => {
    const f = await fixture();
    const frozenEmail = "requesting.admin@example.test";
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockResolvedValue(frozenEmail);
    const row = await f.service.send(admin, f.sendInput);
    let rejectSender = initialStatus !== "accepted";
    f.notify.mockImplementation(async message => {
      if (message.to === frozenEmail && rejectSender)
        throw Object.assign(new Error("synthetic sender copy rejection"), { deliveryUncertain: initialStatus === "uncertain" });
      return { messageId: randomUUID() };
    });
    await f.service.submit(access, f.submit("r0"));
    expect(f.state().deliveries.find(d => d.kind === "sender_completion")).toMatchObject({ status: initialStatus, attempts: 1 });
    expect(f.state().deliveries.find(d => d.kind === "completion")).toMatchObject({ status: "accepted", attempts: 1 });
    const retained = copy(f.state().requests[0]), evidence = copy(f.state().submissions), version = copy(f.state().versions[0]);
    const storage = [...f.storage].map(([key, bytes]) => [key, Buffer.from(bytes)]);
    lookup.mockResolvedValue(null);
    expect(await f.service.readiness(admin)).toMatchObject({ enabled: true, completionCopyReady: false, completionCopyEmail: null });
    lookup.mockClear();
    rejectSender = false;
    await Promise.all([f.service.retryDelivery(admin, { id: row.id }), f.service.retryDelivery(admin, { id: row.id }), f.service.send(admin, f.sendInput), f.service.submit(access, f.submit("r0"))]);
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.filter(([message]) => message.to === frozenEmail)).toHaveLength(initialStatus === "failed" ? 2 : 1);
    expect(copies.filter(([message]) => message.to === "signer0@example.test")).toHaveLength(1);
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.state().deliveries.filter(d => d.kind === "sender_completion")).toMatchObject([{ status: initialStatus === "uncertain" ? "uncertain" : "accepted", attempts: initialStatus === "failed" ? 2 : 1 }]);
    expect(lookup).not.toHaveBeenCalled();
    expect(f.state().requests[0]).toEqual(retained);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.state().versions[0]).toEqual(version);
    expect([...f.storage]).toEqual(storage);
    expect(f.assemble).toHaveBeenCalledTimes(1);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
  });

  it("emails an admin requester using the server-resolved account without moving document ownership", async () => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockImplementation(async id => id === admin.user.id ? "requesting.admin@example.test" : "owner@example.test");
    const row = await f.service.send(admin, f.sendInput);
    expect(lookup).toHaveBeenCalledWith(admin.user.id);
    expect(f.state().requests[0].snapshot.senderEmail).toBe("requesting.admin@example.test");
    expect(f.state().requests[0].ownerUserId).toBe(owner.user.id);
    await f.service.submit(access, f.submit("r0"));
    const copies = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(copies.map(([m]) => m.to).sort()).toEqual(["requesting.admin@example.test", "signer0@example.test"]);
    expect(copies.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect((await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" })).bytes).toEqual(f.sealed);
    expect((await f.service.ownerArtifact({ ...owner, user: { id: 71, role: "user" } }, { id: row.id, kind: "completed" })).bytes).toEqual(f.sealed);
  });

  it("sends no unfinished attachment, then emails the same retained final sealed PDF to all signers, copy recipients and requesting owner", async () => {
    const f = await fixture({ orders: [1, 2], cc: true });
    const row = await f.service.send(owner, f.sendInput);
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(f.notify.mock.calls[0][0]).not.toHaveProperty("pdfAttachment");
    await f.service.submit(access, f.submit("r0"));
    expect(f.state().requests[0].status).toBe("active");
    expect(f.notify.mock.calls.every(([m]) => !m.pdfAttachment)).toBe(true);
    await f.service.submit(access, f.submit("r1"));
    const final = await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" });
    const completions = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(completions.map(([m]) => m.to).sort()).toEqual([
      "copy@example.test", "owner@example.test", "signer0@example.test", "signer1@example.test",
    ]);
    for (const [message] of completions) {
      expect(message.pdfAttachment!.filename).toBe(`AvowPrint-${row.avowId}-completed.pdf`);
      expect(message.pdfAttachment!.bytes).toEqual(final.bytes);
      expect(message.pdfAttachment!.bytes).not.toEqual(f.original);
      expect(sha256(message.pdfAttachment!.bytes)).toBe(final.sha256);
      expect(message.text).toContain("attached");
      expect(message.text).toContain("https://synthetic.test/avowprint/");
      expect(message.text).not.toContain("AVOWENC1");
      expect(message.html).toContain("Signing complete");
      expect(message.html).toContain("attached");
      expect(message.html).not.toContain("Review and sign");
      expect(message.html).toContain("owner@example.test");
      expect(message.html).not.toMatch(/storageKey|AVOWENC1|passphrase/);
    }
    expect(completions.find(([m]) => m.to === "owner@example.test")![0].text).toContain("audit");
    expect(completions.some(([m]) => m.to === "sender@example.test")).toBe(false);
    const attempts = f.notify.mock.calls.length;
    await Promise.all([
      f.service.retryDelivery(owner, { id: row.id }),
      f.service.retryDelivery(owner, { id: row.id }),
      f.service.submit(access, f.submit("r1")),
    ]);
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    expect(f.assemble).toHaveBeenCalledTimes(1);
    expect((await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" })).bytes).toEqual(final.bytes);
  });

  it("keeps completed files and evidence when a PDF exceeds the attachment limit, with no link-only success or send attempt", async () => {
    const f = await fixture();
    const large = Buffer.alloc(20 * 1024 * 1024 + 1, 32);
    large.write("%PDF-");
    f.assemble.mockResolvedValueOnce({ bytes: large, pages: 2, sha256: sha256(large), certificateFingerprint: "a".repeat(64) });
    const row = await f.service.send(owner, f.sendInput);
    const completed = await f.service.submit(access, f.submit("r0"));
    expect(completed.status).toBe("completed");
    expect(f.notify).toHaveBeenCalledTimes(1); // Original invitation only.
    expect(f.state().submissions).toHaveLength(1);
    expect(f.state().deliveries.filter(d => d.kind !== "invitation").every(d => d.status === "failed")).toBe(true);
    expect(f.state().recipients[0].signer.deliveryError).toMatch(/20 MB/);
    expect(f.state().events.filter(e => e.type === "notification_failed").every(e => /20 MB/.test(e.description))).toBe(true);
    expect((await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" })).bytes.equals(large)).toBe(true);
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it("blocks corrupt retained artifacts before email and allows an explicit safe retry after storage recovery without re-signing", async () => {
    let corrupt = true;
    let f!: Awaited<ReturnType<typeof fixture>>;
    f = await fixture({ dependencies: { read: async key => {
      const bytes = Buffer.from(f.storage.get(key)!);
      if (corrupt && key === f.state().requests[0]?.completed?.key) bytes[bytes.length - 1] ^= 1;
      return bytes;
    } } });
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(f.state().requests[0].status).toBe("completed");
    expect(f.state().events.filter(e => e.type === "notification_failed").every(e => /could not be verified/.test(e.description))).toBe(true);
    expect(f.state().deliveries.filter(d => d.kind !== "invitation").every(d => d.status === "failed")).toBe(true);
    const evidence = copy(f.state().submissions);
    corrupt = false;
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment)).toHaveLength(2);
    expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment).every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it.each(["missing metadata", "missing object", "invalid metadata"])("fails closed on %s without email fallback or resealing", async mode => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    f.notify.mockRejectedValueOnce(new Error("definite rejection"));
    f.notify.mockRejectedValueOnce(new Error("definite rejection"));
    await f.service.submit(access, f.submit("r0"));
    const saved = copy(f.state().requests[0].completed!);
    const encrypted = Buffer.from(f.storage.get(saved.key)!);
    const evidence = copy(f.state().submissions);
    const attempts = f.notify.mock.calls.length;
    if (mode === "missing metadata") f.state().requests[0].completed = null;
    if (mode === "missing object") f.storage.delete(saved.key);
    if (mode === "invalid metadata") f.state().requests[0].completed!.size = -1;
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    expect(f.state().requests[0].status).toBe("completed");
    expect(f.state().deliveries.filter(d => d.kind !== "invitation").every(d => d.status === "failed")).toBe(true);
    expect(f.state().recipients[0].signer.deliveryError).toMatch(/could not be verified/);
    expect(f.state().submissions).toEqual(evidence);
    f.state().requests[0].completed = saved;
    f.storage.set(saved.key, encrypted);
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify).toHaveBeenCalledTimes(attempts + 2);
    expect(f.notify.mock.calls.slice(attempts).every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it("retries a definitively rejected completion with unchanged bytes and leaves accepted recipient copies alone", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    f.notify.mockRejectedValueOnce(new Error("isolated definitive rejection"));
    await f.service.submit(access, f.submit("r0"));
    expect(f.state().deliveries.find(d => d.kind === "completion")!.status).toBe("failed");
    expect(f.state().deliveries.find(d => d.kind === "sender_completion")!.status).toBe("accepted");
    await f.service.retryDelivery(owner, { id: row.id });
    const copies = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(copies.filter(([m]) => m.to === "signer0@example.test")).toHaveLength(2);
    expect(copies.filter(([m]) => m.to === "owner@example.test")).toHaveLength(1);
    expect(copies.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it("never blindly retries an uncertain completion attachment or duplicates the owner's accepted email", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    f.notify.mockRejectedValueOnce(Object.assign(new Error("isolated network interruption"), { deliveryUncertain: true }));
    await f.service.submit(access, f.submit("r0"));
    expect(f.state().deliveries.find(d => d.kind === "completion")!.status).toBe("uncertain");
    expect(f.state().deliveries.find(d => d.kind === "sender_completion")!.status).toBe("accepted");
    const attempts = f.notify.mock.calls.length;
    await Promise.all([f.service.retryDelivery(owner, { id: row.id }), f.service.retryDelivery(owner, { id: row.id })]);
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment)).toHaveLength(2);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });
});

describe("immutable evidence and completion", () => {
  it("rejects unknown fields, consent/hash tamper, missing signature and image inputs", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] });
    await f.service.send(owner, f.sendInput);
    for (const input of [
      { ...f.submit("r0"), sourceSha256: "0".repeat(64) },
      { ...f.submit("r0"), consent: false },
      f.submit("r0", { signature0: "Signer 0", signature1: "stolen" }),
      f.submit("r0", {}),
      f.submit("r0", { signature0: " " }),
      f.submit("r0", { signature0: "data:image/png;base64,AAAA" }),
      f.submit("r0", { signature0: "https://remote/image.png" }),
    ])
      await expect(
        f.service.submit(access, input as any)
      ).rejects.toBeDefined();
    expect(f.state().submissions).toHaveLength(0);
    expect(f.assemble).not.toHaveBeenCalled();
  });
  it("populates automatic frozen name/server UTC date and requires checkbox true", async () => {
    const f = await fixture();
    const d = f.state().versions[0].manifest.draft,
      b = d.fields[0];
    d.fields.push(
      { ...b, id: "name", type: "name", y: 30 },
      { ...b, id: "date", type: "date", y: 45 },
      { ...b, id: "agree", type: "checkbox", y: 60, width: 5 }
    );
    f.state().documents[0].draft = copy(d);
    await f.service.send(owner, f.sendInput);
    await expect(
      f.service.submit(
        access,
        f.submit("r0", { signature0: "Signer 0", agree: false })
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      f.service.submit(
        access,
        f.submit("r0", { signature0: "Signer 0", agree: true, name: "Other" })
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await f.service.submit(
      access,
      f.submit("r0", { signature0: "Signer 0", agree: true })
    );
    const e = f.state().submissions[0].evidence;
    expect(e.values).toEqual({
      signature0: "Signer 0",
      agree: true,
      name: "Signer 0",
      date: "2026-12-08",
    });
    expect(e.authentication).toBe("email-link-possession");
    expect(e.ip).toBe("192.0.2.11");
    expect(e.userAgent).toBe("Native signing test");
    expect(e.timeZoneTrust).toBe("client-supplied-unverified");
    expect(e.validatedAt).toBe(f.now());
    expect(e.consent.text).toBe(AVOW_CONSENT);
  });
  it("first signature immutable, concurrent exact duplicates finish once", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    const input = f.submit("r0");
    const [a, b] = await Promise.all([
      f.service.submit(access, input),
      f.service.submit(access, input),
    ]);
    expect(a.status).toBe("completed");
    expect(b.status).toBe("completed");
    expect(f.state().submissions).toHaveLength(1);
    expect(f.assemble).toHaveBeenCalledTimes(1);
    const evidence = copy(f.state().submissions[0]);
    await expect(
      f.service.submit(access, f.submit("r0", { signature0: "Replacement" }))
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state().submissions[0]).toEqual(evidence);
    await f.service.retryDelivery(owner, { id: a.id });
    expect(f.assemble).toHaveBeenCalledTimes(1);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(
      1
    );
    const c = f.assemble.mock.calls[0][0];
    expect(c.original).toEqual(f.original);
    expect(c.submissions[0].receiptSha256).toBe(evidence.receiptSha256);
    expect(c.events.some(e => e.type === "signed")).toBe(true);
  });
  it("retains earlier evidence after assembly failure and safe retry", async () => {
    const f = await fixture({ orders: [1, 2] });
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const earlier = copy(f.state().submissions[0]);
    f.assemble.mockRejectedValueOnce(new Error("isolated failure"));
    expect((await f.service.submit(access, f.submit("r1"))).status).toBe(
      "completing"
    );
    expect(f.state().submissions).toHaveLength(2);
    expect(f.state().submissions[0]).toEqual(earlier);
    expect(f.state().events.some(e => e.type === "completion_failed")).toBe(
      true
    );
    expect((await f.service.retryDelivery(owner, { id: row.id })).status).toBe(
      "completed"
    );
    expect(f.state().submissions[0]).toEqual(earlier);
    expect(f.assemble.mock.calls[1][0].submissions).toHaveLength(2);
  });
  it("retains encrypted exact completion/audit with native shared-completed ACL independent of link expiry", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const stored = f.state().requests[0];
    expect(stored.completed!.key).toMatch(/^avowprint-private\//);
    expect(
      f.storage.get(stored.completed!.key)!.subarray(0, 8).toString()
    ).toBe("AVOWENC1");
    const out = await f.service.ownerArtifact(owner, {
      id: row.id,
      kind: "completed",
    });
    expect(out.bytes).toEqual(f.sealed);
    const audit = JSON.parse(
      (
        await f.service.ownerArtifact(admin, { id: row.id, kind: "audit" })
      ).bytes.toString()
    );
    expect(audit.submissions).toHaveLength(1);
    expect(audit.source.sha256).toBe(f.version.sha256);
    expect(audit.completedSha256).toBe(out.sha256);
    expect(audit.trustNotice).toMatch(/not public Adobe trust/);
    expect(JSON.stringify(audit)).not.toContain(f.token("r0"));
    expect(
      (await f.service.ownerArtifact(
        { ...owner, user: { id: 71, role: "user" } },
        { id: row.id, kind: "audit" }
      )).bytes
    ).toEqual(Buffer.from(JSON.stringify(audit, null, 2)));
    f.clock(stored.expiresAt + 1);
    await expect(
      f.service.publicDocument(access, {
        token: f.token("r0"),
        completed: true,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" }))
        .bytes
    ).toEqual(f.sealed);
  });
  it("void/decline revoke every link and preserve existing evidence", async () => {
    for (const op of ["void", "decline"]) {
      const f = await fixture({ orders: [1, 2], cc: true });
      const row = await f.service.send(owner, f.sendInput);
      await f.service.submit(access, f.submit("r0"));
      const first = copy(f.state().submissions[0]);
      if (op === "void")
        await f.service.void(owner, { id: row.id, reason: "Wrong source" });
      else
        expect(
          (
            await f.service.decline(access, {
              token: f.token("r1"),
              reason: "No",
            })
          ).status
        ).toBe("declined");
      for (const id of ["r0", "r1", "copy"]) {
        await expect(
          f.service.open(access, { token: f.token(id) })
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          f.service.publicDocument(access, {
            token: f.token(id),
            completed: true,
          })
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      }
      expect(f.state().submissions[0]).toEqual(first);
      expect(f.assemble).not.toHaveBeenCalled();
      await expect(
        f.service.retryDelivery(owner, { id: row.id })
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
  });
});
describe("honest outbox and bounded rate limit", () => {
  it("records API accepted not delivered, retries only failed/pending", async () => {
    const f = await fixture();
    f.notify.mockRejectedValueOnce(new Error("rejected"));
    const row = await f.service.send(owner, f.sendInput);
    expect(row.recipients[0].delivery).toBe("failed");
    expect(f.state().deliveries[0].status).toBe("failed");
    const retry = await f.service.retryDelivery(owner, { id: row.id });
    expect(retry.recipients[0].delivery).toBe("accepted");
    expect(
      retry.events.find(e => e.type === "notification_accepted")!.description
    ).toMatch(/not confirmation of inbox/);
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify).toHaveBeenCalledTimes(2);
  });
  it("does not retry uncertain Gmail outcomes even concurrently", async () => {
    const f = await fixture();
    f.notify.mockRejectedValueOnce(
      Object.assign(new Error("interrupted"), { deliveryUncertain: true })
    );
    const row = await f.service.send(owner, f.sendInput);
    expect(f.state().deliveries[0].status).toBe("uncertain");
    expect(row.recipients[0].deliveryError).toMatch(/uncertain/);
    await Promise.all([
      f.service.retryDelivery(owner, { id: row.id }),
      f.service.retryDelivery(owner, { id: row.id }),
    ]);
    expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("uses actual IP/token buckets, not arbitrary XFF, and replenishes", () => {
    let now = 10;
    const limit = createAvowPublicLimiter(() => now),
      c = { req: { ip: "192.0.2.22", headers: { "x-forwarded-for": "fake" } } };
    for (let i = 0; i < 50; i++) limit(c, "token");
    expect(() => limit(c, "token")).toThrow(/Too many/);
    now += 60000;
    expect(() => limit(c, "token")).not.toThrow();
    const byIp = createAvowPublicLimiter(() => now);
    for (let i = 0; i < 100; i++)
      byIp(
        { req: { ...c.req, headers: { "x-forwarded-for": `fake-${i}` } } },
        `token${i}`
      );
    expect(() => byIp(c, "new")).toThrow(/Too many/);
  });
  it("requires configured HTTPS origin without path/credentials/fragment", () => {
    const prev = process.env.AVOWPRINT_PUBLIC_ORIGIN;
    try {
      for (const v of [
        "http://unsafe.test",
        "https://a.test/path",
        "https://user:pass@a.test",
        "https://a.test/#x",
      ]) {
        process.env.AVOWPRINT_PUBLIC_ORIGIN = v;
        expect(() => avowPublicOrigin()).toThrow(/HTTPS/);
      }
      process.env.AVOWPRINT_PUBLIC_ORIGIN = "https://configured.test";
      expect(avowPublicOrigin()).toBe("https://configured.test");
    } finally {
      if (prev === undefined) delete process.env.AVOWPRINT_PUBLIC_ORIGIN;
      else process.env.AVOWPRINT_PUBLIC_ORIGIN = prev;
    }
  });
  it.each(["AVOWPRINT_PUBLIC_ORIGIN", "PUBLIC_APP_URL"])("rejects a company-only native origin from %s before broken native links can be emitted", variable => {
    const primary = process.env.AVOWPRINT_PUBLIC_ORIGIN, secondary = process.env.PUBLIC_APP_URL;
    try {
      delete process.env.AVOWPRINT_PUBLIC_ORIGIN;
      delete process.env.PUBLIC_APP_URL;
      process.env[variable] = "https://avowprint.drivewhip.com";
      expect(() => avowPublicOrigin()).toThrow(/native Claims Desk.*company-only/);
      expect(() => assertAvowNativeOrigin({ origin: "https://avowprint.drivewhip.com" })).toThrow(/native Claims Desk/);
      process.env[variable] = "https://whipclaimsivr.com";
      expect(avowPublicOrigin()).toBe("https://whipclaimsivr.com");
      expect(() => assertAvowNativeOrigin({ origin: "https://whipclaimsivr.com" })).not.toThrow();
    } finally {
      if (primary === undefined) delete process.env.AVOWPRINT_PUBLIC_ORIGIN; else process.env.AVOWPRINT_PUBLIC_ORIGIN = primary;
      if (secondary === undefined) delete process.env.PUBLIC_APP_URL; else process.env.PUBLIC_APP_URL = secondary;
    }
  });
  it("accepts all four registered app origins only without explicit origin configuration", () => {
    const primary = process.env.AVOWPRINT_PUBLIC_ORIGIN;
    const secondary = process.env.PUBLIC_APP_URL;
    try {
      delete process.env.AVOWPRINT_PUBLIC_ORIGIN;
      delete process.env.PUBLIC_APP_URL;
      const origins = ["https://whipclaimsivr.com", "https://www.whipclaimsivr.com", "https://whipivr-tyswfku7.manus.space", "https://whipclaimsdesk.manus.space"];
      for (const origin of origins) expect(() => assertAvowNativeOrigin({ origin, host: "internal-service:3000" })).not.toThrow();
      for (const origin of ["http://whipclaimsdesk.manus.space", "https://whipclaimsdesk.manus.space.attacker.invalid", "https://attacker.invalid"]) expect(() => assertAvowNativeOrigin({ origin, host: "internal-service:3000", "x-forwarded-host": "whipclaimsdesk.manus.space" })).toThrow();
      process.env.AVOWPRINT_PUBLIC_ORIGIN = "https://configured.test";
      expect(() => assertAvowNativeOrigin({ origin: "https://configured.test" })).not.toThrow();
      for (const origin of origins) expect(() => assertAvowNativeOrigin({ origin })).toThrow();
    } finally {
      if (primary === undefined) delete process.env.AVOWPRINT_PUBLIC_ORIGIN;
      else process.env.AVOWPRINT_PUBLIC_ORIGIN = primary;
      if (secondary === undefined) delete process.env.PUBLIC_APP_URL;
      else process.env.PUBLIC_APP_URL = secondary;
    }
  });
});
async function withApi(
  run: (origin: string, f: Awaited<ReturnType<typeof fixture>>) => Promise<void>,
  nativeUser: { id: number; name?: string; role: string; handlerProfileId?: number | null } | null = owner.user
) {
  const f = await fixture(),
    app = express();
  app.use(express.json({ limit: "20kb" }));
  registerAvowPrintSigningApi(app, {
    service: f.service,
    authenticate: async () => nativeUser,
  });
  const server = createServer(app);
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  try {
    await run(`http://127.0.0.1:${(server.address() as any).port}`, f);
  } finally {
    await new Promise<void>((r, j) => server.close(e => (e ? j(e) : r())));
  }
}
describe("private binary API", () => {
  it("accepts only POST bearer token, exact bytes and privacy headers on failures", async () =>
    withApi(async (origin, f) => {
      await f.service.send(owner, f.sendInput);
      const token = f.token("r0");
      expect(
        (await fetch(`${origin}/api/avowprint/sign/document?token=${token}`))
          .status
      ).toBe(404);
      const r = await fetch(`${origin}/api/avowprint/sign/document`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      expect(r.status).toBe(200);
      expect(Buffer.from(await r.arrayBuffer())).toEqual(f.original);
      expect(r.headers.get("cache-control")).toContain("no-store");
      expect(r.headers.get("referrer-policy")).toBe("no-referrer");
      expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      const rejected = await fetch(
        `${origin}/api/avowprint/sign/document?token=${token}`,
        { method: "POST", headers: { Authorization: `Bearer ${token}` } }
      );
      expect(rejected.status).toBe(403);
      expect(rejected.headers.get("cache-control")).toContain("no-store");
    }));
  it("denies binary preview cookies and retains completed/audit bytes", async () =>
    withApi(async (origin, f) => {
      const row = await f.service.send(owner, f.sendInput);
      await f.service.submit(access, f.submit("r0"));
      expect(
        (
          await fetch(`${origin}/api/avowprint/requests/${row.id}/completed`, {
            headers: { Cookie: "whip_handler_preview=1" },
          })
        ).status
      ).toBe(403);
      const c = await fetch(
        `${origin}/api/avowprint/requests/${row.id}/completed`
      );
      expect(Buffer.from(await c.arrayBuffer())).toEqual(f.sealed);
      const audit = await fetch(
        `${origin}/api/avowprint/requests/${row.id}/audit`
      );
      expect((await audit.json()).source.sha256).toBe(f.version.sha256);
      const p = await fetch(`${origin}/api/avowprint/sign/document`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${f.token("r0")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ completed: true }),
      });
      expect(Buffer.from(await p.arrayBuffer())).toEqual(f.sealed);
    }));
});
describe("integration review and real production appearance checks", () => {
  it("enforces origin at every public service boundary independent of arbitrary Host", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    const h = {
      req: {
        ip: "192.0.2.9",
        headers: {
          origin: "https://evil.test",
          host: "evil.test",
          "sec-fetch-site": "same-origin",
        },
      },
    };
    for (const call of [
      () => f.service.open(h, { token: f.token("r0") }),
      () => f.service.submit(h, f.submit("r0")),
      () => f.service.decline(h, { token: f.token("r0"), reason: "No" }),
      () => f.service.publicDocument(h, { token: f.token("r0") }),
    ])
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (
        await f.service.open(
          { req: { headers: { origin: "https://synthetic.test" } } },
          { token: f.token("r0") }
        )
      ).canSign
    ).toBe(true);
  });
  it("uses request-unique full 128-bit compact 24-character IDs and correct sender deep link", async () => {
    const f = await fixture(),
      row = await f.service.send(owner, f.sendInput);
    expect(row.avowId).toHaveLength(24);
    expect(row.avowId).toBe(
      `AP${Buffer.from(row.id.replace(/-/g, ""), "hex").toString("base64url")}`
    );
    expect(row.avowId).not.toBe(f.doc.avowId);
    await f.service.submit(access, f.submit("r0"));
    const m = f.notify.mock.calls.find(
      ([m]) => m.to === "owner@example.test"
    )![0];
    expect(m.text).toContain(`/avowprint/${f.doc.id}`);
    expect(m.text).not.toContain("?document=");
  });
  it("handles MySQL JSON key-order normalization semantically", async () => {
    const f = await fixture();
    const m = f.state().versions[0].manifest;
    f.state().versions[0].manifest = Object.fromEntries(
      Object.entries(m).reverse()
    ) as typeof m;
    expect((await f.service.send(owner, f.sendInput)).status).toBe("active");
  });
  it("real explicit local test-key initialization, validation, assembly and retained PKCS7 seal", async () => {
    const crypto = await import("./avowprintSeal"),
      f = await fixture({
        noKey: true,
        dependencies: {
          makeCertificate: crypto.makeSelfIssuedAvowCertificate,
          validatePdf: crypto.validateAvowSignablePdf,
          assemble: crypto.assembleAvowCompletion,
        },
      });
    await f.service.initializeSeal(admin, { confirm: true });
    const row = await f.service.send(owner, f.sendInput);
    expect((await f.service.submit(access, f.submit("r0"))).status).toBe(
      "completed"
    );
    const a = await f.service.ownerArtifact(owner, {
      id: row.id,
      kind: "completed",
    });
    expect(a.bytes.toString("latin1")).toContain("/ByteRange");
    expect(a.sha256).toBe(sha256(a.bytes));
    const pdf = await PDFDocument.load(a.bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    const seal = pdf.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    const reference = seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict);
    expect(reference.get(PDFName.of("TransformMethod"))).toEqual(PDFName.of("DocMDP"));
    expect(reference.lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    const copies = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(copies.map(([m]) => m.to).sort()).toEqual(["owner@example.test", "signer0@example.test"]);
    expect(copies.every(([m]) => m.pdfAttachment!.bytes.equals(a.bytes))).toBe(true);
  }, 30000);
  it("rejects signature overflow before immutable evidence commit", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    await expect(
      f.service.submit(access, f.submit("r0", { signature0: "W".repeat(250) }))
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state().submissions).toHaveLength(0);
    expect(f.state().recipients[0].signer.status).toBe("invited");
    expect(f.assemble).not.toHaveBeenCalled();
  });
  it("rejects unsupported glyphs before commit and permits corrected submission", async () => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    await expect(
      f.service.submit(access, f.submit("r0", { signature0: "簽署測試" }))
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state().submissions).toHaveLength(0);
    expect((await f.service.submit(access, f.submit("r0"))).status).toBe(
      "completed"
    );
  });
});
it("fits full 24-character request ID in the narrow 160.6 × 15.84 point Maryland POA signature field", async () => {
  const crypto = await import("./avowprintSeal");
  const f = await fixture();
  const signedAt = f.now();
  const avowId = `AP${Buffer.from("ffffffffffffffffffffffffffffffff", "hex").toString("base64url")}`;
  expect(avowId).toHaveLength(24);
  await expect(
    crypto.validateAvowFieldValues({
      original: f.original,
      avowId,
      recipient: {
        id: "r0",
        name: "Taylor Example",
        email: "taylor@example.test",
        role: "signer",
        authentication: "email-link",
        authenticatedAt: signedAt,
        consentedAt: signedAt,
        signedAt,
      },
      fields: [
        {
          id: "poa_signature",
          recipientId: "r0",
          type: "signature",
          page: 1,
          x: 10,
          y: 20,
          width: (160.6 / 612) * 100,
          height: (15.84 / 792) * 100,
          required: true,
          label: "Maryland POA — Owner's Signature",
        },
      ],
      values: { poa_signature: "Taylor Example" },
      signedAt,
    })
  ).resolves.toBeUndefined();
});

/** Entirely synthetic three-document fixture, encrypted in memory; no DB/email. */
async function coOwnerFixture(routing: AvowDraft["routing"] = "sequential", real = false, representative = false, names?: readonly [string, string]) {
  const crypto = real || representative ? await import("./avowprintSeal") : null;
  const f = await fixture({ noKey: !!crypto, dependencies: crypto ? { makeCertificate: crypto.makeSelfIssuedAvowCertificate, validatePdf: crypto.validateAvowSignablePdf, assemble: crypto.assembleAvowCompletion } : {} });
  const tl = { ...initialTLDraft("2026-12-08"), hasCoOwner: true, handlerName: "Monique Scott",
    claimantName: names?.[0] ?? "Taylor Example", claimantEmail: "taylor@example.test",
    street: "100 Example Street", city: "Rockville", state: "MD", zip: "20850",
    coOwnerName: names?.[1] ?? "Casey Example", coOwnerEmail: "casey@example.test",
    coOwnerStreet: "200 Example Road", coOwnerCity: "Rockville", coOwnerState: "MD", coOwnerZip: "20850",
    salutation: "Taylor and Casey", claimNumber: "SYNTHETIC-JOINT-CLAIM", dateOfLoss: "2026-11-12",
    vehicle: "2019 Honda Civic", vin: "1HGCV1F14KA123456", adjustedValue: "10000.00", taxRate: "6", operatorName: "Jordan Sample" };
  let suggestions: Omit<AvowField, "id" | "recipientId">[] = [];
  for (const page of [1, 2, 3]) for (const co of [false, true]) for (const type of (page < 3 ? ["signature", "date", "name"] : ["signature", "date"]) as AvowField["type"][]) {
    suggestions.push({ type, page, x: type === "date" ? 65 : 10, y: (co ? 50 : 20) + (type === "name" ? 7 : 0), width: type === "date" ? 25 : 40, height: 3, required: true, label: `${page === 1 ? "Settlement letter" : page === 2 ? "General Release" : "Maryland POA"} — ${co ? "co-owner" : "owner"} ${type}` });
  }
  if (representative) {
    Object.assign(tl, { poaRepresentativeEmail: "representative@example.test" });
    for (const [i, type] of (["signature", "date", "text"] as const).entries()) suggestions.push({ type, page: 3, x: 10, y: 75 + i * 5, width: 40, height: 3, required: true, label: `Maryland POA — Representative ${type === "text" ? "execution capacity" : type}` });
  }
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage([612, 792]);
  let bytes = Buffer.from(await pdf.save()), pages = 3;
  if (real) {
    const { readFileSync } = await import("node:fs");
    const { tlSettlementAssets } = await import("./tlSettlementAssets");
    const { renderTotalLossPacket } = await import("./tlSettlementPdf");
    const { freezeTLFormAppearances } = await import("./avowprintService");
    const filenames = { stationery: "letter-stationery.pdf", marylandPoa: "maryland-vr470.pdf", regularFont: "LiberationSans-Regular.ttf", boldFont: "LiberationSans-Bold.ttf" };
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
      const entry = Object.entries(tlSettlementAssets).find(([, value]) => String(input).endsWith(value.key));
      if (!entry || !String(input).startsWith("https://co-owner-assets.test/")) throw new Error("Unexpected request in isolated co-owner render");
      return new Response(readFileSync(`/home/ubuntu/webdev-static-assets/avowprint/${filenames[entry[0] as keyof typeof filenames]}`));
    });
    try {
      tl.unavailable = { ccc: "Synthetic valuation unavailable", license: "Synthetic license unavailable", registration: "Synthetic registration unavailable", title: "Synthetic title unavailable" };
      const rendered = await renderTotalLossPacket(tl, {});
      bytes = Buffer.from(await freezeTLFormAppearances(rendered.bytes));
      pages = rendered.pages; suggestions = rendered.suggestedFields;
    } finally { fetch.mockRestore(); }
  }
  const draft = syncTLHandlerCopyRecipients(addSuggestedTLOwnerFields({ tl, recipients: [], fields: [], routing, attachments: emptyAttachments() }, suggestions));
  const hash = sha256(bytes);
  Object.assign(f.version, { pages, size: bytes.length, sha256: hash });
  // This synthetic source represents an explicitly finalized generation. Actual
  // renderer -> generate(finalizeFields:true) is covered by TLStatic tests.
  const tlFieldCheckpoint = { version: 1 as const, versionId: f.version.id, sha256: hash, sourceRevision: f.version.manifest.sourceRevision, confirmedByUserId: f.version.createdByUserId, confirmedAt: f.version.createdAt };
  const manifest = { ...f.version.manifest, kind: "total_loss" as const, draft, suggestedFields: suggestions, tlFieldCheckpoint };
  Object.assign(f.version, { manifest });
  Object.assign(f.state().versions[0], copy(f.version));
  Object.assign(f.state().documents[0], { kind: "total_loss", draft });
  f.storage.set(f.version.storageKey, encryptAvowBytes(bytes, f.version.id, secret));
  f.sendInput.sha256 = hash;
  f.validatePdf.mockResolvedValue({ pages });
  const input = (id: string) => ({ token: f.token(id), sourceSha256: hash, consent: true as const, timeZone: "America/New_York", values: Object.fromEntries(draft.fields.filter(field => field.recipientId === id).map(field => [field.id, field.type === "date" ? "2026-12-08" : draft.recipients.find(r => r.id === id)!.name])) });
  return { ...f, draft, suggestions, bytes, input };
}

describe("durable native TL Place fields checkpoint", () => {
  it.each(["absent", "wrong-version", "wrong-sha", "wrong-revision", "wrong-creator", "wrong-format", "nonfinite-time", "wrong-time", "null", "boolean"])("blocks %s checkpoint before request/token/delivery writes", async mode => {
    const f = await coOwnerFixture();
    const source = f.state().versions[0];
    const marker = source.manifest.tlFieldCheckpoint!;
    if (mode === "absent") delete source.manifest.tlFieldCheckpoint;
    if (mode === "wrong-version") marker.versionId = randomUUID();
    if (mode === "wrong-sha") marker.sha256 = "0".repeat(64);
    if (mode === "wrong-revision") marker.sourceRevision++;
    if (mode === "wrong-creator") marker.confirmedByUserId++;
    if (mode === "wrong-format") (marker as any).version = 2;
    if (mode === "nonfinite-time") marker.confirmedAt = NaN;
    if (mode === "wrong-time") marker.confirmedAt++;
    if (mode === "null") source.manifest.tlFieldCheckpoint = null as any;
    if (mode === "boolean") source.manifest.tlFieldCheckpoint = true as any;
    const before = copy(f.state());
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Complete Step 2 Place fields, then Save fields & generate final preview and review that version. No invitations were sent." });
    expect(f.state()).toEqual(before);
    expect(f.notify).not.toHaveBeenCalled(); expect(f.validatePdf).not.toHaveBeenCalled();
  });
  it("returns an already sent historical TL request unchanged without requiring or backfilling a checkpoint", async () => {
    const f = await coOwnerFixture();
    const sent = await f.service.send(owner, f.sendInput);
    delete f.state().versions[0].manifest.tlFieldCheckpoint;
    delete f.state().requests[0].snapshot.source.manifest.tlFieldCheckpoint;
    f.state().documents[0].revision++;
    f.state().documents[0].draft.fields = [];
    const before = copy(f.state()); const calls = f.notify.mock.calls.length;
    expect((await f.service.send(owner, f.sendInput)).id).toBe(sent.id);
    expect(f.state()).toEqual(before); expect(f.notify).toHaveBeenCalledTimes(calls);
  });
  it("still reports specific required field errors before an absent checkpoint", async () => {
    const f = await coOwnerFixture();
    delete f.state().versions[0].manifest.tlFieldCheckpoint;
    f.draft.fields = f.draft.fields.filter(field => !(field.page === 2 && field.type === "date" && field.recipientId === "co-owner"));
    f.state().versions[0].manifest.draft = copy(f.draft); f.state().documents[0].draft = copy(f.draft);
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("Co-owner needs a required date field on the General Release") });
    expect(f.state().requests).toHaveLength(0); expect(f.state().recipients).toHaveLength(0); expect(f.state().deliveries).toHaveLength(0); expect(f.notify).not.toHaveBeenCalled();
  });
});

describe("mandatory native Total Loss solo-owner signing", () => {
  it.each([[1, "signature"], [1, "date"], [1, "name"], [2, "signature"], [2, "date"], [2, "name"], [3, "signature"], [3, "date"]] as const)("blocks missing page %s %s before any request or invitation", async (page, type) => {
    const f = await coOwnerFixture();
    f.draft.tl!.hasCoOwner = false;
    f.draft.recipients = f.draft.recipients.filter(r => r.id === "claimant");
    f.draft.fields = f.draft.fields.filter(field => field.recipientId === "claimant" && !(field.page === page && field.type === type));
    f.state().versions[0].manifest.draft = copy(f.draft);
    f.state().documents[0].draft = copy(f.draft);
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining(type === "name" ? "printed name" : type) });
    expect(f.state().requests).toHaveLength(0);
    expect(f.state().recipients).toHaveLength(0);
    expect(f.state().deliveries).toHaveLength(0);
    expect(f.notify).not.toHaveBeenCalled();
  });
});

describe("mandatory native Total Loss co-owner signing", () => {
  it.each(["missing-letter", "missing-release", "missing-poa", "optional", "wrong-assignee", "wrong-position", "copy-only", "different-email", "legacy-preview"])("blocks %s before any invitation or request", async mode => {
    const f = await coOwnerFixture();
    if (mode.startsWith("missing-")) {
      const page = mode === "missing-letter" ? 1 : mode === "missing-release" ? 2 : 3;
      f.draft.fields = f.draft.fields.filter(field => !(field.recipientId === "co-owner" && field.page === page && field.type === "signature"));
    }
    if (mode === "optional") f.draft.fields.find(field => field.recipientId === "co-owner" && field.type === "signature")!.required = false;
    if (mode === "wrong-assignee") f.draft.fields.find(field => field.recipientId === "co-owner" && field.type === "signature")!.recipientId = "claimant";
    if (mode === "wrong-position") f.draft.fields.find(field => field.recipientId === "co-owner" && field.type === "signature")!.x += 3;
    if (mode === "copy-only") f.draft.recipients.find(r => r.id === "co-owner")!.role = "cc";
    if (mode === "different-email") f.draft.recipients.find(r => r.id === "co-owner")!.email = "other@example.test";
    if (mode === "legacy-preview") f.state().versions[0].manifest.suggestedFields = f.suggestions.filter(s => !(s.page === 1 && /co-owner/.test(s.label)));
    f.state().versions[0].manifest.draft = copy(f.draft);
    f.state().documents[0].draft = copy(f.draft);
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state().requests).toHaveLength(0);
    expect(f.notify).not.toHaveBeenCalled();
  });
  it.each(["sequential", "parallel"] as const)("requires both owners across all three documents with %s routing", async routing => {
    const f = await coOwnerFixture(routing);
    const request = await f.service.send(owner, f.sendInput);
    expect(request.recipients.filter(r => r.role === "signer")).toHaveLength(2);
    expect(f.state().requests[0].snapshot.fields).toHaveLength(16);
    expect(f.notify).toHaveBeenCalledTimes(routing === "sequential" ? 1 : 2);
    for (const [message] of f.notify.mock.calls) {
      expect(message.html).toContain("Total Loss settlement packet");
      expect(message.html).toContain("Click here to review and sign");
      expect(message.html).not.toContain(f.state().requests[0].snapshot.avowId);
      expect(message.html).toContain(f.state().requests[0].snapshot.claimNumber!);
      expect(message.html).toContain("/avowprint/sign#token=");
      expect(message.pdfAttachment).toBeUndefined();
    }
    if (routing === "sequential") expect((await f.service.open(access, { token: f.token("co-owner") })).canSign).toBe(false);
    const first = await f.service.submit(access, f.input("claimant"));
    expect(first.status).toBe("active");
    expect(f.assemble).not.toHaveBeenCalled();
    const retained = copy(f.state().submissions[0]);
    const second = await f.service.submit(access, f.input("co-owner"));
    expect(second.status).toBe("completed");
    expect(f.state().submissions).toHaveLength(2);
    expect(f.state().submissions[0]).toEqual(retained);
    const sealedInput = f.assemble.mock.calls[0][0];
    expect(sealedInput.original).toEqual(f.bytes);
    for (const id of ["claimant", "co-owner"]) {
      expect(sealedInput.fields.filter(field => field.recipientId === id && field.type === "signature").map(field => field.page)).toEqual([1, 2, 3]);
      expect(sealedInput.submissions.find(s => s.recipientId === id)!.values).toHaveProperty(sealedInput.fields.find(field => field.recipientId === id && field.page === 3 && field.type === "signature")!.id);
    }
    const stored = await f.service.ownerArtifact(owner, { id: request.id, kind: "completed" });
    expect(stored.bytes).toEqual(f.sealed);
    const completion = f.notify.mock.calls.filter(([call]) => call.pdfAttachment);
    expect(completion.map(([message]) => message.to).sort()).toEqual(["casey@example.test", "monique.scott@drivewhip.com", "owner@example.test", "taylor@example.test"]);
    for (const [message] of completion) expect(message.pdfAttachment!.bytes).toEqual(stored.bytes);
  });
});

describe("native Maryland POA representative completion on synthetic pages", () => {
  it("requires all three signers and preserves both owners before one real no-change seal", async () => {
    const f = await coOwnerFixture("sequential", false, true);
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockResolvedValue("owner@example.test");
    await f.service.initializeSeal(admin, { confirm: true });
    expect(await f.service.readiness(owner)).toMatchObject({ enabled: true, completionCopyEmail: "owner@example.test", completionCopyReady: true, senderEmail: "sender@example.test" });
    const sent = await f.service.send(owner, f.sendInput);
    const frozen = copy(f.state().requests[0].snapshot), version = copy(f.state().versions[0]);
    expect(frozen.source.manifest.kind).toBe("total_loss");
    expect(frozen.senderEmail).toBe("owner@example.test");
    expect(frozen.recipients.filter(r => r.role === "signer").every(r => r.email !== frozen.senderEmail)).toBe(true);
    expect(frozen.recipients.filter(r => r.role === "signer")).toHaveLength(3);
    expect(frozen.recipients.filter(r => r.role === "cc")).toEqual([expect.objectContaining({ email: "monique.scott@drivewhip.com" })]);
    lookup.mockResolvedValue(null);
    expect(await f.service.readiness(owner)).toMatchObject({ enabled: true, completionCopyEmail: null, completionCopyReady: false });
    lookup.mockClear();
    expect(f.draft.fields).toHaveLength(19);
    expect(sent.recipients.filter(r => r.role === "signer")).toHaveLength(3);
    expect((await f.service.open(access, { token: f.token("poa-representative") })).canSign).toBe(false);
    expect((await f.service.submit(access, f.input("claimant"))).status).toBe("active");
    const first = copy(f.state().submissions[0]);
    expect((await f.service.submit(access, f.input("co-owner"))).status).toBe("active");
    const second = copy(f.state().submissions[1]);
    expect(f.state().requests[0].completed).toBeNull();
    const view = await f.service.open(access, { token: f.token("poa-representative") });
    expect(view.canSign).toBe(true);
    expect(view.fields.map(field => field.page)).toEqual([3, 3, 3]);
    const input = f.input("poa-representative");
    input.values[f.draft.fields.find(field => field.recipientId === "poa-representative" && field.type === "text")!.id] = "Title Clerk";
    expect((await f.service.submit(access, input)).status).toBe("completed");
    expect(f.state().submissions[0]).toEqual(first); expect(f.state().submissions[1]).toEqual(second);
    const completed = await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" });
    const pdf = await PDFDocument.load(completed.bytes);
    const seal = pdf.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    expect(seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict).lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(completed.bytes.toString("latin1"))!;
    expect(Number(range[1])).toBe(0); expect(Number(range[3]) + Number(range[4])).toBe(completed.bytes.length);
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.map(([message]) => message.to).sort()).toEqual(["casey@example.test", "monique.scott@drivewhip.com", "owner@example.test", "representative@example.test", "taylor@example.test"]);
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(completed.bytes))).toBe(true);
    expect(f.state().deliveries.filter(d => d.kind === "sender_completion")).toMatchObject([{ recipientId: "sender", status: "accepted", attempts: 1 }]);
    const attempts = f.notify.mock.calls.length;
    await Promise.all([f.service.send(owner, f.sendInput), f.service.retryDelivery(owner, { id: sent.id }), f.service.submit(access, input)]);
    expect(f.notify).toHaveBeenCalledTimes(attempts);
    expect(lookup).not.toHaveBeenCalled();
    expect(f.state().requests[0].snapshot).toEqual(frozen);
    expect(f.state().versions[0]).toEqual(version);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
    const { execFileSync } = await import("node:child_process"), { mkdtempSync, writeFileSync, rmSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
    const temp = mkdtempSync(join(tmpdir(), "avow-synthetic-representative-"));
    try {
      const path = join(temp, "completed.pdf"); writeFileSync(path, completed.bytes);
      const result = execFileSync("pdfsig", ["-nocert", path], { encoding: "utf8" });
      expect(result).toContain("Signature is Valid"); expect(result).toContain("Total document signed");
      const pages = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f");
      expect(pages[2]).toContain("Samantha Stone"); expect(pages[2]).toContain("Title Clerk");
      expect(pages[2]).not.toContain("Electronically signed via AvowPrint");
      const certificate = pages.slice(3).join(" ").replace(/\s+/g, " ");
      expect(certificate).toContain("Signature appearance: compact-v2");
      expect(certificate).toContain("Recipient: Samantha Stone");
      expect(certificate).toContain("Complete adopted typed mark: Samantha Stone");
      expect(certificate.match(/Signature field:/g)).toHaveLength(7);
      expect(pages[0]).not.toContain("Samantha Stone");
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }, 30000);
});

describe("real co-owner packet completion", () => {
  it("retains both owners on all three source documents and emails the exact certified final PDF", async () => {
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, writeFileSync, rmSync, mkdirSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const f = await coOwnerFixture("sequential", true);
    await f.service.initializeSeal(admin, { confirm: true });
    const sent = await f.service.send(owner, f.sendInput);
    expect(f.draft.fields).toHaveLength(16);
    for (const id of ["claimant", "co-owner"]) {
      const view = await f.service.open(access, { token: f.token(id) });
      expect(view.fields.filter(field => field.type === "signature").map(field => field.page)).toEqual([1, 2, 3]);
    }
    await f.service.submit(access, f.input("claimant"));
    const first = copy(f.state().submissions[0]);
    expect(f.state().requests[0].completed).toBeNull();
    expect((await f.service.submit(access, f.input("co-owner"))).status).toBe("completed");
    expect(f.state().submissions[0]).toEqual(first);
    const completed = await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" });
    const doc = await PDFDocument.load(completed.bytes);
    expect(doc.getPageCount()).toBeGreaterThan(7);
    const seal = doc.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    const reference = seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict);
    expect(reference.lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    const match = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(completed.bytes.toString("latin1"))!;
    expect(Number(match[1])).toBe(0);
    expect(Number(match[3]) + Number(match[4])).toBe(completed.bytes.length);
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.map(([message]) => message.to).sort()).toEqual(["casey@example.test", "monique.scott@drivewhip.com", "owner@example.test", "taylor@example.test"]);
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(completed.bytes))).toBe(true);
    const temp = mkdtempSync(join(tmpdir(), "avow-coowner-"));
    try {
      const file = join(temp, "completed.pdf"); writeFileSync(file, completed.bytes);
      const pdfsig = execFileSync("pdfsig", ["-nocert", file], { encoding: "utf8" });
      expect(pdfsig).toContain("Signature is Valid"); expect(pdfsig).toContain("Total document signed");
      const pages = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).split("\f");
      for (const page of pages.slice(0, 3)) {
        expect(page).toContain("Taylor Example"); expect(page).toContain("Casey Example");
        expect(page).not.toContain("Electronically signed via AvowPrint");
      }
      expect(pages.slice(7).join(" ")).toContain("Certificate of Completion");
      expect(pages.slice(7).join(" ")).toContain("by Whip");
      const certificate = pages.slice(7).join(" ").replace(/\s+/g, " ");
      expect(certificate).toContain("Complete adopted typed mark: Taylor Example");
      expect(certificate).toContain("Complete adopted typed mark: Casey Example");
      expect(certificate.match(/Signature field:/g)).toHaveLength(6);
      if (process.env.AVOW_COOWNER_REVIEW_DIR) {
        const out = process.env.AVOW_COOWNER_REVIEW_DIR; mkdirSync(out, { recursive: true });
        writeFileSync(join(out, "co-owner-completed.pdf"), completed.bytes);
        writeFileSync(join(out, "co-owner-frozen.pdf"), f.bytes);
        writeFileSync(join(out, "co-owner-pdfsig.txt"), pdfsig);
        writeFileSync(join(out, "co-owner-fields.json"), JSON.stringify({ draft: f.draft, suggestions: f.suggestions }, null, 2) + "\n");
      }
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }, 30000);
});

describe("shared completed artifacts never grant ownership", () => {
  const teammate = { user: { id: 71, name: "Other native handler", role: "user", handlerProfileId: 99 }, req: { headers: {} } };
  it("allows both exact completed artifacts but denies request details, send, void and retry across owners", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    f.notify.mockClear(); f.assemble.mockClear();
    const completed = await f.service.ownerArtifact(teammate, { id: row.id, kind: "completed" });
    expect(completed.bytes).toEqual(f.sealed);
    expect(completed.sha256).toBe(sha256(f.sealed));
    const audit = await f.service.ownerArtifact(teammate, { id: row.id, kind: "audit" });
    expect(JSON.parse(audit.bytes.toString()).completedSha256).toBe(completed.sha256);
    for (const privateValue of [f.token("r0"), f.state().requests[0].completed!.key, f.version.storageKey, secret]) expect(audit.bytes.toString()).not.toContain(privateValue);
    expect(f.state().events.filter(e => e.type === "team_completed_access")).toHaveLength(2);
    expect(f.state().events.filter(e => e.type === "team_completed_access").every(e => e.description.includes("71"))).toBe(true);
    for (const call of [
      () => f.service.requests(teammate, { documentId: f.doc.id }),
      () => f.service.send(teammate, f.sendInput),
      () => f.service.void(teammate, { id: row.id, reason: "Not owner" }),
      () => f.service.retryDelivery(teammate, { id: row.id }),
    ]) await expect(call()).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.assemble).not.toHaveBeenCalled();
    expect(f.state().requests[0].ownerUserId).toBe(owner.user.id);
    expect(f.state().requests[0].status).toBe("completed");
  });
  it("denies every non-completed state even with retained bytes, and rejects missing artifacts before storage", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const read = vi.spyOn(f.storage, "get");
    const retained = f.state().requests[0];
    for (const status of ["active", "completing", "declined", "voided"] as const) {
      retained.status = status;
      for (const kind of ["completed", "audit"] as const)
        await expect(f.service.ownerArtifact(teammate, { id: row.id, kind })).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    retained.status = "completed"; retained.completed = null; retained.audit = null;
    for (const kind of ["completed", "audit"] as const)
      await expect(f.service.ownerArtifact(teammate, { id: row.id, kind })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.ownerArtifact(teammate, { id: randomUUID(), kind: "audit" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(read).not.toHaveBeenCalled();
    expect(f.state().events.some(e => e.type === "team_completed_access")).toBe(false);
  });
  it("denies anonymous/signing-token/preview/impersonation/cron before repository lookup for both internal artifacts", async () => {
    const repository = vi.fn();
    const service = createAvowPrintSigningService({ repository });
    const invalid = [
      { user: null }, { user: null, req: { headers: { authorization: `Bearer ${"x".repeat(43)}` } } },
      { user: { id: 0 } }, { user: { id: 1.5 } }, { user: { id: 1, isCron: true } },
      { user: { id: 1, impersonating: true } }, { user: { id: 1, isImpersonating: true } },
      { user: { id: 9, role: "admin", handlerProfileId: 99 } },
      { ...teammate, req: { headers: { "X-Impersonate-Handler-ID": "" } } },
      { ...teammate, req: { headers: { Cookie: "session=x; whip_handler_preview=1" } } },
    ];
    for (const context of invalid) for (const kind of ["completed", "audit"] as const)
      await expect(service.ownerArtifact(context, { id: randomUUID(), kind })).rejects.toBeDefined();
    expect(repository).not.toHaveBeenCalled();
  });
  it("verifies and decrypts retained bytes before returning a shared completion", async () => {
    const f = await fixture();
    const row = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const artifact = f.state().requests[0].completed!;
    const bytes = Buffer.from(f.storage.get(artifact.key)!); bytes[bytes.length - 1] ^= 1;
    f.storage.set(artifact.key, bytes);
    await expect(f.service.ownerArtifact(teammate, { id: row.id, kind: "completed" })).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
});

describe("shared completed binary API authentication", () => {
  it("serves the same completed PDF and audit to another native handler, but not previews or cross-site callers", async () =>
    withApi(async (origin, f) => {
      const row = await f.service.send(owner, f.sendInput);
      for (const kind of ["completed", "audit"] as const) expect((await fetch(`${origin}/api/avowprint/requests/${row.id}/${kind}`)).status).toBe(404);
      await f.service.submit(access, f.submit("r0"));
      for (const kind of ["completed", "audit"] as const) {
        const url = `${origin}/api/avowprint/requests/${row.id}/${kind}`;
        const result = await fetch(url);
        expect(result.status).toBe(200);
        expect(result.headers.get("cache-control")).toContain("private, no-store");
        expect(result.headers.get("referrer-policy")).toBe("no-referrer");
        expect(result.headers.get("cross-origin-resource-policy")).toBe("same-origin");
        expect(result.headers.get("location")).toBeNull();
        if (kind === "completed") expect(Buffer.from(await result.arrayBuffer())).toEqual(f.sealed);
        else expect((await result.json()).completedSha256).toBe(sha256(f.sealed));
        for (const headers of [{ Cookie: "whip_handler_preview=1" }, { "x-impersonate-handler-id": "7" }, { "sec-fetch-site": "cross-site" }]) {
          const denied = await fetch(url, { headers });
          expect(denied.status).toBe(403);
          expect(denied.headers.get("cache-control")).toContain("no-store");
        }
      }
    }, { id: 71, role: "user", handlerProfileId: 99 }));
  it("never upgrades an accountless signer bearer to internal completed or audit access", async () =>
    withApi(async (origin, f) => {
      const row = await f.service.send(owner, f.sendInput);
      await f.service.submit(access, f.submit("r0"));
      for (const kind of ["completed", "audit"] as const) for (const headers of [{}, { Authorization: `Bearer ${f.token("r0")}` }]) {
        const response = await fetch(`${origin}/api/avowprint/requests/${row.id}/${kind}`, { headers });
        expect(response.status).toBe(401);
        expect(response.headers.get("cache-control")).toContain("no-store");
        const body = await response.text();
        expect(body).not.toContain(f.token("r0"));
        expect(body).not.toContain("avowprint-private");
      }
    }, null));
});

describe("selected unsigned signer resend", () => {
  const input = (row: { id: string }, recipientId = "r0", invitationAttempts = 1) => ({ id: row.id, recipientId, invitationAttempts });
  it("resends only the selected signer with the same private link and frozen request; never retries other failed recipients", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1], cc: true });
    f.notify.mockResolvedValueOnce({ messageId: "first" }).mockRejectedValueOnce(new Error("definite rejection"));
    const row = await f.service.send(owner, f.sendInput);
    const snapshot = copy(f.state().requests[0]); const tokens = f.state().recipients.map(r => [r.tokenHash, r.tokenEncrypted]);
    expect(row.recipients[0].resend?.allowed).toBe(false);
    f.clock(f.now() + 60_001); f.notify.mockClear();
    const result = await f.service.resendSigner(owner, input(row));
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.notify.mock.calls[0][0].to).toBe("signer0@example.test");
    expect(f.notify.mock.calls[0][0].text).toContain(f.token("r0"));
    expect(f.state().requests[0]).toEqual(snapshot); expect(f.state().recipients.map(r => [r.tokenHash, r.tokenEncrypted])).toEqual(tokens);
    expect(f.state().deliveries.find(d => d.recipientId === "r1")!.status).toBe("failed");
    expect(result.recipients[0].resend?.invitationAttempts).toBe(2);
    expect(JSON.stringify(result)).not.toContain(f.token("r0")); expect(JSON.stringify(result)).not.toContain("tokenEncrypted");
    expect(f.state().events.filter(e => e.type === "signer_resend_requested")).toHaveLength(1);
    expect(f.assemble).not.toHaveBeenCalled();
  });
  it("permits native admin, denies other accounts and impersonation, and fences duplicate or stale clicks", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001); f.notify.mockClear();
    await expect(f.service.resendSigner({ user: { id: 8, role: "user" } }, input(row))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.resendSigner({ ...owner, user: { ...owner.user, isImpersonating: true } }, input(row))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.resendSigner(owner, input(row, "unknown"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.resendSigner(owner, input(row, "r0", 0))).rejects.toMatchObject({ code: "CONFLICT" });
    const results = await Promise.allSettled([f.service.resendSigner(admin, input(row)), f.service.resendSigner(owner, input(row))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.notify).toHaveBeenCalledTimes(1);
    f.clock(f.now() + 60_001);
    await expect(f.service.resendSigner(owner, input(row))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it("retries a definite failure for one signer but never resets uncertainty or pending delivery", async () => {
    const f = await fixture(); f.notify.mockRejectedValueOnce(new Error("rejected"));
    const row = await f.service.send(owner, f.sendInput); expect(row.recipients[0].resend?.allowed).toBe(true);
    f.notify.mockRejectedValueOnce(Object.assign(new Error("network ambiguity"), { deliveryUncertain: true }));
    const result = await f.service.resendSigner(owner, input(row));
    expect(result.recipients[0].resend?.allowed).toBe(false); expect(result.recipients[0].resend?.reason).toMatch(/uncertain/);
    expect(f.state().deliveries[0].status).toBe("uncertain"); const attempts = f.notify.mock.calls.length;
    for (const status of ["uncertain", "pending"] as const) {
      f.state().deliveries[0].status = status;
      await expect(f.service.resendSigner(owner, input(row, "r0", 2))).rejects.toMatchObject({ code: "CONFLICT" });
    }
    f.state().deliveries[0].status = "uncertain";
    await f.service.retryDelivery(owner, { id: row.id });
    expect(f.notify).toHaveBeenCalledTimes(attempts);
  });
  it.each(["sequential", "mixed"] as const)("respects %s eligibility, CC, existing signed evidence and revoked links", async routing => {
    const f = await fixture({ routing, orders: routing === "mixed" ? [1, 1, 2] : [1, 2], cc: true });
    const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const waiting = routing === "mixed" ? "r2" : "r1";
    await expect(f.service.resendSigner(owner, input(row, waiting, 0))).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.resendSigner(owner, input(row, "copy", 0))).rejects.toMatchObject({ code: "CONFLICT" });
    await f.service.submit(access, f.submit("r0"));
    const evidence = copy(f.state().submissions); const frozen = copy(f.state().requests[0]);
    await expect(f.service.resendSigner(owner, input(row))).rejects.toMatchObject({ code: "CONFLICT", message: expect.stringContaining("new version") });
    if (routing === "sequential") f.clock(f.now() + 60_001);
    await f.service.resendSigner(owner, input(row, "r1"));
    expect(f.state().submissions).toEqual(evidence); expect(f.state().requests[0]).toEqual(frozen);
    f.state().recipients.find(r => r.recipientId === "r1")!.revokedAt = f.now();
    await expect(f.service.resendSigner(owner, input(row, "r1", 2))).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it.each(["voided", "declined", "completed", "completing", "expired"])("rejects %s without sending or rewriting anything", async status => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    if (status === "expired") f.clock(f.state().requests[0].expiresAt + 1);
    else f.state().requests[0].status = status as AvowSigningRequestRow["status"];
    const before = copy(f.state()); f.notify.mockClear();
    await expect(f.service.resendSigner(owner, input(row))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.notify).not.toHaveBeenCalled(); expect(f.state()).toEqual(before);
  });
  it("preserves submitted signatures when a resend races a signer submission", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] }); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    await Promise.allSettled([f.service.resendSigner(owner, input(row)), f.service.submit(access, f.submit("r0"))]);
    expect(f.state().submissions).toHaveLength(1); expect(f.state().recipients.find(r => r.recipientId === "r0")!.signer.status).toBe("signed");
    expect(f.state().requests[0].snapshot.source.sha256).toBe(f.version.sha256);
  });
});

describe("same-person unsigned recipient correction", () => {
  const input = (row: { id: string }, recipientId = "r0", invitationAttempts = 1) => ({
    id: row.id, recipientId, expectedName: `Signer ${recipientId.slice(1)}`,
    expectedEmail: `signer${recipientId.slice(1)}@example.test`, invitationAttempts,
    name: "Corrected Signer", email: "corrected@example.test", confirmSamePerson: true as const,
  });
  it("rotates only the selected link, keeps frozen bytes/draft and signed evidence, and resets old access", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1, 1] });
    f.notify.mockResolvedValueOnce({ messageId: "accepted" }).mockResolvedValueOnce({ messageId: "accepted" }).mockRejectedValueOnce(new Error("other failed signer"));
    const row = await f.service.send(owner, f.sendInput);
    f.notify.mockRejectedValueOnce(new Error("other signer still failed"));
    await f.service.submit(access, f.submit("r0"));
    const oldToken = f.token("r1"); const oldSubmit = f.submit("r1");
    await f.service.open(access, { token: oldToken });
    const before = copy(f.state()); f.clock(f.now() + 60_001); f.notify.mockClear();
    const result = await f.service.correctRecipient(owner, { ...input(row, "r1"), name: " Corrected Signer ", email: " corrected@example.test " });
    expect(f.state().requests).toEqual(before.requests);
    expect(f.state().documents).toEqual(before.documents); expect(f.state().versions).toEqual(before.versions);
    expect(f.state().submissions).toEqual(before.submissions);
    expect(f.state().recipients.filter(r => r.recipientId !== "r1")).toEqual(before.recipients.filter(r => r.recipientId !== "r1"));
    const corrected = f.state().recipients.find(r => r.recipientId === "r1")!;
    expect(corrected.signer).toMatchObject({ name: "Corrected Signer", email: "corrected@example.test", status: "invited", delivery: "accepted" });
    expect(corrected.signer.viewedAt).toBeUndefined(); expect(corrected.signer.authenticatedAt).toBeUndefined(); expect(corrected.signer.authenticationResult).toBeUndefined(); expect(corrected.signer.consentedAt).toBeUndefined();
    expect(f.token("r1")).not.toBe(oldToken);
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.notify.mock.calls[0][0].to).toBe("corrected@example.test");
    expect(f.notify.mock.calls[0][0].text).toContain(f.token("r1")); expect(f.notify.mock.calls[0][0].text).not.toContain(oldToken);
    expect(f.state().deliveries.find(d => d.recipientId === "r2")!.status).toBe("failed");
    expect(f.state().events.slice(0, before.events.length)).toEqual(before.events);
    const event = f.state().events.find(e => e.type === "recipient_corrected")!;
    expect(event.description).toContain('"name":"Signer 1","email":"signer1@example.test"');
    expect(event.description).toContain('"name":"Corrected Signer","email":"corrected@example.test"');
    expect(event.description).toContain("account 7 (owner)"); expect(event.ip).toBeNull();
    expect(result.recipients.find(r => r.id === "r1")!.correction).toMatchObject({ allowed: false, invitationAttempts: 2 });
    expect(JSON.stringify(result)).not.toContain(f.token("r1")); expect(JSON.stringify(result)).not.toContain("tokenEncrypted");
    await expect(f.service.open(access, { token: oldToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.publicDocument(access, { token: oldToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.submit(access, oldSubmit)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.decline(access, { token: oldToken, reason: "No" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await f.service.open(access, { token: f.token("r1") })).recipient.email).toBe("corrected@example.test");
    expect((await f.service.publicDocument(access, { token: f.token("r1") })).bytes).toEqual(f.original);
  });
  it.each(["sequential", "mixed"] as const)("corrects a future %s stage without dispatching, then activates the corrected address", async routing => {
    const f = await fixture({ routing, orders: routing === "mixed" ? [1, 1, 2] : [1, 2] });
    const row = await f.service.send(owner, f.sendInput); const id = routing === "mixed" ? "r2" : "r1";
    const oldToken = f.token(id); const frozen = copy(f.state().requests[0]); f.notify.mockClear();
    expect(row.recipients.find(r => r.id === id)!.correction).toEqual({ allowed: true, invitationAttempts: 0 });
    const corrected = await f.service.correctRecipient(owner, input(row, id, 0));
    expect(corrected.recipients.find(r => r.id === id)).toMatchObject({ status: "waiting", name: "Corrected Signer", email: "corrected@example.test", correction: { allowed: true, invitationAttempts: 0 } });
    expect(f.notify).not.toHaveBeenCalled(); expect(f.state().deliveries.some(d => d.recipientId === id)).toBe(false);
    expect(f.state().requests[0]).toEqual(frozen); expect(f.token(id)).not.toBe(oldToken);
    await expect(f.service.open(access, { token: oldToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await f.service.submit(access, f.submit("r0"));
    if (routing === "mixed") { expect(f.notify).not.toHaveBeenCalled(); await f.service.submit(access, f.submit("r1")); }
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.notify.mock.calls[0][0].to).toBe("corrected@example.test");
    expect((await f.service.open(access, { token: f.token(id) })).canSign).toBe(true);
    const earlier = await f.service.open(access, { token: f.token("r0") }); expect(earlier.waitingFor).toContain("Corrected Signer");
  });
  it.each(["pending", "uncertain", "accepted"] as const)("blocks %s invitations until a safe correction state", async status => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput);
    if (status !== "accepted") f.state().deliveries[0].status = status;
    const before = copy(f.state()); f.notify.mockClear();
    expect((await f.service.requests(owner, { documentId: f.doc.id }))[0].recipients[0].correction?.allowed).toBe(false);
    await expect(f.service.correctRecipient(owner, input(row))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled();
  });
  it("allows definite rejection, retains the new identity/link on failure, and never retries uncertainty", async () => {
    const f = await fixture(); f.notify.mockRejectedValueOnce(new Error("definite rejection"));
    const row = await f.service.send(owner, f.sendInput); const oldToken = f.token("r0");
    f.notify.mockRejectedValueOnce(new Error("definite rejection"));
    const result = await f.service.correctRecipient(owner, input(row)); const newToken = f.token("r0");
    expect(result.recipients[0]).toMatchObject({ name: "Corrected Signer", delivery: "failed", correction: { allowed: true, invitationAttempts: 2 } });
    expect(newToken).not.toBe(oldToken);
    f.notify.mockRejectedValueOnce(Object.assign(new Error("ambiguous acceptance"), { deliveryUncertain: true }));
    await f.service.retryDelivery(owner, { id: row.id }); expect(f.token("r0")).toBe(newToken);
    expect(f.notify.mock.calls[2][0].to).toBe("corrected@example.test"); expect(f.notify.mock.calls[2][0].text).toContain(newToken);
    const attempts = f.notify.mock.calls.length; const before = copy(f.state());
    await expect(f.service.correctRecipient(owner, { ...input(row, "r0", 3), expectedName: "Corrected Signer", expectedEmail: "corrected@example.test", email: "again@example.test" })).rejects.toMatchObject({ code: "CONFLICT" });
    await f.service.retryDelivery(owner, { id: row.id }); expect(f.notify).toHaveBeenCalledTimes(attempts); expect(f.state()).toEqual(before);
  });
  it("keeps a rotated invitation after an uncertain correction email and blocks all further delivery attempts", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const oldToken = f.token("r0"); f.notify.mockClear();
    f.notify.mockRejectedValueOnce(Object.assign(new Error("ambiguous correction email"), { deliveryUncertain: true }));
    const result = await f.service.correctRecipient(owner, input(row)); const newToken = f.token("r0");
    expect(newToken).not.toBe(oldToken); expect(f.notify).toHaveBeenCalledTimes(1);
    expect(result.recipients[0]).toMatchObject({ name: "Corrected Signer", email: "corrected@example.test", delivery: "pending", correction: { allowed: false, invitationAttempts: 2 } });
    expect(result.recipients[0].correction?.reason).toMatch(/uncertain/); expect(f.state().deliveries[0].status).toBe("uncertain");
    await f.service.retryDelivery(owner, { id: row.id });
    await expect(f.service.resendSigner(owner, { id: row.id, recipientId: "r0", invitationAttempts: 2 })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(f.service.open(access, { token: oldToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.token("r0")).toBe(newToken);
  });
  it("uses identity CAS for repeated waiting-stage corrections even while invitation attempts remain zero", async () => {
    const f = await fixture({ orders: [1, 2] }); const row = await f.service.send(owner, f.sendInput); f.notify.mockClear();
    await expect(f.service.correctRecipient(owner, input(row, "r1", 1))).rejects.toMatchObject({ code: "CONFLICT" });
    await f.service.correctRecipient(owner, input(row, "r1", 0)); const firstToken = f.token("r1");
    await expect(f.service.correctRecipient(owner, { ...input(row, "r1", 0), email: "again@example.test" })).rejects.toMatchObject({ code: "CONFLICT" });
    await f.service.correctRecipient(owner, { ...input(row, "r1", 0), expectedName: "Corrected Signer", expectedEmail: "corrected@example.test", email: "again@example.test" });
    expect(f.token("r1")).not.toBe(firstToken); expect(f.state().recipients[1].signer.status).toBe("waiting"); expect(f.notify).not.toHaveBeenCalled();
  });
  it.each(["pending", "uncertain", "accepted", "failed"] as const)("does not repair a waiting stage with an existing %s invitation", async status => {
    const f = await fixture({ orders: [1, 2] }); const row = await f.service.send(owner, f.sendInput);
    f.state().deliveries.push({ ...copy(f.state().deliveries[0]), id: randomUUID(), recipientId: "r1", status });
    const before = copy(f.state()); f.notify.mockClear();
    await expect(f.service.correctRecipient(owner, input(row, "r1", 1))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled();
  });
  it("validates strict same-person correction inputs and no-op before writing", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001); f.notify.mockClear();
    const before = copy(f.state());
    for (const patch of [
      { confirmSamePerson: false }, { confirmSamePerson: undefined }, { name: "" }, { name: "  " }, { name: "x".repeat(257) },
      { name: "Name\nInjected" }, { name: "\tName" }, { name: "Name\u0085" }, { email: "a@example.test\r\n" }, { email: "bad-email" },
      { name: " Signer 0 ", email: " signer0@example.test " }, { role: "cc" }, { order: 99 }, { fields: [] }, { snapshot: {} },
    ]) await expect(f.service.correctRecipient(owner, { ...input(row), ...patch } as any)).rejects.toBeDefined();
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled();
  });
  it("permits native administrators but denies foreign accounts, previews, impersonation, and anonymous callers", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001); f.notify.mockClear();
    for (const context of [
      { user: { id: 8, role: "user" } }, { user: null }, { ...owner, user: { ...owner.user, isImpersonating: true } },
      { ...owner, req: { headers: { "x-impersonate-handler-id": "8" } } },
      { ...owner, req: { headers: { cookie: "whip_handler_preview=1" } } },
      { ...owner, user: { ...owner.user, isCron: true } },
    ]) await expect(f.service.correctRecipient(context, input(row))).rejects.toBeDefined();
    await expect(f.service.correctRecipient(owner, input(row, "unknown"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.notify).not.toHaveBeenCalled(); await f.service.correctRecipient(admin, input(row));
    expect(f.state().events.find(e => e.type === "recipient_corrected")!.description).toContain("account 9 (administrator)");
    expect(f.notify).toHaveBeenCalledTimes(1);
  });
  it.each(["voided", "declined", "completed", "completing", "expired", "revoked", "declined-recipient", "signed", "submission", "cc"])("rejects %s without changing retained records", async status => {
    const f = await fixture({ cc: true }); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const recipient = f.state().recipients[0];
    if (status === "expired") f.clock(f.state().requests[0].expiresAt + 1);
    else if (status === "revoked") recipient.revokedAt = f.now();
    else if (status === "declined-recipient") recipient.signer.declinedAt = f.now();
    else if (status === "signed") recipient.signer.status = "signed";
    else if (status === "submission") {
      await f.service.submit(access, f.submit("r0"));
      f.state().requests[0].status = "active"; f.state().recipients[0].signer.status = "invited";
    } else if (status !== "cc") f.state().requests[0].status = status as AvowSigningRequestRow["status"];
    const before = copy(f.state()); f.notify.mockClear();
    await expect(f.service.correctRecipient(owner, input(row, status === "cc" ? "copy" : "r0"))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled();
  });
  it.each(["waiting", "invited"] as const)("retains all evidence and rejects correction for stale %s status with a signed timestamp", async status => {
    const f = await fixture({ routing: "sequential", orders: [1, 2] });
    const row = await f.service.send(owner, f.sendInput);
    f.clock(f.now() + 60_001);
    const id = status === "waiting" ? "r1" : "r0";
    const recipient = f.state().recipients.find(r => r.recipientId === id)!;
    recipient.signer.status = status;
    recipient.signer.signedAt = f.now() - 1;
    const before = copy(f.state());
    const oldToken = f.token(id);
    const stored = [...f.storage.entries()].map(([key, bytes]) => [key, bytes.toString("base64")]);
    f.notify.mockClear();
    const projected = (await f.service.requests(owner, { documentId: f.doc.id }))[0].recipients.find(r => r.id === id)!;
    expect(projected.correction).toMatchObject({ allowed: false, reason: "Already signed. Corrections require a new version and fresh signatures." });
    await expect(f.service.correctRecipient(owner, input(row, id, status === "waiting" ? 0 : 1))).rejects.toMatchObject({ code: "CONFLICT", message: "Already signed. Corrections require a new version and fresh signatures." });
    expect(f.state()).toEqual(before);
    expect(f.token(id)).toBe(oldToken);
    expect([...f.storage.entries()].map(([key, bytes]) => [key, bytes.toString("base64")])).toEqual(stored);
    expect(f.notify).not.toHaveBeenCalled();
    expect(f.assemble).not.toHaveBeenCalled();
  });
  it("fences stale identity, attempts, and duplicate concurrent corrections", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001); f.notify.mockClear();
    for (const patch of [{ expectedName: "Other" }, { expectedEmail: "other@example.test" }, { invitationAttempts: 0 }])
      await expect(f.service.correctRecipient(owner, { ...input(row), ...patch })).rejects.toMatchObject({ code: "CONFLICT" });
    const results = await Promise.allSettled([f.service.correctRecipient(owner, input(row)), f.service.correctRecipient(admin, input(row))]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(f.notify).toHaveBeenCalledTimes(1);
    f.clock(f.now() + 60_001);
    await expect(f.service.correctRecipient(owner, input(row))).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.state().events.filter(e => e.type === "recipient_corrected")).toHaveLength(1);
  });
  it.each(["open", "source", "submit"])("rejects a racing old-token %s lookup after the request lock", async operation => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const oldToken = f.token("r0"); const oldSubmission = f.submit("r0"); const oldRow = copy(f.state().recipients[0]);
    await f.service.correctRecipient(owner, input(row));
    // Simulate a non-locking token lookup from before rotation (or MySQL's old
    // repeatable-read snapshot), while the post-request-lock read sees new state.
    const tokenLookup = vi.spyOn(f.repo, "token").mockResolvedValueOnce(oldRow);
    const call = operation === "open" ? f.service.open(access, { token: oldToken })
      : operation === "source" ? f.service.publicDocument(access, { token: oldToken })
      : f.service.submit(access, oldSubmission);
    await expect(call).rejects.toMatchObject({ code: "FORBIDDEN" }); tokenLookup.mockRestore();
    expect(f.state().submissions).toHaveLength(0);
  });
  it("serializes signer submission first and rejects the losing correction without changing evidence", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] }); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001); f.notify.mockClear();
    const submit = f.service.submit(access, f.submit("r0")); const correct = f.service.correctRecipient(owner, input(row));
    const result = await Promise.allSettled([submit, correct]);
    expect(result[0].status).toBe("fulfilled"); expect(result[1].status).toBe("rejected");
    expect(f.state().recipients[0].signer).toMatchObject({ status: "signed", name: "Signer 0" });
    expect(f.state().submissions).toHaveLength(1); expect(f.state().events.some(e => e.type === "recipient_corrected")).toBe(false); expect(f.notify).not.toHaveBeenCalled();
  });
  it("serializes correction first and rejects a stale signer submission, then accepts only the new link", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] }); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const oldSubmission = f.submit("r0");
    const results = await Promise.allSettled([f.service.correctRecipient(owner, input(row)), f.service.submit(access, oldSubmission)]);
    expect(results[0].status).toBe("fulfilled"); expect(results[1].status).toBe("rejected"); expect(f.state().submissions).toHaveLength(0);
    await f.service.submit(access, f.submit("r0", { signature0: "Corrected Signer" }));
    expect(f.state().recipients[0].signer).toMatchObject({ status: "signed", name: "Corrected Signer" }); expect(f.state().submissions).toHaveLength(1);
  });
  it("rolls token, identity, delivery and audit changes back together if audit persistence fails", async () => {
    const f = await fixture(); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    const before = copy(f.state()); f.notify.mockClear();
    const eventWrite = vi.spyOn(f.repo, "insertEvent").mockRejectedValueOnce(new Error("isolated audit failure"));
    await expect(f.service.correctRecipient(owner, input(row))).rejects.toThrow("isolated audit failure"); eventWrite.mockRestore();
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled();
  });
  it("uses corrected identity in automatic names, final certificate/audit and completion email without replacing earlier signed identities", async () => {
    const f = await fixture({ orders: [1, 2] }); const draft = f.state().versions[0].manifest.draft;
    draft.fields.push({ ...draft.fields[1], id: "printedName", type: "name", y: 50 }); f.state().documents[0].draft = copy(draft);
    const row = await f.service.send(owner, f.sendInput); await f.service.submit(access, f.submit("r0"));
    const priorSubmission = copy(f.state().submissions[0]); const priorRecipient = copy(f.state().recipients[0]); const frozen = copy(f.state().requests[0].snapshot);
    f.clock(f.now() + 60_001); await f.service.correctRecipient(owner, input(row, "r1")); f.notify.mockClear();
    const result = await f.service.submit(access, f.submit("r1", { signature1: "Corrected Signer" })); expect(result.status).toBe("completed");
    expect(f.state().submissions[0]).toEqual(priorSubmission); expect(f.state().recipients[0].signer.name).toBe(priorRecipient.signer.name);
    expect(f.state().requests[0].snapshot).toEqual(frozen); expect(f.state().submissions[1].evidence.values.printedName).toBe("Corrected Signer");
    const assembled = f.assemble.mock.calls[0][0]; expect(assembled.original).toEqual(f.original); expect(assembled.fields).toEqual(frozen.fields);
    expect(assembled.recipients).toMatchObject([{ id: "r0", name: "Signer 0", email: "signer0@example.test" }, { id: "r1", name: "Corrected Signer", email: "corrected@example.test" }]);
    expect(assembled.submissions[0].receiptSha256).toBe(priorSubmission.receiptSha256);
    expect(assembled.events.some(e => e.type === "recipient_corrected")).toBe(true);
    const audit = JSON.parse((await f.service.ownerArtifact(owner, { id: row.id, kind: "audit" })).bytes.toString());
    expect(audit.recipients[1]).toMatchObject({ name: "Corrected Signer", email: "corrected@example.test", authenticatedAt: f.now() });
    expect(audit.recipients[0]).toMatchObject({ name: "Signer 0", email: "signer0@example.test" });
    expect(audit.submissions[0].receiptSha256).toBe(priorSubmission.receiptSha256);
    expect(f.notify.mock.calls.map(([m]) => m.to).sort()).toEqual(["corrected@example.test", "owner@example.test", "signer0@example.test"]);
    expect(f.notify.mock.calls.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
  });
  it("completes a corrected signer with the real local certificate-backed PDF assembler", async () => {
    const crypto = await import("./avowprintSeal");
    const f = await fixture({ noKey: true, dependencies: { makeCertificate: crypto.makeSelfIssuedAvowCertificate, validatePdf: crypto.validateAvowSignablePdf, assemble: crypto.assembleAvowCompletion } });
    await f.service.initializeSeal(admin, { confirm: true }); const row = await f.service.send(owner, f.sendInput); f.clock(f.now() + 60_001);
    await f.service.correctRecipient(owner, input(row)); await f.service.submit(access, f.submit("r0", { signature0: "Corrected Signer" }));
    const artifact = await f.service.ownerArtifact(owner, { id: row.id, kind: "completed" }); expect(artifact.bytes.toString("latin1")).toContain("/ByteRange");
    const audit = JSON.parse((await f.service.ownerArtifact(owner, { id: row.id, kind: "audit" })).bytes.toString());
    expect(audit.recipients[0]).toMatchObject({ name: "Corrected Signer", email: "corrected@example.test" });
    expect(audit.events.some((e: { type: string }) => e.type === "recipient_corrected")).toBe(true);
  }, 30000);
});

describe("native drawn and typed signature submissions", () => {
  const drawing = "avow-draw:v1:[[[0.1,0.6],[0.2,0.2],[0.3,0.7],[0.4,0.3],[0.7,0.5]]]";
  it.each([
    "avow-draw:v2:[]", "AVOW-DRAW:v1:[]", "avow-draw:v1:[]",
    "avow-draw:v1:[[[0,0],[0,0],[0,0],[0,0]]]",
    "avow-draw:v1:[[[0,0],[1.001,1],[0,1],[1,0]]]",
    "avow-draw:v1:[[[0,0],[0.1234,1],[0,1],[1,0]]]",
    "avow-draw:v1:{\"paths\":[],\"url\":\"https://example.invalid\"}",
    ` ${drawing} `,
  ])("rejects malformed drawing before consent, submission or delivery writes: %s", async value => {
    const f = await fixture(); await f.service.send(owner, f.sendInput);
    const before = copy(f.state()); f.notify.mockClear();
    await expect(f.service.submit(access, f.submit("r0", { signature0: value }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state()).toEqual(before); expect(f.state().submissions).toHaveLength(0);
    expect(f.notify).not.toHaveBeenCalled(); expect(f.assemble).not.toHaveBeenCalled();
  });
  it("rejects vector encodings in ordinary assigned text fields before any evidence writes", async () => {
    const f = await fixture(); const draft = f.state().versions[0].manifest.draft;
    draft.fields.push({ ...draft.fields[0], id: "ordinaryText", type: "text", y: 40 }); f.state().documents[0].draft = copy(draft);
    await f.service.send(owner, f.sendInput); const before = copy(f.state());
    await expect(f.service.submit(access, f.submit("r0", { signature0: "Signer 0", ordinaryText: drawing }))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state()).toEqual(before); expect(f.assemble).not.toHaveBeenCalled();
  });
  it("retains a first drawn submission exactly when the next signer types and prevents replacement", async () => {
    const f = await fixture({ orders: [1, 2] }); await f.service.send(owner, f.sendInput);
    const first = await f.service.submit(access, f.submit("r0", { signature0: drawing })); expect(first.completed).toBe(false);
    const retained = copy(f.state().submissions[0]); expect(retained.evidence.values.signature0).toBe(drawing);
    await expect(f.service.submit(access, f.submit("r0", { signature0: "Different appearance" }))).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await f.service.submit(access, f.submit("r1"))).completed).toBe(true);
    expect(f.state().submissions[0]).toEqual(retained);
    expect(f.assemble.mock.calls[0][0].submissions[0].values.signature0).toBe(drawing);
    expect(f.assemble.mock.calls[0][0].submissions[1].values.signature1).toBe("Signer 1");
  });
  it("completes a drawn narrow POA-size field with one real no-change seal and identical emailed attachments", async () => {
    const crypto = await import("./avowprintSeal");
    const f = await fixture({ noKey: true, orders: [1, 2], dependencies: { makeCertificate: crypto.makeSelfIssuedAvowCertificate, validatePdf: crypto.validateAvowSignablePdf, assemble: crypto.assembleAvowCompletion } });
    const draft = f.state().versions[0].manifest.draft;
    draft.fields[0].width = 160.6 / 612 * 100; draft.fields[0].height = 15.84 / 792 * 100;
    f.state().documents[0].draft = copy(draft);
    await f.service.initializeSeal(admin, { confirm: true }); const sent = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0", { signature0: drawing })); const prior = copy(f.state().submissions[0]);
    expect((await f.service.submit(access, f.submit("r1"))).completed).toBe(true); expect(f.state().submissions[0]).toEqual(prior);
    const artifact = await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" });
    expect(artifact.sha256).toBe(sha256(artifact.bytes));
    expect(artifact.bytes.toString("latin1").match(/\/ByteRange\b/g)).toHaveLength(1);
    const pdf = await PDFDocument.load(artifact.bytes);
    const seal = pdf.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    const reference = seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict);
    expect(reference.lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.map(([message]) => message.to).sort()).toEqual(["owner@example.test", "signer0@example.test", "signer1@example.test"]);
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(artifact.bytes))).toBe(true);
    const audit = JSON.parse((await f.service.ownerArtifact(owner, { id: sent.id, kind: "audit" })).bytes.toString());
    expect(audit.submissions[0].receiptSha256).toBe(prior.receiptSha256);
  }, 30000);
});

describe("branded native AvowPrint notification dispatch", () => {
  it("uses the frozen file title, current recipient and same secure link on selected resend", async () => {
    const f = await fixture();
    const title = "Jordan Example — TEST-204";
    f.state().documents[0].title = title;
    f.state().versions[0].manifest.title = title;
    const row = await f.service.send(owner, f.sendInput);
    const message = f.notify.mock.calls[0][0];
    expect(message.subject).toBe(`AvowPrint: ${title}`);
    expect(message.html).toContain(title);
    expect(message.html).toContain("Signer 0");
    expect(message.html).toContain("Document ready for your signature");
    expect(message.html).not.toContain("Total Loss settlement packet");
    expect(message.html).toContain(`https://synthetic.test/avowprint/sign#token=${f.token("r0")}`);
    expect(message.text).toContain(`https://synthetic.test/avowprint/sign#token=${f.token("r0")}`);
    expect(message.html).toContain("EST");
    expect(message.html).toContain("owner@example.test");
    expect(f.state().requests[0].snapshot.title).toBe(title);
    f.state().documents[0].title = "Later unsaved title";
    f.clock(f.now() + 60_001);
    await f.service.resendSigner(owner, { id: row.id, recipientId: "r0", invitationAttempts: 1 });
    const resend = f.notify.mock.calls[1][0];
    expect(resend.subject).toBe(message.subject);
    expect(resend.html).toBe(message.html);
    expect(resend.text).toBe(message.text);
    expect(resend.pdfAttachment).toBeUndefined();
  });
});

describe("persisted document scope native email links (synthetic only)", () => {
  const companyOrigin = "https://avowprint.drivewhip.com";
  async function scopedFixture(company: boolean, origin = "https://legacy-email.example.test") {
    const scopes = new Set<string>();
    const permissions = {
      scope: vi.fn(async (id: string) => scopes.has(id)),
      applications: vi.fn(async () => ({ claimsDesk: true, workspace: true, workspaceAdmin: false, companyOwner: false })),
      resource: vi.fn(async () => {}),
    };
    const f = await fixture({ orders: [1, 2], cc: true, dependencies: { permissions, origin: () => origin } });
    if (company) scopes.add(f.doc.id);
    const context = {
      ...owner,
      user: { ...owner.user, ...(company ? { avowGoogleVerified: true as const } : {}) },
      workspace: !company,
      workspaceUser: { id: 91, avowGoogleVerified: true as const },
      req: { headers: { host: company ? "whipclaimsivr.com" : "avowprint.drivewhip.com", "x-forwarded-host": "untrusted.example.test" } },
    };
    return { ...f, permissions, scopes, context, origin };
  }

  it.each([true, false])("routes company=%s request, stage, resend and completion emails by document scope only", async company => {
    const f = await scopedFixture(company), origin = company ? companyOrigin : f.origin;
    const row = await f.service.send(f.context, f.sendInput);
    const frozen = copy(f.state().requests[0].snapshot), versions = copy(f.state().versions);
    const privateTokens = f.state().recipients.map(({ id, tokenHash, tokenEncrypted }) => ({ id, tokenHash, tokenEncrypted }));
    const assertLink = (message: Parameters<AvowSigningDependencies["notify"]>[0], url: string) => {
      expect(message.text).toContain(url);
      expect(message.html).toContain(`href="${url}"`);
      if (company) {
        expect(message.text).not.toContain(f.origin); expect(message.html).not.toContain("whipclaimsivr.com");
        const images = [...message.html!.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/g)].map(match => new URL(match[1]).origin);
        expect(images).toEqual([companyOrigin, companyOrigin, companyOrigin]);
      }
      else expect(message.text).not.toContain(`${companyOrigin}/avowprint/`);
    };
    assertLink(f.notify.mock.calls[0][0], `${origin}/avowprint/sign#token=${f.token("r0")}`);
    expect(f.notify.mock.calls[0][0].pdfAttachment).toBeUndefined();
    await f.service.submit(access, f.submit("r0"));
    const signed = copy(f.state().submissions[0]);
    assertLink(f.notify.mock.calls[1][0], `${origin}/avowprint/sign#token=${f.token("r1")}`);
    f.clock(f.now() + 60_001);
    await f.service.resendSigner(f.context, { id: row.id, recipientId: "r1", invitationAttempts: 1 });
    assertLink(f.notify.mock.calls[2][0], `${origin}/avowprint/sign#token=${f.token("r1")}`);
    expect(f.state().submissions[0]).toEqual(signed);
    // Previously issued capabilities remain valid on both existing signer routes.
    for (const host of ["whipclaimsivr.com", "avowprint.drivewhip.com"])
      expect((await f.service.open({ req: { headers: { host } } }, { token: f.token("r1") })).canSign).toBe(true);
    await f.service.submit(access, f.submit("r1"));
    const completedMessages = f.notify.mock.calls.filter(([message]) => message.pdfAttachment).map(([message]) => message);
    expect(completedMessages).toHaveLength(4);
    for (const message of completedMessages) {
      const recipient = f.state().recipients.find(r => r.signer.email === message.to);
      assertLink(message, recipient ? `${origin}/avowprint/sign#token=${f.token(recipient.recipientId)}` : `${origin}/avowprint/${company ? "workspace/" : ""}${f.doc.id}`);
      expect(message.pdfAttachment!.bytes).toEqual(f.sealed);
    }
    const retained = copy(f.state().requests[0]), evidence = copy(f.state().submissions);
    const storedBytes = [...f.storage].map(([key, bytes]) => [key, Buffer.from(bytes)]);
    // A known failed completion retry changes email delivery, not signed artifacts.
    const delivery = f.state().deliveries.find(d => d.kind === "sender_completion")!;
    delivery.status = "failed";
    await f.service.retryDelivery(f.context, { id: row.id });
    assertLink(f.notify.mock.lastCall![0], `${origin}/avowprint/${company ? "workspace/" : ""}${f.doc.id}`);
    expect(f.notify.mock.lastCall![0].pdfAttachment!.bytes).toEqual(f.sealed);
    expect(f.state().requests[0]).toEqual(retained);
    expect(f.state().requests[0].snapshot).toEqual(frozen);
    expect(f.state().submissions).toEqual(evidence); expect(f.state().submissions[0]).toEqual(signed);
    expect(f.state().versions).toEqual(versions);
    expect([...f.storage].map(([key, bytes]) => [key, Buffer.from(bytes)])).toEqual(storedBytes);
    expect(f.state().recipients.map(({ id, tokenHash, tokenEncrypted }) => ({ id, tokenHash, tokenEncrypted }))).toEqual(privateTokens);
    expect(f.permissions.scope).toHaveBeenCalledWith(f.doc.id);
  });

  it.each(["https://legacy-override.example.test", "https://whipclaimsivr.com"])("keeps legacy TL signer capabilities at %s and returns the requester to Total Loss", async origin => {
    const f = await scopedFixture(false, origin);
    const row = await f.service.send(f.context, f.sendInput);
    // Model an existing issued TL request without generating a new TL source.
    f.state().requests[0].snapshot.source.manifest.kind = "total_loss";
    const frozen = copy(f.state().requests[0].snapshot), token = f.token("r0");
    f.clock(f.now() + 60_001);
    await f.service.resendSigner(f.context, { id: row.id, recipientId: "r0", invitationAttempts: 1 });
    const message = f.notify.mock.lastCall![0];
    expect(message.text).toContain(`${origin}/avowprint/sign#token=${token}`);
    expect(message.html).toContain(`href="${origin}/avowprint/sign#token=${token}"`);
    expect(message.html).toContain("Total Loss settlement packet");
    expect(message.text).not.toContain(`${companyOrigin}/avowprint/`);
    expect(f.state().requests[0].snapshot).toEqual(frozen); expect(f.token("r0")).toBe(token);
    await f.service.submit(access, f.submit("r0"));
    const signed = copy(f.state().submissions[0]);
    await f.service.submit(access, f.submit("r1"));
    const completions = f.notify.mock.calls.filter(([mail]) => mail.pdfAttachment).map(([mail]) => mail);
    expect(completions).toHaveLength(4);
    const requester = completions.find(mail => mail.to === "owner@example.test")!;
    expect(requester.text).toContain(`${origin}/doc-generator?tab=tl-settlement&file=${f.doc.id}`);
    expect(requester.html).toContain(`href="${origin}/doc-generator?tab=tl-settlement&amp;file=${f.doc.id}"`);
    for (const mail of completions.filter(mail => mail !== requester)) {
      const recipient = f.state().recipients.find(recipient => recipient.signer.email === mail.to)!;
      expect(mail.text).toContain(`${origin}/avowprint/sign#token=${f.token(recipient.recipientId)}`);
    }
    for (const mail of completions) { expect(mail.text).not.toContain(`${companyOrigin}/avowprint/`); expect(mail.text).not.toContain("/avowprint/workspace/"); expect(mail.pdfAttachment!.bytes).toEqual(f.sealed); }
    expect(f.state().requests[0].snapshot).toEqual(frozen); expect(f.state().submissions[0]).toEqual(signed);
  });

  it("does not fall back to host or principal when persisted scope is unavailable", async () => {
    const f = await scopedFixture(true);
    const row = await f.service.send(f.context, f.sendInput), before = copy(f.state());
    f.permissions.scope.mockRejectedValue(new Error("synthetic scope unavailable"));
    f.clock(f.now() + 60_001);
    await expect(f.service.resendSigner(f.context, { id: row.id, recipientId: "r0", invitationAttempts: 1 })).rejects.toThrow("synthetic scope unavailable");
    expect(f.notify).toHaveBeenCalledTimes(1); expect(f.state()).toEqual(before);
  });
});

describe("real narrow Total Loss fields with ordinary-length signer names", () => {
  it.each(["draw", "type-identical", "type-short"] as const)("accepts %s through real preflight and one final seal without changing the frozen version", async method => {
    const { execFileSync } = await import("node:child_process");
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const names = ["Taylor Avery Example", "Casey Morgan Example"] as const;
    const f = await coOwnerFixture("parallel", true, false, names);
    const originalVersion = copy(f.state().versions[0]);
    await f.service.initializeSeal(admin, { confirm: true });
    const sent = await f.service.send(owner, f.sendInput);
    const frozen = copy(f.state().requests[0].snapshot);
    expect(frozen.fields.filter(field => field.type === "signature")).toHaveLength(6);
    expect(frozen.source.sha256).toBe(sha256(f.bytes));
    const drawing = "avow-draw:v1:[[[0.1,0.6],[0.2,0.2],[0.3,0.7],[0.4,0.3],[0.7,0.5]]]";
    const input = (id: string) => {
      const payload = f.input(id);
      for (const field of frozen.fields.filter(field => field.recipientId === id && field.type === "signature")) {
        payload.values[field.id] = method === "draw" ? drawing : method === "type-short" ? (id === "claimant" ? "Taylor Example" : "Casey Example") : names[id === "claimant" ? 0 : 1];
      }
      return payload;
    };
    expect((await f.service.submit(access, input("claimant"))).status).toBe("active");
    const first = copy(f.state().submissions[0]);
    expect(f.state().requests[0].completed).toBeNull();
    expect((await f.service.submit(access, input("co-owner"))).status).toBe("completed");
    expect(f.state().submissions).toHaveLength(2);
    expect(f.state().submissions[0]).toEqual(first);
    expect(f.state().requests[0].snapshot).toEqual(frozen);
    expect(f.state().versions[0]).toEqual(originalVersion);
    const completed = await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" });
    expect(completed.sha256).toBe(sha256(completed.bytes));
    const source = completed.bytes.toString("latin1");
    expect(source.match(/\/ByteRange\b/g)).toHaveLength(1);
    const range = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(source)!;
    expect(Number(range[1])).toBe(0);
    expect(Number(range[3]) + Number(range[4])).toBe(completed.bytes.length);
    const pdf = await PDFDocument.load(completed.bytes);
    const seal = pdf.catalog.lookup(PDFName.of("Perms"), PDFDict).lookup(PDFName.of("DocMDP"), PDFDict);
    expect(seal.lookup(PDFName.of("Reference"), PDFArray).lookup(0, PDFDict).lookup(PDFName.of("TransformParams"), PDFDict).lookup(PDFName.of("P"), PDFNumber).asNumber()).toBe(1);
    const copies = f.notify.mock.calls.filter(([message]) => message.pdfAttachment);
    expect(copies.map(([message]) => message.to).sort()).toEqual(["casey@example.test", "monique.scott@drivewhip.com", "owner@example.test", "taylor@example.test"]);
    expect(copies.every(([message]) => message.pdfAttachment!.bytes.equals(completed.bytes))).toBe(true);
    const temp = mkdtempSync(join(tmpdir(), "avow-narrow-real-tl-"));
    try {
      const path = join(temp, "completed.pdf"); writeFileSync(path, completed.bytes);
      const signature = execFileSync("pdfsig", ["-nocert", path], { encoding: "utf8" });
      expect(signature).toContain("Signature is Valid");
      expect(signature).toContain("Total document signed");
      const pages = execFileSync("pdftotext", ["-layout", path, "-"], { encoding: "utf8" }).split("\f");
      for (const page of pages.slice(0, 3)) {
        for (const name of names) expect(page).toContain(name);
        expect(page).not.toContain("Electronically signed via AvowPrint");
        expect(page).not.toContain(`ID: ${sent.avowId}`);
        expect(page).not.toContain("2026-12-08 01:00:00.000 UTC");
      }
      const certificate = pages.slice(originalVersion.pages).join(" ").replace(/\s+/g, " ");
      for (const name of names) expect(certificate).toContain(`Recipient: ${name}`);
      expect(certificate).toContain(`AvowPrint ID: ${sent.avowId}`);
      expect(certificate).toContain("2026-12-08 01:00:00.000 UTC");
      expect(certificate.match(/Signature field:/g)).toHaveLength(6);
      expect(certificate).toContain(method === "draw" ? "hand-drawn vector ink" : "Complete adopted typed mark:");
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }, 30000);
});


describe("new request completion certificate capacity", () => {
  it.each([250, 249])("rejects a %s-page frozen source before retaining requests, tokens, deliveries or signatures", async pages => {
    const f = await fixture({ pages }); const before = copy(f.state());
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("No invitations were sent") });
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled(); expect(f.assemble).not.toHaveBeenCalled();
  });
  it("reserves multiple certificate continuation pages for a near-limit multi-signer source", async () => {
    const f = await fixture({ pages: 245, orders: [1, 2, 3], cc: true }); const before = copy(f.state());
    await expect(f.service.send(owner, f.sendInput)).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringContaining("completion certificate pages") });
    expect(f.state()).toEqual(before); expect(f.notify).not.toHaveBeenCalled(); expect(f.assemble).not.toHaveBeenCalled();
  });
  it("allows a large source with sufficient reserved certificate space without rewriting frozen bytes", async () => {
    const f = await fixture({ pages: 210 }); const before = copy(f.state().versions);
    await expect(f.service.send(owner, f.sendInput)).resolves.toMatchObject({ status: "active" });
    expect(f.state().versions).toEqual(before); expect(f.state().submissions).toEqual([]); expect(f.notify).toHaveBeenCalledOnce();
  });
});


describe("frozen compact-v2 native request policy", () => {
  it("sets the server-owned marker on Send and carries it unchanged to preflight, final assembly and audit", async () => {
    const crypto = await import("./avowprintSeal");
    const validateValues = vi.fn(crypto.validateAvowFieldValues);
    const f = await fixture({ fieldGeometry: { width: 60 / 612 * 100, height: 12 / 792 * 100 }, dependencies: { validateValues } });
    const request = await f.service.send(owner, f.sendInput);
    const frozen = copy(f.state().requests[0].snapshot);
    expect(frozen.signatureAppearance).toBe("compact-v2");
    expect(frozen.fields).toEqual(f.doc.draft.fields);
    // A long invitation identity does not force itself into the mark's small box.
    f.state().recipients[0].signer.name = "Alexandria Catherine Jasmine-Lane Acosta-Montgomery Worthington-Smythe";
    const payload = f.submit("r0", { signature0: "Jasmine Lane Acosta" });
    await expect(f.service.submit(access, payload)).resolves.toMatchObject({ status: "completed" });
    expect(validateValues).toHaveBeenCalledOnce();
    expect(validateValues.mock.calls[0][0]).toMatchObject({ signatureAppearance: "compact-v2", consent: frozen.consent, values: { signature0: "Jasmine Lane Acosta" } });
    expect(f.assemble).toHaveBeenCalledOnce();
    expect(f.assemble.mock.calls[0][0]).toMatchObject({ signatureAppearance: "compact-v2", consent: frozen.consent, fields: frozen.fields });
    const artifact = await f.service.ownerArtifact(owner, { id: request.id, kind: "audit" });
    const audit = JSON.parse(artifact.bytes.toString("utf8"));
    expect(audit.signatureAppearance).toBe("compact-v2");
    expect(audit.consent).toEqual(frozen.consent);
    expect(audit.fields).toEqual(frozen.fields);
    expect(audit.recipients[0].name).toBe(f.state().recipients[0].signer.name);
    expect(audit.submissions[0].evidence.values.signature0).toBe("Jasmine Lane Acosta");
    const retained = copy(f.state()), bytes = Buffer.from(f.sealed);
    await f.service.send(owner, f.sendInput);
    await f.service.submit(access, payload);
    await f.service.retryDelivery(owner, { id: request.id });
    expect(f.state()).toEqual(retained);
    expect(f.assemble).toHaveBeenCalledOnce();
    expect((await f.service.ownerArtifact(owner, { id: request.id, kind: "completed" })).bytes).toEqual(bytes);
  });

  it("keeps missing-policy in-progress requests on historical inline rendering through completion and replay", async () => {
    const crypto = await import("./avowprintSeal");
    const assemble = vi.fn(crypto.assembleAvowCompletion), validateValues = vi.fn(crypto.validateAvowFieldValues);
    const f = await fixture({ noKey: true, dependencies: { makeCertificate: crypto.makeSelfIssuedAvowCertificate, validatePdf: crypto.validateAvowSignablePdf, assemble, validateValues } });
    await f.service.initializeSeal(admin, { confirm: true });
    const request = await f.service.send(owner, f.sendInput);
    // Synthetic historical row: the absent marker must remain absent, not get
    // upgraded on a duplicate Send, submission, completion or delivery retry.
    delete f.state().requests[0].snapshot.signatureAppearance;
    const snapshot = copy(f.state().requests[0].snapshot);
    await f.service.send(owner, f.sendInput);
    await expect(f.service.submit(access, f.submit("r0"))).resolves.toMatchObject({ status: "completed" });
    expect(validateValues.mock.calls[0][0].signatureAppearance).toBeUndefined();
    expect(assemble.mock.calls[0][0].signatureAppearance).toBeUndefined();
    const artifact = await f.service.ownerArtifact(owner, { id: request.id, kind: "completed" });
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path"), { execFileSync } = await import("node:child_process");
    const temp = mkdtempSync(join(tmpdir(), "avow-legacy-policy-"));
    try {
      const path = join(temp, "legacy.pdf"); writeFileSync(path, artifact.bytes);
      const source = execFileSync("pdftotext", ["-f", "1", "-l", "1", path, "-"], { encoding: "utf8" });
      expect(source).toContain("Electronically signed via AvowPrint");
      expect(source).toContain(`ID: ${request.avowId}`);
      const certificate = execFileSync("pdftotext", ["-f", "2", path, "-"], { encoding: "utf8" });
      expect(certificate).not.toContain("Signature appearance:");
      expect(certificate).not.toContain("Complete adopted typed mark:");
    } finally { rmSync(temp, { recursive: true, force: true }); }
    await f.service.retryDelivery(owner, { id: request.id });
    await f.service.submit(access, f.submit("r0"));
    expect(assemble).toHaveBeenCalledOnce();
    expect(f.state().requests[0].snapshot).toEqual(snapshot);
    expect((await f.service.ownerArtifact(owner, { id: request.id, kind: "completed" })).bytes).toEqual(artifact.bytes);
    const audit = await f.service.ownerArtifact(owner, { id: request.id, kind: "audit" });
    expect(JSON.parse(audit.bytes.toString())).not.toHaveProperty("signatureAppearance");
  }, 30_000);

  it("retains the original 150 × 15.5 guard for a missing-policy request instead of inheriting new compact minima", async () => {
    const f = await fixture({ fieldGeometry: { width: 149.99 / 612 * 100, height: 30 / 792 * 100 } });
    await f.service.send(owner, f.sendInput);
    delete f.state().requests[0].snapshot.signatureAppearance;
    const before = copy(f.state());
    await expect(f.service.submit(access, f.submit("r0"))).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.state()).toEqual(before);
    expect(f.state().submissions).toEqual([]);
    expect(f.assemble).not.toHaveBeenCalled();
  });

  it.each(["compact-v3", "legacy", "", null])("fails closed for unknown stored policy %s before immutable evidence, duplicate Send or seal", async policy => {
    const f = await fixture();
    await f.service.send(owner, f.sendInput);
    (f.state().requests[0].snapshot as any).signatureAppearance = policy;
    const before = copy(f.state());
    await expect(f.service.submit(access, f.submit("r0"))).rejects.toThrow(/Unsupported signature appearance policy/);
    await expect(f.service.send(owner, f.sendInput)).rejects.toThrow(/Unsupported signature appearance policy/);
    expect(f.state()).toEqual(before);
    expect(f.assemble).not.toHaveBeenCalled();
  });

  it("refuses an unrecognized policy at finalization even if every submission already exists", async () => {
    const assemble = vi.fn(async () => { throw new Error("isolated assembly unavailable"); });
    const f = await fixture({ dependencies: { assemble } });
    const request = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    expect(f.state().submissions).toHaveLength(1);
    expect(assemble).toHaveBeenCalledOnce();
    assemble.mockClear();
    (f.state().requests[0].snapshot as any).signatureAppearance = "compact-v3";
    const immutable = copy(f.state().submissions);
    // Explicit owner retry may log the safe completion failure, but it cannot
    // render using either an inferred compact or historical default policy.
    await f.service.retryDelivery(owner, { id: request.id });
    expect(f.state().requests[0].completed).toBeNull();
    expect(f.state().requests[0].audit).toBeNull();
    expect(f.state().submissions).toEqual(immutable);
    expect(assemble).not.toHaveBeenCalled();
  });
});


describe("destination isolation and owner delivery progress", () => {
  const history = async (f: Awaited<ReturnType<typeof fixture>>, context = owner) =>
    (await f.service.requests(context, { documentId: f.doc.id }))[0];

  it("isolates a corrupt first eligible token while later signer, CC and requester copies still reach their destinations", async () => {
    const f = await fixture({ routing: "parallel", orders: [1, 1], cc: true });
    const insertRecipient = f.repo.insertRecipient.bind(f.repo);
    let firstToken = "";
    const insertion = vi.spyOn(f.repo, "insertRecipient").mockImplementation(async row => {
      if (row.recipientId === "r0") {
        firstToken = decryptAvowBytes(Buffer.from(row.tokenEncrypted, "base64"), `token:${row.id}`, secret, row.tokenHash, 43).toString();
        const damaged = Buffer.from(row.tokenEncrypted, "base64");
        damaged[damaged.length - 1] ^= 1;
        row = { ...row, tokenEncrypted: damaged.toString("base64") };
      }
      return insertRecipient(row);
    });
    const sent = await f.service.send(owner, f.sendInput);
    insertion.mockRestore();
    expect(f.state().deliveries.find(d => d.recipientId === "r0" && d.kind === "invitation")).toMatchObject({ status: "failed", attempts: 0 });
    expect(f.state().deliveries.find(d => d.recipientId === "r1" && d.kind === "invitation")).toMatchObject({ status: "accepted", attempts: 1 });
    expect(f.notify.mock.calls.map(([m]) => m.to)).toEqual(["signer1@example.test"]);
    expect(sent.deliveryProgress).toMatchObject({ canRetry: true, destinations: expect.arrayContaining([{ recipientId: "r0", kind: "invitation", status: "failed", attempts: 0, lastAttemptAt: f.now(), email: "signer0@example.test", name: "Signer 0" }]) });
    expect(f.state().events.filter(e => e.type === "notification_failed" && e.recipientId === "r0")).toHaveLength(1);
    // The valid original token remains usable by hash; only encrypted dispatch preparation is broken.
    await f.service.submit(access, { ...f.submit("r1"), token: firstToken, values: { signature0: "Signer 0" } });
    expect((await f.service.submit(access, f.submit("r1"))).status).toBe("completed");
    expect(f.state().deliveries.find(d => d.recipientId === "r0" && d.kind === "completion")).toMatchObject({ status: "failed", attempts: 0 });
    const copies = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(copies.map(([m]) => m.to).sort()).toEqual(["copy@example.test", "owner@example.test", "signer1@example.test"]);
    expect(copies.every(([m]) => m.pdfAttachment!.bytes.equals(f.sealed))).toBe(true);
    expect(f.state().deliveries.filter(d => d.kind !== "invitation" && d.recipientId !== "r0").every(d => d.status === "accepted")).toBe(true);
    expect((await history(f)).deliveryProgress).toMatchObject({ canRetry: true, awaitingCompletion: false, destinations: expect.arrayContaining([expect.objectContaining({ recipientId: "r0", kind: "completion", status: "failed" })]) });
  });

  it.each(["invitation", "completion"] as const)("rolls back a one-shot accepted %s outcome commit, keeps it uncertain and continues later destinations without duplicate retry", async kind => {
    const f = await fixture({ routing: "parallel", orders: [1, 1], cc: true });
    let sent: { id: string };
    if (kind === "completion") {
      sent = await f.service.send(owner, f.sendInput);
      await f.service.submit(access, f.submit("r0"));
    }
    const insertEvent = f.repo.insertEvent.bind(f.repo);
    let faults = 0;
    let partialWrite: State | undefined;
    const persistence = vi.spyOn(f.repo, "insertEvent").mockImplementation(async event => {
      await insertEvent(event);
      if (!faults && event.type === "notification_accepted" && event.recipientId === "r0" && f.state().deliveries.some(d => d.recipientId === "r0" && d.kind === kind && d.status === "accepted")) {
        faults++;
        partialWrite = copy(f.state());
        throw new Error("synthetic post-provider outcome commit failure");
      }
    });
    if (kind === "invitation") sent = await f.service.send(owner, f.sendInput);
    else await f.service.submit(access, f.submit("r1"));
    persistence.mockRestore();
    expect(faults).toBe(1);
    expect(partialWrite!.deliveries.find(d => d.recipientId === "r0" && d.kind === kind)!.status).toBe("accepted");
    const first = f.state().deliveries.find(d => d.recipientId === "r0" && d.kind === kind)!;
    expect(first).toMatchObject({ status: "uncertain", attempts: 1, messageId: expect.any(String), lastAttemptAt: f.now() });
    const acceptedBefore = partialWrite!.events.filter(e => e.type === "notification_accepted" && e.recipientId === "r0").length;
    expect(f.state().events.filter(e => e.type === "notification_accepted" && e.recipientId === "r0")).toHaveLength(acceptedBefore - 1);
    expect(f.state().events.filter(e => e.type === "notification_uncertain" && e.recipientId === "r0")).toHaveLength(1);
    expect(f.state().deliveries.find(d => d.recipientId === "r1" && d.kind === kind)).toMatchObject({ status: "accepted", attempts: 1 });
    if (kind === "completion") {
      expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment).map(([m]) => m.to).sort()).toEqual(["copy@example.test", "owner@example.test", "signer0@example.test", "signer1@example.test"]);
      expect(f.state().deliveries.filter(d => d.kind !== "invitation" && d.recipientId !== "r0").every(d => d.status === "accepted")).toBe(true);
    }
    const retained = copy(f.state()), calls = f.notify.mock.calls.length;
    await Promise.all([f.service.retryDelivery(owner, { id: sent!.id }), f.service.retryDelivery(owner, { id: sent!.id })]);
    expect(f.notify).toHaveBeenCalledTimes(calls);
    expect(f.state()).toEqual(retained);
    expect((await history(f)).deliveryProgress?.canRetry).toBe(false);
  });

  it.each(["assembly", "storage"] as const)("recovers a pre-expiry fully signed packet after %s failure and expiry without changing signatures or retained final bytes", async failure => {
    let f!: Awaited<ReturnType<typeof fixture>>;
    let failedPut = false;
    f = await fixture({ routing: "parallel", orders: [1, 1], cc: true, dependencies: failure === "storage" ? { put: async (key, bytes) => {
      if (!failedPut) { failedPut = true; throw new Error("synthetic private storage failure"); }
      f.storage.set(key, Buffer.from(bytes));
      return { key };
    } } : {} });
    const sent = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const finalInput = f.submit("r1");
    if (failure === "assembly") f.assemble.mockRejectedValueOnce(new Error("synthetic assembly failure"));
    expect(await f.service.submit(access, finalInput)).toMatchObject({ status: "completing", completed: false });
    const evidence = copy(f.state().submissions), frozen = copy(f.state().requests[0].snapshot), versions = copy(f.state().versions);
    expect(evidence).toHaveLength(2);
    expect(evidence.every(s => s.signedAt < sent.expiresAt)).toBe(true);
    expect(f.state().requests[0]).toMatchObject({ completed: null, audit: null });
    expect(f.state().events.filter(e => e.type === "completion_failed")).toHaveLength(1);
    f.clock(sent.expiresAt + 1);
    const waiting = (await history(f)).deliveryProgress;
    expect(await f.service.retryDelivery(owner, { id: sent.id })).toMatchObject({ status: "completed", deliveryProgress: { awaitingCompletion: false, canRetry: false } });
    expect(waiting).toMatchObject({ awaitingCompletion: true, canRetry: true });
    expect(f.state().submissions).toEqual(evidence);
    expect(f.state().requests[0].snapshot).toEqual(frozen);
    expect(f.state().versions).toEqual(versions);
    const artifact = await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" });
    expect(artifact.bytes).toEqual(f.sealed);
    expect(artifact.sha256).toBe(sha256(f.sealed));
    const copies = f.notify.mock.calls.filter(([m]) => m.pdfAttachment);
    expect(copies.map(([m]) => m.to).sort()).toEqual(["copy@example.test", "owner@example.test", "signer0@example.test", "signer1@example.test"]);
    expect(copies.every(([m]) => m.pdfAttachment!.bytes.equals(artifact.bytes))).toBe(true);
    expect(f.assemble).toHaveBeenCalledTimes(2);
    expect(f.assemble.mock.calls[1][0].submissions.map(s => s.receiptSha256)).toEqual(evidence.map(s => s.receiptSha256));
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(1);
    const retained = copy(f.state().requests[0]), calls = f.notify.mock.calls.length;
    await f.service.retryDelivery(owner, { id: sent.id });
    expect(f.state().requests[0]).toEqual(retained);
    expect(f.notify).toHaveBeenCalledTimes(calls);
    expect(f.assemble).toHaveBeenCalledTimes(2);
    await expect(f.service.publicDocument(access, { token: finalInput.token, completed: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(f.service.submit(access, finalInput)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.state().submissions).toEqual(evidence);
  });

  it.each(["missing", "post-expiry"] as const)("does not finalize %s immutable evidence even when every recipient is marked signed", async fault => {
    const f = await fixture({ routing: "parallel", orders: [1, 1] });
    const sent = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    f.assemble.mockRejectedValueOnce(new Error("synthetic assembly unavailable"));
    await f.service.submit(access, f.submit("r1"));
    expect(f.state().recipients.every(r => r.signer.status === "signed")).toBe(true);
    if (fault === "missing") f.state().submissions.splice(1, 1);
    else {
      f.state().submissions[1].signedAt = sent.expiresAt + 1;
      f.state().submissions[1].evidence.signedAt = sent.expiresAt + 1;
    }
    const evidence = copy(f.state().submissions), calls = f.notify.mock.calls.length;
    f.clock(sent.expiresAt + 2);
    f.assemble.mockClear();
    expect((await history(f)).deliveryProgress).toMatchObject({ canRetry: false, awaitingCompletion: fault !== "missing", ...(fault === "post-expiry" ? { blockedReason: expect.stringMatching(/evidence cannot be finalized/i) } : {}) });
    expect((await f.service.retryDelivery(owner, { id: sent.id })).status).toBe("completing");
    expect(f.assemble).not.toHaveBeenCalled();
    expect(f.notify).toHaveBeenCalledTimes(calls);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.state().requests[0]).toMatchObject({ completed: null, audit: null });
    expect(f.state().deliveries.every(d => d.kind === "invitation")).toBe(true);
    expect(f.state().events.filter(e => e.type === "completed")).toHaveLength(0);
  });

  it("computes progress per actor from the existing delivery read, without leaking it to read-only company or Team actors", async () => {
    const permissions = {
      scope: vi.fn(async () => true),
      applications: vi.fn(async () => ({ claimsDesk: true, workspace: true, workspaceAdmin: false, companyOwner: false })),
      resource: vi.fn(async () => {}),
    };
    const f = await fixture({ dependencies: { permissions } });
    const companyOwner = { ...owner, user: { ...owner.user, avowGoogleVerified: true as const } };
    const teammate = { user: { id: 71, role: "user", avowGoogleVerified: true as const }, req: { headers: {} } };
    await f.service.send(companyOwner, f.sendInput);
    const deliveries = vi.spyOn(f.repo, "deliveries");
    const before = copy(f.state()), calls = f.notify.mock.calls.length;
    for (const context of [companyOwner, teammate, { ...admin, user: { ...admin.user, avowGoogleVerified: true as const } }, companyOwner]) {
      deliveries.mockClear();
      const dto = (await f.service.requests(context, { documentId: f.doc.id }))[0];
      expect(deliveries).toHaveBeenCalledTimes(1);
      expect(deliveries).toHaveBeenCalledWith(dto.id);
      if (context.user.id === owner.user.id) expect(dto).toMatchObject({ canWrite: true, readOnly: false, deliveryProgress: { canRetry: false, awaitingCompletion: false, destinations: [expect.objectContaining({ recipientId: "r0", status: "accepted", email: "signer0@example.test" })] } });
      else {
        expect(dto).toMatchObject({ canWrite: false, readOnly: true });
        expect(dto).not.toHaveProperty("deliveryProgress");
      }
      expect(JSON.stringify(dto)).not.toMatch(/tokenEncrypted|tokenHash|storageKey/);
    }
    permissions.scope.mockResolvedValue(false);
    deliveries.mockClear();
    const team = await f.service.teamRequest({ user: { id: 71, role: "user" } }, { id: f.state().requests[0].id });
    expect(team).not.toHaveProperty("deliveryProgress");
    expect(deliveries).not.toHaveBeenCalled();
    expect((await history(f, admin)).deliveryProgress).toBeDefined();
    expect(f.state()).toEqual(before);
    expect(f.notify).toHaveBeenCalledTimes(calls);
  });

  it("reports the frozen requesting account and effective corrected recipient email rather than changed profiles or snapshot recipient addresses", async () => {
    const f = await fixture();
    const lookup = vi.spyOn(f.repo, "ownerEmail").mockResolvedValue("requesting.admin@example.test");
    f.notify.mockRejectedValueOnce(new Error("synthetic initial invitation rejection"));
    const sent = await f.service.send(admin, f.sendInput), frozen = copy(f.state().requests[0].snapshot);
    lookup.mockResolvedValue("changed.account@example.test");
    await f.service.correctRecipient(admin, { id: sent.id, recipientId: "r0", expectedName: "Signer 0", expectedEmail: "signer0@example.test", invitationAttempts: 1, name: "Corrected Signer", email: "corrected@example.test", confirmSamePerson: true });
    await f.service.submit(access, f.submit("r0", { signature0: "Corrected Signer" }));
    lookup.mockClear();
    const dto = await history(f, admin);
    expect(dto.deliveryProgress).toEqual({ canRetry: false, awaitingCompletion: false, destinations: [
      { recipientId: "r0", kind: "invitation", status: "accepted", attempts: 2, lastAttemptAt: f.now(), email: "corrected@example.test", name: "Corrected Signer" },
      { recipientId: "r0", kind: "completion", status: "accepted", attempts: 1, lastAttemptAt: f.now(), email: "corrected@example.test", name: "Corrected Signer" },
      { recipientId: "sender", kind: "sender_completion", status: "accepted", attempts: 1, lastAttemptAt: f.now(), email: "requesting.admin@example.test" },
    ] });
    expect(lookup).not.toHaveBeenCalled();
    expect(f.state().requests[0].snapshot).toEqual(frozen);
    expect(f.state().requests[0].ownerUserId).toBe(owner.user.id);
    expect(f.notify.mock.calls.filter(([m]) => m.pdfAttachment).map(([m]) => m.to).sort()).toEqual(["corrected@example.test", "requesting.admin@example.test"]);
  });

  it.each(["pending", "failed"] as const)("offers owner retry for a completed %s destination and sends only that copy with the retained artifact", async status => {
    const f = await fixture();
    const sent = await f.service.send(owner, f.sendInput);
    const patchDelivery = f.repo.patchDelivery.bind(f.repo);
    let faults = 0;
    const persistence = vi.spyOn(f.repo, "patchDelivery").mockImplementation(async (id, patch) => {
      const delivery = f.state().deliveries.find(d => d.id === id)!;
      if (status === "pending" && faults < 2 && delivery.kind === "completion" && ["uncertain", "failed"].includes(patch.status!)) {
        faults++;
        throw new Error("synthetic claim and failure persistence unavailable");
      }
      return patchDelivery(id, patch);
    });
    if (status === "failed") f.notify.mockRejectedValueOnce(new Error("synthetic completion rejection"));
    await f.service.submit(access, f.submit("r0"));
    persistence.mockRestore();
    expect(faults).toBe(status === "pending" ? 2 : 0);
    expect(f.state().deliveries.find(d => d.kind === "completion")!.status).toBe(status);
    expect(f.state().deliveries.find(d => d.kind === "sender_completion")!.status).toBe("accepted");
    const dto = await history(f), evidence = copy(f.state().submissions), retained = copy(f.state().requests[0]);
    expect(dto).toMatchObject({ status: "completed", deliveryProgress: { canRetry: true, awaitingCompletion: false, destinations: expect.arrayContaining([expect.objectContaining({ recipientId: "r0", kind: "completion", status })]) } });
    f.notify.mockClear();
    expect((await f.service.retryDelivery(owner, { id: sent.id })).deliveryProgress?.canRetry).toBe(false);
    expect(f.notify).toHaveBeenCalledTimes(1);
    expect(f.notify.mock.calls[0][0]).toMatchObject({ to: "signer0@example.test", pdfAttachment: { bytes: f.sealed } });
    expect(f.state().submissions).toEqual(evidence);
    expect(f.state().requests[0]).toEqual(retained);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it.each(["accepted", "uncertain"] as const)("does not offer retry or duplicate mail when completed destinations are all %s/accepted", async status => {
    const f = await fixture();
    const sent = await f.service.send(owner, f.sendInput);
    if (status === "uncertain") f.notify.mockRejectedValueOnce(Object.assign(new Error("synthetic provider ambiguity"), { deliveryUncertain: true }));
    await f.service.submit(access, f.submit("r0"));
    expect((await history(f)).deliveryProgress).toMatchObject({ canRetry: false, awaitingCompletion: false, destinations: expect.arrayContaining([expect.objectContaining({ kind: "completion", status })]) });
    const before = copy(f.state()), calls = f.notify.mock.calls.length;
    await f.service.retryDelivery(owner, { id: sent.id });
    expect(f.state()).toEqual(before);
    expect(f.notify).toHaveBeenCalledTimes(calls);
    expect(f.assemble).toHaveBeenCalledTimes(1);
  });

  it("does not offer or dispatch retry for revoked requests, revoked recipients or ineligible sequential destinations", async () => {
    const f = await fixture({ orders: [1, 2] });
    const sent = await f.service.send(owner, f.sendInput);
    await f.repo.insertDelivery({ ...copy(f.state().deliveries[0]), id: randomUUID(), recipientId: "r1", status: "failed", attempts: 0, messageId: null, lastAttemptAt: null });
    const before = copy(f.state()), calls = f.notify.mock.calls.length;
    expect((await history(f)).deliveryProgress?.canRetry).toBe(false);
    await f.service.retryDelivery(owner, { id: sent.id });
    expect(f.state()).toEqual(before);
    expect(f.notify).toHaveBeenCalledTimes(calls);
    f.state().deliveries[0].status = "failed";
    f.state().recipients[0].revokedAt = f.now();
    expect((await history(f)).deliveryProgress?.canRetry).toBe(false);
    await f.service.retryDelivery(owner, { id: sent.id });
    expect(f.notify).toHaveBeenCalledTimes(calls);
    for (const status of ["voided", "declined"] as const) {
      f.state().requests[0].status = status;
      expect((await history(f)).deliveryProgress?.canRetry).toBe(false);
      await expect(f.service.retryDelivery(owner, { id: sent.id })).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(f.notify).toHaveBeenCalledTimes(calls);
    const completed = await fixture();
    const completedSent = await completed.service.send(owner, completed.sendInput);
    completed.notify.mockRejectedValueOnce(new Error("synthetic rejected signer completion"));
    await completed.service.submit(access, completed.submit("r0"));
    completed.state().recipients[0].revokedAt = completed.now();
    expect(completed.state().deliveries.find(d => d.kind === "completion")!.status).toBe("failed");
    expect(completed.state().deliveries.find(d => d.kind === "sender_completion")!.status).toBe("accepted");
    expect((await history(completed)).deliveryProgress?.canRetry).toBe(false);
    const completedBefore = copy(completed.state()), completedCalls = completed.notify.mock.calls.length;
    await completed.service.retryDelivery(owner, { id: completedSent.id });
    expect(completed.notify).toHaveBeenCalledTimes(completedCalls);
    expect(completed.state()).toEqual(completedBefore);
  });

  it("explains the over-20-MB attachment block and never repeats notify or reseals on owner retry", async () => {
    const f = await fixture({ cc: true });
    const large = Buffer.alloc(20 * 1024 * 1024 + 1, 32);
    large.write("%PDF-");
    f.assemble.mockResolvedValueOnce({ bytes: large, pages: 2, sha256: sha256(large), certificateFingerprint: "a".repeat(64) });
    const sent = await f.service.send(owner, f.sendInput);
    await f.service.submit(access, f.submit("r0"));
    const dto = await history(f), evidence = copy(f.state().submissions), retained = copy(f.state().requests[0]);
    expect(dto.deliveryProgress).toMatchObject({ canRetry: false, awaitingCompletion: false, blockedReason: expect.stringMatching(/20 MB.*Download/i) });
    expect(dto.deliveryProgress!.destinations.filter(d => d.kind !== "invitation")).toHaveLength(3);
    expect(dto.deliveryProgress!.destinations.filter(d => d.kind !== "invitation").every(d => d.status === "failed")).toBe(true);
    const calls = f.notify.mock.calls.length;
    expect(calls).toBe(1);
    await Promise.all([f.service.retryDelivery(owner, { id: sent.id }), f.service.retryDelivery(owner, { id: sent.id })]);
    expect(f.notify).toHaveBeenCalledTimes(calls);
    expect(f.assemble).toHaveBeenCalledTimes(1);
    expect(f.state().submissions).toEqual(evidence);
    expect(f.state().requests[0]).toEqual(retained);
    expect((await history(f)).deliveryProgress).toMatchObject({ canRetry: false, blockedReason: dto.deliveryProgress!.blockedReason });
    expect((await f.service.ownerArtifact(owner, { id: sent.id, kind: "completed" })).bytes.equals(large)).toBe(true);
  });
});
