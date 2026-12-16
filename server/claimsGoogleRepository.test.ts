import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
const h = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.getDb }));
import { createClaimsGoogleAuth } from "./claimsGoogleAuth";
import { users, handlers, type User } from "../drizzle/schema";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { avowGoogleIdentities, avowGoogleStates } from "../drizzle/avowGoogleSchema";
const now = 1_800_000_000_000;
const existing: User = { id: 7, openId: "existing-handler", name: "Existing Handler", email: "member@drivewhip.com", role: "user", handlerProfileId: 43, loginMethod: "manus", createdAt: new Date(0), updatedAt: new Date(0), lastSignedIn: new Date(0), onboardingSeenAt: null };
const identity = { sub: "immutable-google-7", userId: 7, email: existing.email!, hd: "drivewhip.com" };
const req = (query: Record<string, unknown> = {}, cookie = "") => ({ query, headers: { cookie, "x-original-host": "whipclaimsivr.com" } } as unknown as Request);
function response() { const cookies: string[] = []; return { cookies, append: (_name: string, value: string) => cookies.push(value), setHeader: vi.fn(), redirect: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response & { cookies: string[] }; }
function database(options: { existing?: User; member?: { claimsAccess: boolean; active: boolean; role: string } | null; active?: boolean | null; identities?: typeof identity[] } = {}) {
  const rows = options.identities ?? [];
  const account = options.existing ?? existing;
  const select = vi.fn(() => {
    let table: unknown;
    const query: any = { from: (value: unknown) => { table = value; return query; }, where: () => query, limit: () => query, for: vi.fn(() => query), then: (resolve: any, reject: any) => {
      const data = table === users ? [account] : table === avowGoogleIdentities ? rows : table === handlers ? (options.active === null ? [] : [{ id: 43, name: existing.name, email: existing.email, active: options.active ?? true }]) : table === avowWorkspaceMembers ? (options.member === null ? [] : [options.member ?? { claimsAccess: true, role: "none", active: true }]) : [];
      return Promise.resolve(data).then(resolve, reject);
    } };
    return query;
  });
  const inserts: { table: unknown; value: any }[] = [], states = new Map<string, number>(); let consumed = false;
  const values = vi.fn(async (table: unknown, value: any) => { inserts.push({ table, value }); if (table === avowGoogleStates) states.set(value.stateHash, value.expiresAt); if (table === avowGoogleIdentities) rows.push(value); });
  const insert = vi.fn((table: unknown) => ({ values: (value: any) => values(table, value) }));
  const update = vi.fn((table: unknown) => ({ set: vi.fn((value: any) => ({ where: vi.fn(async () => { if (table !== avowGoogleStates || consumed || value.consumedAt >= [...states.values()][0]) return [{ affectedRows: 0 }]; consumed = true; return [{ affectedRows: 1 }]; }) })) }));
  const tx = { select, insert, update }, transaction = vi.fn(async (fn: (transaction: typeof tx) => Promise<any>) => fn(tx));
  const db = { ...tx, transaction };
  h.getDb.mockResolvedValue(db);
  return { db, inserts, account };
}
function flow(ownerOpenId = "configured-other-owner") {
  let nonce = "";
  const fetcher = vi.fn(async () => new globalThis.Response(JSON.stringify({ id_token: "synthetic-token" })));
  const auth = createClaimsGoogleAuth({ now: () => now, cookieSecret: "synthetic-repository-secret", appId: "synthetic-app", ownerOpenId, environment: { GMAIL_CLIENT_ID: "111-native.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-secret" }, fetcher: fetcher as typeof fetch, verifyJWT: async () => ({ iss: "https://accounts.google.com", aud: "111-native.apps.googleusercontent.com", sub: identity.sub, email: identity.email, email_verified: true, hd: identity.hd, iat: now / 1000, exp: now / 1000 + 3600, nonce }) });
  async function start() { const res = response(); await auth.begin(req(), res); const url = new URL((res.redirect as any).mock.calls[0][1]); nonce = url.searchParams.get("nonce")!; return { state: url.searchParams.get("state")!, cookie: res.cookies[0].split(";")[0] }; }
  async function finish(started: Awaited<ReturnType<typeof start>>) { const res = response(); await auth.finish(req({ state: started.state, code: "synthetic-code" }, started.cookie), res); return res; }
  return { auth, start, finish, fetcher };
}
beforeEach(() => { vi.clearAllMocks(); });
describe("Claims production repository — only synthetic Drizzle objects", () => {
  it("writes only distinct hashed state plus immutable identity, never users handlers or grants", async () => {
    const d = database(), f = flow(), start = await f.start(), done = await f.finish(start);
    expect(done.redirect).toHaveBeenCalledWith(302, "/");
    expect(d.inserts).toEqual([{ table: avowGoogleStates, value: { stateHash: createHash("sha256").update(start.state).digest("hex"), expiresAt: now + 600_000 } }, { table: avowGoogleIdentities, value: { ...identity, createdAt: new Date(now), lastSignedIn: new Date(now) } }]);
    expect(d.db.transaction).toHaveBeenCalledOnce(); expect(d.db.update).toHaveBeenCalledWith(avowGoogleStates);
    const selects = d.db.select.mock.results.map(result => result.value); expect(selects).toHaveLength(6); for (const query of selects) expect(query.for).toHaveBeenCalledWith("update");
    const cookie = done.cookies.find(value => value.startsWith("claims_google_session="))!.split(";")[0];
    expect(await f.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toEqual(existing); expect(d.inserts).toHaveLength(2);
  });
  it.each([{ claimsAccess: false, role: "admin", active: true }, { claimsAccess: false, role: "member", active: true }, null])("company-only membership never admits native Claims: %j", async member => {
    const d = database({ member }), f = flow(), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(d.inserts).toHaveLength(1);
  });
  it("Claims access remains its explicit independent bit regardless of company-active metadata", async () => {
    database({ member: { claimsAccess: true, role: "none", active: false } }); const f = flow(), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/");
  });
  it("configured owner is admitted without membership but keeps existing role and handler", async () => {
    const d = database({ member: null }), f = flow(existing.openId), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.account).toEqual(existing);
  });
  it.each([false, null])("deactivated or missing linked handler %j blocks identity creation", async active => {
    const d = database({ active }), f = flow(), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(d.inserts).toHaveLength(1);
  });
  it("replayed persisted state is not redeemed twice", async () => {
    database(); const f = flow(), start = await f.start(); await f.finish(start); const done = await f.finish(start); expect(done.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(f.fetcher).toHaveBeenCalledOnce();
  });
  it("unavailable storage fails start and session read safely without network", async () => {
    h.getDb.mockResolvedValue(null); const f = flow(), res = response(); await f.auth.begin(req(), res); expect(res.status).toHaveBeenCalledWith(503); expect(f.fetcher).not.toHaveBeenCalled();
  });
});
