import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createSoftphoneRecovery, SOFTPHONE_RECHECK_TIMEOUT_MS } from "./softphoneRecovery";

let state: string;
let callback: (success: boolean, loggedIn?: unknown) => void;
let phone: { isLoggedIn: ReturnType<typeof vi.fn> } | null;
let options: Parameters<typeof createSoftphoneRecovery>[0];
beforeEach(() => {
  for (const key of ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"]) expect(process.env[key] ?? "").toBe("");
  vi.useFakeTimers(); state = "idle";
  phone = { isLoggedIn: vi.fn(cb => { callback = cb; }) };
  options = { getPhone: () => phone, getCallState: () => state, initialize: vi.fn(), onChecking: vi.fn(), onStatus: vi.fn() };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe("read-only existing softphone recovery", () => {
  it("deduplicates focus/online/resume and only confirms an actual true login", () => {
    const recovery = createSoftphoneRecovery(options);
    recovery.recover(); recovery.recover(); recovery.recover(true);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1);
    callback(true, true);
    expect(options.onStatus).toHaveBeenLastCalledWith(true, null);
    recovery.recover(); expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1);
    recovery.dispose();
  });
  it.each([[true, false], [false, true], [true, undefined], [true, {}]])("does not fabricate ready from %s/%s", (success, data) => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); callback(success, data);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("not confirmed")); recovery.dispose();
  });
  it.each(["active", "ringing", "incoming"])("never probes/rebuilds during %s", value => {
    state = value; const recovery = createSoftphoneRecovery(options); recovery.recover(true);
    expect(phone!.isLoggedIn).not.toHaveBeenCalled(); expect(options.initialize).not.toHaveBeenCalled(); recovery.dispose();
  });
  it("bounds missing-instance initialization to two retries", () => {
    phone = null; const recovery = createSoftphoneRecovery(options);
    recovery.recover(true); recovery.recover(true); recovery.recover(true);
    expect(options.initialize).toHaveBeenCalledTimes(2);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("retry limit")); recovery.dispose();
  });
  it("marks offline honestly and ignores late confirmation", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.offline(); callback(true, true);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("offline")); recovery.dispose();
  });
  it("times out once, ignores late callbacks and never periodically probes", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover();
    vi.advanceTimersByTime(SOFTPHONE_RECHECK_TIMEOUT_MS); callback(true, true); vi.advanceTimersByTime(60_000);
    expect(options.onStatus).toHaveBeenCalledTimes(1);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("did not answer"));
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1); recovery.dispose();
  });
  it("actual login cancels stale checks and dispose cancels all work", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.confirmedLogin(); callback(false);
    expect(options.onStatus).not.toHaveBeenCalled(); recovery.recover(true); recovery.dispose(); callback(true, true);
    expect(options.onStatus).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it("exposes a runtime check exception without throwing to the app", () => {
    phone!.isLoggedIn.mockImplementation(() => { throw new Error("synthetic"); });
    const recovery = createSoftphoneRecovery(options); expect(() => recovery.recover()).not.toThrow();
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("could not be checked")); recovery.dispose();
  });
});
