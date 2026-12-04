// Retained pre-retirement domain regression only. Production lifecycle is tested unmocked in lossIntakeRetirement.test.ts.
vi.mock("../shared/lossIntakeLifecycle", () => ({ LOSS_INTAKE_DISPATCH_RETIRED: false, LOSS_INTAKE_DISPATCH_RETIRED_MESSAGE: "retired" }));
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const dbMocks = vi.hoisted(() => ({
  finishLossIntakeSyncRun: vi.fn(),
  findPrimaryLossIntakeClaimByDuplicateGroup: vi.fn(),
  getLossIntakeClaimBySlackKey: vi.fn(),
  getLossIntakeSettings: vi.fn(),
  listLossIntakeClaims: vi.fn(),
  startLossIntakeSyncRun: vi.fn(),
  upsertLossIntakeClaimBundle: vi.fn(),
}));

vi.mock("./lossIntakeDb", () => dbMocks);
// Explicit synthetic Tracker boundary: retained source parsing tests never read live Sheets/tokens.
vi.mock("./claimsTrackerCorroboration", async original => {
  const actual = await original<typeof import("./claimsTrackerCorroboration")>();
  return { ...actual, getClaimsTrackerIndex: vi.fn(async () => actual.buildClaimsTrackerIndex({ allReportedIncidentsStatus: [] })) };
});


import { ENV } from "./_core/env";
import { runLossIntakeSlackSync } from "./lossIntakeSlackSync";

const originalToken = ENV.slackBotToken;

