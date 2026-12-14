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
import { avowSigningRequests } from "../drizzle/avowprintSigningSchema";
import { emptyAttachments } from "../shared/avowprint";
import type { AvowDocumentRow } from "../drizzle/avowprintSchema";
import {
  createAvowPrintService,
  type AvowContext,
  type AvowListSigningRow,
  type AvowRepository,
} from "./avowprintService";

// All persistence is a synthetic in-memory query builder. Never connect to a DB.
const mocks = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: mocks.getDb }));
const NOW = 1_800_000_000_000;
const owner = (id = 1, role = "user"): AvowContext => ({
  user: { id, role, handlerProfileId: 99 },
});
const admin = (): AvowContext => ({
  user: { id: 10, role: "admin", handlerProfileId: null },
});
function document(
  id = "owned",
  userId = 1,
  versionId: string | null = null
): AvowDocumentRow {
  return {
    id,
    ownerUserId: userId,
    avowId: `AVOW-${id}`,
    kind: "standalone",
    title: `Synthetic ${id}`,
    claimNumber: "LOCAL-TEST",
    revision: 9,
    currentVersionId: versionId,
    draft: {
      tl: null,
      recipients: [],
      fields: [],
      routing: "sequential",
      attachments: emptyAttachments(),
    },
    createdAt: NOW - 500,
    updatedAt: NOW,
  };
}
function request(
  id: string,
  overrides: Partial<AvowListSigningRow> = {}
): AvowListSigningRow {
  return {
    id,
    documentId: "owned",
    versionId: `version-${id}`,
    versionNumber: 1,
    status: "active",
    createdAt: NOW - 400,
    expiresAt: NOW + 500,
    completedAt: null,
    hasCompleted: false,
    hasAudit: false,
    ...overrides,
  };
}
function backend(docs = [document()], rows: AvowListSigningRow[] = []) {
  const repo = {
    documents: vi.fn(async (actor, filter) =>
      docs.filter(
        d =>
          d.ownerUserId === actor.id &&
          (!filter.kind || filter.kind === d.kind) &&
          (!filter.query || d.title.includes(filter.query))
      )
    ),
    listSigningRequests: vi.fn(async () => rows),
  } satisfies Partial<AvowRepository>;
  const repository = vi.fn(async () => repo as unknown as AvowRepository);
  return {
    repo,
    repository,
    service: createAvowPrintService({ repository, now: () => NOW }),
  };
}
beforeEach(() => {
  process.env.DATABASE_URL = "";
  vi.clearAllMocks();
});

