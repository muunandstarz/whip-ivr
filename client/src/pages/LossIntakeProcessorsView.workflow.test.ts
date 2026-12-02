// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const mocks = vi.hoisted(() => ({
  user: { id: 77, role: "user", handlerProfileId: 3 },
  preview: null as { id: number } | null,
  access: {
    canRead: true,
    canWrite: true,
    preview: false,
    actorKey: "handler:3",
    handlerId: 3,
    handlerName: "Mary Joy Badua",
  } as any,
  queue: null as any,
  queueError: null as Error | null,
  fetching: false,
  accessHook: vi.fn(),
  listHook: vi.fn(),
  historyHook: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  claim: vi.fn(),
  filed: vi.fn(),
  notClaim: vi.fn(),
  claimOptions: null as any,
  filedOptions: null as any,
  claimPending: false,
  filedPending: false,
  accessFresh: true,
  listFresh: true,
  accessError: null as Error | null,
}));
vi.mock("@/_core/hooks/useAuth", () => ({
  useAuth: () => ({ user: mocks.user }),
}));
vi.mock("@/contexts/ImpersonationContext", () => ({
  useImpersonation: () => ({
    impersonating: mocks.preview,
    isImpersonating: Boolean(mocks.preview),
  }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      lossIntakeProcessors: {
        list: { invalidate: mocks.invalidate },
        count: { invalidate: mocks.invalidate },
        history: { invalidate: mocks.invalidate },
      },
    }),
    lossIntakeProcessors: {
      access: { useQuery: mocks.accessHook },
      list: { useQuery: mocks.listHook },
      history: { useQuery: mocks.historyHook },
      claimFiling: {
        useMutation: (options: any) => {
          mocks.claimOptions = options;
          return { mutate: mocks.claim, isPending: mocks.claimPending };
        },
      },
      markFiled: {
        useMutation: (options: any) => {
          mocks.filedOptions = options;
          return { mutate: mocks.filed, isPending: mocks.filedPending };
        },
      },
      markNotAClaim: {
        useMutation: () => ({ mutate: mocks.notClaim, isPending: false }),
      },
    },
  },
}));
import LossIntakeProcessorsView from "./LossIntakeProcessorsView";
import type { ProcessorRecord } from "@shared/lossIntakeProcessors";
function row(
  id: number,
  overrides: Record<string, unknown> = {}
): ProcessorRecord {
  return {
    id,
    memberName: `Synthetic Member ${id}`,
    customerId: `TEST-${id}`,
    vinLastSix: String(100000 + id),
    market: "Synthetic",
    dateOfLoss: "2026-11-01",
    postedAt: new Date("2026-12-01T15:00:00Z"),
    lastSyncedAt: new Date("2026-12-01T16:00:00Z"),
    processorStatus: "not_started",
    processorClaimNumber: null,
    processorTakenByHandlerId: null,
    processorTakenByName: null,
    processorTakenAt: null,
    processorStatusUpdatedBy: null,
    processorFiledVisibleUntil: null,
    channelName: "claims",
    factsOfLoss: "Synthetic preserved collision facts",
    missingElements: '["photos", "rideshare status"]',
    dataWarnings: null,
    preliminaryLiability: null,
    rideshareStatus: null,
    hasPhotos: false,
    attachmentCount: 0,
    slackPermalink: "https://synthetic.slack.com/archives/CHWRXH4HK/p123",
    ...overrides,
  } as ProcessorRecord;
}
let root: Root;
let container: HTMLDivElement;
const text = () => container.textContent ?? "";
const button = (label: string, within: ParentNode = container) =>
  Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
    b => b.textContent?.trim() === label
  )!;