function slackResponse(body: Record<string, unknown>, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fnolText() {
  return [
    "*Market*",
    "Phoenix",
    "*Vehicle Type*",
    "Tesla",
    "*Last 6 of VIN*",
    "123456",
    "*Member Name/Customer ID*",
    "Example Member, 12345",
  ].join("\n");
}

describe("runLossIntakeSlackSync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ENV.slackBotToken = "xoxb-test";
    dbMocks.startLossIntakeSyncRun.mockResolvedValue(7);
    dbMocks.finishLossIntakeSyncRun.mockResolvedValue(undefined);
    dbMocks.getLossIntakeSettings.mockResolvedValue({
      claimsChannelId: "C-CLAIMS",
      remoteMarketsChannelId: "C-REMOTE",
      escalationsChannelId: "C-ESCALATIONS",
      claimsProcessingChannelId: "C-PROCESSING",
      firstContactSlaMinutes: 10,
      atRiskMinutes: 7,
      lastSuccessfulSyncAt: null,
      agentAssignments: [
        { slackUserId: "U-REP", handlerId: 42, handlerName: "Assigned Rep" },
      ],
    });
    dbMocks.listLossIntakeClaims.mockResolvedValue({ claims: [], total: 0 });
    dbMocks.getLossIntakeClaimBySlackKey.mockResolvedValue(null);
    dbMocks.findPrimaryLossIntakeClaimByDuplicateGroup.mockResolvedValue(null);
    dbMocks.upsertLossIntakeClaimBundle.mockResolvedValue(99);
  });

  afterEach(() => {
    ENV.slackBotToken = originalToken;
    vi.unstubAllGlobals();
  });

  it("discovers an FNOL parent, reads its thread, analyzes it, and persists one claim bundle", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const method = url.pathname.split("/").pop();
      if (method === "conversations.history") {
        const channel = url.searchParams.get("channel");
        return slackResponse({
          ok: true,
          messages: channel === "C-CLAIMS"
            ? [{ type: "message", subtype: "bot_message", ts: "1750000000.000100", text: fnolText(), files: [] }]
            : [],
          response_metadata: { next_cursor: "" },
        });
      }
      if (method === "conversations.replies") {
        return slackResponse({
          ok: true,
          messages: [
            { type: "message", ts: "1750000000.000100", text: fnolText(), files: [] },
            {
              type: "message",
              ts: "1750000300.000100",
              user: "U-REP",
              text: "Calling now. Facts of Loss: Rear impact. Preliminary Liability: Other driver. TNC Status: Offline. Requested Tesla footage. Good to go.",
            },
          ],
          response_metadata: { next_cursor: "" },
        });
      }
      if (method === "chat.getPermalink") {
        return slackResponse({ ok: true, permalink: "https://workspace.slack.com/archives/C-CLAIMS/p1750000000000100" });
      }
      throw new Error(`Unexpected Slack method: ${method}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runLossIntakeSlackSync();

    expect(result).toEqual({
      claimsDiscovered: 1,
      claimsUpdated: 1,
      eventsProcessed: 2,
      targetsProcessed: 1,
      channelErrors: [],
    });
    expect(dbMocks.upsertLossIntakeClaimBundle).toHaveBeenCalledTimes(1);
    const bundle = dbMocks.upsertLossIntakeClaimBundle.mock.calls[0][0];
    expect(bundle.parent.slackKey).toBe("C-CLAIMS:1750000000.000100");
    expect(bundle.analysis.assignedHandlerId).toBe(42);
    expect(bundle.analysis.firstContactMinutes).toBe(5);
    expect(bundle.analysis.stage).toBe("complete");
    expect(bundle.analysis.teslaFootageRequested).toBe(true);
    expect(dbMocks.finishLossIntakeSyncRun).toHaveBeenCalledWith(7, {
      status: "success",
      ...result,
      errorMessage: null,
    });
  });

  it("accepts an explicit bounded time window for a deliberate historical replay", async () => {
    const replyTargets: string[] = [];
    dbMocks.listLossIntakeClaims.mockResolvedValue({
      claims: [{ channelId: "C-CLAIMS", channelName: "claims", slackMessageTs: "1740000000.000100", slackPermalink: null }],
      total: 1,
    });
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const method = url.pathname.split("/").pop();
      if (method === "conversations.history") {
        expect(url.searchParams.get("oldest")).toBe("1750000000.000000");
        expect(url.searchParams.get("latest")).toBe("1750000100.000000");
        const channel = url.searchParams.get("channel");
        return slackResponse({
          ok: true,
          messages: channel === "C-CLAIMS"
            ? [
                { type: "message", ts: "1750000000.000100", text: fnolText(), files: [] },
                { type: "message", ts: "1750000001.000100", text: fnolText(), files: [] },
              ]
            : [],
          response_metadata: { next_cursor: "" },
        });
      }
      if (method === "conversations.replies") {
        replyTargets.push(url.searchParams.get("ts") ?? "");
        return slackResponse({
          ok: true,
          messages: [{ type: "message", ts: "1750000000.000100", text: fnolText(), files: [] }],
          response_metadata: { next_cursor: "" },
        });
      }
      if (method === "chat.getPermalink") return slackResponse({ ok: true, permalink: "https://workspace.slack.com/archives/C-CLAIMS/p1750000000000100" });
      throw new Error(`Unexpected Slack method: ${method}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runLossIntakeSlackSync({ oldest: "1750000000.000000", latest: "1750000100.000000", maxThreads: 1 });

    expect(result.targetsProcessed).toBe(1);
    expect(result.claimsUpdated).toBe(1);
    expect(dbMocks.upsertLossIntakeClaimBundle).toHaveBeenCalledTimes(1);
    expect(replyTargets).toEqual(["1750000000.000100"]);
  });

  it("keeps scheduled replay capacity narrow while allowing a deliberately bounded historical pass", () => {
    const source = readFileSync(resolve(import.meta.dirname, "lossIntakeSlackSync.ts"), "utf8");
    expect(source).toContain("const MAX_SCHEDULED_THREADS_PER_RUN = 75");
    expect(source).toContain("const MAX_HISTORICAL_REPLAY_THREADS = 300");
    expect(source).toContain("input.oldest ? MAX_HISTORICAL_REPLAY_THREADS : MAX_SCHEDULED_THREADS_PER_RUN");
  });

  it("records a failed sync when the server Slack token is missing", async () => {
    ENV.slackBotToken = "";

    await expect(runLossIntakeSlackSync()).rejects.toThrow("SLACK_BOT_TOKEN");
    expect(dbMocks.finishLossIntakeSyncRun).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ status: "failed" }),
    );
    expect(dbMocks.upsertLossIntakeClaimBundle).not.toHaveBeenCalled();
  });

  it("continues readable source channels when one configured channel cannot be read", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      const method = url.pathname.split("/").pop();
      if (method === "conversations.history" && url.searchParams.get("channel") === "C-ESCALATIONS") {
        return slackResponse({ ok: false, error: "channel_not_found" });
      }
      if (method === "conversations.history") return slackResponse({ ok: true, messages: [], response_metadata: { next_cursor: "" } });
      throw new Error(`Unexpected Slack method: ${method}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await runLossIntakeSlackSync();

    expect(result.claimsUpdated).toBe(0);
    expect(result.channelErrors).toEqual([expect.stringContaining("#escalations")]);
    expect(dbMocks.finishLossIntakeSyncRun).toHaveBeenCalledWith(7, expect.objectContaining({ status: "success", errorMessage: expect.stringContaining("#escalations") }));
  });
});
