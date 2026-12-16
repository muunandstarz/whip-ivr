import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { User } from "../drizzle/schema";
import { createClaimsGoogleAuth, hasClaimsGoogleSessionCookie, isClaimsGoogleState, type ClaimsGoogleAuthDeps } from "./claimsGoogleAuth";
import { createAvowGoogleAuth } from "./avowGoogleAuth";
import { AVOW_GOOGLE_LEGACY_CALLBACK } from "./avowGoogleConfiguration";

const SECRET = "synthetic-claims-key-never-production";
const APP = "synthetic-claims-app";
const PAIR = { GMAIL_CLIENT_ID: "111-native.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-secret" };
const IDENTITY = { sub: "immutable-google-7", userId: 7, email: "member@drivewhip.com", hd: "drivewhip.com" };
const req = (query: Record<string, unknown> = {}, cookie = ""): Request => ({ query, headers: { cookie, "x-original-host": "whipclaimsivr.com", host: "attacker.test", "x-forwarded-host": "attacker.test", "x-forwarded-proto": "http" }, protocol: "http" } as unknown as Request);
function response() {
  const headers: string[] = [];
  return { headers, append: (_name: string, value: string) => headers.push(value), setHeader: vi.fn(), redirect: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response & { headers: string[] };
}
function user(id = 7, email = IDENTITY.email): User {
  return { id, openId: `existing-native-${id}`, email, name: "Synthetic existing user", role: "user", handlerProfileId: null, loginMethod: "manus", createdAt: new Date(0), updatedAt: new Date(0), lastSignedIn: new Date(0), onboardingSeenAt: null };
}
function harness(options: { users?: User[]; identities?: typeof IDENTITY[]; admitted?: number[]; handlers?: Map<number, boolean>; claims?: Record<string, unknown>; deps?: ClaimsGoogleAuthDeps } = {}) {
  let now = 1_800_000_000_000, nonce = "";
  const records = new Map((options.users ?? [user()]).map(row => [row.id, row]));
  const identities = new Map((options.identities ?? []).map(row => [row.sub, row]));
  const admitted = new Set(options.admitted ?? [7]);
  const handlers = options.handlers ?? new Map<number, boolean>();
  const states = new Map<string, { expiry: number; consumed: boolean }>();
  const tx = {
    findUsersByEmail: vi.fn(async (email: string) => [...records.values()].filter(row => row.email?.trim().toLowerCase() === email)),
    findPendingByEmail: vi.fn(async () => []),
    findUsersByOpenId: vi.fn(async (openId: string) => [...records.values()].filter(row => row.openId === openId)),
    getHandler: vi.fn(async () => undefined),
    createApprovedUser: vi.fn(async (): Promise<User> => { throw new Error("No approval"); }),
    applyApprovedFields: vi.fn(async (): Promise<User> => { throw new Error("No approval"); }),
    grantClaimsAccess: vi.fn(async () => { throw new Error("No approval"); }),
    consumePreAuthorization: vi.fn(async () => false),
    getIdentity: vi.fn(async (sub: string) => identities.get(sub)),
    findRelatedIdentities: vi.fn(async (id: number, email: string) => [...identities.values()].filter(row => row.userId === id || row.email.trim().toLowerCase() === email)),
    isAdmitted: vi.fn(async (row: User, ownerOpenId: string) => (row.openId === ownerOpenId || admitted.has(row.id)) && (row.handlerProfileId === null || handlers.get(row.handlerProfileId) === true)),
    linkIdentity: vi.fn(async (row: typeof IDENTITY) => { if (identities.has(row.sub) || [...identities.values()].some(identity => identity.userId === row.userId)) throw new Error("Duplicate binding"); identities.set(row.sub, { sub: row.sub, userId: row.userId, email: row.email, hd: row.hd }); }),
  };
  const repo = {
    transaction: vi.fn(async (fn: (t: typeof tx) => Promise<any>) => fn(tx)),
    saveState: vi.fn(async (hash: string, expiry: number) => { states.set(hash, { expiry, consumed: false }); }),
    consumeState: vi.fn(async (hash: string, at: number) => { const row = states.get(hash); if (!row || row.consumed || row.expiry <= at) return false; row.consumed = true; return true; }),
  };
  const claims: Record<string, unknown> = { iss: "https://accounts.google.com", aud: PAIR.GMAIL_CLIENT_ID, azp: PAIR.GMAIL_CLIENT_ID, sub: IDENTITY.sub, email: IDENTITY.email, email_verified: true, hd: IDENTITY.hd, iat: now / 1000, exp: now / 1000 + 3600, ...options.claims };
  const fetcher = vi.fn(async () => new globalThis.Response(JSON.stringify({ id_token: "fake-id-token", access_token: "discarded-access-token", refresh_token: "discarded-refresh-token" })));
  const verifyJWT = vi.fn(async () => ({ nonce, ...claims }));
  const makeAuth = (overrides: ClaimsGoogleAuthDeps = {}) => createClaimsGoogleAuth({ repo, now: () => now, fetcher: fetcher as typeof fetch, verifyJWT, environment: { ...PAIR }, cookieSecret: SECRET, appId: APP, ownerOpenId: "existing-owner", ...options.deps, ...overrides });
  const auth = makeAuth();
  async function begin(query: Record<string, unknown> = {}) {
    const res = response(); await auth.begin(req(query), res);
    const url = new URL((res.redirect as any).mock.calls[0][1]); nonce = url.searchParams.get("nonce")!;
    return { res, url, state: url.searchParams.get("state")!, cookie: res.headers.find(row => row.startsWith("claims_google_oauth_state="))!.split(";")[0] };
  }
  async function finish(start: Awaited<ReturnType<typeof begin>>, query: Record<string, unknown> = {}, cookie = start.cookie) {
    const res = response(); const handled = await auth.finish(req({ state: start.state, code: "fake-code", ...query }, cookie), res); return { res, handled };
  }
  async function session() { const done = await finish(await begin()); return done.res.headers.find(row => row.startsWith("claims_google_session="))!.split(";")[0]; }
  return { auth, makeAuth, records, identities, admitted, handlers, tx, repo, states, claims, fetcher, verifyJWT, begin, finish, session, advance: (ms: number) => { now += ms; }, now: () => now };
}
function rewriteIntent(cookie: string, state: string, change: (intent: any) => void) {
  const raw = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)), v2 = raw.startsWith("v2.");
  const [iv, body, tag] = (v2 ? raw.slice(3) : raw).split(".");
  const aad = v2 ? "claims-google-browser-intents-v2" : state;
  const secret = new Uint8Array(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("claims-google-v1"), Buffer.from("state"), 32));
  const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(iv, "base64url")); decipher.setAAD(Buffer.from(aad)); decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")); change(v2 ? data[0] : data);
  const nextIv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", secret, nextIv); cipher.setAAD(Buffer.from(aad));
  const nextBody = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
  return `claims_google_oauth_state=${v2 ? "v2." : ""}${nextIv.toString("base64url")}.${nextBody.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}
async function signedSession(change: Record<string, unknown> = {}) {
  const k = new Uint8Array(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("claims-google-v1"), Buffer.from("session"), 32));
  const payload = { appId: APP, realm: "claims", userId: 7, openId: user().openId, email: IDENTITY.email, hd: IDENTITY.hd, sub: IDENTITY.sub, iss: "drivewhip.com/claims-google", aud: APP, iat: 1_800_000_000, exp: 1_800_000_000 + 28800, ...change };
  return `claims_google_session=${await new SignJWT(payload).setProtectedHeader({ alg: "HS256", typ: "JWT" }).sign(k)}`;
}

describe("Claims direct Google auth — synthetic repositories and transports only", () => {
  it("recognizes only claims1 state and treats empty/malformed/duplicate native cookies as present", () => {
    expect(isClaimsGoogleState(`claims1.${"A".repeat(43)}`)).toBe(true);
    for (const state of [null, ["claims1.bad"], "claims1.bad", "avow1." + "A".repeat(43), "A".repeat(43)]) expect(isClaimsGoogleState(state)).toBe(false);
    for (const cookie of ["claims_google_session=", "claims_google_session=bad", "claims_google_session", "claims_google_session=one; claims_google_session=two"]) expect(hasClaimsGoogleSessionCookie(req({}, cookie))).toBe(true);
    expect(hasClaimsGoogleSessionCookie(req({}, "avow_google_session=company; app_session_id=manus"))).toBe(false);
  });
  it("uses only the complete legacy client pair and fixed registered callback with confidential S256 intent", async () => {
    const h = harness({ deps: { environment: { ...PAIR, AVOW_GOOGLE_CLIENT_ID: "222-company.apps.googleusercontent.com", AVOW_GOOGLE_CLIENT_SECRET: "company-secret" } } });
    const start = await h.begin({ returnTo: "https://attacker.test", callbackUrl: "https://attacker.test", clientId: "attacker" });
    expect(start.url.origin + start.url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(start.url.searchParams.get("client_id")).toBe(PAIR.GMAIL_CLIENT_ID);
    expect(start.url.searchParams.get("redirect_uri")).toBe(AVOW_GOOGLE_LEGACY_CALLBACK);
    expect(start.url.searchParams.get("scope")).toBe("openid email profile");
    expect(start.url.searchParams.get("access_type")).toBe("online");
    expect(start.url.searchParams.get("include_granted_scopes")).toBe("false");
    expect(start.url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(start.url.searchParams.get("prompt")).toBe("select_account");
    expect(start.url.searchParams.get("scope")).not.toContain("gmail");
    expect(start.url.toString()).not.toMatch(/attacker|company-secret/);
    expect(start.res.headers.join()).toContain("HttpOnly; Secure; SameSite=None"); expect(start.res.headers.join()).not.toContain("Domain=");
    expect(start.cookie).not.toContain(start.state);
    expect(h.repo.saveState).toHaveBeenCalledWith(createHash("sha256").update(start.state).digest("hex"), h.now() + 600_000);
    const done = await h.finish(start); expect(done.res.redirect).toHaveBeenCalledWith(302, "/");
    const body = (h.fetcher.mock.calls[0] as any)[1].body as URLSearchParams;
    expect(body.get("client_id")).toBe(PAIR.GMAIL_CLIENT_ID); expect(body.get("client_secret")).toBe(PAIR.GMAIL_CLIENT_SECRET); expect(body.get("redirect_uri")).toBe(AVOW_GOOGLE_LEGACY_CALLBACK);
    const verifier = body.get("code_verifier")!;
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(start.url.searchParams.get("code_challenge")); expect(start.url.toString()).not.toContain(verifier);
    expect((h.fetcher.mock.calls[0] as any)[1]).toMatchObject({ redirect: "error", method: "POST", signal: expect.any(AbortSignal) });
    expect(h.verifyJWT).toHaveBeenCalledWith("fake-id-token", PAIR.GMAIL_CLIENT_ID);
    expect(done.res.headers.join()).not.toMatch(/app_session_id|webdev_app_session|avow_google_session|access-token|refresh-token/);
  });
  it.each([{}, { GMAIL_CLIENT_ID: PAIR.GMAIL_CLIENT_ID }, { GMAIL_CLIENT_SECRET: PAIR.GMAIL_CLIENT_SECRET }, { ...PAIR, GMAIL_CLIENT_ID: "bad-client" }, { ...PAIR, GMAIL_CLIENT_SECRET: "bad secret" }, { AVOW_GOOGLE_CLIENT_ID: "222-company.apps.googleusercontent.com", AVOW_GOOGLE_CLIENT_SECRET: "company-secret" }])("fails start without a valid atomic legacy pair %j", async environment => {
    const h = harness({ deps: { environment } }), res = response(); await h.auth.begin(req(), res);
    expect(res.status).toHaveBeenCalledWith(503); expect(h.repo.saveState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled(); expect(res.headers).toEqual([]);
  });
  it.each([{ cookieSecret: "" }, { appId: "" }])("fails safely without session configuration %j", async deps => {
    const h = harness({ deps }), res = response(); await h.auth.begin(req(), res); expect(res.status).toHaveBeenCalledWith(503); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
  it.each(["drivewhip.com", "drivewhip.page"])("links only the existing admitted %s account, without a Manus cookie", async domain => {
    const existing = user(7, `member@${domain}`), h = harness({ users: [existing], claims: { email: existing.email, hd: domain } });
    const cookie = await h.session(); expect(h.records.size).toBe(1); expect(h.records.get(7)).toEqual(existing);
    expect(h.tx.linkIdentity).toHaveBeenCalledOnce(); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toEqual(existing);
    expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).not.toHaveProperty("avowGoogleVerified");
  });
  it("permits the allowed secondary email in the primary hosted domain", async () => {
    const h = harness({ users: [user(7, "member@drivewhip.page")], claims: { email: "member@drivewhip.page", hd: "drivewhip.com" } }); await expect(h.session()).resolves.toContain("claims_google_session=");
  });
  it.each(["drivewhip.com", "drivewhip.page"].flatMap(emailDomain => ["drivewhip.com", "drivewhip.page"].map(hd => ({ emailDomain, hd }))))("accepts only independently verified allowed email and hosted domains $emailDomain/$hd", async ({ emailDomain, hd }) => {
    const existing = user(7, `member@${emailDomain}`), h = harness({ users: [existing], claims: { email: existing.email, hd } });
    expect(await h.auth.authenticateClaimsGoogleRequest(req({}, await h.session()))).toEqual(existing);
  });
  it.each(["drivewhip.com", "drivewhip.page"])("reports verified %s duplicate accounts accurately without guessing or changing either history", async domain => {
    const email = `member@${domain}`, old = { ...user(7, email), lastSignedIn: new Date(1) }, recent = { ...user(8, email), name: "Recent Name", lastSignedIn: new Date(2) };
    const h = harness({ users: [old, recent], admitted: [7, 8], claims: { email, hd: domain } }), done = await h.finish(await h.begin());
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=account_conflict"); expect(h.records.get(7)).toEqual(old); expect(h.records.get(8)).toEqual(recent);
    expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(h.tx.grantClaimsAccess).not.toHaveBeenCalled(); expect(done.res.headers.join()).not.toContain("claims_google_session=");
    // Model an explicitly approved external metadata correction, not an auth write.
    h.records.set(7, { ...old, email: null }); const cookie = await h.session();
    expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toEqual(recent); expect(h.records.size).toBe(2); expect(h.records.get(7)).toEqual({ ...old, email: null });
    // A legacy OAuth restoration of the old email must fail closed again.
    h.records.set(7, old); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull();
  });
  it("never reveals account conflict until state and complete Google proof have succeeded", async () => {
    for (const claims of [{ hd: "attacker.test" }, { email_verified: false }, { nonce: "bad" }, { aud: "other-client" }]) {
      const h = harness({ users: [user(), user(8)], claims }), done = await h.finish(await h.begin());
      expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(h.repo.transaction).not.toHaveBeenCalled();
    }
    const h = harness({ users: [user(), user(8)] }), done = await h.finish(await h.begin(), {}, "claims_google_oauth_state=bad");
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("accepts an already-issued authenticated legacy single-intent callback during rollout", async () => {
    const h = harness(), start = await h.begin(), raw = decodeURIComponent(start.cookie.slice(start.cookie.indexOf("=") + 1));
    const [iv, body, tag] = raw.slice(3).split("."), secret = new Uint8Array(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("claims-google-v1"), Buffer.from("state"), 32));
    const decipher = createDecipheriv("aes-256-gcm", secret, Buffer.from(iv, "base64url")); decipher.setAAD(Buffer.from("claims-google-browser-intents-v2")); decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const [intent] = JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8"));
    const nextIv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", secret, nextIv); cipher.setAAD(Buffer.from(start.state));
    const nextBody = Buffer.concat([cipher.update(JSON.stringify(intent)), cipher.final()]), cookie = `claims_google_oauth_state=${nextIv.toString("base64url")}.${nextBody.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
    const done = await h.finish(start, {}, cookie); expect(done.res.redirect).toHaveBeenCalledWith(302, "/"); expect(h.fetcher).toHaveBeenCalledOnce();
  });
  it.each(["owner", "handler"])("preserves the existing %s ID OpenID role handler and account data", async kind => {
    const existing = { ...user(), role: kind === "owner" ? "admin" as const : "user" as const, openId: kind === "owner" ? "existing-owner" : user().openId, handlerProfileId: 43 };
    const h = harness({ users: [existing], admitted: kind === "owner" ? [] : [7], handlers: new Map([[43, true]]) });
    expect(await h.auth.authenticateClaimsGoogleRequest(req({}, await h.session()))).toEqual(existing); expect(h.records.get(7)).toEqual(existing); expect(h.records.size).toBe(1);
  });
  it.each([
    { users: [], label: "unknown" }, { admitted: [], label: "unadmitted" }, { users: [user(), user(8)], label: "ambiguous" }, { users: [{ ...user(), email: null }], label: "missing email" },
    { identities: [{ ...IDENTITY, email: "old@drivewhip.com" }], label: "changed identity email" }, { identities: [{ ...IDENTITY, userId: 8 }], label: "subject points at another user" },
    { identities: [{ ...IDENTITY, sub: "other-google-sub" }], label: "same user has different immutable subject" }, { identities: [{ ...IDENTITY, hd: "drivewhip.page" }], label: "hosted domain conflict" },
    { identities: [{ ...IDENTITY, sub: "different-sub", userId: 8 }], label: "same email anchored to other identity" }, { users: [{ ...user(), openId: "cron_synthetic" }], label: "cron identity" },
  ])("rejects $label without creating or changing account or linking", async options => {
    const h = harness(options); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, `/?claimsGoogleError=${options.label === "ambiguous" ? "account_conflict" : "invalid"}`); expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(done.res.headers.join()).not.toContain("claims_google_session=");
  });
  it("known subjects still need unique email and fresh admission; never relinks", async () => {
    const h = harness({ identities: [IDENTITY] }); await h.session(); expect(h.tx.linkIdentity).not.toHaveBeenCalled(); expect(h.tx.findUsersByEmail).toHaveBeenCalledOnce();
    h.admitted.clear(); const denied = await h.finish(await h.begin()); expect(denied.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid");
    const ambiguous = harness({ identities: [IDENTITY], users: [user(), user(8)] }); const done = await ambiguous.finish(await ambiguous.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=account_conflict");
  });
  it.each([
    { email: "member@gmail.com" }, { email: "member@drivewhip.com.attacker.test" }, { email: "member@sub.drivewhip.com" }, { email: "a@b@drivewhip.com" },
    { email_verified: false }, { email_verified: "true" }, { hd: undefined }, { hd: "DRIVEWHIP.COM" }, { hd: "drivewhip.com.attacker.test" }, { hd: " drivewhip.com" },
    { nonce: "wrong" }, { iss: "https://attacker.test" }, { aud: "other-client" }, { aud: [PAIR.GMAIL_CLIENT_ID, "other-client"] }, { azp: "other-client" },
    { sub: "" }, { sub: "x".repeat(256) }, { sub: "bad\nsub" }, { iat: undefined }, { iat: "1800000000" }, { iat: 0 }, { iat: 1_800_000_061 }, { iat: 1_799_992_799 },
    { exp: undefined }, { exp: 1_800_000_000 }, { exp: 1_800_000_001, iat: 1_800_000_002 }, { exp: 1_800_007_201 }, { nbf: 1_800_000_001 }, { nbf: "1800000000" },
  ])("rejects invalid provider claims %j before account access", async claims => {
    const h = harness({ claims }), done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(h.repo.transaction).not.toHaveBeenCalled();
  });
  it("rejects expired and replayed state, including simultaneous redemption", async () => {
    const expired = harness(), start = await expired.begin(); expired.advance(600_000); await expired.finish(start); expect(expired.fetcher).not.toHaveBeenCalled();
    const h = harness(), fresh = await h.begin(); const results = await Promise.all([h.finish(fresh), h.finish(fresh)]); expect(h.fetcher).toHaveBeenCalledOnce(); expect(results.filter(done => (done.res.redirect as any).mock.calls[0][1] === "/")).toHaveLength(1);
  });
  it("rejects absent tampered duplicated and other-browser cookies before consuming state", async () => {
    const h = harness(), first = await h.begin(), second = await h.begin();
    for (const cookie of ["", "claims_google_oauth_state=bad", second.cookie, `${first.cookie}; ${first.cookie}`]) { const done = await h.finish(first, {}, cookie); expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); }
    expect(h.fetcher).not.toHaveBeenCalled(); expect(h.repo.consumeState).not.toHaveBeenCalled();
  });
  it.each([
    (intent: any) => { delete intent.clientId; }, (intent: any) => { intent.clientId = "other-client"; }, (intent: any) => { delete intent.callbackUrl; },
    (intent: any) => { intent.callbackUrl = "https://attacker.test"; }, (intent: any) => { intent.nonce = "bad"; }, (intent: any) => { intent.verifier = "bad"; },
  ])("rejects encrypted intent binding drift before consume or exchange", async change => {
    const h = harness(), start = await h.begin(); await h.finish(start, {}, rewriteIntent(start.cookie, start.state, change)); expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("rejects config changes between start and finish without crossing into the company pair", async () => {
    const environment = { ...PAIR }, h = harness({ deps: { environment } }), start = await h.begin(); environment.GMAIL_CLIENT_ID = "222-changed.apps.googleusercontent.com";
    await h.finish(start); expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("handles malformed reserved states exclusively but leaves rental and company state alone", async () => {
    const h = harness(), res = response(); expect(await h.auth.finish(req({ state: "claims1.bad" }), res)).toBe(true); expect(res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid");
    for (const state of ["avow1." + "A".repeat(43), "A".repeat(43)]) expect(await h.auth.finish(req({ state }), response())).toBe(false);
    expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("consumes OAuth-denied state once and never exposes provider error details", async () => {
    const h = harness(), start = await h.begin(), done = await h.finish(start, { error: "access_denied", error_description: "sensitive-provider-detail" });
    expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=denied"); expect(JSON.stringify((done.res.redirect as any).mock.calls)).not.toContain("sensitive-provider-detail"); await h.finish(start); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each(["http", "oversized", "json", "missing-token", "signature", "network", "storage"])("fails safely on %s failure without linking", async failure => {
    const h = harness();
    if (failure === "http") h.fetcher.mockImplementation(async () => new globalThis.Response("provider-secret", { status: 400 }));
    if (failure === "oversized") h.fetcher.mockImplementation(async () => new globalThis.Response("x".repeat(64_001)));
    if (failure === "json") h.fetcher.mockImplementation(async () => new globalThis.Response("not JSON"));
    if (failure === "missing-token") h.fetcher.mockImplementation(async () => new globalThis.Response("{}"));
    if (failure === "signature") h.verifyJWT.mockRejectedValue(new Error("signature detail"));
    if (failure === "network") h.fetcher.mockRejectedValue(new Error("network detail"));
    const start = await h.begin(); if (failure === "storage") h.repo.transaction.mockRejectedValue(new Error("storage detail"));
    const done = await h.finish(start); expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(h.tx.linkIdentity).not.toHaveBeenCalled();
  });
  it("rechecks grants identity email openId ambiguity and handler activity on each new request", async () => {
    for (const revoke of [
      (h: ReturnType<typeof harness>) => h.admitted.clear(), (h: ReturnType<typeof harness>) => h.identities.clear(),
      (h: ReturnType<typeof harness>) => h.records.set(7, { ...user(), email: "changed@drivewhip.com" }), (h: ReturnType<typeof harness>) => h.records.set(7, { ...user(), openId: "changed-openid" }),
      (h: ReturnType<typeof harness>) => h.records.set(8, user(8)), (h: ReturnType<typeof harness>) => h.identities.set(IDENTITY.sub, { ...IDENTITY, userId: 8 }),
    ]) { const h = harness(), cookie = await h.session(); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).not.toBeNull(); revoke(h); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull(); }
    const h = harness({ users: [{ ...user(), handlerProfileId: 43 }], handlers: new Map([[43, true]]) }), cookie = await h.session(); h.handlers.set(43, false); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull();
  });
  it.each([false, undefined])("blocks deactivated/missing handler %j before linking", async active => {
    const h = harness({ users: [{ ...user(), handlerProfileId: 43 }], handlers: active === undefined ? new Map() : new Map([[43, active]]) }); const done = await h.finish(await h.begin()); expect(done.res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(h.tx.linkIdentity).not.toHaveBeenCalled();
  });
  it("expires after eight hours and validates storage afresh without session writes", async () => {
    const h = harness(), cookie = await h.session(); h.tx.linkIdentity.mockClear(); const request = req({}, cookie);
    await Promise.all([h.auth.authenticateClaimsGoogleRequest(request), h.auth.authenticateClaimsGoogleRequest(request)]); expect(h.repo.transaction).toHaveBeenCalledTimes(2); expect(h.tx.linkIdentity).not.toHaveBeenCalled();
    h.advance(28_800_000); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull();
  });
  it.each([{ realm: "company" }, { appId: "other-app" }, { aud: "other-app" }, { aud: [APP, "other-app"] }, { iss: "drivewhip.com/avow-google" }, { exp: 1_800_028_801 }, { iat: undefined }, { iat: 1_800_000_001 }, { userId: 8 }, { sub: "other-sub" }, { hd: "attacker.test" }, { email: "bad@gmail.com" }, { openId: "other-openid" }])("rejects signed but invalid realm/session claims %j", async change => {
    const h = harness({ identities: [IDENTITY] }); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, await signedSession(change)))).toBeNull();
  });
  it("does not convert company cookies or company-signed tokens into a native session", async () => {
    const h = harness(); expect(await h.auth.authenticateClaimsGoogleRequest(req({}, "avow_google_session=company; app_session_id=manus"))).toBeNull();
    const companyKey = new Uint8Array(hkdfSync("sha256", Buffer.from(SECRET), Buffer.from("avow-google-v1"), Buffer.from("session"), 32));
    const token = await new SignJWT({ appId: APP, userId: 7, openId: user().openId, email: IDENTITY.email, hd: IDENTITY.hd }).setSubject(IDENTITY.sub).setIssuer("drivewhip.com/avow-google").setAudience(APP).setProtectedHeader({ alg: "HS256" }).setIssuedAt(1_800_000_000).setExpirationTime(1_800_028_800).sign(companyKey);
    expect(await h.auth.authenticateClaimsGoogleRequest(req({}, `claims_google_session=${token}`))).toBeNull();
    const nativeCookie = await h.session(); const company = createAvowGoogleAuth({ repo: {} as any, cookieSecret: SECRET, appId: APP, now: h.now });
    expect(await company.authenticateAvowGoogleRequest(req({}, nativeCookie.replace("claims_google_session=", "avow_google_session=")))).toBeNull();
  });
  it("clears native session and intent only; company and rental cookies remain distinct", () => {
    const h = harness(), res = response(); h.auth.clearCookie(req({}, "avow_google_session=company; rental_handoff_session=rental"), res);
    expect(res.headers).toHaveLength(2); expect(res.headers[0]).toContain("claims_google_session=; Max-Age=0"); expect(res.headers[1]).toContain("claims_google_oauth_state=; Max-Age=0"); expect(res.headers.join()).not.toMatch(/avow_google_session|rental_handoff_session|app_session_id/);
  });
});
