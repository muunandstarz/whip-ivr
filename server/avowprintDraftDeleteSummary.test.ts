import { beforeEach, describe, expect, it, vi } from "vitest";
// Synthetic legacy entitlement: isolate old lifecycle/SQL contracts from live
// application membership storage. Production authorization is never bypassed.
vi.mock("./avowWorkspaceAccess", () => ({
  getApplicationAccess: async () => ({ claimsDesk: true, workspace: false, workspaceAdmin: false, companyOwner: false }),
  assertClaimsAccess: async () => undefined,
  getWorkspaceDocumentScope: async () => false,
  checkAvowResourceAccess: async () => undefined,
}));
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  emptyAttachments,
  initialTLDraft,
  type AvowSummary,
} from "../shared/avowprint";
import {
  avowAssets,
  avowDocuments,
  avowEvents,
  avowVersions,
  type AvowAssetRow,
  type AvowDocumentRow,
  type AvowEventRow,
  type AvowVersionRow,
} from "../drizzle/avowprintSchema";
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import {
  createAvowPrintService,
  type AvowContext,
  type AvowRepository,
} from "./avowprintService";

const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
const NOW = 1_800_000_000_000;
const owner = (id = 7, role = "user"): AvowContext => ({
  user: { id, role, handlerProfileId: null },
});
const dialect = new MySqlDialect();
function document(
  id = "synthetic-draft",
  kind: AvowDocumentRow["kind"] = "standalone",
  ownerUserId = 7
): AvowDocumentRow {
  return {
    id,
    avowId: `AVOW-${id}`,
    ownerUserId,
    kind,
    title: "Synthetic draft",
    claimNumber: "LOCAL-ONLY",
    revision: 4,
    currentVersionId: null,
    createdAt: NOW - 100,
    updatedAt: NOW,
    draft: {
      tl: kind === "total_loss" ? initialTLDraft("2026-12-01") : null,
      recipients: [
        {
          id: "private",
          name: "Synthetic signer",
          email: "private@example.test",
          role: "signer",
          order: 1,
          authentication: "email",
        },
      ],
      fields: [],
      routing: "sequential",
      attachments: emptyAttachments(),
    },
  };
}
function backend(kind: AvowDocumentRow["kind"] = "standalone") {
  const doc = document("synthetic-draft", kind);
  const state = {
    docs: [doc],
    assets: [] as AvowAssetRow[],
    versions: [] as AvowVersionRow[],
    events: [] as AvowEventRow[],
    requests: [] as {
      documentId: string;
      ownerUserId: number;
      status: string;
      versionId: string;
      expiresAt: number;
    }[],
  };
  const forbidden = vi.fn(async () => {
    throw new Error("No mutation/storage/provider allowed in summary tests");
  });
  const repo: AvowRepository = {
    document: vi.fn(async (id, actor) =>
      state.docs.find(
        d =>
          d.id === id && (d.ownerUserId === actor.id || actor.role === "admin")
      )
    ),
    documents: vi.fn(async (actor, filter) =>
      state.docs.filter(
        d =>
          d.ownerUserId === actor.id &&
          (!filter.kind || filter.kind === d.kind) &&
          !state.events.some(
            e => e.documentId === d.id && e.type === "draft_deleted"
          )
      )
    ),
    listSigningRequests: vi.fn(async () => []),
    hasSigningRequests: vi.fn(async id =>
      state.requests.some(r => r.documentId === id)
    ),
    listDraftDeletionEligibility: vi.fn(async (ids, actor) =>
      state.docs
        .filter(d => ids.includes(d.id) && d.ownerUserId === actor.id)
        .map(d => ({
          documentId: d.id,
          canDeleteDraft:
            !state.requests.some(r => r.documentId === d.id) &&
            !state.events.some(
              e =>
                e.documentId === d.id &&
                e.type === "draft_deleted"
            ),
        }))
    ),
    listCompletedRequests: vi.fn(async () => []),
    assets: vi.fn(async id => state.assets.filter(a => a.documentId === id)),
    versions: vi.fn(async id =>
      state.versions.filter(v => v.documentId === id)
    ),
    events: vi.fn(async id => state.events.filter(e => e.documentId === id)),
    artifact: forbidden,
    insertDocument: forbidden,
    insertAssets: forbidden,
    insertVersion: forbidden,
    event: forbidden,
    cas: forbidden,
    transaction: forbidden,
  };
  const service = createAvowPrintService({
    repository: async () => repo,
    put: forbidden,
    read: forbidden,
    render: forbidden,
    secret: () => {
      throw new Error("No artifact access");
    },
    now: () => NOW,
  });
  function event(type: string) {
    state.events.push({
      id: `event-${type}`,
      documentId: doc.id,
      type,
      description: "Synthetic history",
      actorUserId: 99,
      actorName: null,
      occurredAt: NOW - 50,
    });
  }
  function version() {
    state.versions.push({
      id: "retained-preview",
      documentId: doc.id,
      number: 1,
      revision: 2,
      filename: "synthetic.pdf",
      mimeType: "application/pdf",
      size: 1,
      pages: 1,
      sha256: "0".repeat(64),
      storageKey: "avowprint-private/never-read",
      inputSha256: "1".repeat(64),
      createdByUserId: 7,
      createdAt: NOW - 60,
      manifest: {
        build: "synthetic",
        draft: doc.draft,
        title: doc.title,
        claimNumber: doc.claimNumber,
        kind,
        sourceRevision: 1,
        attachments: [],
        suggestedFields: [],
      },
    });
  }
  return { doc, state, repo, service, forbidden, event, version };
}
beforeEach(() => {
  process.env.DATABASE_URL = "";
  vi.clearAllMocks();
});

