import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRentalSenderGmail,
  getSharedNotificationGmailReadiness,
  sendSharedNotificationGmail,
  RENTAL_SHARED_GMAIL_OWNER,
  RENTAL_GMAIL_MAX_PDF_BYTES,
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
function attachedMime() {
  const raw = mime();
  expect(raw.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  const headerEnd = raw.indexOf("\r\n\r\n");
  expect(headerEnd).toBeGreaterThan(0);
  const headers = raw.slice(0, headerEnd);
  const boundary = /Content-Type: multipart\/mixed; boundary="([A-Za-z0-9_]+)"/.exec(headers)![1];
  const sections = raw.slice(headerEnd + 4).split(`--${boundary}`);
  expect(sections).toHaveLength(4);
  expect(sections[0]).toBe("");
  expect(sections[3]).toBe("--\r\n");
  const parts = sections.slice(1, 3).map(section => {
    expect(section.startsWith("\r\n")).toBe(true);
    expect(section.endsWith("\r\n")).toBe(true);
    const part = section.slice(2, -2);
    const split = part.indexOf("\r\n\r\n");
    expect(split).toBeGreaterThan(0);
    const headers = part.slice(0, split);
    const encoded = part.slice(split + 4);
    expect(headers).toContain("Content-Transfer-Encoding: base64");
    expect(encoded.split("\r\n").every(line => line.length > 0 && line.length <= 76 && /^[A-Za-z0-9+/=]+$/.test(line))).toBe(true);
    return { headers, bytes: Buffer.from(encoded.replace(/\r\n/g, ""), "base64") };
  });
  return { raw, headers, text: parts[0], pdf: parts[1] };
}

type ParsedMime = { headers: string; body: string; boundary?: string; parts?: ParsedMime[]; bytes?: Buffer };
/** Strict small-fixture parser: require ordered parts, CRLF framing and closure. */
function parseMime(raw: string): ParsedMime {
  expect(raw.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  const split = raw.indexOf("\r\n\r\n");
  expect(split).toBeGreaterThan(0);
  const headers = raw.slice(0, split), body = raw.slice(split + 4);
  const boundary = /Content-Type: multipart\/(?:mixed|alternative); boundary="([A-Za-z0-9_]+)"/.exec(headers)?.[1];
  if (boundary) {
    expect(boundary.length).toBeLessThanOrEqual(70);
    const sections = body.split(`--${boundary}`);
    expect(sections).toHaveLength(4);
    expect(sections[0]).toBe("");
    // The parent multipart owns the CRLF before its next delimiter. A nested
    // entity therefore ends at its own closing '--', with no epilogue.
    expect(["--", "--\r\n"]).toContain(sections[3]);
    const parts = sections.slice(1, -1).map(section => {
      expect(section.startsWith("\r\n")).toBe(true);
      expect(section.endsWith("\r\n")).toBe(true);
      return parseMime(section.slice(2, -2));
    });
    return { headers, body, boundary, parts };
  }
  expect(headers).toContain("Content-Transfer-Encoding: base64");
  const encoded = body.endsWith("\r\n") ? body.slice(0, -2) : body;
  expect(encoded.split("\r\n").every(line => line.length > 0 && line.length <= 76 && /^[A-Za-z0-9+/=]+$/.test(line))).toBe(true);
  return { headers, body, bytes: Buffer.from(encoded.replace(/\r\n/g, ""), "base64") };
}

const binaryPdf = () => Buffer.concat([
  Buffer.from("%PDF-1.7\r\n% signed fixture; do not normalize\n", "ascii"),
  Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  Buffer.from("\r\n/ByteRange [0 17 23 99]\n%%EOF\n\x00\xff", "latin1"),
]);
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
  it("passes the optional PDF and original binary buffer through without reserialization", async () => {
    const attachment = { filename: "AvowPrint-completed.pdf", bytes: binaryPdf() };
    const message = input({ html: "<p>Completed café 😀</p>", pdfAttachment: attachment });
    vi.mocked(sendSharedNotificationGmail).mockResolvedValueOnce({ messageId: "attached-adapter-id" });
    await expect(sendAvowNotification(message)).resolves.toEqual({ messageId: "attached-adapter-id" });
    expect(sendSharedNotificationGmail).toHaveBeenCalledTimes(1);
    const actual = vi.mocked(sendSharedNotificationGmail).mock.calls[0][0];
    expect(actual).toBe(message);
    expect(actual.html).toBe(message.html);
    expect(actual.pdfAttachment).toBe(attachment);
    expect(actual.pdfAttachment!.bytes).toBe(attachment.bytes);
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
    expect(raw).not.toMatch(/spoof|personal-test-access/);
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
  it("requires nonempty text and limits UTF-8 bytes even with optional HTML", async () => {
    for (const text of ["", "a".repeat(128 * 1024 + 1), "é".repeat(64 * 1024 + 1)])
      await expect(gmail.sharedNotification(input({ text, html: "<p>Cannot replace text</p>" }))).rejects.toThrow(/notification text body/);
    await expect(gmail.sharedNotification(input({ text: undefined, html: "<p>Missing fallback</p>" } as any))).rejects.toThrow(/notification text body/);
    expect(store.reads).toEqual([]);
    expect(http).not.toHaveBeenCalled();
    await seed();
    http.mockResolvedValueOnce(response({ id: "boundary-test" }));
    await expect(gmail.sharedNotification(input({ subject: "😀".repeat(256), text: "é".repeat(64 * 1024) }))).resolves.toEqual({ messageId: "boundary-test" });
  });
});

describe("bounded internal HTML notification alternatives", () => {
  it.each([false, true])("parses UTF-8 plain fallback and HTML with exact PDF attachment=%s and closed unique boundaries", async attached => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "html-mime-id" }));
    const bytes = binaryPdf();
    const message = input({
      to: "  Recipient+html@EXAMPLE.test  ",
      subject: "Signé — 文件 — 😀 " + "Invitation ".repeat(15),
      text: "Fallback café 😀\r\n请签署文件\nBcc: body-only@example.test\n--not-a-boundary--",
      html: '<!doctype html><html><body><p>Signé café 😀 请签署文件</p>\r\n<img src="https://official.example.test/avowprint.png" alt="AvowPrint"><a href="https://example.test/sign/test-token?a=1&amp;b=2">Sign</a></body></html>',
      ...(attached ? { pdfAttachment: { filename: "AvowPrint-completed.pdf", bytes } } : {}),
    });
    await expect(gmail.sharedNotification({ ...message,
      actorKey: "native:9", tokenOwner: "native:9", accessToken: "spoof-token",
      from: "spoof@example.test", cc: "extra@example.test", bcc: "hidden@example.test",
      attachmentUrl: "https://never-fetch.example.test/document.pdf",
    } as any)).resolves.toEqual({ messageId: "html-mime-id" });
    const raw = mime(), root = parseMime(raw);
    expect(root.headers).toContain(`From: AvowPrint by Whip <${mailbox}>\r\n`);
    expect(root.headers).toContain("To: Recipient+html@example.test\r\n");
    expect(root.headers).not.toMatch(/Cc:|Bcc:|spoof|token|secret|Metrocars/);
    const words = root.headers.match(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g)!;
    expect(words.every(word => word.length <= 75)).toBe(true);
    expect(words.map(word => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("")).toBe(message.subject);
    const alternative = attached ? root.parts![0] : root;
    expect(alternative.headers).toContain("Content-Type: multipart/alternative;");
    expect(alternative.headers).not.toContain("Content-Transfer-Encoding:");
    expect(alternative.parts![0].headers).toBe("Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64");
    expect(alternative.parts![1].headers).toBe("Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64");
    expect(alternative.parts![0].bytes!.toString("utf8")).toBe(message.text);
    expect(alternative.parts![1].bytes!.toString("utf8")).toBe(message.html);
    expect(alternative.boundary).toMatch(/^avowprint_alt_[a-f0-9]{36}$/);
    if (attached) {
      expect(root.headers).toContain("Content-Type: multipart/mixed;");
      expect(root.boundary).toMatch(/^avowprint_[a-f0-9]{36}$/);
      expect(root.boundary).not.toBe(alternative.boundary);
      expect(root.parts![1].headers).toBe('Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="AvowPrint-completed.pdf"');
      expect(root.parts![1].bytes!.equals(bytes)).toBe(true);
      expect(raw).toContain(`--${alternative.boundary}--\r\n--${root.boundary}\r\nContent-Type: application/pdf`);
    } else {
      expect(raw).not.toMatch(/multipart\/mixed|application\/pdf|Content-Disposition:/);
    }
    expect(raw.endsWith(`--${root.boundary}--\r\n`)).toBe(true);
    expect(raw).not.toMatch(/multipart\/related|Content-ID:|cid:|spoof|never-fetch|extra@example|hidden@example/);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(http.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error", headers: {
      Authorization: "Bearer test-cached-access", "Content-Type": "application/json",
    } });
    expect(store.reads).toEqual([RENTAL_SHARED_GMAIL_OWNER, RENTAL_SHARED_GMAIL_OWNER]);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ["null", null], ["number", 42], ["array", []], ["object", {}], ["Buffer", Buffer.from("<p>HTML</p>")],
    ["empty", ""], ["whitespace", " \t\r\n"], ["NUL", "<p>bad\x00</p>"], ["DEL", "<p>bad\x7f</p>"],
    ["body control", "<p>bad\x0b</p>"], ["lone high surrogate", "<p>\ud800</p>"], ["lone low surrogate", "<p>\udc00</p>"],
    ["ASCII over bound", "a".repeat(128 * 1024 + 1)], ["UTF-8 over bound", "é".repeat(64 * 1024 + 1)],
  ])("rejects malformed/empty/oversize HTML %s before credential lookup or any network", async (_label, html) => {
    await expect(gmail.sharedNotification(input({ html } as any))).rejects.toThrow(/notification HTML body/);
    expect(store.reads).toEqual([]);
    expect(store.writes).toBe(0);
    expect(http).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it("accepts exactly 128 KiB UTF-8 HTML without normalizing its content", async () => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "html-bound-id" }));
    const html = "<p>" + "é".repeat((128 * 1024 - 8) / 2) + "!</p>";
    expect(Buffer.byteLength(html, "utf8")).toBe(128 * 1024);
    await gmail.sharedNotification(input({ html }));
    expect(parseMime(mime()).parts![1].bytes!.toString("utf8")).toBe(html);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it.each([false, true])("snapshots HTML, fallback and safe headers before credential awaits with PDF=%s", async attached => {
    await seed();
    const original = binaryPdf();
    const attachment = { filename: "original.pdf", bytes: Buffer.from(original) };
    const message = input({ html: "<p>Original café 😀</p>", ...(attached ? { pdfAttachment: attachment } : {}) });
    const { to, subject, text, html } = message;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const lookup = store.findToken.bind(store);
    const find = vi.spyOn(store, "findToken").mockImplementationOnce(async key => { await gate; return lookup(key); });
    http.mockResolvedValueOnce(response({ id: "html-snapshot-id" }));
    const pending = gmail.sharedNotification(message);
    expect(find).toHaveBeenCalledTimes(1);
    message.to = "mutated@example.test\r\nBcc: hidden@example.test";
    message.subject = "mutated\r\nBcc: hidden@example.test";
    message.text = "mutated text";
    message.html = "<p>mutated HTML</p>";
    attachment.filename = "mutated.pdf";
    attachment.bytes.fill(0);
    attachment.bytes = Buffer.from("%PDF-replacement");
    message.pdfAttachment = undefined;
    release();
    await expect(pending).resolves.toEqual({ messageId: "html-snapshot-id" });
    const root = parseMime(mime()), alternative = attached ? root.parts![0] : root;
    expect(root.headers).toContain(`To: ${to}\r\n`);
    expect(root.headers).toContain(`Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`);
    expect(alternative.parts![0].bytes!.toString("utf8")).toBe(text);
    expect(alternative.parts![1].bytes!.toString("utf8")).toBe(html);
    if (attached) {
      expect(root.parts![1].headers).toContain('filename="original.pdf"');
      expect(root.parts![1].bytes!.equals(original)).toBe(true);
    }
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("generates fresh random boundaries for separate sends", async () => {
    await seed();
    http.mockImplementation(async () => response({ id: "boundary-random-id" }));
    const message = input({ html: "<p>HTML</p>", pdfAttachment: { filename: "file.pdf", bytes: binaryPdf() } });
    await gmail.sharedNotification(message);
    await gmail.sharedNotification(message);
    const boundaries = http.mock.calls.flatMap(([, init]) => {
      const raw = Buffer.from(JSON.parse(String(init.body)).raw, "base64url").toString("utf8");
      const root = parseMime(raw);
      return [root.boundary, root.parts![0].boundary];
    });
    expect(new Set(boundaries).size).toBe(4);
    expect(http).toHaveBeenCalledTimes(2);
  });
  it("preserves delivery uncertainty for HTML plus PDF without retry", async () => {
    await seed();
    http.mockResolvedValueOnce(response({ error: "private provider details" }, 503));
    await expect(gmail.sharedNotification(input({ html: "<p>Completed</p>", pdfAttachment: { filename: "file.pdf", bytes: binaryPdf() } }))).rejects.toMatchObject({
      code: "RENTAL_GMAIL_DELIVERY_UNCERTAIN", deliveryUncertain: true, message: "delivery status uncertain — reconcile before resend",
    });
    expect(parseMime(mime()).parts![0].parts![1].bytes!.toString("utf8")).toBe("<p>Completed</p>");
    expect(http).toHaveBeenCalledTimes(1);
  });
});

