import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRentalSenderGmail,
  getSharedNotificationGmailReadiness,
  sendSharedNotificationGmail,
  RENTAL_SHARED_GMAIL_OWNER,
  type RentalSenderStore,
} from "./rentalHandoffGmail";
import {
  getAvowNotificationReadiness,
  sendAvowNotification,
  type AvowNotificationInput,
} from "./avowprintNotifications";
import { decryptRental, encryptRental } from "./rentalHandoffSecurity";
import type { rentalSenderTokens } from "../drizzle/rentalSenderSchema";

// Factory tests exercise the real transport. Only the production exports used by
// the thin adapter are mocked: neither real persistence nor Google is permitted.
vi.mock("./db", () => ({
  getDb: vi.fn(() => { throw new Error("Live database forbidden in notification tests"); }),
}));
vi.mock("./rentalHandoffGmail", async importOriginal => {
  const actual = await importOriginal<typeof import("./rentalHandoffGmail")>();
  return {
    ...actual,
    getSharedNotificationGmailReadiness: vi.fn(),
    sendSharedNotificationGmail: vi.fn(),
  };
});

type SenderRow = typeof rentalSenderTokens.$inferSelect;
class MemoryStore implements RentalSenderStore {
  tokens = new Map<string, SenderRow>();
  reads: string[] = [];
  beforeRead?: (key: string, count: number) => void;
  casAllowed = true;
  writes = 0;
  async findToken(key: string) {
    this.reads.push(key);
    this.beforeRead?.(key, this.reads.length);
    const row = this.tokens.get(key);
    return row ? { ...row } : undefined;
  }
  async saveToken(row: Omit<SenderRow, "id">) {
    this.writes++;
    this.tokens.set(row.actorKey, { ...row, id: 1 });
  }
  async replaceToken(previous: SenderRow, next: Omit<SenderRow, "id">) {
    if (!this.casAllowed || this.tokens.get(previous.actorKey)?.tokenPayload !== previous.tokenPayload)
      return false;
    await this.saveToken(next);
    return true;
  }
  async removeToken() { throw new Error("Notification must not remove tokens"); }
  async insertState() { throw new Error("Notification must not initiate OAuth"); }
  async consumeState(): Promise<undefined> { throw new Error("Notification must not consume OAuth state"); }
  async removeStates() { throw new Error("Notification must not change OAuth state"); }
}

