import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { User } from "../drizzle/schema";
import { createAvowGoogleAuth, isAvowGoogleState } from "./avowGoogleAuth";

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
function harness(options: { existing?: User[]; proof?: { userId: number; openId: string; email: string } | null; identity?: { sub: string; userId: number; email: string; hd: string }; claims?: Record<string, unknown> } = {}) {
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
  const auth = createAvowGoogleAuth({ repo, fetcher: fetcher as typeof fetch, verifyJWT, manusProof, cookieSecret: SECRET, clientId: "synthetic-client", clientSecret: "synthetic-client-secret", appId: APP, now: () => now });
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
  return { auth, repo, tx, identities, records, fetcher, verifyJWT, manusProof, claims, begin, finish, advance: (ms: number) => { now += ms; } };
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