describe("AvowPrint personal library signing summaries", () => {
  it("uses exactly one batch for only personally listed IDs without N+1 lookups or writes", async () => {
    const b = backend([document(), document("second"), document("foreign", 2)]);
    const filter = { kind: "standalone" as const, query: "Synthetic" };
    const result = await b.service.list(owner(), filter);
    expect(result.map(d => d.id)).toEqual(["owned", "second"]);
    expect(b.repo.documents).toHaveBeenCalledTimes(1);
    expect(b.repo.documents).toHaveBeenCalledWith(owner().user, filter);
    expect(b.repo.listSigningRequests).toHaveBeenCalledTimes(1);
    expect(b.repo.listSigningRequests).toHaveBeenCalledWith(
      ["owned", "second"],
      owner().user
    );
    expect(result[0].signing).toEqual({ awaitingSignatures: false });
  });
  it("keeps a completed signed version after later drafts, declined and voided requests", async () => {
    const rows = [
      request("new-decline", {
        versionNumber: 3,
        status: "declined",
        createdAt: NOW - 100,
      }),
      request("old-complete", {
        status: "completed",
        completedAt: NOW - 300,
        hasCompleted: true,
        hasAudit: true,
      }),
      request("new-void", {
        versionNumber: 2,
        status: "voided",
        createdAt: NOW - 200,
      }),
    ];
    const b = backend([document()], rows);
    const [file] = await b.service.list(owner());
    expect(file.status).toBe("draft");
    expect(file.signing).toEqual({
      awaitingSignatures: false,
      latestRequest: {
        id: "new-decline",
        versionNumber: 3,
        status: "declined",
        createdAt: NOW - 100,
        expiresAt: NOW + 500,
        isCurrentVersion: false,
      },
      latestCompleted: {
        id: "old-complete",
        versionNumber: 1,
        completedAt: NOW - 300,
        completedUrl: "/api/avowprint/requests/old-complete/completed",
        auditUrl: "/api/avowprint/requests/old-complete/audit",
      },
    });
  });
  it("reports current-version identity without changing preview status and chooses the most recent completion", async () => {
    const b = backend(
      [document("owned", 1, "current")],
      [
        request("older", {
          status: "completed",
          completedAt: NOW - 50,
          hasCompleted: true,
        }),
        request("newer", {
          status: "completed",
          versionNumber: 2,
          createdAt: NOW - 200,
          completedAt: NOW - 10,
          hasCompleted: true,
        }),
        request("active", {
          versionId: "current",
          versionNumber: 3,
          createdAt: NOW - 100,
        }),
      ]
    );
    const [file] = await b.service.list(owner());
    expect(file.status).toBe("preview_ready");
    expect(file.signing?.awaitingSignatures).toBe(true);
    expect(file.signing?.latestRequest).toMatchObject({
      id: "active",
      isCurrentVersion: true,
      versionNumber: 3,
    });
    expect(file.signing?.latestCompleted?.id).toBe("newer");
  });
  it("does not call expired active, declined or voided requests pending", async () => {
    for (const row of [
      request("expired", { expiresAt: NOW }),
      request("declined", { status: "declined" }),
      request("voided", { status: "voided" }),
    ]) {
      const b = backend([document()], [row]);
      expect(
        (await b.service.list(owner()))[0].signing?.awaitingSignatures
      ).toBe(false);
    }
  });
  it.each([NOW - 1, NOW + 500])("keeps finalization pending with invitation expiry %s without completed artifacts", async expiresAt => {
    const b = backend([document()], [request("finalizing", { status: "completing", expiresAt })]);
    const [file] = await b.service.list(owner());
    expect(file.signing?.awaitingSignatures).toBe(true);
    expect(file.signing?.latestRequest?.status).toBe("completing");
    expect(file.signing?.latestCompleted).toBeUndefined();
  });
  it("returns only exact retained request endpoints, never snapshots, private keys, tokens, recipients or phantom artifacts", async () => {
    const unsafe = {
      ...request("signed /?#", {
        status: "completed",
        hasCompleted: true,
        hasAudit: true,
      }),
      snapshot: {
        recipients: [{ name: "Private signer", email: "private@example.test" }],
        source: { storageKey: "avowprint-private/secret" },
      },
      token: "secret-token",
      completed: { key: "avowprint-private/completed" },
    };
    const b = backend(
      [document()],
      [
        unsafe,
        request("outsider", {
          documentId: "foreign",
          status: "completed",
          hasCompleted: true,
        }),
      ]
    );
    const [file] = await b.service.list(owner());
    expect(file.signing?.latestCompleted?.completedUrl).toBe(
      "/api/avowprint/requests/signed%20%2F%3F%23/completed"
    );
    const serialized = JSON.stringify(file);
    for (const forbidden of [
      "storageKey",
      "avowprint-private",
      "secret-token",
      "recipients",
      "snapshot",
      "private@example.test",
      "outsider",
    ])
      expect(serialized).not.toContain(forbidden);
    const incomplete = backend(
      [document()],
      [
        request("not-complete", {
          status: "active",
          hasCompleted: true,
          hasAudit: true,
        }),
      ]
    );
    expect(
      (await incomplete.service.list(owner()))[0].signing?.latestCompleted
    ).toBeUndefined();
    const missing = backend(
      [document()],
      [request("complete-no-bytes", { status: "completed" })]
    );
    expect(
      (await missing.service.list(owner()))[0].signing?.latestCompleted
    ).toEqual({ id: "complete-no-bytes", versionNumber: 1 });
  });
  it("preserves personal LIST scope for native admins and skips empty batches", async () => {
    const b = backend([document("foreign", 1)]);
    expect(await b.service.list(admin())).toEqual([]);
    expect(b.repo.listSigningRequests).not.toHaveBeenCalled();
  });
  it("retains legacy adapters without inventing signing metadata and surfaces batch failure", async () => {
    const b = backend();
    delete (b.repo as Partial<AvowRepository>).listSigningRequests;
    expect((await b.service.list(owner()))[0]).not.toHaveProperty("signing");
    const broken = backend();
    broken.repo.listSigningRequests.mockRejectedValueOnce(
      new Error("mock batch failure")
    );
    await expect(broken.service.list(owner())).rejects.toThrow(
      "mock batch failure"
    );
  });
  it("rejects unauthenticated, impersonated, preview, cron and invalid identities before repository access", async () => {
    const b = backend();
    const invalid: AvowContext[] = [
      { user: null },
      owner(0),
      { user: { id: 1, impersonating: true } },
      { user: { id: 1, isImpersonating: true } },
      { user: { id: 1, isCron: true } },
      { user: { id: 10, role: "admin", handlerProfileId: 99 } },
      { ...owner(), req: { headers: { "X-Impersonate-Handler-ID": "" } } },
      {
        ...owner(),
        req: { headers: { cookie: "session=x; whip_handler_preview=1" } },
      },
      {
        ...owner(),
        req: { headers: { Cookie: "session=x; whip_handler_preview=1" } },
      },
    ];
    for (const context of invalid)
      await expect(b.service.list(context)).rejects.toBeDefined();
    expect(b.repository).not.toHaveBeenCalled();
    expect(b.repo.listSigningRequests).not.toHaveBeenCalled();
  });
});