const SEND = "https://www.googleapis.com/auth/gmail.send";
const GRANT = `${SEND} openid email`;
const instant = Date.parse("2026-12-01T12:00:00Z");
const mailbox = "shared.sender@example.test";
const input = (extra: Partial<AvowNotificationInput> = {}): AvowNotificationInput => ({
  to: "recipient+invitation@example.test",
  subject: "Please sign your test document",
  text: "Open https://example.test/sign/test-token to review and sign.\nThank you.",
  ...extra,
});
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json" },
});
const refreshed = (extra: Record<string, unknown> = {}) => response({
  access_token: "test-fresh-access", refresh_token: "test-fresh-refresh",
  token_type: "Bearer", expires_in: 3600, scope: GRANT, ...extra,
});
const identity = (extra: Record<string, unknown> = {}) => response({
  email: mailbox, sub: "test-google-subject", email_verified: true, ...extra,
});
let store: MemoryStore;
let http: ReturnType<typeof vi.fn>;
let gmail: ReturnType<typeof createRentalSenderGmail>;
async function seed(extra: Record<string, unknown> = {}, owner = RENTAL_SHARED_GMAIL_OWNER) {
  await store.saveToken({
    actorKey: owner, email: mailbox, updatedAt: instant,
    tokenPayload: encryptRental({
      version: 1, actorKey: owner, email: mailbox, subject: "test-google-subject",
      accessToken: "test-cached-access", refreshToken: "test-cached-refresh",
      expiresAt: instant + 3_600_000, scopes: [SEND, "openid", "email"], ...extra,
    }),
  });
}
function mime() {
  const sends = http.mock.calls.filter(([url]) => String(url).endsWith("/messages/send"));
  expect(sends).toHaveLength(1);
  const raw = JSON.parse(String(sends[0][1].body)).raw;
  expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
  return Buffer.from(raw, "base64url").toString("utf8");
}
beforeEach(() => {
  vi.stubEnv("GMAIL_CLIENT_ID", "notification-test.apps.googleusercontent.com");
  vi.stubEnv("GMAIL_CLIENT_SECRET", "notification-test-secret");
  vi.stubEnv("JWT_SECRET", "notification-test-encryption-key-long");
  store = new MemoryStore();
  http = vi.fn(() => { throw new Error("Unexpected HTTP call; live network forbidden"); });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Global network forbidden"); }));
  gmail = createRentalSenderGmail({ store, fetch: http as typeof fetch, now: () => instant });
  vi.mocked(getSharedNotificationGmailReadiness).mockReset();
  vi.mocked(sendSharedNotificationGmail).mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AvowPrint adapter contract", () => {
  it("delegates safe readiness without forging a rental actor", async () => {
    const status = { ready: true, email: mailbox };
    vi.mocked(getSharedNotificationGmailReadiness).mockResolvedValueOnce(status);
    expect(await getAvowNotificationReadiness()).toEqual(status);
    expect(getSharedNotificationGmailReadiness).toHaveBeenCalledTimes(1);
    expect(getSharedNotificationGmailReadiness).toHaveBeenCalledWith();
    expect(sendSharedNotificationGmail).not.toHaveBeenCalled();
  });
  it("passes the notification to the production shared seam and returns Gmail acceptance id", async () => {
    const message = input();
    vi.mocked(sendSharedNotificationGmail).mockResolvedValueOnce({ messageId: "accepted-test-id" });
    expect(await sendAvowNotification(message)).toEqual({ messageId: "accepted-test-id" });
    expect(sendSharedNotificationGmail).toHaveBeenCalledTimes(1);
    expect(sendSharedNotificationGmail).toHaveBeenCalledWith(message);
  });
  it("preserves the original deliveryUncertain marker and never retries", async () => {
    const error = Object.assign(new Error("reconcile before resend"), { deliveryUncertain: true });
    vi.mocked(sendSharedNotificationGmail).mockRejectedValueOnce(error);
    await expect(sendAvowNotification(input())).rejects.toBe(error);
    expect(sendSharedNotificationGmail).toHaveBeenCalledTimes(1);
  });
});

describe("fixed shared Gmail notification readiness", () => {
  it("reports expired but locally valid credentials without refresh, network, writes or secrets", async () => {
    await seed({ expiresAt: instant - 1 });
    const writes = store.writes;
    const status = await gmail.notificationReadiness();
    expect(status).toEqual({ ready: true, email: mailbox });
    expect(JSON.stringify(status)).not.toMatch(/token|access|refresh|secret|payload/);
    expect(store.reads).toEqual([RENTAL_SHARED_GMAIL_OWNER]);
    expect(store.writes).toBe(writes);
    expect(http).not.toHaveBeenCalled();
  });
  it("never falls back to an actor-owned account", async () => {
    await seed({}, "native:1");
    expect(await gmail.notificationReadiness()).toMatchObject({ ready: false, email: null });
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/shared Gmail account must be connected/);
    expect(store.reads.every(key => key === RENTAL_SHARED_GMAIL_OWNER)).toBe(true);
    expect(http).not.toHaveBeenCalled();
  });
  it("reports missing OAuth configuration safely, without even reading credentials", async () => {
    vi.stubEnv("GMAIL_CLIENT_SECRET", "");
    expect(await gmail.notificationReadiness()).toEqual({ ready: false, email: null, reason: "Shared Gmail OAuth is not configured." });
    expect(store.reads).toEqual([]);
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/configure GMAIL_CLIENT_ID/);
    expect(http).not.toHaveBeenCalled();
  });
  it("returns safe not-ready status for corrupt/swapped credentials or missing encryption", async () => {
    await seed({ actorKey: "native:2" });
    expect(await gmail.notificationReadiness()).toMatchObject({ ready: false, email: null });
    await seed();
    const row = store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!;
    row.tokenPayload += "corrupt";
    expect(await gmail.notificationReadiness()).toMatchObject({ ready: false, email: null });
    await seed();
    vi.stubEnv("JWT_SECRET", "");
    expect(await gmail.notificationReadiness()).toMatchObject({ ready: false, email: null });
    expect(http).not.toHaveBeenCalled();
  });
  it("sanitizes store errors instead of disclosing database details", async () => {
    vi.spyOn(store, "findToken").mockRejectedValue(new Error("private database details test-cached-refresh"));
    expect(await gmail.notificationReadiness()).toEqual({ ready: false, email: null, reason: "Shared Gmail credential storage is unavailable." });
    await expect(gmail.sharedNotification(input())).rejects.toThrow("Rental Gmail credential storage is unavailable.");
    expect(http).not.toHaveBeenCalled();
  });
});

