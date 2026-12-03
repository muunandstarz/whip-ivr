import { describe, it, expect, vi } from "vitest";
import {
  AcademySaveQueue,
  academyStatus,
  validateAcademyMessage,
  type AcademyModule,
  type AcademyMessage,
} from "./ClaimsAcademyProtocol";
const module: AcademyModule = {
  id: "o-welcome",
  title: "Welcome to Whip",
  track: "Orientation",
  order: 1,
  minutes: 12,
  slides: 3,
  quizTotal: 2,
};
const frame = {} as Window;
const knownIds = new Set([module.id]);
const envelope = (extra: Record<string, unknown>) => ({
  source: "whip-claims-academy",
  version: 1,
  module: module.id,
  ...extra,
});
const event = (extra: Record<string, unknown>) => ({
  origin: "null",
  source: frame,
  data: envelope(extra),
});
const score: AcademyMessage = {
  type: "complete",
  correct: 1,
  total: 2,
  passed: false,
  completedAt: "2026-12-03T12:00:00.000Z",
};
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
function queue(overrides: Record<string, unknown> = {}) {
  const progress = vi.fn().mockResolvedValue({});
  const complete = vi.fn().mockResolvedValue({});
  const onState = vi.fn();
  const onCompleted = vi.fn();
  const instance = new AcademySaveQueue({
    module,
    progress,
    complete,
    onState,
    onCompleted,
    ...overrides,
  });
  return { instance, progress, complete, onState, onCompleted };
}
function slides(instance: AcademySaveQueue) {
  for (let slide = 1; slide <= module.slides; slide++)
    instance.receive({ type: "progress", slide, of: module.slides });
}
describe("academy sandbox protocol", () => {
  it("accepts only exact current opaque frame and known module", () => {
    expect(
      validateAcademyMessage(
        event({ type: "ready", slides: 3 }),
        frame,
        module,
        knownIds
      )
    ).toEqual({ type: "ready", slides: 3 });
    for (const invalid of [
      {
        ...event({ type: "ready", slides: 3 }),
        origin: "https://claims.example",
      },
      { ...event({ type: "ready", slides: 3 }), source: {} as Window },
      { ...event({ type: "ready", slides: 3 }), source: null },
      {
        ...event({ type: "ready", slides: 3 }),
        data: envelope({ type: "ready", slides: 3, module: "i-role" }),
      },
    ])
      expect(
        validateAcademyMessage(invalid, frame, module, knownIds)
      ).toBeNull();
    expect(
      validateAcademyMessage(
        event({ type: "ready", slides: 3 }),
        frame,
        module,
        new Set()
      )
    ).toBeNull();
    expect(
      validateAcademyMessage(
        event({ type: "ready", slides: 3 }),
        null,
        module,
        knownIds
      )
    ).toBeNull();
  });
  it("rejects stale frame messages even with otherwise correct module and origin", () => {
    expect(
      validateAcademyMessage(
        event({ type: "progress", slide: 1, of: 3 }),
        {} as Window,
        module,
        knownIds
      )
    ).toBeNull();
  });
  it.each([
    { type: "ready", slides: 4 },
    { type: "ready", slides: 3, version: 2 },
    { type: "ready", slides: 3, source: "other" },
    { type: "ready", slides: 3, extra: true },
    { type: "progress", slide: 0, of: 3 },
    { type: "progress", slide: 1.5, of: 3 },
    { type: "progress", slide: Infinity, of: 3 },
    { type: "progress", slide: 1, of: 4 },
    { type: "progress", slide: 4, of: 3 },
    { ...score, correct: NaN },
    { ...score, correct: 3 },
    { ...score, correct: -1 },
    { ...score, correct: 1.5 },
    { ...score, total: 3 },
    { ...score, passed: true },
    { ...score, completedAt: "not-a-date" },
    { type: "navigate", target: "https://outside.example" },
    { type: "navigate", target: "next", userId: 12 },
    { type: "unknown" },
  ])("rejects malformed or unsupported payload %o", payload => {
    expect(
      validateAcademyMessage(event(payload), frame, module, knownIds)
    ).toBeNull();
  });
  it("accepts native navigation, optional exact title and zero-question checks", () => {
    expect(
      validateAcademyMessage(
        event({ type: "navigate", target: "index", title: module.title }),
        frame,
        module,
        knownIds
      )
    ).toEqual({ type: "navigate", target: "index" });
    expect(
      validateAcademyMessage(
        event({ type: "navigate", target: "index", title: "Wrong" }),
        frame,
        module,
        knownIds
      )
    ).toBeNull();
    expect(
      validateAcademyMessage(
        event({ ...score, total: 0, correct: 0, passed: true }),
        frame,
        { ...module, quizTotal: 0 },
        knownIds
      )?.type
    ).toBe("complete");
  });
});
describe("academy serialized save queue", () => {
  it("allows initial slide before ready, serializes every progress call and completes last", async () => {
    let release!: () => void;
    const progress = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>(resolve => {
            release = resolve;
          })
      )
      .mockResolvedValue({});
    const q = queue({ progress });
    slides(q.instance);
    q.instance.receive({ type: "ready", slides: 3 });
    q.instance.receive(score);
    expect(progress.mock.calls).toEqual([[1]]);
    expect(q.complete).not.toHaveBeenCalled();
    release();
    await flush();
    expect(progress.mock.calls).toEqual([[1], [2], [3]]);
    expect(q.complete).toHaveBeenCalledWith(score);
    expect(q.onCompleted).toHaveBeenCalledTimes(1);
    expect(q.instance.completed).toBe(true);
    expect(q.instance.state).toBe("saved");
  });
  it("does not complete with missing sequential coverage or before ready", async () => {
    const q = queue();
    q.instance.receive({ type: "ready", slides: 3 });
    q.instance.receive({ type: "progress", slide: 3, of: 3 });
    q.instance.receive(score);
    await flush();
    expect(q.complete).not.toHaveBeenCalled();
    expect(q.progress).not.toHaveBeenCalled();
    const other = queue();
    slides(other.instance);
    other.instance.receive(score);
    await flush();
    expect(other.complete).not.toHaveBeenCalled();
  });
  it("retains failed completion for retry without claiming a saved result", async () => {
    const complete = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({});
    const q = queue({ complete });
    q.instance.receive({ type: "ready", slides: 3 });
    slides(q.instance);
    q.instance.receive(score);
    await flush();
    expect(q.instance.state).toBe("failed");
    expect(q.instance.pending).toBe(true);
    expect(q.instance.hasCompletion).toBe(true);
    expect(q.onCompleted).not.toHaveBeenCalled();
    q.instance.retry();
    await flush();
    expect(complete).toHaveBeenCalledTimes(2);
    expect(q.onCompleted).toHaveBeenCalledTimes(1);
    expect(q.instance.state).toBe("saved");
  });
  it("blocks completion behind failed progress and retries that progress first", async () => {
    const progress = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({});
    const q = queue({ progress });
    q.instance.receive({ type: "ready", slides: 3 });
    slides(q.instance);
    q.instance.receive(score);
    await flush();
    expect(q.complete).not.toHaveBeenCalled();
    q.instance.retry();
    await flush();
    expect(progress.mock.calls).toEqual([[1], [1], [2], [3]]);
    expect(q.complete).toHaveBeenCalledTimes(1);
  });
  it("ignores late callbacks and queued writes after identity invalidation", async () => {
    let release!: () => void;
    const progress = vi.fn().mockImplementation(
      () =>
        new Promise<void>(resolve => {
          release = resolve;
        })
    );
    const q = queue({ progress });
    q.instance.receive({ type: "ready", slides: 3 });
    slides(q.instance);
    q.instance.receive(score);
    q.instance.invalidate();
    release();
    await flush();
    expect(progress).toHaveBeenCalledTimes(1);
    expect(q.complete).not.toHaveBeenCalled();
    expect(q.onCompleted).not.toHaveBeenCalled();
  });
  it("does not double-complete when the final slide is revisited", async () => {
    const q = queue();
    q.instance.receive({ type: "ready", slides: 3 });
    slides(q.instance);
    q.instance.receive(score);
    q.instance.receive(score);
    await flush();
    expect(q.complete).toHaveBeenCalledTimes(1);
  });
  it("keeps finished and passed labels distinct", () => {
    expect(academyStatus({ ...module, finished: true, passed: false })).toBe(
      "Finished · retry to pass"
    );
    expect(academyStatus({ ...module, finished: true, passed: true })).toBe(
      "Passed"
    );
    expect(academyStatus({ ...module, slide: 2 })).toBe("In progress");
    expect(academyStatus(module)).toBe("Not started");
  });
});
