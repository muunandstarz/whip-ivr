import { describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { createAvowPrintSigningService, type AvowSigningRepository } from "./avowprintSigningService";
import { encryptAvowBytes, sha256, type AvowContext, type AvowPermissionPolicy } from "./avowprintService";
import type { AvowSigningRequestRow, AvowSigningRecipientRow } from "../drizzle/avowprintSigningSchema";

const ID = "10000000-0000-4000-8000-000000000001";
const DOC = "10000000-0000-4000-8000-000000000002";
const SOURCE = "10000000-0000-4000-8000-000000000003";
const NOW = 1_800_000_000_000;
const secret = "isolated-team-reader-test-master-secret";
const staff: AvowContext = { user: { id: 41, role: "user", email: "staff@example.test" }, req: { headers: {} } };
function fixture(status: AvowSigningRequestRow["status"] = "active") {
  const bytes = Buffer.from("%PDF-1.7\nimmutable synthetic sent original\n%%EOF\n");
  const frozen = [
    { id: "first", name: "Earlier signer", email: "earlier@example.test", role: "signer" as const, order: 1, authentication: "email" as const },
    { id: "second", name: "Current signer", email: "current@example.test", role: "signer" as const, order: 2, authentication: "email" as const },
    { id: "later", name: "Later signer", email: "later@example.test", role: "signer" as const, order: 3, authentication: "email" as const },
  ];
  const row = {
    id: ID, documentId: DOC, versionId: SOURCE, ownerUserId: 7, status,
    keyId: "private-seal-id", createdAt: NOW - 10000, expiresAt: NOW + 10000,
    completedAt: null, completed: null, audit: null, certificateFingerprint: null,
    snapshot: { avowId: "AVOW-SYNTHETIC", title: "Frozen sent title", claimNumber: "LOCAL-123",
      routing: "sequential", senderEmail: "owner@example.test", consent: { text: "private consent", version: "test", sha256: "private-consent-hash" }, fields: [{ secret: "private-fields" }], recipients: frozen,
      source: { id: SOURCE, number: 2, filename: "exact-sent.pdf", mimeType: "application/pdf", storageKey: "avowprint-private/sent.avowenc", sha256: sha256(bytes), size: bytes.length, manifest: { kind: "standalone", draft: { secret: "private-draft" } } },
    },
  } as unknown as AvowSigningRequestRow;
  const recipients = frozen.map((r, i) => ({ id: `private-row-${i}`, requestId: ID, recipientId: r.id, revokedAt: null,
    tokenHash: "private-token-hash", tokenEncrypted: "private-encrypted-token", signer: { ...r, status: i === 0 ? "signed" : i === 1 ? "viewed" : "waiting", delivery: i < 2 ? "accepted" : undefined,
      ...(i === 0 ? { signedAt: NOW - 5000 } : i === 1 ? { invitedAt: NOW - 3000, viewedAt: NOW - 1000, name: "Corrected signer", email: "corrected@example.test" } : {}),
      resend: { allowed: true }, correction: { allowed: true }, deliveryError: "private provider detail", arbitrarySecret: "private-signer-extra" } })) as unknown as AvowSigningRecipientRow[];
  const writes = { insertEvent: vi.fn(), patchRequest: vi.fn(), patchRecipient: vi.fn(), patchDelivery: vi.fn(), insertSubmission: vi.fn() };
  const repo = { request: vi.fn(async () => row), recipients: vi.fn(async () => recipients), document: vi.fn(), version: vi.fn(), events: vi.fn(), submissions: vi.fn(), deliveries: vi.fn(), key: vi.fn(), ...writes,
    transaction: vi.fn(async (fn: (tx: AvowSigningRepository) => unknown) => fn(repo as unknown as AvowSigningRepository)),
  };
  const policy: AvowPermissionPolicy = { applications: vi.fn(async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false })), scope: vi.fn(async () => false), resource: vi.fn(async () => undefined) };
  const encrypted = encryptAvowBytes(bytes, SOURCE, secret);
  const read = vi.fn(async () => encrypted);
  const notify = vi.fn(), put = vi.fn(), assemble = vi.fn();
  const repository = vi.fn(async () => repo as unknown as AvowSigningRepository);
  const service = createAvowPrintSigningService({ repository, permissions: policy, read, secret: () => secret, now: () => NOW, notify, put, assemble });
  const unchanged = () => {
    Object.values(writes).forEach(fn => expect(fn).not.toHaveBeenCalled());
    [repo.document, repo.version, repo.events, repo.submissions, repo.deliveries, repo.key, notify, put, assemble].forEach(fn => expect(fn).not.toHaveBeenCalled());
  };
  return { service, repository, repo, policy, read, row, recipients, bytes, encrypted, unchanged };
}

