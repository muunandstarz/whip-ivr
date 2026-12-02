import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaimsDeskEvidence, MetricCall } from "./claimsDeskMetrics";

const mocks = vi.hoisted(() => ({ query: vi.fn(), collect: vi.fn(), llm: vi.fn() }));
// No database or model connections: all I/O boundaries are inert mocks.
vi.mock("drizzle-orm/mysql2", () => ({
  drizzle: () => ({ $client: { promise: () => ({ query: mocks.query }) } }),
}));
vi.mock("./claimsDeskMetrics", async importOriginal => ({
  ...await importOriginal<typeof import("./claimsDeskMetrics")>(),
  collectLegacyClaimsDeskEvidence: mocks.collect,
}));
vi.mock("./_core/llm", () => ({ invokeLLM: mocks.llm }));
import {
  buildWeeklyQAReviewPrompt,
  getHandlerCallMetrics,
  getHandlerWeeklyStats,
  groupWeeklyQATranscripts,
  type HandlerWeeklyStats,
} from "./db";

const week = "2026-11-23";
const call = (id: number, name: string, overrides: Partial<MetricCall> = {}): MetricCall => ({
  id, aircallCallId: String(id), direction: "inbound", status: "answered",
  startedAt: new Date("2026-11-24T15:00:00Z"), endedAt: new Date("2026-11-24T15:02:00Z"),
  handlerId: null, agentId: null, agentName: name, intakeRecordId: null,
  hasVoicemail: false, callerName: null, callerPhone: null, callerOrg: null,
  callerType: "member", callSummary: null, callSource: "ring_group", durationSeconds: 120,
  ...overrides,
});
const evidence = (): ClaimsDeskEvidence => ({
  handlers: [
    { id: 1, name: "Geovanni Cabrera", aircallUserId: null, active: true },
    { id: 2, name: "Giovanni Cabrera", aircallUserId: null, active: true },
    { id: 3, name: "D'emily Flores", aircallUserId: null, active: true },
    { id: 4, name: "Demily Flores", aircallUserId: null, active: true },
  ],
  calls: [call(1, "Geovanni Cabrera"), call(2, "Giovanni Cabrera", { direction: "outbound" }),
    call(3, "D'emily Flores"), call(4, "Demily Flores")],
  intakes: [], callbacks: [],
});
const handler: HandlerWeeklyStats = {
  handlerName: "Giovanni Cabrera", totalCalls: 2, answeredCalls: 1,
  answerRate: null, answerRateAvailable: false, answerRateReason: "No actual handler ring/queue denominator is stored.",
  callsByCallerType: { member: 2 }, overdueCallbacks: 1, callbackRate: 50, avgCallDurationMin: 2,
};

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "offline-mocked-db");
  mocks.query.mockReset(); mocks.collect.mockReset(); mocks.llm.mockReset();
  mocks.collect.mockResolvedValue(evidence());
});
afterEach(() => {
  expect(mocks.llm).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});

