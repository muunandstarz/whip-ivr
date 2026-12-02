import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  rows: [] as any[],
  saved: vi.fn(),
  inserted: vi.fn(),
  from: vi.fn(),
  limits: [] as number[],
}));
vi.mock("../db.js", () => ({ getDb: mocks.getDb }));
import { claimsWorkspaceRouter } from "./claimsWorkspace";
function caller(headers: Record<string, any> = {}, id = 10, role = "admin") {
  return claimsWorkspaceRouter.createCaller({
    user: { id, role, handlerProfileId: 7 } as any,
    req: { headers } as any,
    res: {} as any,
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.rows = [];
  mocks.limits = [];
  const query: any = {
    where: vi.fn(() => query),
    orderBy: vi.fn(() => query),
    limit: vi.fn((count: number) => {
      mocks.limits.push(count);
      return Promise.resolve(mocks.rows);
    }),
    then: (resolve: any, reject: any) =>
      Promise.resolve(mocks.rows).then(resolve, reject),
  };
  mocks.from.mockReturnValue(query);
  mocks.saved.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
  mocks.inserted.mockResolvedValue([{ insertId: 55 }]);
  mocks.getDb.mockResolvedValue({
    select: () => ({ from: mocks.from }),
    update: () => ({ set: mocks.saved }),
    insert: () => ({ values: mocks.inserted }),
  });
});
describe("Claims Workspace personal scope", () => {
  it.each(["7", "bad", "", ["7"]])(
    "rejects dashboard preview header %j before database access",
    async header => {
      await expect(
        caller({ "x-impersonate-handler-id": header }).dashboard()
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(mocks.getDb).not.toHaveBeenCalled();
    }
  );
  it("rejects every mutation in native preview before reading or writing personal data", async () => {
    const client = caller({ "x-impersonate-handler-id": "7" });
    const calls = [
      () => client.saveNote({ title: "Synthetic", content: "" }),
      () => client.setNotePinned({ id: 1, isPinned: true }),
      () => client.archiveNote({ id: 1 }),
      () => client.saveQuickNote({ content: "Synthetic" }),
      () => client.archiveQuickNote({ id: 1 }),
      () => client.saveTask({ title: "Synthetic" }),
      () => client.setTaskStatus({ id: 1, status: "completed" }),
      () => client.snoozeTask({ id: 1, remindAt: new Date() }),
      () => client.convertQuickNoteToTask({ id: 1 }),
      () => client.saveScene({ title: "Synthetic", sceneData: {} }),
    ];
    for (const call of calls)
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.inserted).not.toHaveBeenCalled();
  });
  it("rejects a forged preview header on a normal account", async () => {
    await expect(
      caller({ "x-impersonate-handler-id": "7" }, 10, "user").dashboard()
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.getDb).not.toHaveBeenCalled();
  });
  it("returns all active/completed tasks without a silent server-side task limit", async () => {
    await caller().dashboard();
    expect(mocks.from).toHaveBeenCalledTimes(5);
    expect(mocks.limits).toEqual([50, 20, 30]);
  });
  it("does not mutate another user's existing note", async () => {
    mocks.rows = [{ id: 1, userId: 999 }];
    await expect(
      caller().saveNote({ id: 1, title: "Synthetic", content: "" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.saved).not.toHaveBeenCalled();
  });
  it("validates linked source-note ownership before saving a task", async () => {
    mocks.rows = [{ id: 1, userId: 999 }];
    await expect(
      caller().saveTask({ title: "Synthetic", sourceNoteId: 1 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.inserted).not.toHaveBeenCalled();
  });
  it("round-trips complete scene JSON and legacy analysis notes without schema migration", async () => {
    mocks.rows = [{ id: 1, userId: 10 }];
    const sceneData = {
      vehicles: [],
      marks: [],
      roadLabels: [],
      strokes: [],
      extension: "preserved",
      workpad: {
        narrative: "Synthetic narrative",
        folNarrative: "Synthetic facts",
        analysis: { structured: { faultAnalysis: "Synthetic analysis" } },
      },
      mapView: { center: { lat: 39, lng: -77 }, zoom: 18 },
    };
    expect(
      await caller().saveScene({
        id: 1,
        title: "Synthetic",
        sceneData,
        analysisNotes: "Synthetic narrative",
      })
    ).toEqual({ id: 1, created: false });
    expect(mocks.saved.mock.calls[0][0]).toMatchObject({
      sceneData,
      analysisNotes: "Synthetic narrative",
    });
  });
});
