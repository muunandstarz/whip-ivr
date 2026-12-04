// Retained pre-retirement domain regression only. Production lifecycle is tested unmocked in lossIntakeRetirement.test.ts.
vi.mock("../shared/lossIntakeLifecycle", () => ({ LOSS_INTAKE_DISPATCH_RETIRED: false, LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE: "retired" }));
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { LossIntakeClaim, User } from "../drizzle/schema";
import { buildClaimsTrackerIndex, type TrackerIndex } from "./claimsTrackerCorroboration";
import {
  createProcessorService, deriveProcessorQueue, resolveProcessorActor, validateProcessorAction,
  type ProcessorDependencies, type ProcessorRepository,
} from "./lossIntakeProcessors";
import { createLossIntakeProcessorsRouter } from "./routers/lossIntakeProcessors";
import { nextEasternMidnight, processorLossDate } from "../shared/lossIntakeProcessors";
import type { TrpcContext } from "./_core/context";

const settings = { claimsChannelId: "CHWRXH4HK", remoteMarketsChannelId: "C092UPKR79D", escalationsChannelId: "C03LK1Z8XFG" };
const access = { canRead: true, canWrite: true, preview: false, actorKey: "handler:3", handlerId: 3, handlerName: "Mary Joy Badua" };
export const processorFixtureRow = (id: number, overrides: Partial<LossIntakeClaim> = {}): LossIntakeClaim => ({
  id, slackKey: `SYNTHETIC:${id}`, channelId: settings.claimsChannelId, channelName: "claims",
  slackMessageTs: String(id), slackPermalink: `https://synthetic.slack.com/archives/CHWRXH4HK/p${id}`,
  postedAt: new Date("2026-12-01T15:00:00Z"), memberName: `Synthetic Member ${id}`, customerId: `TEST-${id}`,
  vinLastSix: String(100000 + id), reportedVinLastSix: null, vinCorrectionEvidence: null, market: "Synthetic",
  vehicleType: "unknown", memberPhone: null, preferredLanguage: null, assignedHandlerId: 4, assignedAgent: "Synthetic Intake",
  stage: "complete", hasPhotos: false, attachmentCount: 0, firstContactAt: null, firstContactMinutes: null,
  slaState: "within_sla", slaType: "immediate", slaDeadlineAt: null, completedAt: null, intakeCycleMinutes: null,
  factsOfLoss: "Synthetic collision facts", preliminaryLiability: null, rideshareStatus: null, noAnswerAttempts: 0,
  contactAttempts: 0, dateOfLoss: "2026-11-01", templatePostedAt: null, templatePostMinutesFromContact: null,
  templatePostMinutesFromReport: null, storeTeamTagged: false, folQualityScore: null, teslaFootageRequested: null,
  qualityScore: null, missingElements: "[\"photos\"]", claimsIntakeTaggedAt: null, claimsIntakeSlaType: null,
  claimsIntakeSlaDeadlineAt: null, isDuplicate: false, originalSlackKey: null, overflowRouted: false,
  intakeClaimedByHandlerId: null, intakeClaimedByName: null, intakeClaimedAt: null, sourceKind: "structured",
  onSiteFlag: false, onSiteDetectedAt: null, onSiteReason: null, inspectionScheduledAt: null, inspectionScheduleSource: null,
  firstResponseBusinessMinutes: null, templateBusinessMinutes: null, slaTargetBusinessMinutes: null, claimId: null,
  filingState: "unverified", filingEvidence: null, duplicateGroupKey: null, dataWarnings: null,
  processorStatus: "not_started", processorClaimNumber: null, processorTakenByHandlerId: null, processorTakenByName: null,
  processorTakenAt: null, processorNotAClaimReason: null, processorStatusUpdatedAt: null, processorStatusUpdatedBy: null,
  processorFiledVisibleUntil: null, lastSyncedAt: new Date(), createdAt: new Date(), updatedAt: new Date(), ...overrides,
});
const user = (id = 3, role: "admin" | "user" = "user") => ({ id: 77, openId: "SYNTHETIC-IDENTITY", role, handlerProfileId: id, name: "Client name ignored" } as User);
const emptyTracker = () => buildClaimsTrackerIndex({ allReportedIncidentsStatus: [["", "", "Claim # (last 8 of VIN)"]] });
function fixture(rows = [processorFixtureRow(1)]) {
  let state = structuredClone(rows);
  let exclusions: { vinLastSix: string; reason: string }[] = [];
  let audits: any[] = [];
  let mutex = Promise.resolve();
  const repo: ProcessorRepository = {
    rows: vi.fn(async () => structuredClone(state)),
    exclusions: vi.fn(async () => structuredClone(exclusions)),
    history: vi.fn(async () => structuredClone(audits)),
    transaction: vi.fn(async work => {
      const previous = mutex;
      let release!: () => void;
      mutex = new Promise(resolve => { release = resolve; });
      await previous;
      const before = structuredClone({ state, exclusions, audits });
      try {
        return await work({
          lockRows: async () => structuredClone(state), exclusions: async () => structuredClone(exclusions),
          update: async (id, patch) => { state = state.map(row => row.id === id ? { ...row, ...patch } as LossIntakeClaim : row); },
          exclude: async input => { if (!exclusions.some(r => r.vinLastSix === input.vinLastSix)) exclusions.push(input); },
          audit: async event => { audits.push(event); },
        });
      } catch (error) { ({ state, exclusions, audits } = before); throw error; }
      finally { release(); }
    }),
  };
  const deps: ProcessorDependencies = {
    reloadUser: vi.fn(async () => user()),
    roster: vi.fn(async () => [{ id: 3, name: "Mary Joy Badua", active: true }, { id: 30002, name: "Daryl Ochate", active: true }]),
    settings: vi.fn(async () => settings), tracker: vi.fn(async () => emptyTracker()), repo,
    now: () => new Date("2026-12-01T18:00:00Z"),
  };
  const ctx = (header?: unknown, overrides: Partial<User> = {}) => ({
    user: { ...user(), ...overrides }, req: { headers: header === undefined ? {} : { "x-impersonate-handler-id": header } }, res: {},
  } as TrpcContext);
  return { deps, repo, ctx, state: () => state, audits: () => audits, exclusions: () => exclusions };
}
const derive = (rows: LossIntakeClaim[], tracker = emptyTracker(), exclusions: { vinLastSix: string; reason: string }[] = [], now = new Date("2026-12-01T18:00:00Z")) =>
  deriveProcessorQueue({ rows, tracker, exclusions, settings, access, now });

