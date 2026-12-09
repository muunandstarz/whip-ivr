import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AvowSigningTimeoutError,
  withAvowSigningDeadline,
} from "./avowSigningDeadline";

afterEach(() => vi.useRealTimers());

describe("bounded AvowPrint responses", () => {
  it("returns a prompt response once and clears its deadline", async () => {
    vi.useFakeTimers();
    const work = vi.fn(async () => "recorded");
    await expect(withAvowSigningDeadline(work, 15_000)).resolves.toBe("recorded");
    expect(work).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out without replaying work and safely consumes a late rejection", async () => {
    vi.useFakeTimers();
    let fail!: (reason: Error) => void;
    const pending = new Promise<string>((_, reject) => { fail = reject; });
    const work = vi.fn(() => pending);
    const timeout = vi.fn();
    const result = withAvowSigningDeadline(work, 15_000, { onTimeout: timeout });
    const assertion = expect(result).rejects.toBeInstanceOf(AvowSigningTimeoutError);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    fail(new Error("late network failure"));
    await Promise.resolve();
    expect(work).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a late success after timeout rather than overwriting confirmed status", async () => {
    vi.useFakeTimers();
    let done!: (value: string) => void;
    const pending = new Promise<string>(resolve => { done = resolve; });
    const result = withAvowSigningDeadline(() => pending, 15_000);
    const assertion = expect(result).rejects.toBeInstanceOf(AvowSigningTimeoutError);
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    done("stale active status");
    await Promise.resolve();
    await expect(result).rejects.toBeInstanceOf(AvowSigningTimeoutError);
  });

  it("retires an unmounted request immediately and clears its timer", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const work = vi.fn(() => new Promise<string>(() => {}));
    const result = withAvowSigningDeadline(work, 15_000, { signal: controller.signal });
    const assertion = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    controller.abort();
    await assertion;
    expect(work).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start retired work", async () => {
    const controller = new AbortController();
    controller.abort();
    const work = vi.fn(async () => "not started");
    await expect(withAvowSigningDeadline(work, 15_000, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(work).not.toHaveBeenCalled();
  });
});


describe("same-tick invitation retirement", () => {
  it("does not start deferred work after cancellation before its microtask", async () => {
    const controller = new AbortController();
    const work = vi.fn(async () => "not started");
    const result = withAvowSigningDeadline(work, 15_000, { signal: controller.signal });
    const assertion = expect(result).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    await Promise.resolve();
    expect(work).not.toHaveBeenCalled();
  });
});
