import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import type { JWTPayload } from "jose";
import type { GoogleWorkspaceUser } from "./avowGoogleAuth";
import {
  registerAvowWorkspaceDriveApi, AVOW_DRIVE_ACCESS_COOKIE, AVOW_DRIVE_STATE_COOKIE,
  type AvowDriveBinding, type AvowDriveRepository,
} from "./avowWorkspaceDrive";
import { AVOW_DRIVE_ORIGIN, AVOW_DRIVE_CALLBACK, AVOW_DRIVE_LEGACY_CALLBACK, avowDriveRoutes } from "../shared/avowWorkspaceDrive";

const defaults = vi.hoisted(() => ({ authenticate: vi.fn(), getDb: vi.fn(() => { throw new Error("Real DB access forbidden in Drive fixtures"); }) }));
vi.mock("./avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: defaults.authenticate }));
vi.mock("./db", () => ({ getDb: defaults.getDb, getUserByOpenId: vi.fn() }));
const SECRET = "synthetic-only-cookie-secret-at-least-32-bytes";
const CLIENT = "123456-test.apps.googleusercontent.com";
const ACCESS = "synthetic-access-token-never-real";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const NOW = Date.UTC(2026, 11, 10, 5, 25);
const BINDING: AvowDriveBinding = { userId: 17, openId: "avow-google:fixture", email: "person@drivewhip.com", sub: "google-stable-sub", hd: "drivewhip.com" };
const USER = { id: 17, openId: BINDING.openId, email: BINDING.email, avowGoogleVerified: true, role: "user", handlerProfileId: null } as unknown as GoogleWorkspaceUser;
const ENVIRONMENT: Record<string, string | undefined> = {
  AVOW_GOOGLE_CLIENT_ID: CLIENT, AVOW_GOOGLE_CLIENT_SECRET: "synthetic-client-secret",
  AVOW_GOOGLE_PICKER_API_KEY: "synthetic-restricted-picker-key", AVOW_GOOGLE_PROJECT_NUMBER: "123456",
};
const servers: Server[] = [];
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined); vi.stubEnv("PUBLIC_APP_URL", undefined);
  defaults.authenticate.mockReset(); defaults.authenticate.mockResolvedValue(USER); defaults.getDb.mockClear();
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); })));
  expect(defaults.getDb).not.toHaveBeenCalled(); vi.restoreAllMocks(); vi.unstubAllEnvs();
});
function cookies(response: Response, name: string) {
  return response.headers.getSetCookie().find(value => value.startsWith(`${name}=`))?.split(";")[0] ?? "";
}
function headerCookies(response: Response, name: string) { return response.headers.getSetCookie().find(value => value.startsWith(`${name}=`)) ?? ""; }
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } }); }
async function harness(options: { env?: Record<string, string | undefined>; cookieSecret?: string; useDefaultAuth?: boolean } = {}) {
  let now = NOW; let user: GoogleWorkspaceUser | null = USER; let binding: AvowDriveBinding | undefined = { ...BINDING };
  const env = { ...ENVIRONMENT, ...options.env };
  const states = new Map<string, { expiresAt: number; used: boolean }>();
  const events: string[] = [];
  const repo: AvowDriveRepository = {
    readBinding: vi.fn(async () => binding),
    saveState: vi.fn(async (stateHash, expiresAt) => { states.set(stateHash, { expiresAt, used: false }); }),
    consumeState: vi.fn(async (stateHash, time) => { events.push("consume"); const state = states.get(stateHash); if (!state || state.used || state.expiresAt <= time) return false; state.used = true; return true; }),
  };
  let nonce = "";
  let claims: JWTPayload = { iss: "https://accounts.google.com", aud: CLIENT, azp: CLIENT, sub: BINDING.sub, email: BINDING.email, hd: BINDING.hd, email_verified: true, iat: NOW / 1000, exp: NOW / 1000 + 3600 };
  let token: Record<string, unknown> = { id_token: "synthetic-signed-jwt", access_token: ACCESS, token_type: "Bearer", expires_in: 3600, scope: `openid email profile ${DRIVE_SCOPE}`, refresh_token: "synthetic-refresh-token-must-be-discarded" };
  let metadata: Record<string, unknown> = { id: "selected_file", name: 'unsafe"\r\n/name.pdf', mimeType: "application/pdf", size: "9", trashed: false, capabilities: { canDownload: true } };
  let media: () => Response = () => new Response("%PDF-test", { headers: { "Content-Type": "application/pdf" } });
  let fetchOverride: ((url: string, init: RequestInit) => Response | Promise<Response> | undefined) | undefined;
  const fetcher = vi.fn(async (input: URL | RequestInfo, init: RequestInit = {}) => {
    const url = String(input); events.push("fetch");
    const override = await fetchOverride?.(url, init); if (override) return override;
    if (url === "https://oauth2.googleapis.com/token") return json(token);
    if (url.includes("fields=")) return json(metadata);
    return media();
  });
  const verifyJWT = vi.fn(async () => ({ ...claims, nonce }));
  const authenticate = vi.fn(async () => user);
  const app = express();
  registerAvowWorkspaceDriveApi(app, {
    ...(options.useDefaultAuth ? {} : { authenticate }), repo, fetcher: fetcher as typeof fetch,
    verifyJWT, now: () => now, environment: env, cookieSecret: options.cookieSecret ?? SECRET,
  });
  const server = createServer(app); servers.push(server); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("fixture server");
  const base = `http://127.0.0.1:${address.port}`;
  let origin = AVOW_DRIVE_ORIGIN;
  const request = (route: string, method = "GET", body?: unknown, cookie = "", extra: Record<string, string | undefined> = {}) => {
    const headers: Record<string, string> = { Origin: origin, "Sec-Fetch-Site": "same-origin", ...(method === "POST" ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) };
    for (const [key, value] of Object.entries(extra)) { if (value === undefined) delete headers[key]; else headers[key] = value; }
    return fetch(`${base}${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  };
  async function start() {
    const response = await request(avowDriveRoutes.start, "POST", {});
    const data = await response.json();
    const url = data.authorizationUrl ? new URL(data.authorizationUrl) : undefined;
    nonce = url?.searchParams.get("nonce") ?? "";
    return { response, data, url, cookie: cookies(response, AVOW_DRIVE_STATE_COOKIE), state: url?.searchParams.get("state") ?? "" };
  }
  async function finish(intent: Awaited<ReturnType<typeof start>>, query = "code=synthetic-code", extra?: Record<string, string | undefined>) {
    return request(`${avowDriveRoutes.callback}?state=${encodeURIComponent(intent.state)}&${query}`, "GET", undefined, intent.cookie, extra);
  }
  async function connect() { const intent = await start(); const response = await finish(intent); return { intent, response, cookie: cookies(response, AVOW_DRIVE_ACCESS_COOKIE) }; }
  return {
    env, repo, states, events, fetcher, verifyJWT, authenticate, request, start, finish, connect,
    setUser(value: any) { user = value; }, setBinding(value: AvowDriveBinding | undefined) { binding = value; },
    setClaims(value: Partial<JWTPayload>) { claims = { ...claims, ...value }; }, setToken(value: Record<string, unknown>) { token = { ...token, ...value }; },
    setMetadata(value: Record<string, unknown>) { metadata = { ...metadata, ...value }; },
    setMedia(value: () => Response) { media = value; }, setFetch(value: typeof fetchOverride) { fetchOverride = value; },
    advance(ms: number) { now += ms; }, setOrigin(value: string) { origin = value; },
  };
}

describe("Avow company Drive route contract", () => {
  it("uses actual existing authenticateAvowGoogleRequest by default and requires a stable binding", async () => {
    const h = await harness({ useDefaultAuth: true }); const response = await h.request(avowDriveRoutes.readiness);
    expect(response.status).toBe(200); expect(defaults.authenticate).toHaveBeenCalledOnce(); expect(h.repo.readBinding).toHaveBeenCalledWith(USER);
    expect(await response.json()).toEqual({ configured: true, connected: false, reason: "connect_required" });
  });
  it("full start, callback, readiness, Picker, download, disconnect happy path never performs native writes", async () => {
    const h = await harness(); const done = await h.connect();
    expect(done.response.status).toBe(302); expect(done.response.headers.get("location")).toBe(`${AVOW_DRIVE_ORIGIN}/avowprint/workspace?drive=connected`);
    expect(await (await h.request(avowDriveRoutes.readiness, "GET", undefined, done.cookie)).json()).toEqual({ configured: true, connected: true });
    const picker = await h.request(avowDriveRoutes.pickerToken, "POST", {}, done.cookie);
    expect(await picker.json()).toEqual({ accessToken: ACCESS, apiKey: ENVIRONMENT.AVOW_GOOGLE_PICKER_API_KEY, appId: "123456", expiresAt: NOW + 3600000 });
    expect(picker.headers.get("cache-control")).toContain("no-store"); expect(picker.headers.get("access-control-allow-origin")).toBeNull();
    const download = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    expect(download.status).toBe(200); expect(await download.text()).toBe("%PDF-test");
    expect(download.headers.get("content-type")).toContain("application/pdf"); expect(download.headers.get("x-avow-filename")).toBe("unsafe____name.pdf");
    expect(download.headers.get("content-disposition")).not.toMatch(/[\r\n]/); expect(download.headers.get("cache-control")).toContain("private, no-store");
    const disconnect = await h.request(avowDriveRoutes.disconnect, "POST", {}, done.cookie);
    expect(await disconnect.json()).toEqual({ connected: false }); expect(headerCookies(disconnect, AVOW_DRIVE_ACCESS_COOKIE)).toContain("Max-Age=0");
    expect(h.fetcher.mock.calls.every(([url, init]) => String(url).startsWith("https://oauth2.googleapis.com/token") || (String(url).startsWith("https://www.googleapis.com/drive/v3/files/selected_file") && init!.method === "GET"))).toBe(true);
  });
  it("requests only exact per-file online scope with PKCE and no incremental grants", async () => {
    const h = await harness(); const start = await h.start(); const p = start.url!.searchParams;
    expect(p.get("scope")).toBe(`openid email profile ${DRIVE_SCOPE}`); expect(p.get("include_granted_scopes")).toBe("false"); expect(p.get("access_type")).toBe("online");
    expect(p.get("redirect_uri")).toBe(AVOW_DRIVE_CALLBACK); expect(p.get("client_id")).toBe(CLIENT); expect(p.get("code_challenge_method")).toBe("S256");
    expect(p.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(p.get("nonce")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(h.repo.saveState).toHaveBeenCalledWith(createHash("sha256").update(start.state).digest("hex"), NOW + 600000);
    expect(start.cookie).not.toContain(BINDING.email); expect(start.cookie).not.toContain(start.state); expect(start.cookie).not.toContain(start.url!.searchParams.get("nonce"));
  });
  it("separate encrypted cookies are host-only HttpOnly Secure SameSite=None, under 4096, with no token leakage", async () => {
    const h = await harness(); const done = await h.connect();
    for (const header of [...done.intent.response.headers.getSetCookie(), ...done.response.headers.getSetCookie()]) {
      expect(Buffer.byteLength(header)).toBeLessThanOrEqual(4096); expect(header).toContain("Path=/; HttpOnly; Secure; SameSite=None"); expect(header).not.toContain("Domain=");
      expect(header).not.toContain(ACCESS); expect(header).not.toContain("synthetic-refresh-token"); expect(header).not.toContain("avow_google_session="); expect(header).not.toContain("webdev_app_session=");
    }
    const params = h.fetcher.mock.calls[0][1]!.body as URLSearchParams;
    expect(createHash("sha256").update(params.get("code_verifier")!).digest("base64url")).toBe(done.intent.url!.searchParams.get("code_challenge"));
    expect(params.get("redirect_uri")).toBe(AVOW_DRIVE_CALLBACK); expect(h.events.slice(0, 2)).toEqual(["consume", "fetch"]);
  });
  it("uses only fixed endpoints, disallows redirects, and sets timeouts", async () => {
    const h = await harness(); const done = await h.connect(); await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    for (const [url, init] of h.fetcher.mock.calls) {
      expect(new URL(String(url)).origin).toMatch(/^https:\/\/(oauth2\.googleapis\.com|www\.googleapis\.com)$/); expect(init!.redirect).toBe("error"); expect(init!.signal).toBeInstanceOf(AbortSignal);
      expect(String(url)).not.toContain("downloadUrl"); expect(String(url)).not.toContain("webContentLink");
    }
    expect(h.fetcher.mock.calls[1][1]!.headers).toEqual({ Authorization: `Bearer ${ACCESS}` });
  });
  it("has no broad Drive listing or native create/upload routes", async () => {
    const h = await harness();
    for (const path of ["/api/avowprint/drive/files", "/api/avowprint/drive/upload", "/api/avowprint/drive/create", "/api/avowprint/drive/list"]) expect((await h.request(path, "POST", {})).status).toBe(404);
    expect(h.fetcher).not.toHaveBeenCalled();
  });
});

describe("configuration and strict current-company browser proof", () => {
  it.each(["AVOW_GOOGLE_CLIENT_ID", "AVOW_GOOGLE_CLIENT_SECRET", "AVOW_GOOGLE_PICKER_API_KEY", "AVOW_GOOGLE_PROJECT_NUMBER"])("fails closed for missing %s, even with shared Gmail credentials", async key => {
    const h = await harness({ env: { [key]: undefined, GMAIL_CLIENT_ID: CLIENT, GMAIL_CLIENT_SECRET: "shared-secret" } });
    expect(await (await h.request(avowDriveRoutes.readiness)).json()).toEqual({ configured: false, connected: false, reason: "configuration_required" });
    expect((await h.start()).response.status).toBe(503); expect(h.fetcher).not.toHaveBeenCalled(); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
  it.each([
    { AVOW_GOOGLE_CLIENT_ID: "" }, { AVOW_GOOGLE_CLIENT_SECRET: " " }, { AVOW_GOOGLE_CLIENT_ID: "not-a-google-client" },
    { AVOW_GOOGLE_PICKER_API_KEY: "" }, { AVOW_GOOGLE_PROJECT_NUMBER: "client.apps.googleusercontent.com" },
    { AVOW_GOOGLE_PROJECT_NUMBER: "999999" }, { AVOW_GOOGLE_PROJECT_NUMBER: "0123456" },
  ])("fails closed for malformed atomic configuration %j", async env => { const h = await harness({ env }); expect((await h.start()).response.status).toBe(503); });
  it("fails closed for a missing encryption secret", async () => { const h = await harness({ cookieSecret: "" }); expect((await h.start()).response.status).toBe(503); });
  it.each([
    {}, { Origin: "https://attacker.invalid" }, { Origin: "https://avowprint.drivewhip.com/" }, { Origin: "https://whipclaimsivr.com" },
    { Origin: "null" }, { Origin: "https://avowprint.drivewhip.com:444" }, { "Sec-Fetch-Site": "cross-site" },
    { "Sec-Fetch-Site": "same-site" }, { "x-impersonate-handler-id": "" },
  ])("rejects unsafe origin or impersonation before authentication %j", async extra => {
    const h = await harness();
    const headers = Object.keys(extra).length ? extra : { Origin: undefined };
    const response = await h.request(avowDriveRoutes.start, "POST", {}, "", headers);
    expect(response.status).toBe(403); expect(h.authenticate).not.toHaveBeenCalled(); expect(h.repo.readBinding).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each([null, { ...USER, avowGoogleVerified: false }, { ...USER, id: -1 }, { ...USER, isImpersonating: true }, { ...USER, handlerProfileId: 3 }])("denies missing/Claims/impersonated current identity %j", async user => {
    const h = await harness(); h.setUser(user); expect((await h.start()).response.status).toBe(401); expect(h.repo.readBinding).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each([undefined, { ...BINDING, userId: 99 }, { ...BINDING, openId: "another" }, { ...BINDING, email: "person@attacker.invalid" }, { ...BINDING, hd: "attacker.invalid" }])("rejects missing or conflicting existing identity binding %j", async binding => {
    const h = await harness(); h.setBinding(binding); expect((await h.start()).response.status).toBe(403); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
  it("readiness without Origin requires a fixed-company Referer and never trusts Host hints", async () => {
    const h = await harness(); const good = await h.request(avowDriveRoutes.readiness, "GET", undefined, "", { Origin: undefined, Referer: `${AVOW_DRIVE_ORIGIN}/avowprint/workspace`, Host: "attacker.invalid", "X-Forwarded-Host": "attacker.invalid" });
    expect(good.status).toBe(200);
    expect((await h.request(avowDriveRoutes.readiness, "GET", undefined, "", { Origin: undefined, Host: "avowprint.drivewhip.com", "X-Forwarded-Host": "avowprint.drivewhip.com" })).status).toBe(403);
  });
  it("reports disabled legacy callback configuration honestly but still denies legacy mutations", async () => {
    const h = await harness(); h.setOrigin("https://whipclaimsivr.com");
    const response = await h.request(avowDriveRoutes.readiness, "GET", undefined, "", { Origin: undefined, Referer: "https://whipclaimsivr.com/" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ configured: false, connected: false, reason: "configuration_required" });
    expect((await h.start()).response.status).toBe(403);
    expect(h.fetcher).not.toHaveBeenCalled(); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
  it("rejects a DOCX above 20 MiB before any media download", async () => {
    const h = await harness();
    h.setMetadata({ name: "source.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: String(20 * 1024 * 1024 + 1) });
    const done = await h.connect(); h.fetcher.mockClear();
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    expect(response.status).toBe(413);
    expect(h.fetcher).toHaveBeenCalledOnce(); expect(String(h.fetcher.mock.calls[0][0])).toContain("fields=");
  });
  it("accepts only explicit legacy callback and binds it to the legacy origin without Host trust", async () => {
    const h = await harness({ env: { AVOW_GOOGLE_DRIVE_LEGACY_CALLBACK: AVOW_DRIVE_LEGACY_CALLBACK } }); h.setOrigin("https://whipclaimsivr.com");
    const done = await h.connect(); expect(done.intent.url!.searchParams.get("redirect_uri")).toBe(AVOW_DRIVE_LEGACY_CALLBACK);
    expect(done.response.headers.get("location")).toBe("https://whipclaimsivr.com/avowprint/workspace?drive=connected");
    expect((h.fetcher.mock.calls[0][1]!.body as URLSearchParams).get("redirect_uri")).toBe(AVOW_DRIVE_LEGACY_CALLBACK);
    expect((await h.request(avowDriveRoutes.pickerToken, "POST", {}, done.cookie)).status).toBe(200);
    h.setOrigin(AVOW_DRIVE_ORIGIN); expect((await h.request(avowDriveRoutes.pickerToken, "POST", {}, done.cookie)).status).toBe(401);
  });
  it.each(["", "https://attacker.invalid/api/avowprint/drive/callback", "https://whipclaimsivr.com/api/avowprint/drive/callback/"])("rejects malformed optional legacy callback %s", async callback => {
    const h = await harness({ env: { AVOW_GOOGLE_DRIVE_LEGACY_CALLBACK: callback } }); h.setOrigin("https://whipclaimsivr.com"); expect((await h.start()).response.status).toBe(403);
  });
  it("browser Host/forwarded Host can never select authorization callback", async () => {
    const h = await harness(); const response = await h.request(avowDriveRoutes.start, "POST", {}, "", { Host: "evil.invalid", "X-Forwarded-Host": "evil.invalid", Forwarded: "host=evil.invalid;proto=http" });
    expect(new URL((await response.json()).authorizationUrl).searchParams.get("redirect_uri")).toBe(AVOW_DRIVE_CALLBACK);
  });
  it.each([null, [], { url: "https://evil.invalid" }, { accessToken: ACCESS }])("rejects nonempty or invalid start body %j", async body => {
    const h = await harness(); expect((await h.request(avowDriveRoutes.start, "POST", body)).status).toBe(400); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
});

describe("OAuth state, replay, provider identity and expiry", () => {
  it("consumes state once before exchange; replay has no provider call", async () => {
    const h = await harness(); const start = await h.start(); const first = await h.finish(start); expect(first.headers.get("location")).toContain("drive=connected");
    const replay = await h.finish(start); expect(replay.headers.get("location")).toContain("drive=error"); expect(h.fetcher).toHaveBeenCalledOnce(); expect(h.repo.consumeState).toHaveBeenCalledTimes(2);
  });
  it("allows only one concurrent callback exchange", async () => {
    const h = await harness(); const start = await h.start(); const responses = await Promise.all([h.finish(start), h.finish(start)]);
    expect(responses.filter(response => response.headers.get("location")?.includes("drive=connected"))).toHaveLength(1); expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it.each(["missing", "tampered", "wrong-state", "expired", "client-changed", "user-changed", "sub-changed"])("rejects %s state before exchange", async mode => {
    const h = await harness(); const start = await h.start();
    if (mode === "missing") start.cookie = "";
    if (mode === "tampered") start.cookie = `${AVOW_DRIVE_STATE_COOKIE}=tampered`;
    if (mode === "wrong-state") start.state = `avowdrive1.${"A".repeat(43)}`;
    if (mode === "expired") h.advance(600001);
    if (mode === "client-changed") h.env.AVOW_GOOGLE_CLIENT_ID = "123456-other.apps.googleusercontent.com";
    if (mode === "user-changed") h.setUser({ ...USER, id: 22 });
    if (mode === "sub-changed") h.setBinding({ ...BINDING, sub: "other-sub" });
    const response = await h.finish(start); expect(response.headers.get("location")).toContain("drive=error"); expect(h.fetcher).not.toHaveBeenCalled();
    expect(headerCookies(response, AVOW_DRIVE_STATE_COOKIE)).toContain("Max-Age=0");
  });
  it("requires current signed-in identity at callback, not only start proof", async () => {
    const h = await harness(); const start = await h.start(); h.setUser(null); const response = await h.finish(start);
    expect(response.headers.get("location")).toContain("drive=error"); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("accepts real Google top-level callback with no Origin and cross-site fetch metadata", async () => {
    const h = await harness(); const start = await h.start();
    const response = await h.finish(start, "code=synthetic-code", { Origin: undefined, "Sec-Fetch-Site": "cross-site", Referer: "https://accounts.google.com/" });
    expect(response.headers.get("location")).toContain("drive=connected");
  });
  it("rejects an explicitly cross-origin callback before consuming state", async () => {
    const h = await harness(); const start = await h.start();
    const response = await h.finish(start, "code=synthetic-code", { Origin: "https://evil.invalid" });
    expect(response.headers.get("location")).toContain("drive=error"); expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("rejects configuration changes or identity removal during OAuth provider I/O", async () => {
    const h = await harness(); h.setFetch(() => { h.env.AVOW_GOOGLE_CLIENT_SECRET = "changed-secret"; return undefined; });
    expect((await h.connect()).response.headers.get("location")).toContain("drive=error");
    const changed = await harness(); changed.setFetch(() => { changed.setBinding(undefined); return undefined; });
    expect((await changed.connect()).response.headers.get("location")).toContain("drive=error");
  });
  it("provider denial consumes state and reflects no detail or URL", async () => {
    const h = await harness(); const start = await h.start(); const response = await h.finish(start, "error=access_denied&error_description=https://evil.invalid/token-secret");
    expect(response.headers.get("location")).toBe(`${AVOW_DRIVE_ORIGIN}/avowprint/workspace?drive=error`); expect(h.repo.consumeState).toHaveBeenCalledOnce(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each([
    { sub: "other-sub" }, { email: "other@drivewhip.com" }, { email_verified: false }, { hd: "attacker.invalid" }, { aud: "other-client" },
    { aud: [CLIENT, "other"] }, { azp: "other-client" }, { iss: "https://evil.invalid" }, { exp: NOW / 1000 - 1 }, { iat: NOW / 1000 + 120 },
  ])("rejects provider JWT mismatch %j", async claims => {
    const h = await harness(); h.setClaims(claims); const done = await h.connect(); expect(done.response.headers.get("location")).toContain("drive=error"); expect(done.cookie).toBe(`${AVOW_DRIVE_ACCESS_COOKIE}=`);
  });
  it("rejects incorrect nonce even if provider verifier returns claims", async () => {
    const h = await harness(); h.verifyJWT.mockImplementation(async () => ({ iss: "https://accounts.google.com", aud: CLIENT, sub: BINDING.sub, email: BINDING.email, hd: BINDING.hd, email_verified: true, nonce: "wrong", iat: NOW / 1000, exp: NOW / 1000 + 3600 }));
    expect((await h.connect()).response.headers.get("location")).toContain("drive=error");
  });
  it.each([
    { scope: `openid email profile https://www.googleapis.com/auth/drive.readonly` },
    { scope: `openid email profile ${DRIVE_SCOPE} https://www.googleapis.com/auth/drive` },
    { expires_in: 0 }, { expires_in: "3600" }, { token_type: "MAC" }, { access_token: "bad\r\ntoken" },
  ])("rejects broad/missing scope or malformed access response %j", async token => {
    const h = await harness(); h.setToken(token); expect((await h.connect()).response.headers.get("location")).toContain("drive=error");
  });
  it("accepts canonical Google userinfo scope names without broadening Drive scope", async () => {
    const h = await harness(); h.setToken({ scope: `openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile ${DRIVE_SCOPE}` }); expect((await h.connect()).response.headers.get("location")).toContain("drive=connected");
  });
  it("caps excessive provider expiry at one hour and rejects an oversized encrypted cookie", async () => {
    const h = await harness(); h.setToken({ expires_in: 999999 }); const done = await h.connect();
    expect((await (await h.request(avowDriveRoutes.pickerToken, "POST", {}, done.cookie)).json()).expiresAt).toBe(NOW + 3600000);
    const large = await harness(); large.setToken({ access_token: "A".repeat(2800) }); const rejected = await large.connect(); expect(rejected.response.headers.get("location")).toContain("drive=error");
    expect(rejected.response.headers.getSetCookie().every(header => Buffer.byteLength(header) <= 4096)).toBe(true);
  });
  it("clears access on expiry and does not refresh", async () => {
    const h = await harness(); const done = await h.connect(); h.advance(3600001); const response = await h.request(avowDriveRoutes.pickerToken, "POST", {}, done.cookie);
    expect(response.status).toBe(401); expect(headerCookies(response, AVOW_DRIVE_ACCESS_COOKIE)).toContain("Max-Age=0"); expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it("signout denies Picker/download and clears only Drive cookies", async () => {
    const h = await harness(); const done = await h.connect(); h.setUser(null);
    for (const route of [avowDriveRoutes.pickerToken, avowDriveRoutes.download, avowDriveRoutes.disconnect, avowDriveRoutes.readiness]) {
      const response = await h.request(route, route === avowDriveRoutes.readiness ? "GET" : "POST", route === avowDriveRoutes.readiness ? undefined : {}, done.cookie);
      expect(response.status).toBe(401); expect(headerCookies(response, AVOW_DRIVE_ACCESS_COOKIE)).toContain("Max-Age=0");
      expect(response.headers.getSetCookie().join()).not.toContain("avow_google_session=");
    }
    expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it("stable identity change denies an existing access cookie before download", async () => {
    const h = await harness(); const done = await h.connect(); h.setBinding({ ...BINDING, sub: "other-sub" });
    expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(401); expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it("purpose separated encryption never accepts an OAuth state cookie as access", async () => {
    const h = await harness(); const start = await h.start(); const fakeAccess = start.cookie.replace(AVOW_DRIVE_STATE_COOKIE, AVOW_DRIVE_ACCESS_COOKIE);
    expect((await h.request(avowDriveRoutes.pickerToken, "POST", {}, fakeAccess)).status).toBe(401);
  });
});

describe("selected file download security and bounded streams", () => {
  it.each([
    { fileId: "https://evil.invalid/file" }, { fileId: "../secret" }, { fileId: "a?alt=media" }, { fileId: "a%2fb" }, { fileId: "a".repeat(201) },
    { fileId: "selected_file", url: "https://evil.invalid" }, { url: "https://evil.invalid" }, { fileId: 22 },
  ])("rejects URLs, path tricks and extra fields %j without fetching", async body => {
    const h = await harness(); const done = await h.connect(); const response = await h.request(avowDriveRoutes.download, "POST", body, done.cookie);
    expect(response.status).toBe(400); expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it.each([
    { trashed: true }, { capabilities: { canDownload: false } }, { capabilities: undefined }, { id: "other" },
    { mimeType: "application/vnd.google-apps.spreadsheet" }, { mimeType: "application/vnd.google-apps.presentation" },
    { mimeType: "application/vnd.google-apps.shortcut" }, { mimeType: "text/html" }, { size: "NaN" }, { size: "0" },
  ])("rejects invalid/unavailable selected metadata %j before media fetch", async metadata => {
    const h = await harness(); h.setMetadata(metadata); const done = await h.connect();
    expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(400); expect(h.fetcher).toHaveBeenCalledTimes(2);
  });
  it.each(["application/pdf", "image/png", "image/jpeg", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"])("downloads permitted blob MIME %s", async mimeType => {
    const h = await harness(); h.setMetadata({ mimeType }); h.setMedia(() => new Response("%PDF-test", { headers: { "Content-Type": mimeType } })); const done = await h.connect();
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie); expect(response.status).toBe(200); expect(response.headers.get("content-type")).toContain(mimeType);
  });
  it("exports only native Google Docs to fixed PDF export endpoint", async () => {
    const h = await harness(); h.setMetadata({ mimeType: "application/vnd.google-apps.document", size: undefined }); const done = await h.connect();
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    expect(response.status).toBe(200); expect(h.fetcher.mock.calls[2][0]).toBe("https://www.googleapis.com/drive/v3/files/selected_file/export?mimeType=application%2Fpdf"); expect(response.headers.get("content-type")).toContain("application/pdf");
  });
  it("checks native 50MiB metadata bound before fetching blobs", async () => {
    const h = await harness(); h.setMetadata({ size: String(50 * 1024 * 1024 + 1) }); const done = await h.connect();
    expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(413); expect(h.fetcher).toHaveBeenCalledTimes(2);
  });
  it("cancels native Google Docs export at 10MiB DURING streaming, even with no Content-Length", async () => {
    const h = await harness(); h.setMetadata({ mimeType: "application/vnd.google-apps.document", size: undefined });
    const cancel = vi.fn(); let emitted = 0;
    h.setMedia(() => new Response(new ReadableStream({ pull(controller) { emitted++; controller.enqueue(new Uint8Array(1024 * 1024)); }, cancel }), { headers: { "Content-Type": "application/pdf" } }));
    const done = await h.connect(); const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    expect(response.status).toBe(413); expect(cancel).toHaveBeenCalledOnce(); expect(emitted).toBeLessThanOrEqual(12);
  });
  it("cancels blob streams exceeding native 50MiB despite dishonest metadata", async () => {
    const h = await harness(); const cancel = vi.fn(); let emitted = 0;
    h.setMedia(() => new Response(new ReadableStream({ pull(controller) { emitted++; controller.enqueue(new Uint8Array(5 * 1024 * 1024)); }, cancel }), { headers: { "Content-Type": "application/pdf" } }));
    const done = await h.connect(); expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(413); expect(cancel).toHaveBeenCalledOnce(); expect(emitted).toBeLessThanOrEqual(12);
  });
  it("rejects oversized declared body without reading, and rejects incomplete/mismatched type", async () => {
    const h = await harness(); const done = await h.connect();
    h.setMedia(() => new Response("x", { headers: { "Content-Type": "application/pdf", "Content-Length": String(50 * 1024 * 1024 + 1) } }));
    expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(413);
    h.setMedia(() => new Response("tiny", { headers: { "Content-Type": "application/pdf" } })); expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(502);
    h.setMedia(() => new Response("%PDF-test", { headers: { "Content-Type": "text/html" } })); expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(502);
  });
  it("bounds provider JSON streams before parsing and sanitizes every error", async () => {
    const h = await harness(); h.setFetch(url => url.includes("fields=") ? new Response(" ".repeat(65537)) : undefined); const done = await h.connect();
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie); expect(response.status).toBe(413); expect(await response.text()).not.toContain(ACCESS);
  });
  it("provider 401 clears connection and redirect/error URLs never escape", async () => {
    const h = await harness(); const done = await h.connect(); h.setFetch(() => new Response("https://evil.invalid/token-secret", { status: 401 }));
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie); expect(response.status).toBe(401); expect(headerCookies(response, AVOW_DRIVE_ACCESS_COOKIE)).toContain("Max-Age=0"); expect(await response.text()).not.toContain("evil.invalid");
  });
  it("rejects configuration removal during download and clears access", async () => {
    const h = await harness(); const done = await h.connect(); h.setFetch(url => { if (url.includes("alt=media")) h.env.AVOW_GOOGLE_PICKER_API_KEY = undefined; return undefined; });
    const response = await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie);
    expect(response.status).toBe(401); expect(headerCookies(response, AVOW_DRIVE_ACCESS_COOKIE)).toContain("Max-Age=0");
  });
  it("identity removal and expiry DURING provider I/O deny bytes", async () => {
    const h = await harness(); const done = await h.connect(); h.setFetch(url => { if (url.includes("alt=media")) h.setBinding(undefined); return undefined; });
    expect((await h.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done.cookie)).status).toBe(403);
    const expired = await harness(); const done2 = await expired.connect(); expired.setFetch(url => { if (url.includes("alt=media")) expired.advance(3600001); return undefined; });
    expect((await expired.request(avowDriveRoutes.download, "POST", { fileId: "selected_file" }, done2.cookie)).status).toBe(401);
  });
});