describe("transactional notification MIME and bounds", () => {
  it("sends one UTF-8 plain text message using the actual shared credential and fixed AvowPrint branding", async () => {
    await seed();
    await seed({ accessToken: "personal-test-access" }, "native:9");
    http.mockResolvedValueOnce(response({ id: "gmail-notification-test-id" }));
    const message = input({
      to: "  Recipient+tag@EXAMPLE.test  ",
      subject: "Signé — 测试 — 😀 " + "Invitation ".repeat(15),
      text: "Hello 😀 café\n请签署文件\nBcc: body-only@example.test",
      html: "<p>ignored HTML</p>",
    });
    expect(await gmail.sharedNotification({ ...message,
      actorKey: "native:9", tokenOwner: "native:9", accessToken: "spoof-token",
      from: "spoof@example.test", cc: "extra@example.test", bcc: "hidden@example.test",
    } as any)).toEqual({ messageId: "gmail-notification-test-id" });
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(http.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error", headers: {
      Authorization: "Bearer test-cached-access", "Content-Type": "application/json",
    } });
    expect(store.reads).toEqual([RENTAL_SHARED_GMAIL_OWNER, RENTAL_SHARED_GMAIL_OWNER]);
    const raw = mime();
    const [headers, encoded] = raw.split("\r\n\r\n");
    expect(headers).toContain(`From: AvowPrint by Whip <${mailbox}>\r\n`);
    expect(headers).toContain("To: Recipient+tag@example.test\r\n");
    expect(headers).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(headers).toContain("Content-Transfer-Encoding: base64");
    expect(headers).not.toMatch(/Cc:|Bcc:|spoof|personal|token|secret|Metrocars|multipart/);
    const subject = headers.match(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g)!;
    expect(subject.length).toBeGreaterThan(1);
    expect(subject.every(word => word.length <= 75)).toBe(true);
    expect(subject.map(word => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("")).toBe(message.subject);
    expect(Buffer.from(encoded.replace(/\r\n/g, ""), "base64").toString("utf8")).toBe(message.text);
    expect(encoded.split("\r\n").every(line => line.length <= 76)).toBe(true);
    expect(raw).not.toMatch(/ignored HTML|spoof|personal-test-access/);
    expect(raw.replace(/\r\n/g, "")).not.toContain("\n");
  });
  it.each([
    "recipient@example.test\r\nBcc: hidden@example.test", "recipient@example.test\n",
    "Display <recipient@example.test>", "first@example.test,second@example.test",
    "first@example.test;second@example.test", "a..b@example.test", "a@-bad.example.test", "bad", "",
  ])("rejects unsafe or multiple recipient %j before persistence/network", async to => {
    await expect(gmail.sharedNotification(input({ to }))).rejects.toThrow();
    expect(store.reads).toEqual([]);
    expect(http).not.toHaveBeenCalled();
  });
  it.each(["unsafe\r\nBcc: hidden@example.test", "unsafe\n", "unsafe\x00", "unsafe\t", "", " ", "a".repeat(257)])(
    "rejects unsafe or over-limit subject %j before persistence/network", async subject => {
      await expect(gmail.sharedNotification(input({ subject }))).rejects.toThrow(/notification subject/);
      expect(store.reads).toEqual([]);
      expect(http).not.toHaveBeenCalled();
    }
  );
  it("requires nonempty text, limits UTF-8 bytes, and ignores optional HTML", async () => {
    for (const text of ["", "a".repeat(128 * 1024 + 1), "é".repeat(64 * 1024 + 1)])
      await expect(gmail.sharedNotification(input({ text }))).rejects.toThrow(/notification text body/);
    expect(store.reads).toEqual([]);
    expect(http).not.toHaveBeenCalled();
    await seed();
    http.mockResolvedValueOnce(response({ id: "boundary-test" }));
    await expect(gmail.sharedNotification(input({ subject: "😀".repeat(256), text: "é".repeat(64 * 1024) }))).resolves.toEqual({ messageId: "boundary-test" });
  });
});