describe.each(["total_loss", "standalone"] as const)(
  "personal %s deletion capability",
  kind => {
    it("advertises only an owned never-requested draft in one scalar batch, without detail reads or writes", async () => {
      const b = backend(kind);
      b.state.docs.push(document("second", kind), document("foreign", kind, 8));
      b.event("created");
      b.event("draft_saved");
      b.event("assets_uploaded");
      b.state.assets.push({
        id: "retained-original",
        documentId: b.doc.id,
        slot: kind === "standalone" ? "document" : "ccc",
        filename: "synthetic.pdf",
        mimeType: "application/pdf",
        size: 1,
        pages: 1,
        sha256: "0".repeat(64),
        storageKey: "avowprint-private/never-read",
        createdByUserId: 7,
        createdAt: NOW,
      });
      b.state.versions.push({ documentId: "unrelated" } as AvowVersionRow);
      b.state.requests.push({
        documentId: "unrelated",
        ownerUserId: 7,
        status: "completed",
        versionId: "old",
        expiresAt: NOW - 1,
      });
      const rows: AvowSummary[] = await b.service.list(owner(), {
        kind,
        scope: "my_files",
      });
      expect(rows.map(r => [r.id, r.canDeleteDraft])).toEqual([
        [b.doc.id, true],
        ["second", true],
      ]);
      expect(b.repo.listDraftDeletionEligibility).toHaveBeenCalledOnce();
      expect(b.repo.listDraftDeletionEligibility).toHaveBeenCalledWith(
        [b.doc.id, "second"],
        owner().user
      );
      expect(b.repo.listSigningRequests).toHaveBeenCalledOnce();
      expect(b.repo.listSigningRequests).toHaveBeenCalledWith(
        [b.doc.id, "second"],
        owner().user
      );
      for (const read of [
        b.repo.assets,
        b.repo.versions,
        b.repo.events,
        b.repo.hasSigningRequests,
      ])
        expect(read).not.toHaveBeenCalled();
      for (const forbidden of [
        "draft",
        "recipients",
        "private@example.test",
        "assets",
        "storageKey",
        "avowprint-private",
        "snapshot",
        "manifest",
        "token",
      ])
        expect(JSON.stringify(rows)).not.toContain(
          forbidden === "draft" ? '"draft":' : forbidden
        );
      expect(b.forbidden).not.toHaveBeenCalled();
      expect(
        (await b.service.get(owner(), { id: b.doc.id })).canDeleteDraft
      ).toBe(true);
    });
    it.each([
      "current-pointer",
      "retained-version",
      "frozen-event",
      "generated-then-reset",
      "failed-render",
      "send-blocked-before-request",
    ])("allows an unsent file in list and detail after %s", async history => {
      const b = backend(kind);
      if (history === "current-pointer")
        b.doc.currentVersionId = "current-preview";
      if (["retained-version", "generated-then-reset"].includes(history))
        b.version();
      if (["frozen-event", "generated-then-reset"].includes(history))
        b.event("version_frozen");
      if (history === "failed-render") b.event("render_failed");
      if (history === "send-blocked-before-request") {
        b.version();
        b.doc.currentVersionId = "retained-preview";
        b.event("version_frozen");
        b.event("send_blocked");
      }
      const [row] = await b.service.list(owner());
      expect(row.canDeleteDraft).toBe(true);
      expect(row.status).toBe(
        b.doc.currentVersionId ? "preview_ready" : "draft"
      );
      expect(
        (await b.service.get(owner(), { id: b.doc.id })).canDeleteDraft
      ).toBe(true);
      expect(b.forbidden).not.toHaveBeenCalled();
    });
    it.each(["active", "completing", "completed", "declined", "voided"])(
      "denies old/expired %s requests for any request owner even when personal signing metadata is empty",
      async status => {
        const b = backend(kind);
        for (const requestOwner of [7, 99]) {
          b.state.requests = [
            {
              documentId: b.doc.id,
              ownerUserId: requestOwner,
              status,
              versionId: "historical-version",
              expiresAt: NOW - 1,
            },
          ];
          const [row] = await b.service.list(owner());
          expect(row.canDeleteDraft).toBe(false);
          expect(row.signing).toEqual({ awaitingSignatures: false });
          expect(
            (await b.service.get(owner(), { id: b.doc.id })).canDeleteDraft
          ).toBe(false);
        }
        expect(b.forbidden).not.toHaveBeenCalled();
      }
    );
    it("hides tombstones and never advertises deletion even if a legacy list returns a tombstoned row", async () => {
      const b = backend(kind);
      b.event("draft_deleted");
      expect(await b.service.list(owner())).toEqual([]);
      expect(b.repo.listDraftDeletionEligibility).not.toHaveBeenCalled();
      vi.mocked(b.repo.documents).mockResolvedValue([b.doc]);
      expect((await b.service.list(owner()))[0].canDeleteDraft).toBe(false);
      await expect(
        b.service.get(owner(), { id: b.doc.id })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(b.forbidden).not.toHaveBeenCalled();
    });
  }
);

describe("summary capability adapter and scope boundaries", () => {
  it.each(["listDraftDeletionEligibility", "hasSigningRequests"] as const)(
    "fails closed without %s, without falling back to N+1 history reads",
    async capability => {
      const b = backend();
      delete b.repo[capability];
      const [row] = await b.service.list(owner());
      expect(row.canDeleteDraft).toBe(false);
      for (const read of [b.repo.assets, b.repo.versions, b.repo.events])
        expect(read).not.toHaveBeenCalled();
      expect(b.forbidden).not.toHaveBeenCalled();
    }
  );
  it("does not depend on optional personal signing metadata, nor trust missing or nonboolean eligibility", async () => {
    const b = backend();
    delete b.repo.listSigningRequests;
    const [row] = await b.service.list(owner());
    expect(row.canDeleteDraft).toBe(true);
    expect(row).not.toHaveProperty("signing");
    vi.mocked(b.repo.listDraftDeletionEligibility!).mockResolvedValueOnce([]);
    expect((await b.service.list(owner()))[0].canDeleteDraft).toBe(false);
    vi.mocked(b.repo.listDraftDeletionEligibility!).mockResolvedValueOnce([
      { documentId: b.doc.id, canDeleteDraft: "true" as unknown as boolean },
    ]);
    expect((await b.service.list(owner()))[0].canDeleteDraft).toBe(false);
  });
  it("keeps native admins personal and guards ownership even against incorrect adapter grants", async () => {
    const b = backend();
    const admin = owner(10, "admin");
    expect(await b.service.list(admin)).toEqual([]);
    expect(b.repo.listDraftDeletionEligibility).not.toHaveBeenCalled();
    const own = document("admin-owned", "standalone", 10);
    b.state.docs.push(own);
    expect((await b.service.list(admin))[0]).toMatchObject({
      id: own.id,
      canDeleteDraft: true,
    });
    vi.mocked(b.repo.documents).mockResolvedValue([b.doc, own]);
    own.currentVersionId = "current";
    vi.mocked(b.repo.listDraftDeletionEligibility!).mockResolvedValue([
      { documentId: b.doc.id, canDeleteDraft: true },
      { documentId: own.id, canDeleteDraft: true },
    ]);
    expect((await b.service.list(admin)).map(r => r.canDeleteDraft)).toEqual([
      false,
      true,
    ]);
  });
  it("does not expose delete capability or sensitive data on team completed rows, even for an owned source", async () => {
    const b = backend();
    vi.mocked(b.repo.listCompletedRequests!).mockResolvedValue([
      {
        id: "completed-request",
        documentId: b.doc.id,
        avowId: b.doc.avowId,
        kind: b.doc.kind,
        title: b.doc.title,
        claimNumber: null,
        ownerName: "Synthetic handler",
        versionNumber: 1,
        createdAt: NOW - 100,
        completedAt: NOW,
        hasCompleted: true,
        hasAudit: true,
        canDeleteDraft: true,
        snapshot: b.doc.draft,
        token: "private-token",
        storageKey: "avowprint-private/never-read",
      } as any,
    ]);
    const [row] = await b.service.list(owner(), { scope: "team_completed" });
    expect(row.viewOnly).toBe(true);
    expect(row).not.toHaveProperty("canDeleteDraft");
    for (const key of [
      "draft",
      "documentId",
      "snapshot",
      "token",
      "storageKey",
      "recipients",
    ])
      expect(row).not.toHaveProperty(key);
    expect(JSON.stringify(row)).not.toContain("private@example.test");
    expect(b.repo.documents).not.toHaveBeenCalled();
    expect(b.repo.listDraftDeletionEligibility).not.toHaveBeenCalled();
    expect(b.forbidden).not.toHaveBeenCalled();
  });
  it("surfaces eligibility query failure without inventing a grant or invoking fallback reads", async () => {
    const b = backend();
    vi.mocked(b.repo.listDraftDeletionEligibility!).mockRejectedValueOnce(
      new Error("synthetic eligibility unavailable")
    );
    await expect(b.service.list(owner())).rejects.toThrow(
      "synthetic eligibility unavailable"
    );
    for (const read of [
      b.repo.assets,
      b.repo.versions,
      b.repo.events,
      b.repo.hasSigningRequests,
    ])
      expect(read).not.toHaveBeenCalled();
    expect(b.forbidden).not.toHaveBeenCalled();
  });
});

describe("production deletion eligibility query contract (synthetic DB only)", () => {
  it.each([owner(), owner(10, "admin")])(
    "projects only document ID and boolean in one owner-scoped batch with request/tombstone EXISTS checks %#",
    async context => {
      const docs = [
        document("one", "standalone", context.user!.id),
        document("two", "standalone", context.user!.id),
      ];
      const calls: { fields: any; table?: unknown; where?: any }[] = [];
      const select = vi.fn(fields => {
        const call: (typeof calls)[number] = { fields };
        calls.push(call);
        const builder: any = {
          from: (table: unknown) => {
            call.table = table;
            return builder;
          },
          innerJoin: () => builder,
          where: (where: any) => {
            call.where = where;
            return builder;
          },
          orderBy: () => builder,
          then: (resolve: any, reject: any) =>
            Promise.resolve(
              !fields
                ? docs
                : fields.canDeleteDraft
                  ? [
                      { documentId: "one", canDeleteDraft: true },
                      { documentId: "two", canDeleteDraft: false },
                    ]
                  : []
            ).then(resolve, reject),
        };
        return builder;
      });
      const write = vi.fn(() => {
        throw new Error("Read-only list");
      });
      mocks.getDb.mockResolvedValue({
        select,
        insert: write,
        update: write,
        delete: write,
        transaction: write,
      });
      const rows = await createAvowPrintService().list(context);
      expect(rows.map(r => r.canDeleteDraft)).toEqual([true, false]);
      expect(select).toHaveBeenCalledTimes(3); // documents, one eligibility batch, signing metadata
      const eligibility = calls.filter(c => c.fields?.canDeleteDraft);
      expect(eligibility).toHaveLength(1);
      const call = eligibility[0];
      expect(call.table).toBe(avowDocuments);
      expect(Object.keys(call.fields).sort()).toEqual([
        "canDeleteDraft",
        "documentId",
      ]);
      expect(call.fields.documentId).toBe(avowDocuments.id);
      const where = dialect.sqlToQuery(call.where);
      expect(where.sql).toContain("`avowprint_documents`.`id` in (?, ?)");
      expect(where.sql).toContain("`avowprint_documents`.`owner_user_id` = ?");
      expect(where.params).toEqual(["one", "two", context.user!.id]);
      const expression = dialect.sqlToQuery(call.fields.canDeleteDraft);
      expect(expression.sql.match(/not exists/g)).toHaveLength(2);
      for (const table of ["signing_requests", "events"])
        expect(expression.sql).toContain(
          `\`avowprint_${table}\`.\`document_id\` = \`avowprint_documents\`.\`id\``
        );
      expect(expression.sql).toContain("`type` = 'draft_deleted'");
      for (const forbidden of [
        "current_version_id",
        "avowprint_versions",
        "version_frozen",
        "owner_user_id",
        "status",
        "version_id",
        "snapshot",
        "manifest",
        "storage_key",
        "assets",
      ])
        expect(expression.sql).not.toContain(
          forbidden === "version_id" ? "`version_id`" : forbidden
        );
      expect(call.fields.canDeleteDraft.decoder.mapFromDriverValue(0)).toBe(
        false
      );
      expect(call.fields.canDeleteDraft.decoder.mapFromDriverValue(1)).toBe(
        true
      );
      expect(
        calls.every(
          c => c.table === avowDocuments || c.table === avowSigningRequests
        )
      ).toBe(true);
      for (const forbidden of [
        avowDocuments.draft,
        avowSigningRequests.snapshot,
        avowVersions.manifest,
        avowAssets.storageKey,
        avowEvents.description,
      ])
        expect(Object.values(call.fields)).not.toContain(forbidden);
      expect(write).not.toHaveBeenCalled();
    }
  );
});
