import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import type { User } from "../drizzle/schema";
vi.mock("./db", () => ({ getDb: vi.fn(async () => { throw new Error("Offline test must not open storage"); }) }));
import { createClaimsGoogleAuth, type ClaimsGoogleAuthRepo } from "./claimsGoogleAuth";

const CANONICAL_START = "https://whipclaimsivr.com/api/claims/google/start";
const NOW = 1_800_000_000_000;
const CLIENT = "111-native.apps.googleusercontent.com";
const request = (headers: Record<string, unknown> = {}, query: Record<string, unknown> = {}) => ({ headers, query, protocol: "http" } as unknown as Request);
function response() {
  const cookies: string[] = [];
  return { cookies, append: (_name: string, value: string) => cookies.push(value), setHeader: vi.fn(), redirect: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response & { cookies: string[] };
}
const browserCookie = (res: ReturnType<typeof response>) => res.cookies.find(value => value.startsWith("claims_google_oauth_state="))?.split(";")[0] ?? "";
function harness(domain = "drivewhip.com") {
  let now = NOW;
  const email = `member@${domain}`;
  const user: User = { id: 7, openId: "existing-native", email, name: "Original Name", role: "user", handlerProfileId: null, loginMethod: "manus", createdAt: new Date(1), updatedAt: new Date(2), lastSignedIn: new Date(3), onboardingSeenAt: null };
  const identities: { sub: string; userId: number; email: string; hd: string }[] = [];
  const states = new Map<string, { expiresAt: number; consumed: boolean }>();
  let admitted = true;
  const tx = {
    findUsersByEmail: vi.fn(async (value: string) => value === email ? [user] : []), findPendingByEmail: vi.fn(async () => []), findUsersByOpenId: vi.fn(async () => [user]),
    getHandler: vi.fn(async () => undefined), createApprovedUser: vi.fn(async () => { throw new Error("Not approved"); }), applyApprovedFields: vi.fn(async () => { throw new Error("Not approved"); }),
    grantClaimsAccess: vi.fn(async () => { throw new Error("Not approved"); }), consumePreAuthorization: vi.fn(async () => false),
    getIdentity: vi.fn(async (sub: string) => identities.find(row => row.sub === sub)), findRelatedIdentities: vi.fn(async () => identities), isAdmitted: vi.fn(async () => admitted), linkIdentity: vi.fn(async (row: typeof identities[number]) => { identities.push(row); }),
  };
  const repo: ClaimsGoogleAuthRepo = {
    transaction: vi.fn(async fn => fn(tx)), saveState: vi.fn(async (hash, expiresAt) => { states.set(hash, { expiresAt, consumed: false }); }),
    consumeState: vi.fn(async (hash, at) => { const state = states.get(hash); if (!state || state.consumed || state.expiresAt <= at) return false; state.consumed = true; return true; }),
  };
  const nonces = new Map<string, string>();
  const fetcher = vi.fn(async (_url: unknown, init: any) => new globalThis.Response(JSON.stringify({ id_token: init.body.get("code") })));
  const auth = createClaimsGoogleAuth({ repo, now: () => now, cookieSecret: "synthetic-browser-flow-secret", appId: "synthetic-app", ownerOpenId: "different-owner", environment: { GMAIL_CLIENT_ID: CLIENT, GMAIL_CLIENT_SECRET: "synthetic-secret" }, fetcher: fetcher as typeof fetch,
    verifyJWT: async token => ({ iss: "https://accounts.google.com", aud: CLIENT, sub: "immutable-google-sub", email, email_verified: true, hd: domain, nonce: nonces.get(token), iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 3600 }) });
  async function begin(cookie = "", headers: Record<string, unknown> = {}) {
    const res = response(); await auth.begin(request({ cookie, host: "internal-container:3000", "x-original-host": "whipclaimsivr.com", ...headers }), res);
    const location = (res.redirect as any).mock.calls[0]?.[1];
    if (!location?.startsWith("https://accounts.google.com/")) return { res, cookie: browserCookie(res), state: "", code: "", url: undefined };
    const url = new URL(location), state = url.searchParams.get("state")!, code = `code-${state}`; nonces.set(code, url.searchParams.get("nonce")!);
    return { res, cookie: browserCookie(res), state, code, url };
  }
  async function finish(start: Awaited<ReturnType<typeof begin>>, cookie = start.cookie, headers: Record<string, unknown> = {}) {
    const res = response(); await auth.finish(request({ cookie, host: "internal-container:3000", "x-original-host": "whipclaimsivr.com", ...headers }, { state: start.state, code: start.code }), res); return res;
  }
  return { auth, repo, tx, begin, finish, fetcher, states, user, advance: (ms: number) => { now += ms; }, revoke: () => { admitted = false; } };
}
function successful(res: ReturnType<typeof response>) { expect(res.redirect).toHaveBeenCalledWith(302, "/"); expect(res.cookies.join()).toContain("claims_google_session="); }
function invalid(res: ReturnType<typeof response>) { expect(res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(res.cookies.join()).not.toContain("claims_google_session="); }

describe("Claims Google browser continuity — offline repositories and provider only", () => {
  it.each(["www.whipclaimsivr.com", "whipivr-tyswfku7.manus.space", "whipclaimsdesk.manus.space"])("canonicalizes approved published alias %s BEFORE saving state or setting a host-only cookie", async host => {
    const h = harness(), start = await h.begin("", { "x-original-host": host, "x-forwarded-host": "internal-proxy:3000" });
    expect(start.res.redirect).toHaveBeenCalledWith(302, CANONICAL_START); expect(start.res.cookies).toEqual([]); expect(h.repo.saveState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each(["whipclaimsivr.com", "WHIPCLAIMSIVR.COM:443"])("uses trusted canonical original host %s despite rewritten or malicious downstream hints", async host => {
    const h = harness(), start = await h.begin("", { "x-original-host": host, "x-forwarded-host": "attacker.test", host: "internal-container:3000" });
    expect(start.url?.searchParams.get("redirect_uri")).toBe("https://whipclaimsivr.com/api/rental-handoff/gmail/callback"); expect(start.res.cookies.join()).toContain("HttpOnly; Secure; SameSite=None"); expect(start.res.cookies.join()).not.toContain("Domain="); successful(await h.finish(start));
  });
  it.each(["", " ", "whipclaimsivr.com, attacker.test", ["whipclaimsivr.com"], "whipclaimsivr.com:444", "whipclaimsivr.com.", "whipclaimsivr.com.attacker.test", "avowprint.drivewhip.com"])("never falls back from malformed/unapproved published original host %j", async original => {
    const h = harness(), start = await h.begin("", { "x-original-host": original, host: "whipclaimsivr.com", "x-forwarded-host": "whipclaimsivr.com" });
    expect(start.res.status).toHaveBeenCalledWith(400); expect(start.res.cookies).toEqual([]); expect(h.repo.saveState).not.toHaveBeenCalled(); expect(start.res.redirect).not.toHaveBeenCalled();
  });
  it("canonicalizes a recognized HTTPS Preview new-tab start before it sets a cookie on the wrong host", async () => {
    const h = harness(), res = response(); await h.auth.begin(request({ host: "internal:3000", "x-forwarded-host": "3000-synthetic.manus.computer", "x-forwarded-proto": "https" }), res);
    expect(res.redirect).toHaveBeenCalledWith(302, CANONICAL_START); expect(res.cookies).toEqual([]); expect(h.repo.saveState).not.toHaveBeenCalled();
  });
  it("a published callback on the wrong host denies before consuming state or contacting Google", async () => {
    const h = harness(), start = await h.begin(); invalid(await h.finish(start, start.cookie, { "x-original-host": "www.whipclaimsivr.com" })); expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it.each(["drivewhip.com", "drivewhip.page"])("two new-tab starts for %s remain independently bound in either callback order", async domain => {
    for (const order of [[0, 1], [1, 0]]) {
      const h = harness(domain), first = await h.begin(), second = await h.begin(first.cookie), starts = [first, second];
      let cookie = second.cookie;
      for (const index of order) { const done = await h.finish(starts[index], cookie); successful(done); cookie = browserCookie(done); }
      expect(h.fetcher).toHaveBeenCalledTimes(2); expect(h.tx.linkIdentity).toHaveBeenCalledOnce(); expect(h.tx.grantClaimsAccess).not.toHaveBeenCalled(); expect(h.user.openId).toBe("existing-native");
    }
  });
  it("an old or unrelated callback cannot erase a newer valid attempt", async () => {
    const h = harness(), first = await h.begin(), other = await h.begin(); const done = await h.finish(first, other.cookie);
    invalid(done); expect(done.cookies).toEqual([]); expect(h.repo.consumeState).not.toHaveBeenCalled(); successful(await h.finish(other, other.cookie));
  });
  it("caps retained browser attempts at four and stays below browser cookie limits", async () => {
    const h = harness(); let cookie = ""; const starts = [];
    for (let index = 0; index < 12; index++) { const start = await h.begin(cookie); starts.push(start); cookie = start.cookie; expect(Buffer.byteLength(start.res.cookies[0])).toBeLessThan(4096); }
    invalid(await h.finish(starts[7], cookie)); expect(h.fetcher).not.toHaveBeenCalled(); successful(await h.finish(starts[8], cookie));
  });
  it("expiry pruning preserves a fresh start without extending an older attempt", async () => {
    const h = harness(), old = await h.begin(); h.advance(599_000); const fresh = await h.begin(old.cookie); h.advance(1000);
    invalid(await h.finish(old, fresh.cookie)); expect(h.fetcher).not.toHaveBeenCalled(); successful(await h.finish(fresh, fresh.cookie));
  });
  it("tampered/duplicate browser cookies still deny before state consumption", async () => {
    const h = harness(), a = await h.begin(), b = await h.begin(a.cookie);
    for (const cookie of [b.cookie + "tampered", `${b.cookie}; ${b.cookie}`, "claims_google_oauth_state=bad"]) { invalid(await h.finish(a, cookie)); }
    expect(h.repo.consumeState).not.toHaveBeenCalled(); expect(h.fetcher).not.toHaveBeenCalled();
  });
  it("multiple starts never bypass fresh admission, and an already consumed state never replays", async () => {
    const h = harness(), a = await h.begin(), b = await h.begin(a.cookie), done = await h.finish(a, b.cookie); successful(done);
    invalid(await h.finish(a, b.cookie)); expect(h.fetcher).toHaveBeenCalledOnce(); h.revoke(); invalid(await h.finish(b, browserCookie(done))); expect(h.tx.grantClaimsAccess).not.toHaveBeenCalled();
    expect(h.states.get(createHash("sha256").update(a.state).digest("hex"))?.consumed).toBe(true);
  });
});
