import { describe, expect, it } from "vitest";
import {
  archiveHistoricalIntakes,
  isArchiveEligible,
  INTAKE_ARCHIVE_REASON,
  type ArchiveManifest,
  type ArchiveRequest,
  type ArchiveRow,
  type IntakeArchiveStore,
  type IntakeArchiveTransaction,
} from "./intakeArchive";
const now = new Date("2026-12-03T22:36:47Z");
const cutoff = new Date("2026-11-03T22:36:47Z");
const request: ArchiveRequest = {
  batchId: "synthetic-batch",
  cutoff,
  expectedCount: 2,
  actorUserId: 90001,
};
function row(id: number, change: Partial<ArchiveRow> = {}): ArchiveRow {
  return {
    id,
    status: "open",
    createdAt: new Date("2026-10-01T14:00:00Z"),
    updatedAt: new Date("2026-11-01T14:00:00Z"),
    callbackAt: null,
    ...change,
  };
}
function mockStore(
  options: {
    auditFail?: boolean;
    race?: boolean;
    admin?: boolean;
    manifestFail?: boolean;
    verificationFail?: boolean;
  } = {}
) {
  let state = {
    rows: [
      row(1),
      row(2, { callbackAt: new Date("2026-10-02T14:00:00Z") }),
      row(3, { createdAt: cutoff }),
      row(4, { status: "closed" }),
      row(5, { status: "escalated" }),
      row(6, { createdAt: new Date("2027-01-01") }),
    ],
    manifests: [] as ArchiveManifest[],
    audits: [] as {
      row: ArchiveRow;
      manifest: ArchiveManifest;
      reason: string;
    }[],
  };
  const writes: string[] = [];
  const store: IntakeArchiveStore = {
    async transaction(run, apply) {
      const draft = structuredClone(state);
      const tx: IntakeArchiveTransaction = {
        async requireAdmin() {
          if (options.admin === false) throw new Error("Actor must be admin");
        },
        async manifest(id) {
          return draft.manifests.find(m => m.batchId === id) ?? null;
        },
        async eligible(c, _lock) {
          return draft.rows.filter(r => isArchiveEligible(r, c));
        },
        async writeManifest(m) {
          writes.push("manifest");
          if (options.manifestFail) throw new Error("Duplicate audit manifest");
          draft.manifests.push(structuredClone(m));
        },
        async writeAudit(r, m) {
          writes.push("audit");
          if (options.auditFail && r.id === 2) throw new Error("Audit failed");
          draft.audits.push({
            row: structuredClone(r),
            manifest: structuredClone(m),
            reason: INTAKE_ARCHIVE_REASON,
          });
        },
        async closeStillEligible(r, m) {
          writes.push("close");
          if (options.race && r.id === 2) return 0;
          const target = draft.rows.find(x => x.id === r.id)!;
          if (!isArchiveEligible(target, m.cutoff)) return 0;
          target.status = "closed";
          target.updatedAt = m.appliedAt;
          return 1;
        },
        async verify(batchId, c) {
          const audits = draft.audits.filter(
            a => a.manifest.batchId === batchId
          );
          return {
            totalIntakes: draft.rows.length,
            openIntakes: draft.rows.filter(r => r.status === "open").length,
            closedIntakes: draft.rows.filter(r => r.status === "closed").length,
            remainingEligible: draft.rows.filter(r => isArchiveEligible(r, c))
              .length,
            auditRows: audits.length,
            auditedCurrentlyClosed: audits.filter(
              a => draft.rows.find(r => r.id === a.row.id)?.status === "closed"
            ).length,
            auditedCallbackChanged: options.verificationFail
              ? 1
              : audits.filter(
                  a =>
                    draft.rows
                      .find(r => r.id === a.row.id)
                      ?.callbackAt?.getTime() !== a.row.callbackAt?.getTime()
                ).length,
            auditedCreatedAtChanged: 0,
          };
        },
      };
      const result = await run(tx);
      if (apply) state = draft;
      return result;
    },
  };
  return { store, writes, state: () => state };
}
describe("Historical source-intake archival", () => {
  it("defaults to dry run, reports callback/null counts, never writes", async () => {
    const mock = mockStore();
    expect(
      await archiveHistoricalIntakes(mock.store, request, now)
    ).toMatchObject({
      mode: "dry_run",
      eligibleCount: 2,
      eligibleWithoutCallback: 1,
      eligibleWithCallback: 1,
      changed: 0,
    });
    expect(mock.writes).toEqual([]);
    expect(mock.state().audits).toEqual([]);
  });
  it("uses strict older-than cutoff, not calendar month; excludes equal boundary/future/closed/escalated", () => {
    expect(
      isArchiveEligible(
        row(1, { createdAt: new Date(cutoff.getTime() - 1) }),
        cutoff
      )
    ).toBe(true);
    for (const r of [
      row(1, { createdAt: cutoff }),
      row(1, { createdAt: now }),
      row(1, { status: "closed" }),
      row(1, { status: "escalated" }),
      row(1, { createdAt: new Date(NaN) }),
    ])
      expect(isArchiveEligible(r, cutoff)).toBe(false);
  });
  it("audits each status, exact reason, actor/time/cutoff and changes only status/updatedAt", async () => {
    const mock = mockStore();
    const before = structuredClone(mock.state().rows);
    expect(
      await archiveHistoricalIntakes(
        mock.store,
        { ...request, apply: true },
        now
      )
    ).toMatchObject({
      mode: "applied",
      changed: 2,
      verification: {
        auditRows: 2,
        auditedCurrentlyClosed: 2,
        remainingEligible: 0,
        auditedCallbackChanged: 0,
      },
    });
    const after = mock.state();
    expect(after.audits).toHaveLength(2);
    for (const audit of after.audits) {
      expect(audit.reason).toBe(
        "Historical backlog cleanup: intake older than 30 days; no callback is implied."
      );
      expect(audit.row.status).toBe("open");
      expect(audit.manifest).toMatchObject({
        actorUserId: 90001,
        appliedAt: now,
        cutoff,
      });
    }
    for (const r of after.rows) {
      expect({
        ...r,
        status: before.find(b => b.id === r.id)!.status,
        updatedAt: before.find(b => b.id === r.id)!.updatedAt,
      }).toEqual(before.find(b => b.id === r.id));
    }
    expect(after.rows[0].callbackAt).toBeNull();
    expect(after.rows[1].callbackAt).toEqual(before[1].callbackAt);
    expect(after.rows[3]).toEqual(before[3]);
  });
  it.each([false, true])(
    "enforces expected count before any committed writes (apply=%s)",
    async apply => {
      const mock = mockStore();
      const before = structuredClone(mock.state());
      await expect(
        archiveHistoricalIntakes(
          mock.store,
          { ...request, expectedCount: 1, apply },
          now
        )
      ).rejects.toThrow("Expected-count fence");
      expect(mock.state()).toEqual(before);
    }
  );
  it.each([
    { auditFail: true },
    { race: true },
    { manifestFail: true },
    { verificationFail: true },
  ])(
    "rolls back entire batch for audit failure, race, duplicate manifest or bad postverification: %j",
    async options => {
      const mock = mockStore(options);
      const before = structuredClone(mock.state());
      await expect(
        archiveHistoricalIntakes(mock.store, { ...request, apply: true }, now)
      ).rejects.toThrow();
      expect(mock.state()).toEqual(before);
    }
  );
  it("is idempotent and never recloses a human-reopened record on same-batch replay", async () => {
    const mock = mockStore();
    await archiveHistoricalIntakes(
      mock.store,
      { ...request, apply: true },
      now
    );
    mock.state().rows[0].status = "open";
    const count = mock.writes.length;
    expect(
      await archiveHistoricalIntakes(
        mock.store,
        { ...request, apply: true },
        now
      )
    ).toMatchObject({ mode: "already_applied", changed: 0 });
    expect(mock.state().rows[0].status).toBe("open");
    expect(mock.writes).toHaveLength(count);
  });
  it.each([
    { actorUserId: 7 },
    { expectedCount: 3 },
    { cutoff: new Date("2026-11-02T00:00:00Z") },
  ])("rejects reused batch ID with changed fences %j", async changes => {
    const mock = mockStore();
    await archiveHistoricalIntakes(
      mock.store,
      { ...request, apply: true },
      now
    );
    await expect(
      archiveHistoricalIntakes(mock.store, { ...request, ...changes }, now)
    ).rejects.toThrow("different cutoff/count/actor");
  });
  it("supports a zero-row auditable batch", async () => {
    const mock = mockStore();
    const result = await archiveHistoricalIntakes(
      mock.store,
      {
        ...request,
        cutoff: new Date("2025-01-01"),
        expectedCount: 0,
        apply: true,
      },
      now
    );
    expect(result).toMatchObject({ changed: 0, mode: "applied" });
    expect(mock.state().manifests).toHaveLength(1);
  });
  it.each([
    { batchId: "" },
    { expectedCount: -1 },
    { expectedCount: 0.1 },
    { actorUserId: 0 },
    { cutoff: new Date(NaN) },
    { cutoff: new Date(cutoff.getTime() + 1) },
    { cutoff: new Date("2027-01-01") },
  ])("rejects invalid request or future/recent cutoff %j", async changes => {
    const mock = mockStore();
    await expect(
      archiveHistoricalIntakes(mock.store, { ...request, ...changes }, now)
    ).rejects.toThrow();
    expect(mock.writes).toEqual([]);
  });
  it("verifies actor role even in dry run", async () => {
    const mock = mockStore({ admin: false });
    await expect(
      archiveHistoricalIntakes(mock.store, request, now)
    ).rejects.toThrow("admin");
    expect(mock.writes).toEqual([]);
  });
});