describe("bounded additive notification PDF attachments", () => {
  it.each([{}, { pdfAttachment: undefined }, { html: undefined }, { html: undefined, pdfAttachment: undefined }])("preserves exact legacy text-only MIME with optional input %j", async extra => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "legacy-wire-id" }));
    const message = input({ subject: "Please sign", text: "Hello café 😀\nPlease sign.", ...extra });
    await gmail.sharedNotification(message);
    expect(mime()).toBe([
      `From: AvowPrint by Whip <${mailbox}>`,
      `To: ${message.to}`,
      `Subject: =?UTF-8?B?${Buffer.from(message.subject, "utf8").toString("base64")}?=`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(message.text, "utf8").toString("base64"),
      "",
    ].join("\r\n"));
  });
  it.each([{}, { html: undefined }])("preserves exact legacy plain-plus-PDF MIME with HTML input %j", async extra => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "legacy-pdf-wire-id" }));
    const bytes = Buffer.from("%PDF-legacy\r\nexact bytes\x00\xff", "latin1");
    const message = input({ subject: "Completed", text: "Hello café 😀\nKeep this PDF.", pdfAttachment: { filename: "completed.pdf", bytes }, ...extra });
    await gmail.sharedNotification(message);
    const sent = attachedMime();
    const boundary = /boundary="([A-Za-z0-9_]+)"/.exec(sent.headers)![1];
    expect(sent.raw).toBe([
      `From: AvowPrint by Whip <${mailbox}>`,
      `To: ${message.to}`,
      `Subject: =?UTF-8?B?${Buffer.from(message.subject, "utf8").toString("base64")}?=`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from(message.text, "utf8").toString("base64"),
      `--${boundary}`,
      "Content-Type: application/pdf",
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="completed.pdf"',
      "",
      bytes.toString("base64"),
      `--${boundary}--`,
      "",
    ].join("\r\n"));
  });
  it("round-trips exact binary PDF and Unicode text in two closed MIME parts using only the verified shared sender", async () => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "attached-test-id" }));
    const bytes = binaryPdf();
    const message = input({
      to: "  Recipient+completed@EXAMPLE.test  ",
      subject: "Signé — 文件 — 😀 " + "Completed ".repeat(16),
      text: "Signed 😀 café\r\n请保留文件\nBcc: body-only@example.test\n--not-a-boundary--",
      pdfAttachment: { filename: "AvowPrint-completed_2026-12.07.pdf", bytes },
    });
    await expect(gmail.sharedNotification({ ...message,
      from: "spoof@example.test", cc: "extra@example.test", bcc: "hidden@example.test",
      attachmentUrl: "https://never-fetch.example.test/document.pdf",
    } as any)).resolves.toEqual({ messageId: "attached-test-id" });
    expect(http).toHaveBeenCalledTimes(1);
    expect(http.mock.calls[0][0]).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(http.mock.calls[0][1]).toMatchObject({ method: "POST", redirect: "error", headers: {
      Authorization: "Bearer test-cached-access", "Content-Type": "application/json",
    } });
    expect(store.reads).toEqual([RENTAL_SHARED_GMAIL_OWNER, RENTAL_SHARED_GMAIL_OWNER]);
    const sent = attachedMime();
    expect(sent.headers).toContain(`From: AvowPrint by Whip <${mailbox}>\r\n`);
    expect(sent.headers).toContain("To: Recipient+completed@example.test\r\n");
    expect(sent.headers).not.toMatch(/Cc:|Bcc:|spoof|Metrocars/);
    const words = sent.headers.match(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g)!;
    expect(words.every(word => word.length <= 75)).toBe(true);
    expect(words.map(word => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("")).toBe(message.subject);
    expect(sent.text.headers).toBe("Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64");
    expect(sent.text.bytes.toString("utf8")).toBe(message.text);
    expect(sent.pdf.headers).toBe('Content-Type: application/pdf\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="AvowPrint-completed_2026-12.07.pdf"');
    expect(sent.pdf.bytes.equals(bytes)).toBe(true);
    expect(sent.raw).not.toMatch(/multipart\/alternative|text\/html|never-fetch|spoof|extra@example|hidden@example/);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it.each(["a.pdf", "A".repeat(156) + ".pdf"])("accepts allowlisted filename bound %s", async filename => {
    await seed();
    http.mockResolvedValueOnce(response({ id: "filename-bound-id" }));
    await gmail.sharedNotification(input({ pdfAttachment: { filename, bytes: Buffer.from("%PDF-") } }));
    expect(attachedMime().pdf.headers).toContain(`filename="${filename}"`);
  });
  it.each([
    "", ".pdf", "-file.pdf", ".hidden.pdf", "../file.pdf", "/tmp/file.pdf", "dir/file.pdf", "dir\\file.pdf",
    "file.pdf\r\nBcc: hidden@example.test", "file.pdf\n", "file.pdf\r", "file\x00.pdf", "file\t.pdf", "file\x7f.pdf",
    'file".pdf', "file;.pdf", "file name.pdf", "é.pdf", "file.PDF", "file.txt", "A".repeat(157) + ".pdf",
  ])("rejects unsafe attachment filename %j before credential reads or network", async filename => {
    await expect(gmail.sharedNotification(input({ pdfAttachment: { filename, bytes: binaryPdf() } }))).rejects.toThrow(/notification PDF attachment filename/);
    expect(store.reads).toEqual([]);
    expect(store.writes).toBe(0);
    expect(http).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ["null", null], ["remote URL", "https://never-fetch.example.test/file.pdf"], ["array", []], ["missing fields", {}],
    ["nonstring filename", { filename: 123, bytes: Buffer.from("%PDF-") }],
    ["missing bytes", { filename: "file.pdf" }], ["string bytes", { filename: "file.pdf", bytes: "%PDF-" }],
    ["non-Buffer bytes", { filename: "file.pdf", bytes: new Uint8Array([37, 80, 68, 70, 45]) }],
    ["empty bytes", { filename: "file.pdf", bytes: Buffer.alloc(0) }],
    ["short signature", { filename: "file.pdf", bytes: Buffer.from("%PDF") }],
    ["wrong signature", { filename: "file.pdf", bytes: Buffer.from("not a PDF") }],
    ["offset signature", { filename: "file.pdf", bytes: Buffer.from(" %PDF-1.7") }],
    ["high-bit signature", { filename: "file.pdf", bytes: Buffer.from([0xa5, 0xd0, 0xc4, 0xc6, 0xad]) }],
  ])("rejects invalid attachment %s without silently sending text or reading credentials", async (_label, pdfAttachment) => {
    await expect(gmail.sharedNotification(input({ pdfAttachment } as any))).rejects.toThrow(/notification PDF attachment/);
    expect(store.reads).toEqual([]);
    expect(store.writes).toBe(0);
    expect(http).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
  it("accepts exactly 20 MiB and rejects one byte over before credentials, reusing one large allocation", async () => {
    expect(RENTAL_GMAIL_MAX_PDF_BYTES).toBe(20 * 1024 * 1024);
    const bytes = Buffer.alloc(RENTAL_GMAIL_MAX_PDF_BYTES + 1, 0xa5);
    bytes.write("%PDF-", "ascii");
    await expect(gmail.sharedNotification(input({ pdfAttachment: { filename: "file.pdf", bytes } }))).rejects.toThrow(/20 MiB/);
    expect(store.reads).toEqual([]);
    expect(http).not.toHaveBeenCalled();
    await seed();
    const exact = bytes.subarray(0, RENTAL_GMAIL_MAX_PDF_BYTES);
    http.mockResolvedValueOnce(response({ id: "max-pdf-id" }));
    await expect(gmail.sharedNotification(input({ pdfAttachment: { filename: "file.pdf", bytes: exact } }))).resolves.toEqual({ messageId: "max-pdf-id" });
    const sent = attachedMime();
    expect(sent.pdf.bytes.length).toBe(RENTAL_GMAIL_MAX_PDF_BYTES);
    expect(sent.pdf.bytes.equals(exact)).toBe(true);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("snapshots attachment bytes and metadata before asynchronous credential lookup", async () => {
    await seed();
    const original = binaryPdf();
    const attachment = { filename: "original.pdf", bytes: Buffer.from(original) };
    const message = input({ pdfAttachment: attachment });
    const originalText = message.text;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const lookup = store.findToken.bind(store);
    const find = vi.spyOn(store, "findToken").mockImplementationOnce(async key => {
      await gate;
      return lookup(key);
    });
    http.mockResolvedValueOnce(response({ id: "snapshot-id" }));
    const pending = gmail.sharedNotification(message);
    expect(find).toHaveBeenCalledTimes(1);
    attachment.bytes.fill(0);
    attachment.filename = "mutated.pdf";
    attachment.bytes = Buffer.from("%PDF-replacement");
    message.pdfAttachment = undefined;
    message.text = "mutated text";
    release();
    await expect(pending).resolves.toEqual({ messageId: "snapshot-id" });
    const sent = attachedMime();
    expect(sent.pdf.headers).toContain('filename="original.pdf"');
    expect(sent.pdf.bytes.equals(original)).toBe(true);
    expect(sent.text.bytes.toString("utf8")).toBe(originalText);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("snapshots text-only notification text before asynchronous credential lookup", async () => {
    await seed();
    const message = input();
    const originalText = message.text;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const lookup = store.findToken.bind(store);
    const find = vi.spyOn(store, "findToken").mockImplementationOnce(async key => {
      await gate;
      return lookup(key);
    });
    http.mockResolvedValueOnce(response({ id: "text-snapshot-id" }));
    const pending = gmail.sharedNotification(message);
    expect(find).toHaveBeenCalledTimes(1);
    message.text = "mutated text";
    release();
    await expect(pending).resolves.toEqual({ messageId: "text-snapshot-id" });
    const raw = mime();
    expect(raw).not.toContain("multipart/mixed");
    expect(Buffer.from(raw.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8")).toBe(originalText);
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("uses existing refresh identity and CAS protections with an attachment", async () => {
    await seed({ expiresAt: instant - 1 });
    const bytes = binaryPdf();
    http.mockResolvedValueOnce(refreshed()).mockResolvedValueOnce(identity()).mockResolvedValueOnce(response({ id: "attached-refresh-id" }));
    await gmail.sharedNotification(input({ pdfAttachment: { filename: "file.pdf", bytes } }));
    expect(http).toHaveBeenCalledTimes(3);
    expect(http.mock.calls[2][1].headers.Authorization).toBe("Bearer test-fresh-access");
    expect(attachedMime().pdf.bytes.equals(bytes)).toBe(true);
  });
  it("preserves deliveryUncertain and makes exactly one POST for failed attachment delivery", async () => {
    await seed();
    http.mockResolvedValueOnce(response({ error: "private provider details" }, 503));
    await expect(gmail.sharedNotification(input({ pdfAttachment: { filename: "file.pdf", bytes: binaryPdf() } }))).rejects.toMatchObject({
      code: "RENTAL_GMAIL_DELIVERY_UNCERTAIN", deliveryUncertain: true, message: "delivery status uncertain — reconcile before resend",
    });
    expect(http).toHaveBeenCalledTimes(1);
    expect(attachedMime().pdf.headers).toContain('filename="file.pdf"');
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