describe("processor retained membership", () => {
  it("excludes any matching VIN row despite blank O, absent/different DOL/member and stale filingState", () => {
    const header = Array(15).fill(""); header[2] = "Claim # (last 8 of VIN)"; header[4] = "Member Name"; header[5] = "Date of loss";
    const filed = Array(15).fill(""); filed[2] = "AB100001"; filed[4] = "Different Member"; filed[5] = "1999-01-01";
    const noDate = Array(15).fill(""); noDate[2] = "CD100002";
    const fallback = Array(15).fill(""); fallback[2] = "malformed"; fallback[14] = "a/b/100003";
    const tracker = buildClaimsTrackerIndex({ allReportedIncidentsStatus: [header, filed, noDate, fallback] });
    expect([...tracker.filedVins]).toEqual(["100001", "100002", "100003"]);
    expect(derive([processorFixtureRow(1, { filingState: "unfiled" }), processorFixtureRow(2, { dateOfLoss: null }), processorFixtureRow(3), processorFixtureRow(4, { filingState: "filed" })], tracker).items.map(r => r.id)).toEqual([4]);
  });
  it("uses configured exact IDs, accepts remote alias and excludes processing or spoofed channel names", () => {
    expect(derive([
      processorFixtureRow(1), processorFixtureRow(2, { channelId: settings.remoteMarketsChannelId, channelName: "remote-markets" }),
      processorFixtureRow(3, { channelId: settings.escalationsChannelId, channelName: "escalations" }),
      processorFixtureRow(4, { channelId: "C08UF1Z61QE", channelName: "claims-processing" }),
      processorFixtureRow(5, { channelId: "unrelated", channelName: "claims" }),
    ]).items.map(r => r.id)).toEqual([1, 2, 3]);
  });
  it("deduplicates by VIN and duplicate flags, sorts complete membership oldest DOL then unknown dates", () => {
    const rows = Array.from({ length: 650 }, (_, i) => processorFixtureRow(i + 1));
    rows.push(processorFixtureRow(651, { dateOfLoss: "2001-01-01" }), processorFixtureRow(652, { dateOfLoss: null }));
    rows.push(processorFixtureRow(653, { vinLastSix: "100651", dateOfLoss: "2002-01-01" }), processorFixtureRow(654, { isDuplicate: true }));
    const queue = derive(rows);
    expect(queue.items[0].id).toBe(651); expect(queue.items.at(-1)?.id).toBe(652);
    expect(queue.counts?.total).toBe(652);
  });
  it("does not assert eligibility for null/malformed VIN or unavailable Tracker", () => {
    const rows = [processorFixtureRow(1, { vinLastSix: null }), processorFixtureRow(2, { vinLastSix: "AB123456" }), processorFixtureRow(3)];
    expect(derive(rows).reviewItems).toHaveLength(2);
    const tracker = { ...emptyTracker(), available: false, warning: "Synthetic source read error" };
    const queue = derive(rows, tracker);
    expect(queue.available).toBe(false); expect(queue.counts).toBeNull(); expect(queue.items).toHaveLength(0);
    expect(queue.reviewItems).toHaveLength(3); expect(queue.warning).toContain("source read error");
  });
  it("preserves VIN exclusions across future duplicates and filed closures never resurrect", () => {
    expect(derive([processorFixtureRow(1), processorFixtureRow(2, { vinLastSix: "100001" })], emptyTracker(), [{ vinLastSix: "100001", reason: "Synthetic not a claim" }]).items).toEqual([]);
    expect(derive([processorFixtureRow(1, { processorStatus: "filed", processorFiledVisibleUntil: new Date("2026-11-30T05:00:00Z") }), processorFixtureRow(2, { vinLastSix: "100001" })]).items).toEqual([]);
  });
  it("keeps board-filed rows grey-visible through ET midnight even once Tracker contains VIN", () => {
    const row = processorFixtureRow(1, { processorStatus: "filed", processorClaimNumber: "SYNTHETIC-CLAIM", processorFiledVisibleUntil: new Date("2026-12-02T05:00:00Z") });
    const tracker = emptyTracker(); tracker.filedVins.add("100001");
    expect(derive([row], tracker, [], new Date("2026-12-02T04:59:59Z")).items).toHaveLength(1);
    expect(derive([row], tracker, [], new Date("2026-12-02T05:00:00Z")).items).toHaveLength(0);
  });
});

