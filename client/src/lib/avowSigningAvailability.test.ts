import { describe, expect, it, vi } from "vitest";
import { avowOpeningFailure, recoverAvowOpening } from "./avowSigningAvailability";

describe("private invitation opening recovery", () => {
  it.each([undefined, "INTERNAL_SERVER_ERROR", "TIMEOUT"])("checks status once after %s without replaying open", async code => {
    vi.useFakeTimers();
    try {
      const open = vi.fn().mockRejectedValue({ data: { code } });
      const check = vi.fn().mockResolvedValue({ status: "active" });
      const pending = recoverAvowOpening(open, check, new AbortController().signal);
      await vi.advanceTimersByTimeAsync(750);
      expect(await pending).toEqual({ status: "active" });
      expect(open).toHaveBeenCalledOnce();
      expect(check).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it.each(["FORBIDDEN", "BAD_REQUEST", "TOO_MANY_REQUESTS", "UNAUTHORIZED"])("does not automatically retry %s", async code => {
    const error = { data: { code } };
    const check = vi.fn();
    await expect(recoverAvowOpening(vi.fn().mockRejectedValue(error), check, new AbortController().signal)).rejects.toBe(error);
    expect(check).not.toHaveBeenCalled();
  });
  it("cancels recovery when the invitation is retired", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const check = vi.fn();
      const pending = recoverAvowOpening(vi.fn().mockRejectedValue(new Error("private")), check, controller.signal);
      const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(10);
      controller.abort();
      await assertion;
      await vi.advanceTimersByTimeAsync(1000);
      expect(check).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("does not retry a failed read-only check", async () => {
    vi.useFakeTimers();
    try {
      const error = new Error("private token must not be shown");
      const open = vi.fn().mockRejectedValue(error);
      const check = vi.fn().mockRejectedValue(error);
      const pending = recoverAvowOpening(open, check, new AbortController().signal);
      const assertion = expect(pending).rejects.toBe(error);
      await vi.advanceTimersByTimeAsync(750);
      await assertion;
      expect(open).toHaveBeenCalledOnce();
      expect(check).toHaveBeenCalledOnce();
    } finally { vi.useRealTimers(); }
  });
  it("labels only the known invalid-token denial as invitation unavailable", () => {
    expect(avowOpeningFailure({ data: { code: "FORBIDDEN" }, message: "This private invitation is invalid, expired or revoked." })).toBe("invitation");
    expect(avowOpeningFailure({ data: { code: "FORBIDDEN" }, message: "Use the configured same-origin AvowPrint application." })).toBe("temporary");
    expect(avowOpeningFailure(new Error("private"))).toBe("temporary");
    expect(avowOpeningFailure({ data: { code: "TOO_MANY_REQUESTS" } })).toBe("rate_limited");
  });
});