describe("Handler rate reporting contract without an offered/rang denominator", () => {
  it.each([
    { total: 0, answered: 0, inbound: 0, outbound: 0 },
    { total: 2, answered: 1, inbound: 1, outbound: 1 },
    { total: 5, answered: 5, inbound: 5, outbound: 0 },
  ])("returns null, not zero or answered/all, for personal stats %j", async stats => {
    const byDay = [{ day: "2026-11-24", total: stats.total, answered: stats.answered }];
    const open = [{ id: 1, status: "open" }];
    const savedQA = { id: 99, overallScore: 8, managerComments: "Preserved legacy detail" };
    mocks.query.mockResolvedValueOnce([[stats]]).mockResolvedValueOnce([byDay])
      .mockResolvedValueOnce([open]).mockResolvedValueOnce([[savedQA]]);
    const result = await getHandlerCallMetrics("Giovanni Cabrera");
    expect(result?.stats).toMatchObject({ ...stats, answerRate: null, answerRateValue: null, answerRateAvailable: false });
    expect(result?.stats.answerRateReason).toContain("denominator");
    expect(result?.byDay).toBe(byDay);
    expect(result?.openRecords).toBe(open);
    expect(result?.latestScorecard).toBe(savedQA);
    expect(mocks.query).toHaveBeenCalledTimes(4);
    for (const [sql, names] of mocks.query.mock.calls) {
      expect(sql.trim()).toMatch(/^SELECT\s/);
      expect(names).toEqual(["Geovanni Cabrera", "Giovanni Cabrera"]);
    }
  });

  it("keeps weekly canonical volume and outbound counts but never derives an individual rate", async () => {
    const stats = await getHandlerWeeklyStats(week);
    expect(stats).toHaveLength(3);
    expect(stats.find(h => h.handlerName === "Giovanni Cabrera")).toMatchObject({
      totalCalls: 2, answeredCalls: 1, answerRate: null, answerRateAvailable: false, avgCallDurationMin: 2,
    });
    expect(stats.map(h => h.handlerName)).toEqual(["Giovanni Cabrera", "D'emily Flores", "Demily Flores"]);
    expect(stats.every(h => h.answerRate === null && !h.answerRateAvailable)).toBe(true);
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it("preserves weekly half-open boundaries and no-evidence behavior", async () => {
    const fixture = evidence();
    fixture.calls = [
      call(10, "Giovanni Cabrera", { startedAt: new Date("2026-11-23T04:59:59Z") }),
      call(11, "Giovanni Cabrera", { startedAt: new Date("2026-11-23T05:00:00Z") }),
      call(12, "Giovanni Cabrera", { startedAt: new Date("2026-11-30T05:00:00Z") }),
    ];
    mocks.collect.mockResolvedValue(fixture);
    expect(await getHandlerWeeklyStats(week)).toMatchObject([{ totalCalls: 1, answeredCalls: 1, answerRate: null }]);
    mocks.collect.mockClear();
    expect(await getHandlerWeeklyStats("invalid")).toEqual([]);
    expect(mocks.collect).not.toHaveBeenCalled();
    mocks.collect.mockResolvedValue(null);
    expect(await getHandlerWeeklyStats(week)).toEqual([]);
  });
});

describe("Read-only legacy QA evidence and prompt preparation", () => {
  it("retains Geovanni-only transcript evidence under the canonical weekly name", async () => {
    const transcripts = await groupWeeklyQATranscripts([
      { handlerName: "Geovanni Cabrera", callerType: "member", transcription: "Historical alias evidence" },
    ]);
    const prompt = buildWeeklyQAReviewPrompt(week, handler, transcripts[handler.handlerName] ?? []);
    expect(prompt).toContain("Historical alias evidence");
    expect(prompt).toContain("Sample call transcripts (1 of 2 calls)");
    expect(prompt).not.toContain("No transcripts available");
  });

  it("merges only the confirmed identity while preserving order, five-sample cap and 400-character truncation", async () => {
    const rows = Object.freeze([
      ...Array.from({ length: 7 }, (_, i) => Object.freeze({
        handlerName: i % 2 ? "Giovanni Cabrera" : "Geovanni Cabrera",
        callerType: "member", transcription: `${i}:` + "x".repeat(500),
      })),
      Object.freeze({ handlerName: "D'emily Flores", callerType: null, transcription: "Apostrophe identity" }),
      Object.freeze({ handlerName: "Demily Flores", callerType: "carrier", transcription: "Separate identity" }),
      Object.freeze({ handlerName: "Giovany Cabrera", callerType: "member", transcription: "Not a known alias" }),
    ]);
    const grouped = await groupWeeklyQATranscripts([...rows]);
    expect(Object.keys(grouped)).toEqual(["Giovanni Cabrera", "D'emily Flores", "Demily Flores", "Giovany Cabrera"]);
    expect(grouped["Giovanni Cabrera"]).toHaveLength(5);
    grouped["Giovanni Cabrera"].forEach((text, i) => {
      expect(text).toBe(`[member caller] ${rows[i].transcription!.slice(0, 400)}`);
      expect(rows[i].transcription).toHaveLength(502);
    });
    expect(grouped["D'emily Flores"]).toEqual(["[unknown caller] Apostrophe identity"]);
    expect(grouped["Demily Flores"]).toEqual(["[carrier caller] Separate identity"]);
  });

  it.each([
    { answerRate: null, answerRateAvailable: false },
    { answerRate: 0, answerRateAvailable: false },
    { answerRate: null, answerRateAvailable: true },
  ])("reports unavailable and explicitly forbids grading on missing rate: %j", rate => {
    const prompt = buildWeeklyQAReviewPrompt(week, { ...handler, ...rate }, []);
    expect(prompt).toContain("Unavailable — No actual handler ring/queue denominator is stored.");
    expect(prompt).not.toContain("0% answer rate");
    expect(prompt).not.toContain("null%");
    expect(prompt).toContain("Do not grade, penalize, or infer an answer rate");
    expect(prompt).toContain("Caller types handled: 2 member");
    expect(prompt).toContain("Overdue callbacks: 1");
    expect(prompt).toContain("Callback rate: 50%");
    expect(prompt).toContain("No transcripts available for this week — base scores on call volume and callback metrics only.");
  });

  it("does not hide a genuinely available zero rate if a real denominator is supplied in future", () => {
    expect(buildWeeklyQAReviewPrompt(week, { ...handler, answerRate: 0, answerRateAvailable: true }, []))
      .toContain("1 answered, 0% answer rate");
  });
});
