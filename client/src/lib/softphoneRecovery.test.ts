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
  it.each([[false, true], [true, undefined], [true, {}]])("does not fabricate ready from %s/%s", (success, data) => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); callback(success, data);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("not confirmed")); recovery.dispose();
  });
  it("distinguishes an explicit false login from an unanswered check", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); callback(true, false);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("reports that you are signed out"));
    recovery.recover(true); callback(false, { code: "no_answer", message: "provider detail is not shown" });
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("does not confirm a sign-out"));
    recovery.dispose();
  });
  it("preserves not_ready and invalid_response reasons without exposing provider text", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); callback(false, { code: "not_ready", message: "internal detail" });
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("sign-in handshake"));
    recovery.recover(true); callback(false, { code: "invalid_response" });
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("unrecognized login status"));
    recovery.dispose();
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
  it("actual logout retires a pending confirmation and cannot erase its status", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.signedOut(); callback(true, true);
    expect(options.onStatus).toHaveBeenCalledTimes(1);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("reported sign-out"));
    expect(vi.getTimerCount()).toBe(0); recovery.dispose();
  });
  it("exposes a runtime check exception without throwing to the app", () => {
    phone!.isLoggedIn.mockImplementation(() => { throw new Error("synthetic"); });
    const recovery = createSoftphoneRecovery(options); expect(() => recovery.recover()).not.toThrow();
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("could not be checked")); recovery.dispose();
  });
  it.each([true, false, undefined])("coalesces loaded during a check into one fresh strict boolean check (%s)", data => {
    const recovery = createSoftphoneRecovery(options); recovery.recover();
    const first = callback;
    recovery.workspaceLoaded(); recovery.workspaceLoaded(); recovery.recover(true);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1);
    first(false, { code: "no_answer" });
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(2);
    const second = callback;
    first(true, true); expect(options.onStatus).toHaveBeenCalledTimes(1);
    recovery.workspaceLoaded(); recovery.workspaceLoaded();
    second(true, data);
    expect(options.onStatus).toHaveBeenLastCalledWith(data === true, data === true ? null : expect.any(String));
    vi.advanceTimersByTime(60_000); expect(phone!.isLoggedIn).toHaveBeenCalledTimes(2);
    recovery.dispose();
  });
  it("does not release the SDK callback slot at the application fallback deadline", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); const first = callback;
    recovery.workspaceLoaded(); vi.advanceTimersByTime(SOFTPHONE_RECHECK_TIMEOUT_MS);
    recovery.recover(true); recovery.workspaceLoaded();
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1);
    expect(options.onStatus).toHaveBeenCalledTimes(1);
    first(true, true); expect(options.onStatus).toHaveBeenCalledTimes(1);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(2);
    callback(true, true); expect(options.onStatus).toHaveBeenLastCalledWith(true, null);
    recovery.dispose();
  });
  it.each(["offline", "signedOut", "confirmedLogin", "dispose"] as const)("%s drops the queued handshake and ignores the retired result", action => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.workspaceLoaded();
    recovery[action](); const statuses = vi.mocked(options.onStatus).mock.calls.length;
    callback(true, true); vi.advanceTimersByTime(60_000);
    expect(options.onStatus).toHaveBeenCalledTimes(statuses);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1); recovery.dispose();
  });
  it.each(["active", "ringing", "incoming"])("drops the queued follow-up if a %s call starts before completion", live => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.workspaceLoaded();
    state = live; callback(false, { code: "no_answer" });
    state = "idle"; vi.advanceTimersByTime(60_000);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1); recovery.dispose();
  });
  it("keeps retired requests single-flight and checks a new loaded handshake only after their completion", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); const first = callback;
    recovery.signedOut(); recovery.workspaceLoaded(); recovery.recover(true);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1);
    first(true, true);
    expect(options.onStatus).toHaveBeenLastCalledWith(false, expect.stringContaining("reported sign-out"));
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(2);
    callback(true, true); expect(options.onStatus).toHaveBeenLastCalledWith(true, null); recovery.dispose();
  });
  it("does not follow a queued handshake when the outstanding current check already confirms login", () => {
    const recovery = createSoftphoneRecovery(options); recovery.recover(); recovery.workspaceLoaded();
    callback(true, true); vi.advanceTimersByTime(60_000);
    expect(options.onStatus).toHaveBeenLastCalledWith(true, null);
    expect(phone!.isLoggedIn).toHaveBeenCalledTimes(1); recovery.dispose();
  });
});
