import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Request, Response } from "express";
import type { TrpcContext } from "./_core/context";

const m = vi.hoisted(() => ({ db: vi.fn(), reload: vi.fn(), create: vi.fn(), update: vi.fn(), authenticate: vi.fn(), mysqlConnection: vi.fn() }));
vi.mock("mysql2/promise", () => ({ default: { createConnection: m.mysqlConnection } }));
vi.mock("./db", () => ({ getDb: m.db, getUserByOpenId: m.reload }));
vi.mock("./_core/heartbeat", () => ({ createHeartbeatJob: m.create, updateHeartbeatJob: m.update }));
vi.mock("./_core/sdk", () => ({ sdk: { authenticateRequest: m.authenticate } }));
// Intentionally do NOT mock the permanent lifecycle in this suite.
import { LOSS_INTAKE_DISPATCH_RETIRED, lossIntakeRetiredResult, retiredLossIntakeHttpHandler } from "./lossIntakeRetirement";
import { lossIntakeRouter } from "./routers/lossIntake";
import { lossIntakeProcessorsRouter } from "./routers/lossIntakeProcessors";
import { refreshLossIntakeSources } from "./lossIntakeRefresh";
import { publishLossIntakeDispatch } from "./lossIntakeDispatch";
import { runLossIntakeSlackSync, resyncLossIntakeThread } from "./lossIntakeSlackSync";
import { processSlackLossIntakeEvent, slackLossIntakeEventsHandler } from "./lossIntakeSlackEvents";
import { scheduledLossIntakeSyncHandler } from "./lossIntakeScheduled";
import { scheduledLossIntakeDispatchHandler } from "./lossIntakeDispatchScheduled";
import { listLossIntakeSharedQueue, claimLossIntakeItem, releaseLossIntakeItem, refreshLossIntakeDailyMetrics, getLossIntakeDailyMetrics } from "./lossIntakeSharedQueue";
import { getClaimsTrackerIndex, reconcileStoredClaimsTrackerFiling, exchangeClaimsTrackerCode } from "./claimsTrackerCorroboration";
import { matchCallToClaim, matchAllUnmatchedCalls, transcribeAndScoreCall, scoreCallTranscript, getCallsForClaim, getCallQasForClaim } from "./lossIntakeCallMatch";
import { lossIntakeProcessorsService, type ProcessorActor } from "./lossIntakeProcessors";

const context = (role = "admin", handlerProfileId: number | null = null) => ({ user: { id: 7, openId: "synthetic", name: "Synthetic", role, handlerProfileId }, req: { headers: {} }, res: {} }) as TrpcContext;
const retiredError = { code: "PRECONDITION_FAILED", message: expect.stringContaining("retired") };
const calls: [string, any][] = [
  ["overview", {}], ["claims.list", {}], ["claims.get", { id: 1 }], ["qa.list", undefined],
  ["qa.createDraft", { claimId: 1, handlerId: 4, handlerName: "Synthetic", dueAtMs: 1, score: 1 }],
  ["qa.managerUpdate", { id: 1 }], ["qa.respond", { id: 1, response: "Synthetic" }],
  ["settings.get", undefined], ["settings.update", { intakeSlackPublishingEnabled: true }],
  ["handlers", undefined], ["todayActivity", undefined], ["syncHealth", undefined], ["claimsTrackerStatus", undefined],
  ["workQueue.list", undefined], ["workQueue.claim", { claimId: 1 }], ["workQueue.release", { claimId: 1 }], ["workQueue.dailyMetrics", undefined],
  ["sync.runNow", undefined], ["sync.enableBusinessDaySchedule", undefined], ["sync.pauseSchedule", undefined], ["dispatch.publishNow", undefined],
  ["repComparison", { period: "month" }], ["handlerStats", { agentName: "Synthetic" }], ["awaitingOutreach", {}],
  ["reassignClaims", { claimIds: [1], newAgentName: "Synthetic" }], ["claimCalls", { claimId: 1 }], ["claimCallQas", { claimId: 1 }],
  ["runCallMatching", undefined], ["scoreCall", { callHistoryId: 1, lossIntakeClaimId: 1 }],
  ["remoteOpsList", {}], ["remoteOpsClaim", { id: 1 }], ["remoteOpsComplete", { id: 1 }],
];
const processorCalls: [string, any][] = [["access", undefined], ["list", undefined], ["count", undefined], ["history", { claimId: 1 }], ["claimFiling", { claimId: 1 }], ["markFiled", { claimId: 1, claimNumber: "Synthetic" }], ["markNotAClaim", { claimId: 1, reason: "Synthetic" }]];
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(m)) fn.mockImplementation(() => { throw new Error("Unexpected dependency work"); });
  fetchMock = vi.fn(() => { throw new Error("Unexpected network request"); });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  for (const fn of Object.values(m)) expect(fn).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
function response() {
  const state: any = {};
  const res: any = { status: vi.fn((code: number) => { state.status = code; return res; }), json: vi.fn((body: any) => { state.body = body; return res; }) };
  return { res: res as Response, state };
}
const inertRequest = new Proxy({}, { get() { throw new Error("Retired callback must not inspect/authenticate request"); } }) as Request;