describe("processor permissions and preview security", () => {
  it.each([4, 6, 30003, 999])("denies handler %i before board/source/roster calls", async handlerId => {
    const f = fixture(); f.deps.reloadUser = vi.fn(async () => user(handlerId));
    await expect(createLossIntakeProcessorsRouter(f.deps).createCaller(f.ctx()).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.repo.rows).not.toHaveBeenCalled(); expect(f.deps.roster).not.toHaveBeenCalled(); expect(f.deps.tracker).not.toHaveBeenCalled(); expect(f.deps.settings).not.toHaveBeenCalled();
  });
  it("reloads native user instead of trusting forged role/profile/context name", async () => {
    const f = fixture(); f.deps.reloadUser = vi.fn(async () => user(4));
    await expect(createLossIntakeProcessorsRouter(f.deps).createCaller(f.ctx(undefined, { role: "admin", handlerProfileId: 3, name: "Mary Joy Badua" })).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.repo.rows).not.toHaveBeenCalled();
  });
  it.each(["3-forged", "0", ["3"], "4"])("denies invalid preview %j before source calls", async header => {
    const f = fixture(); f.deps.reloadUser = vi.fn(async () => user(4, "admin"));
    await expect(createLossIntakeProcessorsRouter(f.deps).createCaller(f.ctx(header)).list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.repo.rows).not.toHaveBeenCalled(); expect(f.deps.roster).not.toHaveBeenCalled();
  });
  it("rejects non-admin forged preview even of their own processor ID", async () => {
    const f = fixture(); await expect(resolveProcessorActor(user(), "3", f.deps)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("allows native admin and actual processors; validates active numeric roster not client names", async () => {
    const f = fixture(); const actor = await resolveProcessorActor(user(), undefined, f.deps);
    expect(actor.handlerName).toBe("Mary Joy Badua");
    f.deps.roster = vi.fn(async () => [{ id: 3, name: "Impostor", active: true }]);
    await expect(resolveProcessorActor(user(), undefined, f.deps)).rejects.toMatchObject({ code: "FORBIDDEN" });
    f.deps.reloadUser = vi.fn(async () => user(4, "admin"));
    expect(await resolveProcessorActor(user(), undefined, f.deps)).toMatchObject({ canWrite: true, handlerId: null, actorKey: "user:77" });
  });
  it("authorized admin processor preview is read-only for every mutation before source calls", async () => {
    const f = fixture(); f.deps.reloadUser = vi.fn(async () => user(4, "admin"));
    const caller = createLossIntakeProcessorsRouter(f.deps).createCaller(f.ctx("3", { handlerProfileId: 3 }));
    expect(await caller.access()).toMatchObject({ canRead: true, canWrite: false, preview: true });
    await expect(caller.claimFiling({ claimId: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.markFiled({ claimId: 1, claimNumber: "SYNTHETIC" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.markNotAClaim({ claimId: 1, reason: "Synthetic" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(f.deps.tracker).not.toHaveBeenCalled(); expect(f.repo.transaction).not.toHaveBeenCalled();
  });
  it("strict inputs reject supplied handler names and effective IDs", async () => {
    const f = fixture(); const caller = createLossIntakeProcessorsRouter(f.deps).createCaller(f.ctx());
    await expect(caller.claimFiling({ claimId: 1, effectiveHandlerId: 30002 } as any)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(f.repo.transaction).not.toHaveBeenCalled();
  });
});

describe("processor atomic workflow", () => {
  it("only one of two concurrent handlers claims filing and rejects other owner's completion", async () => {
    const f = fixture(); const service = createProcessorService(f.deps);
    const mj = await resolveProcessorActor(user(), undefined, f.deps);
    f.deps.reloadUser = vi.fn(async () => user(30002));
    const daryl = await resolveProcessorActor(user(30002), undefined, f.deps);
    const result = await Promise.allSettled([service.update(mj, { kind: "filing", claimId: 1 }), service.update(daryl, { kind: "filing", claimId: 1 })]);
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((result.find(r => r.status === "rejected") as PromiseRejectedResult).reason.code).toBe("CONFLICT");
    expect(f.state()[0].processorTakenByHandlerId).toBe(3); expect(f.audits()).toHaveLength(1);
    await expect(service.update(daryl, { kind: "filed", claimId: 1, claimNumber: "SYNTHETIC" })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("requires saved ownership and nonblank claim number; updates only processor fields and audits", async () => {
    const f = fixture(); const before = structuredClone(f.state()[0]);
    const actor = await resolveProcessorActor(user(), undefined, f.deps); const service = createProcessorService(f.deps);
    await expect(service.update(actor, { kind: "filed", claimId: 1, claimNumber: " " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(service.update(actor, { kind: "filed", claimId: 1, claimNumber: "SYNTHETIC" })).rejects.toMatchObject({ code: "CONFLICT" });
    await service.update(actor, { kind: "filing", claimId: 1 });
    await service.update(actor, { kind: "filed", claimId: 1, claimNumber: " SYNTHETIC-CLAIM " });
    const after = f.state()[0]; expect(after.processorClaimNumber).toBe("SYNTHETIC-CLAIM");
    expect(after.processorFiledVisibleUntil?.toISOString()).toBe("2026-12-02T05:00:00.000Z");
    for (const key of Object.keys(before).filter(k => !k.startsWith("processor"))) expect((after as any)[key]).toEqual((before as any)[key]);
    expect(f.audits()).toHaveLength(2); expect(f.audits()[1].body).toContain("no Snapsheet file is created");
    expect(f.deps.tracker).toHaveBeenCalledWith(true);
  });
  it.each(["", "  ", "a\nb", "a".repeat(501)])("requires one-line reason of 1..500 characters (%j)", reason => {
    expect(() => validateProcessorAction({ kind: "not_a_claim", claimId: 1, reason })).toThrow();
  });
  it("persists Not a claim VIN reason and suppresses future source notices", async () => {
    const f = fixture(); const actor = await resolveProcessorActor(user(), undefined, f.deps); const service = createProcessorService(f.deps);
    await service.update(actor, { kind: "filing", claimId: 1 });
    await service.update(actor, { kind: "not_a_claim", claimId: 1, reason: " Synthetic duplicate/erroneous report " });
    expect(f.exclusions()).toMatchObject([{ vinLastSix: "100001", reason: "Synthetic duplicate/erroneous report" }]);
    expect(derive([processorFixtureRow(2, { vinLastSix: "100001" })], emptyTracker(), f.exclusions()).items).toEqual([]);
  });
  it("revalidates existence and any-row Tracker membership before updates", async () => {
    const f = fixture(); const actor = await resolveProcessorActor(user(), undefined, f.deps); const service = createProcessorService(f.deps);
    await expect(service.update(actor, { kind: "filing", claimId: 999 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    f.deps.tracker = vi.fn(async () => { const t = emptyTracker(); t.filedVins.add("100001"); return t; });
    await expect(service.update(actor, { kind: "filing", claimId: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(f.audits()).toEqual([]);
  });
  it("source errors disable all writes without transaction or audit", async () => {
    const f = fixture(); f.deps.tracker = vi.fn(async () => ({ ...emptyTracker(), available: false, warning: "Synthetic outage" }));
    const actor = await resolveProcessorActor(user(), undefined, f.deps);
    await expect(createProcessorService(f.deps).update(actor, { kind: "filing", claimId: 1 })).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(f.repo.transaction).not.toHaveBeenCalled();
  });
  it("production uses transactional ordered row locks and audit without source writes/schema changes", () => {
    const source = readFileSync(new URL("./lossIntakeProcessors.ts", import.meta.url), "utf8");
    expect(source).toContain('.orderBy(asc(lossIntakeClaims.id)).for("update")');
    expect(source).toContain("await tx.audit("); expect(source).toContain("await tx.exclude(");
    expect(source).not.toMatch(/refreshLossIntakeSources|publishLossIntakeDispatch|createHeartbeatJob|fetch\(/);
  });
});

describe("Eastern filing retention calendar", () => {
  it.each([
    ["2026-03-08T05:00:00Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01T04:00:00Z", "2026-11-02T05:00:00.000Z"],
    ["2026-12-02T04:59:59Z", "2026-12-02T05:00:00.000Z"],
    ["2026-12-02T05:00:00Z", "2026-12-03T05:00:00.000Z"],
  ])("next ET midnight from %s is %s", (now, expected) => expect(nextEasternMidnight(new Date(now)).toISOString()).toBe(expected));
  it("puts impossible and ambiguous dates last", () => {
    expect(processorLossDate("2026-02-30")).toBe(Infinity);
    expect(processorLossDate("unknown")).toBe(Infinity);
    expect(processorLossDate("11/1/26")).toBe(Date.UTC(2026, 10, 1));
  });
});
