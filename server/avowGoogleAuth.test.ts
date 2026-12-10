import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { User } from "../drizzle/schema";
import { createAvowGoogleAuth, isAvowGoogleState, type AvowGoogleAuthDeps } from "./avowGoogleAuth";
import { AVOW_GOOGLE_COMPANY_CALLBACK, AVOW_GOOGLE_LEGACY_CALLBACK, type AvowGoogleEnvironment, type AvowGoogleRoute } from "./avowGoogleConfiguration";

const SECRET = "synthetic-google-session-key-not-live";
const APP = "synthetic-avow-app";
const req = (query: Record<string, unknown> = {}, cookie = ""): Request => ({
  query, headers: { cookie, host: "whipclaimsivr.com", "x-forwarded-proto": "https" }, protocol: "http",
} as unknown as Request);
function response() {
  const headers: string[] = [];
  return { headers, append: (_name: string, value: string) => { headers.push(value); }, setHeader: vi.fn(), redirect: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response & { headers: string[] };
}
function user(id = 7, email = "member@drivewhip.com"): User {
  return { id, openId: `original-manus-${id}`, email, name: "Synthetic member", role: "user", handlerProfileId: null, loginMethod: "google", createdAt: new Date(0), updatedAt: new Date(0), lastSignedIn: new Date(0), onboardingSeenAt: null };
}
function harness(options: { existing?: User[]; proof?: { userId: number; openId: string; email: string } | null; identity?: { sub: string; userId: number; email: string; hd: string }; claims?: Record<string, unknown>; authDeps?: AvowGoogleAuthDeps } = {}) {
  let now = Date.now();
  const records = new Map<number, User>((options.existing ?? []).map(u => [u.id, u]));
  const identities = new Map<string, { sub: string; userId: number; email: string; hd: string }>();
  if (options.identity) identities.set(options.identity.sub, options.identity);
  const states = new Map<string, { expiresAt: number; consumed: boolean }>();
  const tx = {
    getIdentity: vi.fn(async (sub: string) => identities.get(sub)),
    findUsersByEmail: vi.fn(async (email: string) => [...records.values()].filter(u => u.email?.trim().toLowerCase() === email)),
    getUserById: vi.fn(async (id: number) => records.get(id)),
    createUser: vi.fn(async (input: any) => { const created = { ...user(100, input.email), openId: input.openId, name: input.name, loginMethod: "avow-google" }; records.set(created.id, created); return created; }),
    linkIdentity: vi.fn(async (input: any) => { if (identities.has(input.sub) || [...identities.values()].some(i => i.userId === input.userId)) throw new Error("duplicate binding"); identities.set(input.sub, { sub: input.sub, userId: input.userId, email: input.email, hd: input.hd }); }),
    touchIdentity: vi.fn(async () => {}), touchUser: vi.fn(async () => {}),
  };
  const repo = {
    saveState: vi.fn(async (hash: string, expiresAt: number) => { states.set(hash, { expiresAt, consumed: false }); }),
    consumeState: vi.fn(async (hash: string, at: number) => { const state = states.get(hash); if (!state || state.consumed || state.expiresAt <= at) return false; state.consumed = true; return true; }),
    transaction: vi.fn(async (fn: (tx: any) => Promise<any>) => fn(tx)),
    readSession: vi.fn(async (session: any) => { const identity = identities.get(session.sub), u = records.get(session.userId); return identity && u && identity.userId === session.userId && identity.email === session.email && identity.hd === session.hd && u.openId === session.openId && u.email === session.email ? u : undefined; }),
  };
  let nonce = "";
  const claims: Record<string, unknown> = { iss: "https://accounts.google.com", aud: "synthetic-client", sub: "google-sub-7", email: "member@drivewhip.com", email_verified: true, hd: "drivewhip.com", iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 3600, ...options.claims };
  const fetcher = vi.fn(async () => new globalThis.Response(JSON.stringify({ id_token: "synthetic-provider-token", access_token: "discarded-provider-token" }), { status: 200 }));
  const verifyJWT = vi.fn(async () => ({ nonce, ...claims }));
  const manusProof = vi.fn(async () => options.proof ?? null);
  const makeAuth = (overrides: AvowGoogleAuthDeps = {}) => createAvowGoogleAuth({ repo, fetcher: fetcher as typeof fetch, verifyJWT, manusProof, cookieSecret: SECRET, clientId: "synthetic-client", clientSecret: "synthetic-client-secret", appId: APP, now: () => now, ...options.authDeps, ...overrides });
  const auth = makeAuth();
  async function begin(query: Record<string, unknown> = {}) {
    const res = response(); await auth.begin(req(query), res);
    const url = new URL(String((res.redirect as any).mock.calls[0][1]));
    nonce = url.searchParams.get("nonce")!;
    const cookie = res.headers.find(h => h.startsWith("avow_google_oauth_state="))!.split(";")[0];
    return { res, url, cookie, state: url.searchParams.get("state")! };
  }
  async function finish(start: Awaited<ReturnType<typeof begin>>, query: Record<string, unknown> = {}, cookie = start.cookie) {
    const res = response(); const handled = await auth.finish(req({ state: start.state, code: "synthetic-code", ...query }, cookie), res); return { res, handled };
  }
  return { auth, makeAuth, repo, tx, identities, records, fetcher, verifyJWT, manusProof, claims, begin, finish, advance: (ms: number) => { now += ms; } };
}

describe("AvowPrint Google login — all identities and transports are synthetic", () => {
  it("accepts only the avow1 state grammar and rejects legacy-shaped values", () => {
    expect(isAvowGoogleState(`avow1.${"A".repeat(43)}`)).toBe(true);
    for (const value of [`avow1.${"A".repeat(42)}`, `avow1.${"A".repeat(44)}`, "A".repeat(43), null, ["avow1.bad"]]) expect(isAvowGoogleState(value)).toBe(false);
  });
  it("starts with sign-in-only scopes, S256 PKCE, fixed callback and confidential browser intent", async () => {
    const h = harness(); const start = await h.begin({ joinToken: "-".repeat(43) });
    expect(start.url.origin + start.url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(start.url.searchParams.get("scope")).toBe("openid email profile");
    expect(start.url.searchParams.get("access_type")).toBe("online");
    expect(start.url.searchParams.get("include_granted_scopes")).toBe("false");
    expect(start.url.searchParams.get("prompt")).toBe("select_account");
    expect(start.url.searchParams.get("hd")).toBe("*");
    expect(start.url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(start.url.searchParams.get("redirect_uri")).toBe("https://whipclaimsivr.com/api/rental-handoff/gmail/callback");
    expect(start.url.toString()).not.toContain("-".repeat(43));
    expect(start.res.headers.join("\n")).toContain("HttpOnly; Secure; SameSite=None");
    const done = await h.finish(start);
    expect(done.res.redirect).toHaveBeenCalledWith(302, `/avowprint/join?token=${"-".repeat(43)}`);
    const body = (h.fetcher.mock.calls[0] as any)[1].body as URLSearchParams;
    const verifier = body.get("code_verifier")!;
    expect(verifier).not.toBe(start.state.slice(6));
    expect(start.url.toString()).not.toContain(verifier);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(start.url.searchParams.get("code_challenge"));
  });
  it.each(["drivewhip.com", "drivewhip.page"])("admits a verified Google identity at %s without any workspace/Claims grant", async domain => {
    const h = harness({ claims: { email: `new@${domain}`, hd: domain } }); const start = await h.begin(); const done = await h.finish(start);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
    expect(h.tx.createUser).toHaveBeenCalledOnce(); expect(h.tx.linkIdentity).toHaveBeenCalledOnce();
    const created = h.records.get(100)!; expect(created.role).toBe("user"); expect(created.handlerProfileId).toBeNull();
    const sessionCookie = done.res.headers.find(h => h.startsWith("avow_google_session="))!.split(";")[0];
    expect(done.res.headers.join("\n")).not.toContain("webdev_app_session=");
    h.repo.transaction.mockClear(); h.tx.touchUser.mockClear(); h.tx.touchIdentity.mockClear();
    const identity = await h.auth.authenticateAvowGoogleRequest(req({}, sessionCookie));
    expect(identity).toMatchObject({ id: 100, avowGoogleVerified: true });
    expect(h.repo.readSession).toHaveBeenCalledOnce(); expect(h.repo.transaction).not.toHaveBeenCalled(); expect(h.tx.touchUser).not.toHaveBeenCalled(); expect(h.tx.touchIdentity).not.toHaveBeenCalled();
  });
  it("permits the allowed secondary email domain with the primary hosted organization", async () => {
    const h = harness({ claims: { email: "new@drivewhip.page", hd: "drivewhip.com" } }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
  });
  it("retains the proven existing owner ID, openId, role, handler and source data", async () => {
    const owner = { ...user(90001), role: "admin" as const, handlerProfileId: 43 }; const h = harness({ existing: [owner], proof: { userId: owner.id, openId: owner.openId, email: owner.email! } });
    const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
    expect(h.tx.createUser).not.toHaveBeenCalled(); expect(h.tx.linkIdentity).toHaveBeenCalledWith(expect.objectContaining({ userId: 90001 })); expect(h.records.get(90001)).toEqual(owner);
  });
  it("never links an existing privileged account by email alone", async () => {
    const h = harness({ existing: [{ ...user(), role: "admin" }] }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=link_required"); expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(h.tx.createUser).not.toHaveBeenCalled();
  });
  it("rejects an existing proof for a different account", async () => {
    const h = harness({ existing: [user()], proof: { userId: 8, openId: "other-manus", email: "member@drivewhip.com" } }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=link_required"); expect(h.tx.linkIdentity).not.toHaveBeenCalled();
  });
  it("rejects a disappearing proof at callback", async () => {
    const h = harness({ existing: [user()], proof: { userId: 7, openId: "original-manus-7", email: "member@drivewhip.com" } }); const start = await h.begin(); h.manusProof.mockResolvedValue(null); const done = await h.finish(start); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=link_required");
  });
  it("rejects duplicate authoritative email candidates without linking or creating", async () => {
    const h = harness({ existing: [user(7), user(8)] }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(h.tx.createUser).not.toHaveBeenCalled();
  });
  it("resolves a known Google subject before email matching and needs no Manus session on later logins", async () => {
    const h = harness({ existing: [user()], identity: { sub: "google-sub-7", userId: 7, email: "member@drivewhip.com", hd: "drivewhip.com" } }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace"); expect(h.tx.findUsersByEmail).not.toHaveBeenCalled(); expect(h.tx.linkIdentity).not.toHaveBeenCalled();
  });
  it("never remaps a subject after an email change", async () => {
    const h = harness({ existing: [user()], identity: { sub: "google-sub-7", userId: 7, email: "original@drivewhip.com", hd: "drivewhip.com" } }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(h.tx.findUsersByEmail).not.toHaveBeenCalled();
  });
  it.each([
    { email: "member@gmail.com" }, { email: "member@drivewhip.com.attacker.test" }, { email: "member@sub.drivewhip.com" }, { email: "a@b@drivewhip.com" }, { hd: undefined }, { hd: "attacker.test" }, { email_verified: false }, { email_verified: "true" }, { nonce: "wrong" }, { iss: "https://attacker.test" }, { aud: "another-client" }, { azp: "another-client" }, { exp: 1 }, { iat: undefined }, { sub: "" }, { sub: "x".repeat(256) },
  ])("rejects invalid provider claims %j before identity writes", async claims => {
    const h = harness({ claims }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(h.repo.transaction).not.toHaveBeenCalled(); expect(h.tx.createUser).not.toHaveBeenCalled();
  });
  it("rejects expired or replayed intent before provider exchange", async () => {
    const h = harness(); const start = await h.begin(); h.advance(10 * 60 * 1000); const expired = await h.finish(start); expect(expired.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(h.fetcher).not.toHaveBeenCalled();
    const fresh = harness(); const once = await fresh.begin(); await fresh.finish(once); const again = await fresh.finish(once); expect(again.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(fresh.fetcher).toHaveBeenCalledOnce();
  });
  it("rejects missing, tampered and other-browser state cookies before exchange", async () => {
    const h = harness(); const first = await h.begin(); const second = await h.begin();
    for (const cookie of ["", "avow_google_oauth_state=bad", second.cookie]) { const done = await h.finish(first, {}, cookie); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); }
    expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("handles malformed reserved state without falling through to rental or hanging", async () => {
    const h = harness(); const res = response(); expect(await h.auth.finish(req({ state: "avow1.bad" }), res)).toBe(true); expect(res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid"); expect(h.fetcher).not.toHaveBeenCalled(); const legacy = response(); expect(await h.auth.finish(req({ state: "A".repeat(43) }), legacy)).toBe(false); expect(legacy.redirect).not.toHaveBeenCalled();
  });
  it("uses a fixed denied callback and never leaks provider details", async () => {
    const h = harness(); const done = await h.finish(await h.begin(), { error: "access_denied", error_description: "secret-token" }); expect(done.handled).toBe(true); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=denied"); expect(JSON.stringify((done.res.redirect as any).mock.calls)).not.toContain("secret-token"); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("does not accept arbitrary return URLs", async () => {
    const h = harness(); const done = await h.finish(await h.begin({ joinToken: "https://attacker.test/", returnTo: "https://attacker.test/" })); expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
  });
  it("expires owned sessions after eight hours and clears only the company cookie", async () => {
    const h = harness(); const done = await h.finish(await h.begin()); const cookie = done.res.headers.find(h => h.startsWith("avow_google_session="))!.split(";")[0]; h.advance(8 * 60 * 60 * 1000); expect(await h.auth.authenticateAvowGoogleRequest(req({}, cookie))).toBeNull(); const res = response(); h.auth.clearCookie(req(), res); expect(res.headers[0]).toContain("avow_google_session=; Max-Age=0"); expect(res.headers.join()).not.toContain("webdev_app_session");
  });
  it("fails closed on absent, forged, wrong-project and missing-binding sessions", async () => {
    const h = harness(); expect(await h.auth.authenticateAvowGoogleRequest(req())).toBeNull(); expect(await h.auth.authenticateAvowGoogleRequest(req({}, "avow_google_session=bad"))).toBeNull(); const done = await h.finish(await h.begin()); const cookie = done.res.headers.find(h => h.startsWith("avow_google_session="))!.split(";")[0]; const other = createAvowGoogleAuth({ repo: h.repo, cookieSecret: SECRET, appId: "another-project" }); expect(await other.authenticateAvowGoogleRequest(req({}, cookie))).toBeNull(); h.identities.clear(); expect(await h.auth.authenticateAvowGoogleRequest(req({}, cookie))).toBeNull();
  });
  it("deduplicates only identity resolution within the same HTTP request", async () => {
    const h = harness(); const done = await h.finish(await h.begin()); const cookie = done.res.headers.find(h => h.startsWith("avow_google_session="))!.split(";")[0]; const request = req({}, cookie); await Promise.all([h.auth.authenticateAvowGoogleRequest(request), h.auth.authenticateAvowGoogleRequest(request)]); expect(h.repo.readSession).toHaveBeenCalledOnce(); await h.auth.authenticateAvowGoogleRequest(req({}, cookie)); expect(h.repo.readSession).toHaveBeenCalledTimes(2);
  });
});

const LEGACY_PAIR = { GMAIL_CLIENT_ID: "111-legacy.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-legacy-secret" };
const AVOW_PAIR = { AVOW_GOOGLE_CLIENT_ID: "222-avow.apps.googleusercontent.com", AVOW_GOOGLE_CLIENT_SECRET: "synthetic-avow-secret" };
function configuredHarness(route: AvowGoogleRoute, environment: AvowGoogleEnvironment, claims: Record<string, unknown> = {}) {
  const clientId = route === "company" ? environment.AVOW_GOOGLE_CLIENT_ID : environment.GMAIL_CLIENT_ID;
  return harness({ claims: { aud: clientId, azp: clientId, ...claims }, authDeps: { clientId: undefined, clientSecret: undefined, route, environment } });
}
function rewriteSyntheticIntent(cookie: string, state: string, change: (intent: Record<string, unknown>) => void): string {
  const raw = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1));
  const [encodedIV, encodedBody, encodedTag] = raw.split(".");
  const secret = new Uint8Array(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("avow-google-v1"), Buffer.from("state"), 32));
  const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(encodedIV, "base64url"));
  decipher.setAAD(Buffer.from(state)); decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  const intent = JSON.parse(Buffer.concat([decipher.update(Buffer.from(encodedBody, "base64url")), decipher.final()]).toString("utf8"));
  change(intent);
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(state));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(intent), "utf8"), cipher.final()]);
  return `avow_google_oauth_state=${iv.toString("base64url")}.${encrypted.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

describe("Avow Google company origin and atomic client binding — synthetic only", () => {
  it.each([
    { label: "legacy fallback", route: "legacy", environment: LEGACY_PAIR, clientId: LEGACY_PAIR.GMAIL_CLIENT_ID, clientSecret: LEGACY_PAIR.GMAIL_CLIENT_SECRET, callback: AVOW_GOOGLE_LEGACY_CALLBACK },
    { label: "preserved legacy entry with company configured", route: "legacy", environment: { ...LEGACY_PAIR, ...AVOW_PAIR }, clientId: LEGACY_PAIR.GMAIL_CLIENT_ID, clientSecret: LEGACY_PAIR.GMAIL_CLIENT_SECRET, callback: AVOW_GOOGLE_LEGACY_CALLBACK },
    { label: "dedicated company entry", route: "company", environment: { ...LEGACY_PAIR, ...AVOW_PAIR }, clientId: AVOW_PAIR.AVOW_GOOGLE_CLIENT_ID, clientSecret: AVOW_PAIR.AVOW_GOOGLE_CLIENT_SECRET, callback: AVOW_GOOGLE_COMPANY_CALLBACK },
  ] as const)("uses the selected pair, exact callback and ID-token audience for $label", async ({ route, environment, clientId, clientSecret, callback }) => {
    const h = configuredHarness(route, environment), start = await h.begin();
    expect(start.url.searchParams.get("client_id")).toBe(clientId);
    expect(start.url.searchParams.get("redirect_uri")).toBe(callback);
    expect(start.url.searchParams.get("scope")).toBe("openid email profile");
    const done = await h.finish(start);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
    const body = (h.fetcher.mock.calls[0] as any)[1].body as URLSearchParams;
    expect(body.get("client_id")).toBe(clientId); expect(body.get("client_secret")).toBe(clientSecret);
    expect(body.get("redirect_uri")).toBe(callback);
    expect(h.verifyJWT).toHaveBeenCalledWith("synthetic-provider-token", clientId);
    expect(start.res.headers.join("\n")).not.toContain("Domain=");
    expect(done.res.headers.join("\n")).not.toContain("Domain=");
  });
  it.each(["legacy", "company"] as const)("rejects the other route client audience or azp for %s before identity writes", async route => {
    const otherClient = route === "company" ? LEGACY_PAIR.GMAIL_CLIENT_ID : AVOW_PAIR.AVOW_GOOGLE_CLIENT_ID;
    for (const claims of [{ aud: otherClient }, { azp: otherClient }, { aud: [AVOW_PAIR.AVOW_GOOGLE_CLIENT_ID, LEGACY_PAIR.GMAIL_CLIENT_ID] }]) {
      const h = configuredHarness(route, { ...LEGACY_PAIR, ...AVOW_PAIR }, claims);
      const done = await h.finish(await h.begin());
      expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
      expect(h.repo.transaction).not.toHaveBeenCalled();
    }
  });
  it.each([
    { label: "ID only", settings: { AVOW_GOOGLE_CLIENT_ID: AVOW_PAIR.AVOW_GOOGLE_CLIENT_ID } },
    { label: "secret only", settings: { AVOW_GOOGLE_CLIENT_SECRET: AVOW_PAIR.AVOW_GOOGLE_CLIENT_SECRET } },
    { label: "both empty", settings: { AVOW_GOOGLE_CLIENT_ID: "", AVOW_GOOGLE_CLIENT_SECRET: "" } },
    { label: "empty ID", settings: { ...AVOW_PAIR, AVOW_GOOGLE_CLIENT_ID: "" } },
    { label: "empty secret", settings: { ...AVOW_PAIR, AVOW_GOOGLE_CLIENT_SECRET: "" } },
    { label: "malformed ID", settings: { ...AVOW_PAIR, AVOW_GOOGLE_CLIENT_ID: "foreign-client" } },
    { label: "malformed secret", settings: { ...AVOW_PAIR, AVOW_GOOGLE_CLIENT_SECRET: "bad secret" } },
  ])("fails before saveState for $label, never mixes in valid Gmail credentials", async ({ settings }) => {
    for (const route of ["company"] as const) {
      const h = configuredHarness(route, { ...LEGACY_PAIR, ...settings });
      const res = response(); await h.auth.begin(req(), res);
      expect(res.status).toHaveBeenCalledWith(503); expect(res.redirect).not.toHaveBeenCalled();
      expect(h.repo.saveState).not.toHaveBeenCalled(); expect(h.manusProof).not.toHaveBeenCalled();
      expect(res.headers).toEqual([]); expect(h.fetcher).not.toHaveBeenCalled();
    }
  });
  it("requires the dedicated pair before company start even with valid legacy credentials", async () => {
    for (const environment of [{}, LEGACY_PAIR]) {
      const h = configuredHarness("company", environment), res = response(); await h.auth.begin(req(), res);
      expect(res.status).toHaveBeenCalledWith(503); expect(h.repo.saveState).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled(); expect(res.headers).toEqual([]);
    }
  });
  it.each(["legacy", "company"] as const)("ignores arbitrary callback input and forwarded hosts for the %s route", async route => {
    const h = configuredHarness(route, { ...LEGACY_PAIR, ...AVOW_PAIR });
    const auth = h.makeAuth({ callbackUrl: "https://attacker.test/callback" } as any), res = response();
    const request = req({ callbackUrl: "https://attacker.test", redirect_uri: "https://attacker.test", returnTo: "https://attacker.test" });
    request.headers.host = "attacker.test"; request.headers["x-forwarded-host"] = "attacker.test";
    request.headers["x-forwarded-proto"] = "http";
    await auth.begin(request, res);
    const url = new URL((res.redirect as any).mock.calls[0][1]);
    expect(url.searchParams.get("redirect_uri")).toBe(route === "company" ? AVOW_GOOGLE_COMPANY_CALLBACK : AVOW_GOOGLE_LEGACY_CALLBACK);
    expect(url.toString()).not.toContain("attacker.test");
  });
  it.each(["legacy", "company"] as const)("blocks callback-route drift from %s before consume or exchange", async route => {
    const h = configuredHarness(route, { ...LEGACY_PAIR, ...AVOW_PAIR }), start = await h.begin(), res = response();
    const opposite = h.makeAuth({ route: route === "legacy" ? "company" : "legacy" });
    await opposite.finish(req({ state: start.state, code: "synthetic-code" }, start.cookie), res);
    expect(res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
    expect(h.repo.transaction).not.toHaveBeenCalled();
  });
  it.each(["legacy", "company"] as const)("blocks client-ID configuration drift for %s before consume or exchange", async route => {
    const environment = { ...LEGACY_PAIR, ...AVOW_PAIR }, h = configuredHarness(route, environment), start = await h.begin();
    if (route === "company") environment.AVOW_GOOGLE_CLIENT_ID = "333-replacement.apps.googleusercontent.com";
    else environment.GMAIL_CLIENT_ID = "333-replacement.apps.googleusercontent.com";
    const done = await h.finish(start);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("keeps an in-flight legacy sign-in on its original client when company credentials are added", async () => {
    const environment: AvowGoogleEnvironment = { ...LEGACY_PAIR }, h = configuredHarness("legacy", environment), start = await h.begin();
    Object.assign(environment, AVOW_PAIR); const done = await h.finish(start);
    expect(start.url.searchParams.get("client_id")).toBe(LEGACY_PAIR.GMAIL_CLIENT_ID);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace");
    const body = (h.fetcher.mock.calls[0] as any)[1].body as URLSearchParams;
    expect(body.get("client_id")).toBe(LEGACY_PAIR.GMAIL_CLIENT_ID);
    expect(body.get("client_secret")).toBe(LEGACY_PAIR.GMAIL_CLIENT_SECRET);
    expect(body.get("redirect_uri")).toBe(AVOW_GOOGLE_LEGACY_CALLBACK);
    expect(h.verifyJWT).toHaveBeenCalledWith("synthetic-provider-token", LEGACY_PAIR.GMAIL_CLIENT_ID);
  });
  it.each(["legacy", "company"] as const)("blocks a partial pair at %s callback before consume or exchange", async route => {
    const environment: AvowGoogleEnvironment = { ...LEGACY_PAIR, ...AVOW_PAIR }, h = configuredHarness(route, environment), start = await h.begin();
    if (route === "company") delete environment.AVOW_GOOGLE_CLIENT_SECRET;
    else delete environment.GMAIL_CLIENT_SECRET;
    const done = await h.finish(start);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each([
    { label: "unbound legacy intent", change: (intent: any) => { delete intent.callbackUrl; delete intent.clientId; } },
    { label: "callback missing", change: (intent: any) => { delete intent.callbackUrl; } },
    { label: "client missing", change: (intent: any) => { delete intent.clientId; } },
    { label: "arbitrary callback", change: (intent: any) => { intent.callbackUrl = "https://attacker.test/callback"; } },
    { label: "near callback", change: (intent: any) => { intent.callbackUrl = `${AVOW_GOOGLE_COMPANY_CALLBACK}/`; } },
    { label: "other client", change: (intent: any) => { intent.clientId = LEGACY_PAIR.GMAIL_CLIENT_ID; } },
  ])("rejects $label without state consumption or exchange", async ({ change }) => {
    const h = configuredHarness("company", AVOW_PAIR), start = await h.begin();
    const cookie = rewriteSyntheticIntent(start.cookie, start.state, change), done = await h.finish(start, {}, cookie);
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("rejects unbound pre-upgrade intents on the old route as well", async () => {
    const h = configuredHarness("legacy", LEGACY_PAIR), start = await h.begin();
    const cookie = rewriteSyntheticIntent(start.cookie, start.state, intent => { delete intent.callbackUrl; delete intent.clientId; });
    await h.finish(start, {}, cookie);
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("requires the company-host state cookie; no cross-host cookie handoff is synthesized", async () => {
    const h = configuredHarness("company", AVOW_PAIR), start = await h.begin(), done = await h.finish(start, {}, "");
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/avowprint/workspace?googleError=invalid");
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
    expect(done.res.headers.join("\n")).not.toContain("Domain=");
  });
});