describe("permanent Loss Intake Dispatch retirement", () => {
  it("has no environment-controlled reactivation switch", () => expect(LOSS_INTAKE_DISPATCH_RETIRED).toBe(true));
  it.each(calls)("retired lossIntake.%s rejects before feature work", async (path, input) => {
    const caller: any = lossIntakeRouter.createCaller(context());
    const fn = path.split(".").reduce((value, key) => value[key], caller);
    await expect(fn(input)).rejects.toMatchObject(retiredError);
  });
  it.each(processorCalls)("retired processor %s rejects before even native identity reload", async (path, input) => {
    await expect((lossIntakeProcessorsRouter.createCaller(context()) as any)[path](input)).rejects.toMatchObject(retiredError);
  });
  it.each([4, 6, 30003, 3, 30002, 999])("handler %i cannot reach retired records", async id => {
    await expect(lossIntakeRouter.createCaller(context("user", id)).workQueue.list()).rejects.toMatchObject(retiredError);
  });
  it("does not refresh, reconcile, snapshot, sync, publish or even create a sync run", async () => {
    expect(await refreshLossIntakeSources()).toMatchObject({ retired: true, skipped: "retired" });
    expect(await publishLossIntakeDispatch()).toMatchObject({ skipped: "retired", intake: [], intakeMessage: null });
    expect(await runLossIntakeSlackSync({ oldest: "0", latest: "9999999999", maxThreads: 300 })).toMatchObject({ skipped: "retired", claimsUpdated: 0, targetsProcessed: 0 });
    expect(await resyncLossIntakeThread({ channelId: "CHWRXH4HK", channelName: "claims", threadTs: "1", assignments: [], slaMinutes: 10, atRiskMinutes: 7 })).toBe(false);
  });
  it("does not buffer/process incoming events, concurrent replies or historical replays", async () => {
    const parent = { event_id: "synthetic-parent", event: { channel: "CHWRXH4HK", ts: "1", text: "Synthetic" } };
    const reply = { event_id: "synthetic-reply", event: { channel: "CHWRXH4HK", ts: "2", thread_ts: "1", text: "<!subteam^S0AK7MBDQ49>" } };
    expect(await Promise.all([processSlackLossIntakeEvent(parent), processSlackLossIntakeEvent(reply)])).toEqual([{ status: "retired" }, { status: "retired" }]);
  });
  it.each([retiredLossIntakeHttpHandler, scheduledLossIntakeSyncHandler, scheduledLossIntakeDispatchHandler, slackLossIntakeEventsHandler])("legacy HTTP callback %s is an early acknowledged no-op", async handler => {
    const { res, state } = response();
    await handler(inertRequest, res);
    expect(state).toEqual({ status: 200, body: lossIntakeRetiredResult() });
  });
  it.each([
    ["queue read", () => listLossIntakeSharedQueue()], ["claim", () => claimLossIntakeItem({ claimId: 1, handlerId: 4, handlerName: "Synthetic" })],
    ["release", () => releaseLossIntakeItem({ claimId: 1, handlerId: 4 })], ["snapshot", () => refreshLossIntakeDailyMetrics()], ["metrics", () => getLossIntakeDailyMetrics()],
    ["OAuth exchange", () => exchangeClaimsTrackerCode("synthetic", "https://example.test/callback")], ["tracker read", () => getClaimsTrackerIndex()], ["reconcile", () => reconcileStoredClaimsTrackerFiling()],
    ["call match", () => matchCallToClaim(1)], ["batch call match", () => matchAllUnmatchedCalls()], ["AI scoring", () => scoreCallTranscript("Synthetic")],
    ["transcribe/score", () => transcribeAndScoreCall(1, 1)], ["linked calls", () => getCallsForClaim(1)], ["call QAs", () => getCallQasForClaim(1)],
  ] as const)("direct retired %s service does not bypass API guard", async (_label, run) => {
    await expect(run()).rejects.toMatchObject(retiredError);
  });
  it("production processor service cannot bypass router retirement", async () => {
    const actor = { canRead: true, canWrite: true } as ProcessorActor;
    await expect(lossIntakeProcessorsService.list(actor)).rejects.toMatchObject(retiredError);
    await expect(lossIntakeProcessorsService.history(actor, 1)).rejects.toMatchObject(retiredError);
    await expect(lossIntakeProcessorsService.update(actor, { kind: "filing", claimId: 1 })).rejects.toMatchObject(retiredError);
  });
  it("keeps narrow HTTP guard ahead of OAuth/token writes and preserves shared registrations", () => {
    const source = readFileSync(new URL("./_core/index.ts", import.meta.url), "utf8");
    expect(source.indexOf('app.use("/api/loss-intake", retiredLossIntakeHttpHandler)')).toBeLessThan(source.indexOf('app.get(CLAIMS_TRACKER_OAUTH_START_PATH'));
    expect(source).toContain('if (req.query.state === "claims-tracker-readonly") {\n      retiredLossIntakeHttpHandler(req, res);');
    for (const registration of ['app.use("/api/aircall", aircallRouter)', 'startAircallSyncJob()', 'REMOTE_OPS_SLACK_PATH', 'remoteOpsSlackEventsHandler', 'app.post("/api/scheduled/dailyDigest", dailyDigestHandler)', 'app.post("/api/scheduled/ticketDigest", ticketDigestHandler)']) expect(source).toContain(registration);
    const dashboard = readFileSync(new URL("../client/src/pages/HandlerDashboard.tsx", import.meta.url), "utf8");
    expect(dashboard).not.toContain("trpc.lossIntake");
    for (const contract of ["Callback SLA — 4 Business Hours", "trpc.intake", "trpc.handlerMetrics", "trpc.qa.handlerDigest"]) expect(dashboard).toContain(contract);
  });
});