describe("Claims staff read-only team signing", () => {
  it.each([staff, { user: { id: 9, role: "admin" }, req: { headers: {} } }, { user: { id: 7, role: "user" }, req: { headers: {} } }])("returns cross-owner whitelist and recorded signer progress only %#", async ctx => {
    const f = fixture();
    const result = await f.service.teamRequest(ctx, { id: ID });
    expect(result).toMatchObject({ title: "Frozen sent title", versionNumber: 2, readOnly: true, canWrite: false, nextRecipientIds: ["second"], sourceUrl: `/api/avowprint/requests/${ID}/source` });
    expect(result.recipients[0]).toMatchObject({ status: "signed", signedAt: NOW - 5000 });
    expect(result.recipients[1]).toMatchObject({ name: "Corrected signer", email: "corrected@example.test", status: "viewed", viewedAt: NOW - 1000 });
    expect(result.recipients[2].status).toBe("waiting");
    for (const forbidden of ["snapshot", "documentId", "versionId", "ownerUserId", "storageKey", "keyId", "private-", "senderEmail", "resend", "correction", "fields", "events", "evidence", "token"]) expect(JSON.stringify(result)).not.toContain(forbidden);
    expect(f.policy.resource).toHaveBeenCalledWith(ctx.user, DOC, "read");
    f.unchanged();
  });
  it.each(["active", "completing", "completed", "declined", "voided"] as const)("reads retained %s requests without lifecycle changes", async status => {
    const f = fixture(status);
    const result = await f.service.teamRequest(staff, { id: ID });
    expect(result.status).toBe(status);
    expect(result.nextRecipientIds).toEqual(status === "active" ? ["second"] : []);
    expect(result.completedUrl).toBeUndefined();
    f.unchanged();
  });
  it("uses exact request snapshot source rather than a newer draft/version or signature assembly", async () => {
    const f = fixture();
    const before = structuredClone({ row: f.row, recipients: f.recipients });
    const source = await f.service.teamSource(staff, { id: ID });
    expect(Buffer.from(source.bytes)).toEqual(f.bytes);
    expect(source.sha256).toBe(sha256(f.bytes));
    expect(source.filename).toBe("exact-sent.pdf");
    expect(source.mimeType).toBe("application/pdf");
    expect(f.read).toHaveBeenCalledWith(f.row.snapshot.source.storageKey, f.bytes.length + 36);
    expect({ row: f.row, recipients: f.recipients }).toEqual(before);
    expect(f.policy.resource).toHaveBeenCalledTimes(2);
    f.unchanged();
  });
  it.each(["hash", "encryption", "size", "namespace"])("releases no bytes when frozen %s verification fails", async failure => {
    const f = fixture();
    if (failure === "hash") f.row.snapshot.source.sha256 = "0".repeat(64);
    if (failure === "encryption") f.read.mockResolvedValueOnce(Buffer.from("invalid encrypted container"));
    if (failure === "size") f.row.snapshot.source.size = 0;
    if (failure === "namespace") f.row.snapshot.source.storageKey = "public/source.pdf";
    await expect(f.service.teamSource(staff, { id: ID })).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    f.unchanged();
  });
  it("excludes company registry resources even for Claims owner/admin", async () => {
    for (const ctx of [staff, { user: { id: 7, role: "admin" } }]) {
      const f = fixture(); vi.mocked(f.policy.scope).mockResolvedValue(true);
      await expect(f.service.teamRequest(ctx, { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(f.service.teamSource(ctx, { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(f.repo.recipients).not.toHaveBeenCalled(); expect(f.read).not.toHaveBeenCalled(); f.unchanged();
    }
  });
  it("fails closed when company registry changes during source read", async () => {
    const f = fixture();
    f.read.mockImplementationOnce(async () => { vi.mocked(f.policy.scope).mockResolvedValue(true); return f.encrypted; });
    await expect(f.service.teamSource(staff, { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" }); f.unchanged();
  });
  it("rechecks Claims admission and resource access after reading source", async () => {
    const f = fixture();
    vi.mocked(f.policy.resource).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new TRPCError({ code: "FORBIDDEN" }));
    await expect(f.service.teamSource(staff, { id: ID })).rejects.toMatchObject({ code: "FORBIDDEN" }); f.unchanged();
  });
  it.each<AvowContext>([
    { user: null }, { user: null, req: { headers: { authorization: `Bearer ${"x".repeat(43)}` } } },
    { user: { id: 0 } }, { user: { id: 1.5 } }, { user: { id: 1, isCron: true } },
    { user: { id: 1, impersonating: true } }, { user: { id: 1, isImpersonating: true } },
    { user: { id: 1, role: "admin", handlerProfileId: 20 } }, { user: { id: 1, avowGoogleVerified: true } },
    { ...staff, req: { headers: { Cookie: "session=x; whip_handler_preview=1" } } },
    { ...staff, req: { headers: { "X-Impersonate-Handler-ID": "" } } },
  ])("denies invalid native contexts before persistence %#", async ctx => {
    const f = fixture();
    await expect(f.service.teamRequest(ctx, { id: ID })).rejects.toBeDefined();
    await expect(f.service.teamSource(ctx, { id: ID })).rejects.toBeDefined();
    expect(f.repository).not.toHaveBeenCalled(); f.unchanged();
  });
  it("denies workspace-only application admission and missing construction policy", async () => {
    const f = fixture(); vi.mocked(f.policy.applications).mockResolvedValue({ claimsDesk: false, workspace: true, workspaceAdmin: true, companyOwner: true });
    await expect(f.service.teamRequest(staff, { id: ID })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.repository).not.toHaveBeenCalled();
    const legacy = createAvowPrintSigningService({ repository: f.repository });
    await expect(legacy.teamSource(staff, { id: ID })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });
  it("does not turn team visibility into editable owner operations", async () => {
    const f = fixture();
    await f.service.teamRequest(staff, { id: ID });
    await expect(f.service.void(staff, { id: ID, reason: "synthetic" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.resendSigner(staff, { id: ID, recipientId: "second", invitationAttempts: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(f.service.retryDelivery(staff, { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(f.repo.patchRequest).not.toHaveBeenCalled(); expect(f.repo.patchRecipient).not.toHaveBeenCalled(); expect(f.repo.insertEvent).not.toHaveBeenCalled();
  });
  it("fails visibly rather than fabricating missing signer status", async () => {
    const f = fixture(); f.recipients.splice(1, 1);
    await expect(f.service.teamRequest(staff, { id: ID })).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" }); f.unchanged();
  });
  it("emits only existing completed artifact routes when retained artifacts exist", async () => {
    const f = fixture("completed");
    f.row.completed = { id: SOURCE, key: "private-completed-key", sha256: "a".repeat(64), size: 10 };
    f.row.audit = { id: SOURCE, key: "private-audit-key", sha256: "b".repeat(64), size: 10 };
    const result = await f.service.teamRequest(staff, { id: ID });
    expect(result.completedUrl).toBe(`/api/avowprint/requests/${ID}/completed`);
    expect(result.auditUrl).toBe(`/api/avowprint/requests/${ID}/audit`);
    expect(JSON.stringify(result)).not.toContain("private-"); f.unchanged();
  });
  it("never marks expired or revoked signers up next", async () => {
    const f = fixture(); f.row.expiresAt = NOW;
    expect((await f.service.teamRequest(staff, { id: ID })).nextRecipientIds).toEqual([]);
    f.row.expiresAt = NOW + 10000; f.recipients[1].revokedAt = NOW - 1;
    expect((await f.service.teamRequest(staff, { id: ID })).nextRecipientIds).toEqual([]); f.unchanged();
  });
  it("validates strict request IDs and hides missing requests", async () => {
    const f = fixture();
    await expect(f.service.teamRequest(staff, { id: "not-a-request" })).rejects.toBeDefined();
    expect(f.repository).not.toHaveBeenCalled();
    f.repo.request.mockResolvedValueOnce(undefined as any);
    await expect(f.service.teamSource(staff, { id: ID })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