describe("shared notification credentials and races", () => {
  it("refreshes near-expired access with existing OAuth config, verifies identity, CAS-encrypts rotated credentials then sends", async () => {
    await seed({ expiresAt: instant + 30_000 });
    const before = store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!;
    http.mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(identity()).mockResolvedValueOnce(response({ id: "refreshed-test-send" }));
    await gmail.sharedNotification(input());
    expect(http).toHaveBeenCalledTimes(3);
    const [url, init] = http.mock.calls[0];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    const params = init.body as URLSearchParams;
    expect(Object.fromEntries(params)).toEqual({
      client_id: "notification-test.apps.googleusercontent.com", client_secret: "notification-test-secret",
      grant_type: "refresh_token", refresh_token: "test-cached-refresh",
    });
    expect(params.has("scope")).toBe(false);
    expect(http.mock.calls[1][0]).toBe("https://openidconnect.googleapis.com/v1/userinfo");
    expect(http.mock.calls[1][1].headers.Authorization).toBe("Bearer test-fresh-access");
    const next = store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!;
    expect(next.tokenPayload).toMatch(/^v1\./);
    expect(next.tokenPayload).not.toBe(before.tokenPayload);
    expect(next.tokenPayload).not.toMatch(/test-fresh-access|test-fresh-refresh/);
    expect(next.updatedAt).toBeGreaterThan(before.updatedAt);
    expect(decryptRental<any>(next.tokenPayload)).toMatchObject({
      actorKey: RENTAL_SHARED_GMAIL_OWNER, email: mailbox, subject: "test-google-subject",
      accessToken: "test-fresh-access", refreshToken: "test-fresh-refresh", expiresAt: instant + 3_600_000,
      scopes: [SEND, "openid", "email"],
    });
    expect(http.mock.calls[2][1].headers.Authorization).toBe("Bearer test-fresh-access");
  });
  it("preserves existing refresh token and scopes only when omitted by Google", async () => {
    await seed({ expiresAt: instant - 1 });
    http.mockResolvedValueOnce(refreshed({ refresh_token: undefined, scope: undefined })).mockResolvedValueOnce(identity()).mockResolvedValueOnce(response({ id: "kept-test-send" }));
    await gmail.sharedNotification(input());
    expect(decryptRental<any>(store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!.tokenPayload)).toMatchObject({
      refreshToken: "test-cached-refresh", scopes: [SEND, "openid", "email"],
    });
  });
  it.each([
    { email: "other@example.test" }, { sub: "different-google-subject" }, { email_verified: false }, { sub: "" },
  ])("rejects changed or unverified refresh identity %j without saving or sending", async changes => {
    await seed({ expiresAt: instant - 1 });
    const before = store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!.tokenPayload;
    http.mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(identity(changes));
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/account changed|verified by Google/);
    expect(http).toHaveBeenCalledTimes(2);
    expect(store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!.tokenPayload).toBe(before);
  });
  it.each(["openid email", `${GRANT} https://www.googleapis.com/auth/gmail.readonly`, ""])(
    "rejects lost, expanded, or empty refresh scope %j", async scope => {
      await seed({ expiresAt: instant - 1 });
      http.mockResolvedValueOnce(refreshed({ scope }));
      await expect(gmail.sharedNotification(input())).rejects.toThrow(/permission/);
      expect(http).toHaveBeenCalledTimes(1);
    }
  );
  it.each([{ expires_in: -1 }, { expires_in: "3600" }, { token_type: "Other" }, { access_token: "" }])(
    "rejects malformed refresh response %j without sending", async changes => {
      await seed({ expiresAt: instant - 1 });
      http.mockResolvedValueOnce(refreshed(changes));
      await expect(gmail.sharedNotification(input())).rejects.toThrow(/invalid credentials/);
      expect(http).toHaveBeenCalledTimes(1);
    }
  );
  it.each(["disconnect", "reauthorize", "CAS failure"])("cannot overwrite %s during refresh or send after it", async race => {
    await seed({ expiresAt: instant - 1 });
    http.mockImplementationOnce(async () => {
      if (race === "disconnect") store.tokens.delete(RENTAL_SHARED_GMAIL_OWNER);
      if (race === "reauthorize") await seed({ accessToken: "reauthorized-test-access" });
      if (race === "CAS failure") store.casAllowed = false;
      return refreshed();
    }).mockResolvedValueOnce(identity());
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/connection changed/);
    expect(http).toHaveBeenCalledTimes(2);
    if (race === "disconnect") expect(store.tokens.has(RENTAL_SHARED_GMAIL_OWNER)).toBe(false);
    if (race === "reauthorize") expect(decryptRental<any>(store.tokens.get(RENTAL_SHARED_GMAIL_OWNER)!.tokenPayload).accessToken).toBe("reauthorized-test-access");
  });
  it.each(["disconnect", "reauthorize"])("final check stops %s even without refresh", async race => {
    await seed();
    store.beforeRead = (key, count) => {
      if (count !== 2) return;
      if (race === "disconnect") store.tokens.delete(key);
      else {
        const row = store.tokens.get(key)!;
        const token = decryptRental<any>(row.tokenPayload);
        store.tokens.set(key, { ...row, tokenPayload: encryptRental({ ...token, accessToken: "changed-test-access" }) });
      }
    };
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/connection changed/);
    expect(http).not.toHaveBeenCalled();
  });
  it("does not retry failed refresh or send with stale tokens, and sanitizes private provider details", async () => {
    await seed({ expiresAt: instant - 1 });
    http.mockResolvedValueOnce(response({ error: "private test-cached-refresh" }, 400));
    const error = await gmail.sharedNotification(input()).catch(error => error);
    expect(error.message).toBe("Rental Gmail authorization was rejected (HTTP 400).");
    expect(error.deliveryUncertain).not.toBe(true);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it.each([
    { actorKey: "native:1" }, { email: "spoof@example.test" },
    { scopes: [SEND, "openid", "email", "https://www.googleapis.com/auth/gmail.modify"] },
  ])("rejects encrypted invalid credential %j without network", async changes => {
    await seed(changes);
    await expect(gmail.sharedNotification(input())).rejects.toThrow(/credentials are unavailable/);
    expect(http).not.toHaveBeenCalled();
  });
});