async function mount() {
  await act(async () =>
    root.render(React.createElement(LossIntakeProcessorsView))
  );
}
async function click(label: string) {
  await act(async () => button(label).click());
}
async function change(id: string, value: string) {
  const el = container.querySelector<HTMLInputElement | HTMLSelectElement>(
    `#${id}`
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.preview = null;
  mocks.user = { id: 77, role: "user", handlerProfileId: 3 };
  mocks.access = {
    canRead: true,
    canWrite: true,
    preview: false,
    actorKey: "handler:3",
    handlerId: 3,
    handlerName: "Mary Joy Badua",
  };
  mocks.queue = {
    items: [
      row(1),
      row(2, {
        channelName: "remote-markets",
        processorStatus: "filing",
        processorTakenByHandlerId: 30002,
        processorTakenByName: "Daryl Ochate",
      }),
    ],
    reviewItems: [],
    available: true,
    warning: null,
    counts: { total: 2, not_started: 1, filing: 1, filed: 0, review: 0 },
    access: mocks.access,
    refreshedAt: new Date("2026-12-01T18:00:00Z"),
  };
  mocks.queueError = null;
  mocks.fetching = false;
  mocks.claimPending = false;
  mocks.filedPending = false;
  mocks.accessFresh = true;
  mocks.listFresh = true;
  mocks.accessError = null;
  mocks.accessHook.mockImplementation(() => ({
    data: mocks.access,
    isFetchedAfterMount: mocks.accessFresh,
    isLoading: false,
    isFetching: false,
    error: mocks.accessError,
  }));
  mocks.listHook.mockImplementation(() => ({
    data: mocks.queue,
    isFetchedAfterMount: mocks.listFresh,
    error: mocks.queueError,
    isLoading: false,
    isFetching: mocks.fetching,
    refetch: mocks.refetch,
  }));
  mocks.historyHook.mockImplementation(() => ({
    data: [],
    error: null,
    isLoading: false,
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("restored processor filing UI", () => {
  it("loads separate processor endpoints with bounded visible/focus polling and no Intake reads", async () => {
    await mount();
    expect(text()).toContain("2 of 2 eligible notices");
    expect(text()).toContain("Do not call the member.");
    expect(mocks.listHook).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        enabled: true,
        refetchInterval: 8000,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
      })
    );
    expect(text()).toContain("not real-time push");
    expect(text()).toContain("integration is pending");
  });
  it("full queue counts persist while search/channel/status filters narrow displayed rows", async () => {
    await mount();
    await change("processor-search", "Member 1");
    expect(text()).toContain("1 of 2 eligible notices");
    expect(text()).not.toContain("Synthetic Member 2");
    await click("Reset processor filters");
    await change("processor-channel", "claims-remotemarkets");
    expect(text()).toContain("1 of 2 eligible notices");
    expect(text()).toContain("Synthetic Member 2");
  });
  it("shows inline preserved facts, missing evidence, source link and saves ownership first", async () => {
    mocks.queue.items = [row(1)];
    await mount();
    await click("Open filing details");
    expect(text()).toContain("Synthetic preserved collision facts");
    expect(text()).toContain("photos · rideshare status");
    expect(
      container.querySelector(
        'a[href="https://synthetic.slack.com/archives/CHWRXH4HK/p123"]'
      )
    ).toBeTruthy();
    await click("Claim Filing");
    expect(mocks.claim).toHaveBeenCalledWith({ claimId: 1 });
    expect(button("Mark Filed")).toBeUndefined();
    await act(async () => mocks.claimOptions.onSuccess());
    expect(mocks.invalidate).toHaveBeenCalledTimes(3);
  });
  it("requires claim number/reason, only sends strict board inputs, and keeps facts during pending/error", async () => {
    mocks.queue.items = [
      row(1, {
        processorStatus: "filing",
        processorTakenByHandlerId: 3,
        processorTakenByName: "Mary Joy Badua",
        processorStatusUpdatedBy: "handler:3",
      }),
    ];
    await mount();
    await click("Open filing details");
    expect(button("Mark Filed").disabled).toBe(true);
    expect(button("Mark Not a claim").disabled).toBe(true);
    await change("processor-claim-1", "SYNTHETIC-CLAIM");
    await click("Mark Filed");
    expect(mocks.filed).toHaveBeenCalledWith({
      claimId: 1,
      claimNumber: "SYNTHETIC-CLAIM",
    });
    await change("processor-reason-1", "Synthetic erroneous notice");
    await click("Mark Not a claim");
    expect(mocks.notClaim).toHaveBeenCalledWith({
      claimId: 1,
      reason: "Synthetic erroneous notice",
    });
    mocks.filedPending = true;
    await mount();
    expect(text()).toContain("Saving Filed…");
    expect(text()).toContain("Synthetic preserved collision facts");
    mocks.filedPending = false;
    await act(async () =>
      mocks.filedOptions.onError(new Error("Synthetic conflict"))
    );
    expect(text()).toContain("Synthetic conflict");
    expect(button("Mark Filed").disabled).toBe(true);
    expect(
      (container.querySelector("#processor-claim-1") as HTMLInputElement).value
    ).toBe("SYNTHETIC-CLAIM");
  });
  it("read-only admin preview may inspect facts but cannot claim or complete", async () => {
    mocks.user.role = "admin";
    mocks.preview = { id: 3 };
    mocks.access = { ...mocks.access, preview: true, canWrite: false };
    mocks.queue.access = mocks.access;
    mocks.queue.items = [row(1)];
    await mount();
    expect(text()).toContain("Read-only processor preview");
    expect(button("Claim Filing").disabled).toBe(true);
    await click("Open filing details");
    expect(text()).toContain("Synthetic preserved collision facts");
    expect(mocks.claim).not.toHaveBeenCalled();
  });
  it("does not request/show processor queue for Intake scope or cached mismatched preview", async () => {
    mocks.user.handlerProfileId = 4;
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    expect(mocks.listHook).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
    mocks.user.role = "admin";
    mocks.preview = { id: 3 };
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    expect(mocks.listHook).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
  });
  it("source/network error retains last confirmed facts, unavailable not empty, disables writes", async () => {
    mocks.queue.items = [row(1)];
    await mount();
    await click("Open filing details");
    mocks.queueError = new Error("Synthetic board outage");
    await mount();
    expect(text()).toContain("not an empty queue");
    expect(text()).toContain("may be stale");
    expect(text()).toContain("Synthetic preserved collision facts");
    expect(button("Claim Filing").disabled).toBe(true);
    mocks.queueError = null;
    mocks.queue = {
      ...mocks.queue,
      available: false,
      counts: null,
      items: [],
      warning: "Synthetic Tracker unavailable",
    };
    await mount();
    expect(text()).toContain("Synthetic Tracker unavailable");
    expect(text()).toContain("Synthetic Member 1");
    expect(button("Claim Filing").disabled).toBe(true);
  });
  it("keeps null-VIN review notices separate and Filed rows grey and immutable", async () => {
    mocks.queue.items = [
      row(1, {
        processorStatus: "filed",
        processorClaimNumber: "SYNTHETIC",
        processorFiledVisibleUntil: new Date("2026-12-02T05:00:00Z"),
      }),
    ];
    mocks.queue.reviewItems = [
      {
        record: row(3, { vinLastSix: null }),
        reason:
          "A usable six-digit VIN is missing; eligibility is unavailable.",
      },
    ];
    await mount();
    expect(text()).toContain("Source notices requiring review · 1");
    expect(text()).toContain("Remains grey through");
    expect(container.querySelector(".bg-muted")).toBeTruthy();
    expect(button("Claim Filing")).toBeUndefined();
  });
  it("final source contains no old read-only placeholder/Intake source procedures", () => {
    const source = readFileSync(
      "client/src/pages/LossIntakeProcessorsView.tsx",
      "utf8"
    );
    expect(source).not.toContain("trpc.lossIntake.claims.list");
    expect(source).not.toContain("filing controls are not available");
    expect(source).toContain("lossIntakeProcessors.markFiled");
    expect(source).toContain("lossIntakeProcessors.markNotAClaim");
  });
  it("does not trust matching cached access or list data before a fresh response", async () => {
    mocks.accessFresh = false;
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    expect(mocks.listHook).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
    mocks.accessFresh = true;
    mocks.listFresh = false;
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    expect(text()).toContain("count unavailable");
    mocks.listFresh = true;
    await mount();
    expect(text()).toContain("Synthetic Member 1");
  });
  it("fresh access revocation hides retained details immediately", async () => {
    mocks.queue.items = [row(1)];
    await mount();
    await click("Open filing details");
    mocks.accessError = new Error("Synthetic permission revoked");
    await mount();
    expect(text()).toContain("Synthetic permission revoked");
    expect(text()).not.toContain("Synthetic preserved collision facts");
    expect(mocks.listHook).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
  });
  it("scope switching resets expanded facts/drafts and rejects stale list identity", async () => {
    mocks.queue.items = [row(1)];
    await mount();
    await click("Open filing details");
    mocks.user = { id: 88, role: "user", handlerProfileId: 30002 };
    mocks.access = {
      ...mocks.access,
      actorKey: "handler:30002",
      handlerId: 30002,
    };
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    mocks.queue = { ...mocks.queue, access: mocks.access };
    await mount();
    expect(text()).toContain("Synthetic Member 1");
    expect(text()).not.toContain("Synthetic preserved collision facts");
  });
  it("rejects forged non-admin previews even for exact processor IDs", async () => {
    mocks.preview = { id: 3 };
    mocks.access = { ...mocks.access, preview: true, canWrite: false };
    mocks.queue.access = mocks.access;
    await mount();
    expect(text()).not.toContain("Synthetic Member");
    expect(mocks.accessHook).toHaveBeenLastCalledWith(
      undefined,
      expect.objectContaining({ enabled: false })
    );
  });
});
