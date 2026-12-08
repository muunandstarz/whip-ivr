import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const llm = vi.hoisted(() => ({ catalog: vi.fn(), invoke: vi.fn() }));
vi.mock("./_core/llm", () => ({
  listLLMModels: llm.catalog,
  invokeLLM: llm.invoke,
}));
vi.mock("./db", () => ({ getDb: vi.fn() }));
import { getDb } from "./db";
import {
  callHistory,
  callbackLogs,
  handlers,
  intakeRecords,
} from "../drizzle/schema";
import {
  claimsDeskAskRouter,
  createClaimsDeskAskRouter,
} from "./routers/claimsDeskAsk";
import {
  projectClaimsDeskAskMetrics,
  CLAIMS_DESK_ASK_SYSTEM_PROMPT,
} from "./claimsDeskAsk";
import { CLAIMS_ADVICE_CLAUDE_MODEL } from "./claimsAdviceClaude";
import { auditedClaimsDeskAskDependencies } from "./claimsDeskAskReferences";
import {
  deriveClaimsDeskSnapshot,
  type ClaimsDeskEvidence,
} from "./claimsDeskMetrics";
import {
  performanceSyntheticEvidence as evidence,
  performanceFixtureNow,
  performanceFixtureScope,
  syntheticPerformanceCall,
} from "./claimsDeskPerformance.fixture";
import {
  claimsDeskAskInputSchema,
  type ClaimsDeskAskVerifiedReferenceContext,
} from "../shared/claimsDeskAsk";
import type { TrpcContext } from "./_core/context";

const MODEL = CLAIMS_ADVICE_CLAUDE_MODEL;
const metricId = "app:claims-desk-metrics";
const input = {
  question: "How many recorded inbound calls this year?",
  period: "ytd" as const,
  year: 2026,
};
function context(
  role: "admin" | "user" = "admin",
  handlerProfileId: number | null = null,
  preview?: unknown
): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-user",
      role,
      handlerProfileId,
      name: "Private staff name",
      email: "private-staff@example.test",
    },
    req: {
      headers:
        preview === undefined ? {} : { "x-impersonate-handler-id": preview },
    },
    res: {},
  } as TrpcContext;
}
const good = () => ({
  answer:
    "The selected snapshot contains 11 recorded inbound calls. Offered-call coverage is unverified.",
  citations: [metricId],
  uncertainty: ["Retained local history may be incomplete."],
  limitations: ["Human review is required."],
});
function reply(
  answer: unknown = good(),
  model = MODEL,
  finish_reason = "stop"
) {
  return {
    model,
    choices: [
      {
        message: {
          content: typeof answer === "string" ? answer : JSON.stringify(answer),
        },
        finish_reason,
      },
    ],
  };
}
function mockedReadOnlyDb(testEvidence: ClaimsDeskEvidence = evidence) {
  const reads: { table: unknown; fields: unknown; filter?: unknown }[] = [];
  const rowsFor = (table: unknown) =>
    table === handlers
      ? testEvidence.handlers
      : table === intakeRecords
        ? testEvidence.intakes
        : table === callHistory
          ? testEvidence.calls
          : table === callbackLogs
            ? testEvidence.callbacks
            : [];
  const select = vi.fn((fields: unknown) => ({
    from: (table: unknown) => {
      const record: { table: unknown; fields: unknown; filter?: unknown } = {
        table,
        fields,
      };
      reads.push(record);
      const query = {
        where: (filter: unknown) => {
          record.filter = filter;
          return query;
        },
        then: (
          resolve: (rows: unknown[]) => unknown,
          reject?: (reason: unknown) => unknown
        ) => Promise.resolve(rowsFor(table)).then(resolve, reject),
      };
      return query;
    },
  }));
  const db = {
    select,
    transaction: vi.fn(async (cb: (tx: { select: typeof select }) => unknown) =>
      cb({ select })
    ),
    insert: vi.fn(() => {
      throw new Error("Ask must never insert");
    }),
    update: vi.fn(() => {
      throw new Error("Ask must never update");
    }),
    delete: vi.fn(() => {
      throw new Error("Ask must never delete");
    }),
  };
  vi.mocked(getDb).mockResolvedValue(
    db as unknown as NonNullable<Awaited<ReturnType<typeof getDb>>>
  );
  return { db, reads };
}
function sentContext() {
  return JSON.parse(llm.invoke.mock.calls[0][0].messages[1].content).context;
}
const verified = (): ClaimsDeskAskVerifiedReferenceContext => ({
  facts: [
    {
      sourceId: "reference:ga-tax-fixture",
      text: "Synthetic fixture ONLY: example TAVT rate is 7%. This is not real researched law. Reimbursement applicability is not verified.",
      state: "GA",
      verified: true,
      applicableFrom: "2026-01-01",
      applicableThrough: "2026-12-31",
    },
  ],
  sources: [
    {
      sourceId: "reference:ga-tax-fixture",
      title: "Synthetic audit fixture",
      url: "https://official.example.test/ga-tax",
      verified: true,
      verifiedAt: "2026-08-01T12:00:00Z",
    },
  ],
  limitations: ["Synthetic test facts, not real law."],
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(performanceFixtureNow);
  vi.clearAllMocks();
  llm.catalog.mockReset().mockResolvedValue({
    data: [{ id: MODEL, description: "Supported synthetic Claude entry" }],
  });
  llm.invoke.mockReset().mockResolvedValue(reply());
});
afterEach(() => vi.useRealTimers());