describe("AvowPrint production batch repository query contract (mock DB only)", () => {
  it.each([owner(), admin()])(
    "projects safe fields and constrains BOTH document and request ownership, also for admin %#",
    async context => {
      const id = context.user!.id;
      const select = vi.fn();
      const calls: { fields: any; where?: any; join?: any }[] = [];
      select.mockImplementation(fields => {
        const call = { fields } as (typeof calls)[number];
        calls.push(call);
        const builder: any = {
          from: vi.fn(() => builder),
          innerJoin: vi.fn((_table, condition) => {
            call.join = condition;
            return builder;
          }),
          where: vi.fn(condition => {
            call.where = condition;
            return builder;
          }),
          orderBy: vi.fn(async () =>
            fields ? [] : [document("personal", id)]
          ),
          then: (resolve: any, reject: any) => Promise.resolve([]).then(resolve, reject),
        };
        return builder;
      });
      mocks.getDb.mockResolvedValue({ select });
      const service = createAvowPrintService({ now: () => NOW });
      await service.list(context, {
        kind: "standalone",
        query: "literal%_query",
      });
      expect(select).toHaveBeenCalledTimes(3);
      const dialect = new MySqlDialect();
      const documentWhere = dialect.sqlToQuery(calls[0].where);
      expect(documentWhere.sql).toContain(
        "`avowprint_documents`.`owner_user_id` = ?"
      );
      expect(documentWhere.params).toEqual(
        expect.arrayContaining([id, "standalone", "%literal\\%\\_query%"])
      );
      const where = dialect.sqlToQuery(calls[2].where);
      expect(where.sql).toContain(
        "`avowprint_signing_requests`.`document_id` in (?)"
      );
      expect(where.sql).toContain("`avowprint_documents`.`owner_user_id` = ?");
      expect(where.sql).toContain(
        "`avowprint_signing_requests`.`owner_user_id` = ?"
      );
      expect(where.params).toEqual(["personal", id, id]);
      const projection = calls[2].fields;
      expect(Object.keys(projection).sort()).toEqual(
        [
          "id",
          "documentId",
          "versionId",
          "versionNumber",
          "status",
          "createdAt",
          "expiresAt",
          "completedAt",
          "hasCompleted",
          "hasAudit",
        ].sort()
      );
      expect(Object.values(projection)).not.toContain(
        avowSigningRequests.snapshot
      );
      expect(Object.values(projection)).not.toContain(
        avowSigningRequests.completed
      );
      expect(Object.values(projection)).not.toContain(
        avowSigningRequests.audit
      );
      expect(dialect.sqlToQuery(projection.versionNumber).sql).toContain(
        "'$.source.number'"
      );
    }
  );
});