describe("notification acceptance is not guaranteed inbox delivery", () => {
  it.each([400, 401, 403, 429])("sanitizes explicit HTTP %i rejection with exactly one POST and no refresh retry", async status => {
    await seed();
    http.mockResolvedValueOnce(response({ error: { message: "private test-cached-access" } }, status));
    const error = await gmail.sharedNotification(input()).catch(error => error);
    expect(error.message).toBe(`AvowPrint Gmail notification delivery was rejected (HTTP ${status}).`);
    expect(error.deliveryUncertain).not.toBe(true);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it.each([408, 500, 503])("marks HTTP %i deliveryUncertain without retry", async status => {
    await seed();
    http.mockResolvedValueOnce(response({ error: "private provider detail" }, status));
    await expect(gmail.sharedNotification(input())).rejects.toMatchObject({ deliveryUncertain: true, message: "delivery status uncertain — reconcile before resend" });
    expect(http).toHaveBeenCalledTimes(1);
  });
  it.each([{}, [], null, { id: "" }, { id: "unsafe\r\n" }, { id: "x".repeat(201) }])(
    "marks malformed successful provider response %j deliveryUncertain", async result => {
      await seed();
      http.mockResolvedValueOnce(response(result));
      await expect(gmail.sharedNotification(input())).rejects.toMatchObject({ deliveryUncertain: true });
      expect(http).toHaveBeenCalledTimes(1);
    }
  );
  it("marks network and invalid accepted JSON uncertain without leaking provider errors or retrying", async () => {
    await seed();
    http.mockRejectedValueOnce(new Error("private test-cached-refresh network detail"));
    const error = await gmail.sharedNotification(input()).catch(error => error);
    expect(error.deliveryUncertain).toBe(true);
    expect(error.message).toBe("delivery status uncertain — reconcile before resend");
    http.mockResolvedValueOnce(new Response("not JSON private detail", { status: 200 }));
    await expect(gmail.sharedNotification(input())).rejects.toMatchObject({ deliveryUncertain: true });
    expect(http).toHaveBeenCalledTimes(2);
  });
  it.each(["headers", "body"])("times out while waiting for %s, marks uncertain, and does not retry", async stage => {
    await seed();
    vi.useFakeTimers();
    http.mockImplementation((_url: string, init: RequestInit) => {
      const untilAbort = () => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("private timeout detail"))));
      if (stage === "headers") return untilAbort();
      return Promise.resolve({ ok: true, status: 200, json: untilAbort });
    });
    const assertion = expect(gmail.sharedNotification(input())).rejects.toMatchObject({ deliveryUncertain: true });
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