describe("Ask Claims Desk explicit authenticated scoped mutation", () => {
  it("is mutation only and does not auto-run on router construction", () => {
    expect(claimsDeskAskRouter._def.procedures.ask._def.type).toBe("mutation");
    const referenceReader = vi.fn();
    createClaimsDeskAskRouter({ referenceReader });
    expect(getDb).not.toHaveBeenCalled();
    expect(llm.catalog).not.toHaveBeenCalled();
    expect(llm.invoke).not.toHaveBeenCalled();
    expect(referenceReader).not.toHaveBeenCalled();
  });
  it("rejects anonymous callers before DB or model access", async () => {
    await expect(
      claimsDeskAskRouter.createCaller({ ...context(), user: null }).ask(input)
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(getDb).not.toHaveBeenCalled();
    expect(llm.catalog).not.toHaveBeenCalled();
  });
  it.each([null, 999])(
    "rejects unlinked/foreign handler %s before source collection or model",
    async id => {
      const { db } = mockedReadOnlyDb();
      await expect(
        claimsDeskAskRouter.createCaller(context("user", id)).ask(input)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(db.transaction).not.toHaveBeenCalled();
      expect(llm.invoke).not.toHaveBeenCalled();
    }
  );
  it.each(["bad", "999", ["2", "1"]])(
    "denies invalid/foreign admin preview %s",
    async preview => {
      const { db } = mockedReadOnlyDb();
      await expect(
        claimsDeskAskRouter
          .createCaller(context("admin", null, preview))
          .ask(input)
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(db.transaction).not.toHaveBeenCalled();
      expect(llm.invoke).not.toHaveBeenCalled();
    }
  );
  it("uses caller scope rather than a user's attempted preview broadening", async () => {
    mockedReadOnlyDb();
    const result = await claimsDeskAskRouter
      .createCaller(context("user", 2, "1"))
      .ask(input);
    expect(result.provenance.scope).toEqual({
      kind: "handler",
      handlerId: 2,
      sourceHandlerIds: [2],
    });
    expect(sentContext().metrics.performance.selected.inboundReceived).toBe(1);
    expect(sentContext().metrics.performance.selected.answerRate).toBeNull();
  });
  it("native admin sees all; handler and admin preview see only canonical scoped aggregate", async () => {
    const { db, reads } = mockedReadOnlyDb();
    const native = await claimsDeskAskRouter.createCaller(context()).ask(input);
    expect(native.provenance.scope.kind).toBe("all");
    expect(sentContext().metrics.performance.selected.inboundReceived).toBe(11);
    const personalReadsStart = reads.length;
    llm.invoke.mockClear();
    const handler = await claimsDeskAskRouter
      .createCaller(context("user", 2))
      .ask(input);
    expect(handler.provenance.scope.handlerId).toBe(2);
    expect(sentContext().metrics.performance.selected.inboundReceived).toBe(1);
    llm.invoke.mockClear();
    const preview = await claimsDeskAskRouter
      .createCaller(context("admin", null, "2"))
      .ask(input);
    expect(preview.provenance.scope.handlerId).toBe(2);
    expect(
      sentContext().metrics.performance.ytdProgress.current.inboundReceived
    ).toBe(1);
    expect(
      reads
        .slice(personalReadsStart)
        .filter(r => r.table === callHistory)
        .every(r => r.filter !== undefined)
    ).toBe(true);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });
  it("returns only the server-authorized reporting aliases, never merges unconfirmed identities or sends alias IDs to Claude", async () => {
    // Established exact aliases from the canonical resolver; all calls are synthetic.
    const roster = [
      { id: 1, name: "Geovanni Cabrera", aircallUserId: 101, active: true },
      { id: 2, name: "Giovanni Cabrera", aircallUserId: 101, active: true },
      { id: 3, name: "D'emily Flores", aircallUserId: 103, active: true },
      { id: 4, name: "Demily Flores", aircallUserId: 103, active: true },
    ];
    const { db, reads } = mockedReadOnlyDb({
      handlers: roster,
      calls: roster.map(h =>
        syntheticPerformanceCall(h.id, "2026-07-06T14:00:00Z", "answered", {
          handlerId: h.id,
          agentId: h.aircallUserId,
          agentName: h.name,
        })
      ),
      intakes: [],
      callbacks: [],
    });
    for (const caller of [context("user", 1), context("admin", null, "1")]) {
      llm.invoke.mockClear();
      const result = await claimsDeskAskRouter.createCaller(caller).ask(input);
      expect(result.provenance.scope).toEqual({
        kind: "handler",
        handlerId: 2,
        sourceHandlerIds: [1, 2],
      });
      expect(sentContext().metrics.performance.selected.inboundReceived).toBe(
        2
      );
      expect(JSON.stringify(sentContext())).not.toContain("sourceHandlerIds");
      expect(JSON.stringify(sentContext())).not.toContain("Cabrera");
    }
    llm.invoke.mockClear();
    const separate = await claimsDeskAskRouter
      .createCaller(context("user", 3))
      .ask(input);
    expect(separate.provenance.scope).toEqual({
      kind: "handler",
      handlerId: 3,
      sourceHandlerIds: [3],
    });
    expect(sentContext().metrics.performance.selected.inboundReceived).toBe(1);
    expect(
      reads
        .filter(r => r.table === callHistory)
        .every(r => r.filter !== undefined)
    ).toBe(true);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });
  it("does not accept client handler/scope/record/history/policy/customer input", async () => {
    for (const field of [
      "handlerId",
      "sourceHandlerIds",
      "scope",
      "records",
      "history",
      "qa",
      "ticket",
      "mail",
      "source",
      "customer",
      "policy",
    ]) {
      await expect(
        claimsDeskAskRouter
          .createCaller(context())
          .ask({ ...input, [field]: "forged private source" } as any)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(getDb).not.toHaveBeenCalled();
    expect(llm.invoke).not.toHaveBeenCalled();
  });
  it.each([
    { question: " " },
    { question: "a".repeat(2001) },
    { ...input, year: 2026.5 },
    { ...input, month: "2025-01" },
    { ...input, month: "2026-13" },
    { ...input, state: "XX" },
  ])("rejects missing, too-long and conflicting picker input %j", async bad => {
    await expect(
      claimsDeskAskRouter.createCaller(context()).ask(bad as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(getDb).not.toHaveBeenCalled();
    expect(llm.invoke).not.toHaveBeenCalled();
  });
  it("normalizes the safe state picker and reuses canonical period defaults", () => {
    expect(
      claimsDeskAskInputSchema.parse({
        question: "  Tax reference?  ",
        state: " ga ",
      })
    ).toEqual({ question: "Tax reference?", state: "GA" });
  });
});

describe("Positive aggregate privacy projection from real canonical snapshot", () => {
  it("projects the recorded phone/email/SMS callback rule without the superseded telephone-only warning", () => {
    const snapshot = deriveClaimsDeskSnapshot(
      evidence, { period: "ytd", year: 2026 }, performanceFixtureNow, performanceFixtureScope
    );
    const warnings = projectClaimsDeskAskMetrics(snapshot).missingDataWarnings;
    expect(warnings).toContain("First valid recorded phone, email or SMS disposition determines return time. Closed without callback is excluded from SLA success.");
    expect(warnings.every(w => !w.includes("email/SMS is not a returned call"))).toBe(true);
  });
  it("strips hidden record rows, caller/staff identity, transcript, QA, policy, ticket and mail fields", () => {
    const snapshot = deriveClaimsDeskSnapshot(
      evidence,
      { period: "ytd", year: 2026 },
      performanceFixtureNow,
      performanceFixtureScope
    );
    const secret = "PRIVATE_RECORD_CANARY";
    snapshot.records.rows.forEach(row =>
      Object.assign(row, {
        callerName: secret,
        callerPhone: secret,
        summary: secret,
        transcript: secret,
        qa: secret,
        policy: secret,
      })
    );
    Object.assign(snapshot, {
      qa: secret,
      ticket: secret,
      mail: secret,
      source: secret,
      customer: secret,
      policy: secret,
      transcript: secret,
    });
    snapshot.handlerMetrics.forEach(row => {
      row.name = secret;
    });
    snapshot.scope.handlerName = secret;
    snapshot.limitations.push({
      code: "unknown_new_record_field",
      message: secret,
    });
    snapshot.limitations[0].message = secret;
    snapshot.performance!.selected.label = secret;
    snapshot.performance!.selected.coverageReason = secret;
    snapshot.performance!.unanswered.byOutcome[0].status = secret;
    const projected = projectClaimsDeskAskMetrics(snapshot);
    const json = JSON.stringify(projected);
    expect(json).not.toContain(secret);
    for (const key of [
      "callerName",
      "callerPhone",
      "handlerName",
      "sourceHandlerIds",
      "rows",
      "transcript",
      "policy",
      "qa",
      "ticket",
      "mail",
      "customer",
      "callHistoryId",
      "intakeId",
      "selection",
    ])
      expect(json).not.toContain(`"${key}"`);
    expect(projected.performance!.selected.inboundReceived).toBe(11);
    expect(projected.performance!.historicalAvailability.status).toBe(
      "unavailable"
    );
  });
  it("passes only safe aggregate context to Claude, no source/customer prompt stuffing", async () => {
    mockedReadOnlyDb();
    await claimsDeskAskRouter.createCaller(context()).ask(input);
    const body = llm.invoke.mock.calls[0][0];
    expect(body.model).toBe(MODEL);
    expect(body.response_format.json_schema.strict).toBe(true);
    const prompt = body.messages[1].content;
    for (const secret of [
      "Synthetic caller",
      "Synthetic Handler A",
      "Synthetic test evidence",
      "Private staff name",
      "private-staff@example.test",
      "callHistoryId",
      "callerPhone",
      "records",
    ])
      expect(prompt).not.toContain(`"${secret}"`);
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(CLAIMS_DESK_ASK_SYSTEM_PROMPT).toContain("Never infer lunch");
    expect(CLAIMS_DESK_ASK_SYSTEM_PROMPT).toContain("missing retained records");
  });
});

describe("Claude helper only and strict structured citation response", () => {
  it.each(["", "unsupported", "superseded", "retired", "deprecated"])(
    "catalog missing/unusable %s never substitutes provider",
    async status => {
      mockedReadOnlyDb();
      llm.catalog.mockResolvedValue({
        data: status
          ? [{ id: MODEL, description: status }]
          : [{ id: "generic-model" }],
      });
      await expect(
        claimsDeskAskRouter.createCaller(context()).ask(input)
      ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect(llm.invoke).not.toHaveBeenCalled();
    }
  );
  it.each(["generic-model", "gpt-5-mini", "claude-other"])(
    "rejects source unknown/generic response model %s",
    async model => {
      mockedReadOnlyDb();
      llm.invoke.mockResolvedValue(reply(good(), model));
      await expect(
        claimsDeskAskRouter.createCaller(context()).ask(input)
      ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
      expect(llm.invoke).toHaveBeenCalledOnce();
    }
  );
  it.each(["length", "content_filter", "tool_calls"])(
    "rejects incomplete finish reason %s",
    async reason => {
      mockedReadOnlyDb();
      llm.invoke.mockResolvedValue(reply(good(), MODEL, reason));
      await expect(
        claimsDeskAskRouter.createCaller(context()).ask(input)
      ).rejects.toBeDefined();
      expect(llm.invoke).toHaveBeenCalledOnce();
    }
  );
  it.each([
    "",
    "plain answer not JSON",
    "```json\n{}\n```",
    {},
    { ...good(), uncertainty: undefined },
    { ...good(), extra: true },
    { ...good(), answer: "x".repeat(6001) },
    { ...good(), limitations: [""] },
  ])("rejects malformed/empty/missing/too-long response %j", async value => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(reply(value));
    await expect(
      claimsDeskAskRouter.createCaller(context()).ask(input)
    ).rejects.toBeDefined();
  });
  it.each([
    "unknown:source",
    "https://evil.test",
    "javascript:alert",
    "reference:ga-unverified",
  ])("rejects malicious or unsupplied citation %s", async id => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(reply({ ...good(), citations: [id] }));
    await expect(
      claimsDeskAskRouter.createCaller(context()).ask(input)
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it.each([
    "See https://evil.test",
    "See [source](//evil.test)",
    "<a href='https://evil.test'>source</a>",
    "javascript:alert(1)",
    "Review /kb/reference-hub",
  ])("rejects arbitrary model-authored URL/HTML %s", async answer => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(reply({ ...good(), answer }));
    await expect(
      claimsDeskAskRouter.createCaller(context()).ask(input)
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("server resolves allowed IDs to known source metadata only and deduplicates citations", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({ ...good(), citations: [metricId, metricId] })
    );
    const answer = await claimsDeskAskRouter.createCaller(context()).ask(input);
    expect(answer.citations).toEqual([
      {
        sourceId: metricId,
        title: "Scoped Claims Desk aggregate performance snapshot",
        url: "/call-tracking",
        kind: "app_metrics",
      },
    ]);
    expect(answer.provenance).toMatchObject({
      provider: "anthropic",
      model: MODEL,
      humanReviewRequired: true,
      snapshotAt: performanceFixtureNow.toISOString(),
    });
  });
  it("rejects unsupported source-free factual answer rather than accepting generic model knowledge", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer: "The handler was at lunch for 90 minutes.",
        citations: [],
      })
    );
    await expect(
      claimsDeskAskRouter.createCaller(context()).ask(input)
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("withholds fabricated lunch/away claims even with a valid metric citation", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer: "The handler was at lunch for 90 minutes.",
        limitations: ["The handler was away for 90 minutes."],
      })
    );
    const result = await claimsDeskAskRouter
      .createCaller(context())
      .ask({ question: "Why did those calls go unanswered?" });
    expect(result.answer).toContain("cannot identify lunch");
    expect(JSON.stringify(result)).not.toContain("90 minutes");
  });
  it.each(["ftp://evil.test", "evil.com", "//evil.test"])(
    "blocks alternate model URL forms %s",
    async url => {
      mockedReadOnlyDb();
      llm.invoke.mockResolvedValue(reply({ ...good(), uncertainty: [url] }));
      await expect(
        claimsDeskAskRouter.createCaller(context()).ask(input)
      ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    }
  );
});

describe("Audited reference adapter and bounded preserved resources", () => {
  it("integrates the actual partial GA audit, qualified 7% TAVT and known citations while keeping Dec 1 reference and Dec 2 metrics dates separate", async () => {
    const now = new Date("2026-12-02T15:00:00.000Z");
    vi.setSystemTime(now);
    const { db } = mockedReadOnlyDb();
    const taxId = "reference:GA:GA04";
    const settlementId = "reference:GA:GA07";
    llm.invoke.mockResolvedValue(
      reply({
        answer:
          "The partial audit as of 2026-12-01 supports standard 7% Georgia title ad valorem tax (TAVT) for vehicles purchased or leased on or after 2023-07-01 and titled in Georgia, subject to exceptions and tax basis. This is not a universal TL reimbursement percentage. The separate first-party total-loss rule concerns personal private-passenger policies with ACV or replacement settlement and applicable taxes/license/transfer fees, subject to policy, deductible and comparability qualifications. Confirm transaction/loss dates and obtain human review; this is not live current-law verification.",
        citations: [taxId, settlementId],
        uncertainty: [
          "Claim type, vehicle, transaction/loss dates and applicable exceptions need separate verification.",
        ],
        limitations: [
          "A partial reference audit is not complete certification or a claim determination.",
        ],
      })
    );
    const result = await createClaimsDeskAskRouter(
      auditedClaimsDeskAskDependencies
    )
      .createCaller(context())
      .ask({
        ...input,
        question:
          "What's the TL tax percentage for GA for a claimed 2025-01-01 loss?",
        state: "GA",
      });
    const sent = sentContext();
    const facts = sent.reference.facts
      .map((f: { text: string }) => f.text)
      .join(" ");
    expect(sent.reference).toMatchObject({
      state: "GA",
      date: "2026-12-01",
      status: "partial",
    });
    expect(facts).toContain("fees.taxRate: 7% TAVT");
    expect(facts).toContain("First-party");
    expect(facts).toContain("personal private-passenger");
    expect(facts).toContain("2023-07-01");
    expect(facts).toContain("Audited snapshot: 2026-12-01");
    expect(
      sent.reference.facts.some(
        (f: { sourceId: string }) => f.sourceId === taxId
      )
    ).toBe(true);
    expect(
      sent.reference.facts.some(
        (f: { sourceId: string }) => f.sourceId === settlementId
      )
    ).toBe(true);
    expect(sent.metrics.snapshotAt).toBe(now.toISOString());
    expect(sent.metrics.performance.selected.inboundReceived).toBe(11);
    expect(result.provenance).toMatchObject({
      provider: "anthropic",
      model: MODEL,
      humanReviewRequired: true,
      snapshotAt: now.toISOString(),
      runAt: now.toISOString(),
      referenceDate: "2026-12-01",
      referenceStatus: "partial",
      state: "GA",
      scope: { kind: "all", handlerId: null, sourceHandlerIds: [] },
    });
    expect(result.answer).toContain("7%");
    expect(result.answer).toContain(
      "not a universal TL reimbursement percentage"
    );
    expect(result.citations).toEqual([
      expect.objectContaining({
        sourceId: taxId,
        kind: "verified_reference",
        url: "https://dor.georgia.gov/motor-vehicles/vehicle-registration-license-plates/vehicle-taxes-title-ad-valorem-tax-tavt-and",
        verifiedAt: "2026-12-02T04:19:18.000Z",
      }),
      expect.objectContaining({
        sourceId: settlementId,
        kind: "verified_reference",
        url: "https://rules.sos.ga.gov/gac/120-2-52-.06",
      }),
    ]);
    expect(result.limitations.join(" ")).toContain(
      "partial audit as of 2026-12-01"
    );
    expect(result.limitations.join(" ")).toContain(
      "not automatically total-loss reimbursement"
    );
    expect(result.limitations.join(" ")).toContain(
      "no jurisdiction is fully certified"
    );
    const body = llm.invoke.mock.calls[0][0];
    expect(body.model).toBe(MODEL);
    expect(body.messages[0].content).toContain(
      "Keep the reference audit date/status separate"
    );
    expect(body.messages[1].content).not.toContain("https://dor.georgia.gov/");
    expect(
      body.response_format.json_schema.schema.properties.citations.items.enum
    ).toEqual(expect.arrayContaining([taxId, settlementId]));
    expect(body.tools).toBeUndefined();
    expect(llm.catalog).toHaveBeenCalledOnce();
    expect(llm.invoke).toHaveBeenCalledOnce();
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
    expect(db.delete).not.toHaveBeenCalled();
  });
  it("withholds unsupported tax percentage, distinguishes vehicle tax/TAVT/TL applicability", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({ ...good(), answer: "GA TL tax is always 7%." })
    );
    const answer = await claimsDeskAskRouter
      .createCaller(context())
      .ask({ question: "what's the tl tax percentage for ga", state: "GA" });
    expect(answer.answer).not.toContain("7%");
    expect(answer.answer).toContain("Ordinary vehicle tax");
    expect(answer.answer).toContain("(TAVT)");
    expect(answer.answer).toContain("reimbursement");
    expect(answer.provenance.referenceStatus).toBe("unavailable");
    expect(sentContext().reference.facts).toEqual([]);
    expect(answer.limitations.join(" ")).toContain("adapter is not connected");
  });
  it("only takes applicable verified facts from server injection, known HTTPS citation comes from adapter not model", async () => {
    mockedReadOnlyDb();
    const reader = vi.fn().mockResolvedValue(verified());
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer:
          "The synthetic verified fixture states 7% TAVT; reimbursement applicability is not verified.",
        citations: ["reference:ga-tax-fixture"],
      })
    );
    const answer = await createClaimsDeskAskRouter({ referenceReader: reader })
      .createCaller(context())
      .ask({ question: "GA TAVT tax?", state: "GA" });
    expect(reader).toHaveBeenCalledWith("GA", "2026-08-10");
    expect(answer.provenance.referenceStatus).toBe("verified");
    expect(answer.citations[0].url).toBe(
      "https://official.example.test/ga-tax"
    );
    expect(llm.invoke.mock.calls[0][0].messages[1].content).not.toContain(
      "https://official.example.test"
    );
  });
  it.each([
    "unverified",
    "expired",
    "foreign",
    "source-missing",
    "malicious-url",
    "reader-fails",
  ])("withholds invalid reference context %s", async mode => {
    mockedReadOnlyDb();
    const data = verified();
    if (mode === "unverified") (data.facts[0] as any).verified = false;
    if (mode === "expired") data.facts[0].applicableThrough = "2025-12-31";
    if (mode === "foreign") data.facts[0].state = "FL";
    if (mode === "source-missing") data.sources = [];
    if (mode === "malicious-url") data.sources[0].url = "javascript:alert(1)";
    const reader =
      mode === "reader-fails"
        ? vi.fn().mockRejectedValue(new Error("Private failure"))
        : vi.fn().mockResolvedValue(data);
    const answer = await createClaimsDeskAskRouter({ referenceReader: reader })
      .createCaller(context())
      .ask({ question: "GA tax?", state: "GA" });
    expect(answer.provenance.referenceStatus).toBe("unavailable");
    expect(sentContext().reference.facts).toEqual([]);
    expect(answer.limitations.join(" ")).not.toContain("Private failure");
  });
  it("rejects model citation to a withheld unverified source", async () => {
    mockedReadOnlyDb();
    const data = verified();
    (data.facts[0] as any).verified = false;
    llm.invoke.mockResolvedValue(
      reply({ ...good(), citations: ["reference:ga-tax-fixture"] })
    );
    await expect(
      createClaimsDeskAskRouter({ referenceReader: async () => data })
        .createCaller(context())
        .ask({ question: "GA tax?", state: "GA" })
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("never treats metric/internal citation as verified statutory authority", async () => {
    mockedReadOnlyDb();
    await expect(
      createClaimsDeskAskRouter({ referenceReader: async () => verified() })
        .createCaller(context())
        .ask({ question: "GA TAVT tax?", state: "GA" })
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("rejects a fabricated tax percentage even with a valid audited source ID", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer: "The synthetic TAVT rate is 9%.",
        citations: ["reference:ga-tax-fixture"],
      })
    );
    await expect(
      createClaimsDeskAskRouter({ referenceReader: async () => verified() })
        .createCaller(context())
        .ask({ question: "GA TAVT tax?", state: "GA" })
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });
  it("withholds unsupported tax percentages in all model prose, not just the answer", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer: "GA TL tax is 7%.",
        limitations: ["The universal reimbursement rate is 7%."],
      })
    );
    const result = await claimsDeskAskRouter
      .createCaller(context())
      .ask({ question: "GA TL tax percentage?", state: "GA" });
    expect(JSON.stringify(result)).not.toContain("7%");
    expect(result.citations).toEqual([
      expect.objectContaining({
        sourceId: "internal:reference-hub-navigation",
        url: "/kb/reference-hub",
        kind: "internal_resource",
      }),
    ]);
  });
  it("retrieves only matching preserved internal facts, clearly not state law or record/code stuffing", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer:
          "The internal shop directory lists Laurel and Rockville. Confirm current availability directly.",
        citations: ["internal:total-recon"],
      })
    );
    const answer = await claimsDeskAskRouter
      .createCaller(context())
      .ask({ question: "Where are Total Recon partner repair shops?" });
    expect(answer.citations[0]).toMatchObject({
      kind: "internal_resource",
      url: "/kb/total-recon",
    });
    expect(sentContext().internalResources).toHaveLength(1);
    expect(sentContext().internalResources[0].facts.join(" ")).toContain(
      "3521 Whiskey Bottom Rd"
    );
    expect(sentContext().internalResources[0].facts.join(" ")).not.toContain(
      "const "
    );
  });
  it("preserves escalation approval/checklist facts but never retrieves actual tickets/mail/source records", async () => {
    mockedReadOnlyDb();
    llm.invoke.mockResolvedValue(
      reply({
        ...good(),
        answer:
          "Every escalation needs approval and a complete required checklist before roundtable. This is internal procedure only.",
        citations: ["internal:denied-escalation"],
      })
    );
    const answer = await claimsDeskAskRouter
      .createCaller(context())
      .ask({ question: "How does the denied escalation checklist work?" });
    expect(answer.citations[0].url).toBe("/kb/denied-escalation");
    expect(sentContext().internalResources[0].facts.join(" ")).toContain(
      "Whip is not a member of ARB"
    );
  });
});
