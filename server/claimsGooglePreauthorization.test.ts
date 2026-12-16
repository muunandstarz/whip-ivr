import { createHash } from "node:crypto";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { generateKeyPair, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { handlers, preAuthorizations, users, type Handler, type PreAuthorization, type User } from "../drizzle/schema";
import { avowGoogleIdentities, avowGoogleStates } from "../drizzle/avowGoogleSchema";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
const h = vi.hoisted(() => ({ getDb: vi.fn() }));
vi.mock("./db", () => ({ getDb: h.getDb }));
import { createClaimsGoogleAuth } from "./claimsGoogleAuth";

const NOW = 1_800_000_000_000, EMAIL = "new@drivewhip.com", SUB = "approved-google-sub";
const PAIR = { GMAIL_CLIENT_ID: "111-native.apps.googleusercontent.com", GMAIL_CLIENT_SECRET: "synthetic-secret" };
const OPEN_ID = `claims-google:${createHash("sha256").update(SUB).digest("base64url")}`;
const account = (change: Partial<User> = {}): User => ({ id: 7, openId: "existing-manus-open-id", name: "Original Name", email: EMAIL, role: "user", handlerProfileId: null, loginMethod: "manus", createdAt: new Date(1), updatedAt: new Date(2), lastSignedIn: new Date(3), onboardingSeenAt: new Date(4), ...change });
const pending = (change: Partial<PreAuthorization> = {}): PreAuthorization => ({ id: 11, email: EMAIL, name: "Approved Name", role: "user", handlerProfileId: null, addedBy: "Trusted Settings administrator", createdAt: new Date(1), ...change });
const handler = (change: Partial<Handler> = {}): Handler => ({ id: 43, name: "Approved Name", email: EMAIL, role: "Claim Handler", active: true, extension: "043", aircallUserId: null, createdAt: new Date(1), ...change });
const identity = (change: Record<string, unknown> = {}) => ({ sub: SUB, userId: 7, email: EMAIL, hd: "drivewhip.com", createdAt: new Date(5), lastSignedIn: new Date(6), ...change });
const member = (change: Record<string, unknown> = {}) => ({ userId: 7, claimsAccess: false, role: "admin", active: false, profileName: "Company Profile", title: "Company Title", revision: 8, createdAt: 12, updatedAt: 13, ...change });
const req = (query: Record<string, unknown> = {}, cookie = "") => ({ query, headers: { cookie, "x-original-host": "whipclaimsivr.com" } } as unknown as Request);
function response() { const cookies: string[] = []; return { cookies, append: (_name: string, value: string) => cookies.push(value), setHeader: vi.fn(), redirect: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response & { cookies: string[] }; }

type Rows = { users: User[]; pending: PreAuthorization[]; handlers: Handler[]; identities: ReturnType<typeof identity>[]; members: ReturnType<typeof member>[] };
type Failure = "create" | "update" | "grant" | "link" | "consume" | "after-consume" | "readback" | "commit";
// In-memory Drizzle adapter: uses the real dialect to evaluate exact SQL filters,
// models rollback/serialized row locking and never opens a connection. It is not
// a substitute for a MySQL locking/deadlock integration test.
function database(input: Partial<Rows> = {}, failure?: Failure) {
  const rows: Rows = { users: [], pending: [pending()], handlers: [], identities: [], members: [], ...input };
  const states = new Map<string, { expiresAt: number; consumedAt?: number }>();
  const writes: { table: unknown; value?: any; set?: any; kind: string }[] = [], locks: { table: unknown; filter: string }[] = [];
  const dialect = new MySqlDialect(); let tail = Promise.resolve(), transactions = 0;
  const tableRows = (table: unknown): any[] => table === users ? rows.users : table === preAuthorizations ? rows.pending : table === handlers ? rows.handlers : table === avowGoogleIdentities ? rows.identities : table === avowWorkspaceMembers ? rows.members : [];
  const filter = (table: unknown, expression: any, data: any[]) => {
    const { sql, params } = dialect.sqlToQuery(expression);
    if (sql.includes("LOWER(TRIM")) {
      if (table === avowGoogleIdentities) return data.filter(row => row.userId === params[0] || row.email.trim().toLowerCase() === params[1]);
      return data.filter(row => row.email?.trim().toLowerCase() === params[0]);
    }
    if (table === avowGoogleIdentities) return data.filter(row => row.sub === params[0]);
    if (table === avowWorkspaceMembers) return data.filter(row => row.userId === params[0]);
    if (table === users && sql.includes("`openId`")) {
      return sql.includes("`id`") ? data.filter(row => row.id === params[0] && row.openId === params[1]) : data.filter(row => row.openId === params[0]);
    }
    return data.filter(row => row.id === params[0] && (params.length < 2 || row.email === params[1]));
  };
  const tx = {
    select: vi.fn(() => {
      let table: unknown, expression: any, limit = Infinity;
      const query: any = { from: (value: unknown) => { table = value; return query; }, where: (value: any) => { expression = value; return query; }, limit: (value: number) => { limit = value; return query; }, for: (value: string) => { expect(value).toBe("update"); locks.push({ table, filter: dialect.sqlToQuery(expression).sql }); return query; }, then: (resolve: any, reject: any) => {
        let data = filter(table, expression, tableRows(table)).slice(0, limit);
        if (failure === "readback" && table === users && rows.identities.length > 0) data = data.map(row => ({ ...row, role: "admin" }));
        return Promise.resolve(structuredClone(data)).then(resolve, reject);
      } };
      return query;
    }),
    insert: vi.fn((table: unknown) => ({ values: (value: any) => {
      let duplicateSet: any, executed = false, result: any;
      const execute = () => {
        if (executed) return result; executed = true;
        if ((failure === "create" && table === users) || (failure === "grant" && table === avowWorkspaceMembers) || (failure === "link" && table === avowGoogleIdentities)) throw new Error("Synthetic write failure");
        writes.push({ table, value: structuredClone(value), set: duplicateSet, kind: "insert" });
        if (table === avowGoogleStates) { states.set(value.stateHash, { expiresAt: value.expiresAt }); return; }
        if (table === users) {
          if (rows.users.some(row => row.openId === value.openId)) throw new Error("Duplicate OpenID");
          const id = Math.max(0, ...rows.users.map(row => row.id)) + 1;
          rows.users.push({ ...value, id, onboardingSeenAt: null }); result = [{ id }]; return result;
        }
        if (table === avowGoogleIdentities && rows.identities.some(row => row.sub === value.sub || row.userId === value.userId)) throw new Error("Duplicate immutable binding");
        if (table === avowWorkspaceMembers) {
          const existing = rows.members.find(row => row.userId === value.userId);
          if (existing) { if (!duplicateSet) throw new Error("Duplicate member"); Object.assign(existing, duplicateSet); return; }
          rows.members.push({ profileName: "", title: "", revision: 1, ...value }); return;
        }
        tableRows(table).push(structuredClone(value));
      };
      const query: any = { onDuplicateKeyUpdate: ({ set }: any) => { duplicateSet = set; return query; }, $returningId: async () => execute(), then: (resolve: any, reject: any) => Promise.resolve().then(execute).then(resolve, reject) };
      return query;
    } })),
    update: vi.fn((table: unknown) => ({ set: (value: any) => ({ where: async (expression: any) => {
      if (table === avowGoogleStates) {
        const { params } = dialect.sqlToQuery(expression), state = states.get(String(params[0]));
        if (!state || state.consumedAt !== undefined || state.expiresAt <= Number(params[1])) return [{ affectedRows: 0 }];
        state.consumedAt = value.consumedAt; return [{ affectedRows: 1 }];
      }
      if (failure === "update") throw new Error("Synthetic update failure");
      const matches = filter(table, expression, tableRows(table)); matches.forEach(row => Object.assign(row, value)); writes.push({ table, value, kind: "update" }); return [{ affectedRows: matches.length }];
    } }) })),
    delete: vi.fn((table: unknown) => ({ where: async (expression: any) => {
      if (failure === "consume") return [{ affectedRows: 0 }];
      const data = tableRows(table), matches = filter(table, expression, data);
      for (const row of matches) data.splice(data.indexOf(row), 1);
      writes.push({ table, kind: "delete" });
      if (failure === "after-consume") throw new Error("Synthetic failure after delete");
      return [{ affectedRows: matches.length }];
    } })),
  };
  const db = { ...tx, transaction: vi.fn(async (fn: (transaction: typeof tx) => Promise<any>) => {
    const previous = tail; let release!: () => void; tail = new Promise<void>(resolve => { release = resolve; }); await previous;
    const snapshot = structuredClone(rows), writeCount = writes.length; transactions++;
    try { const result = await fn(tx); if (failure === "commit") throw new Error("Synthetic commit failure"); return result; }
    catch (error) { Object.assign(rows, snapshot); writes.splice(writeCount); throw error; }
    finally { release(); }
  }) };
  h.getDb.mockResolvedValue(db);
  return { rows, writes, locks, db, transactionCount: () => transactions };
}
function flow(claimChanges: Record<string, unknown> = {}, verifier?: (token: string, audience: string) => Promise<JWTPayload>) {
  const nonces = new Map<string, string>(); let sequence = 0;
  const fetcher = vi.fn(async (_url: any, init: any) => new globalThis.Response(JSON.stringify({ id_token: init.body.get("code") })));
  const auth = createClaimsGoogleAuth({ now: () => NOW, cookieSecret: "synthetic-claims-preauthorization-secret", appId: "synthetic-app", ownerOpenId: "configured-owner", environment: PAIR, fetcher: fetcher as typeof fetch,
    verifyJWT: verifier ?? (async token => ({ iss: "https://accounts.google.com", aud: PAIR.GMAIL_CLIENT_ID, azp: PAIR.GMAIL_CLIENT_ID, sub: SUB, email: EMAIL, email_verified: true, hd: "drivewhip.com", nonce: nonces.get(token), iat: NOW / 1000, exp: NOW / 1000 + 3600, ...claimChanges })) });
  async function start() { const res = response(); await auth.begin(req(), res); const url = new URL((res.redirect as any).mock.calls[0][1]), code = `synthetic-code-${++sequence}`; nonces.set(code, url.searchParams.get("nonce")!); return { url, code, state: url.searchParams.get("state")!, cookie: res.cookies[0].split(";")[0] }; }
  async function finish(started: Awaited<ReturnType<typeof start>>, change: Record<string, unknown> = {}, cookie = started.cookie) { const res = response(); await auth.finish(req({ state: started.state, code: started.code, ...change }, cookie), res); return res; }
  return { auth, start, finish, fetcher };
}
const sessionCookie = (res: ReturnType<typeof response>) => res.cookies.find(value => value.startsWith("claims_google_session="))?.split(";")[0];
function denied(res: ReturnType<typeof response>) { expect(res.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=invalid"); expect(sessionCookie(res)).toBeUndefined(); }
beforeEach(() => vi.clearAllMocks());

describe("Claims approved native first login — synthetic production transaction adapter only", () => {
  it.each(["drivewhip.com", "drivewhip.page"])("materializes an exact Settings-approved first login for %s without Manus", async domain => {
    const email = `new@${domain}`, d = database({ pending: [pending({ email, handlerProfileId: 43 })], handlers: [handler({ email })] }), f = flow({ email, hd: domain }), done = await f.finish(await f.start());
    expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users).toHaveLength(1);
    expect(d.rows.users[0]).toMatchObject({ id: 1, openId: OPEN_ID, email, name: "Approved Name", role: "user", handlerProfileId: 43, loginMethod: "google" }); expect(OPEN_ID.length).toBeLessThanOrEqual(64);
    expect(d.rows.pending).toEqual([]); expect(d.rows.identities).toMatchObject([{ sub: SUB, userId: 1, email, hd: domain }]); expect(d.rows.members).toMatchObject([{ userId: 1, claimsAccess: true, role: "none" }]);
    expect(d.writes.some(row => row.table === handlers)).toBe(false); expect(d.locks[0].table).toBe(preAuthorizations);
    expect(await f.auth.authenticateClaimsGoogleRequest(req({}, sessionCookie(done)!))).toEqual(d.rows.users[0]);
  });
  it("normalizes only exact pending email, not aliases or provider profile/role fields", async () => {
    const d = database({ pending: [pending({ email: " NEW@drivewhip.com ", name: " Approved Name ", role: "user" })] }), f = flow({ email: " NEW@DRIVEWHIP.COM ", name: "Unapproved Google Name", role: "admin", handlerProfileId: 999 }), done = await f.finish(await f.start());
    expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users[0]).toMatchObject({ email: EMAIL, role: "user", name: "Approved Name", handlerProfileId: null });
  });
  it.each(["admin", "user"] as const)("applies only the explicitly approved %s role", async role => {
    const d = database({ pending: [pending({ role })] }), f = flow({ role: role === "user" ? "admin" : "user" }), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users[0].role).toBe(role);
  });
  it("unique existing approved account preserves ID OpenID history and company profile while applying live fields", async () => {
    const existing = account({ role: "admin", handlerProfileId: 44 }), company = member(), d = database({ users: [existing], pending: [pending({ handlerProfileId: 43 })], handlers: [handler()], members: [company] }), f = flow(), done = await f.finish(await f.start());
    expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users).toEqual([{ ...existing, role: "user", name: "Approved Name", handlerProfileId: 43 }]);
    expect(d.rows.members).toEqual([{ ...company, claimsAccess: true, updatedAt: NOW }]); expect(d.rows.identities[0]).toMatchObject({ sub: SUB, userId: 7 });
    const grant = d.writes.find(row => row.table === avowWorkspaceMembers)!; expect(grant.set).toEqual({ claimsAccess: true, updatedAt: NOW }); expect(d.writes.filter(row => row.table === users && row.kind === "insert")).toEqual([]);
  });
  it("a matching existing company Google identity requires live explicit approval to add Claims, without relinking", async () => {
    const binding = identity(), d = database({ users: [account()], identities: [binding], members: [member()] }), f = flow(), done = await f.finish(await f.start());
    expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.identities).toEqual([binding]); expect(d.rows.members[0].claimsAccess).toBe(true); expect(d.writes.filter(row => row.table === avowGoogleIdentities)).toEqual([]);
  });
  it("legacy null name/handler approval preserves existing fields without inventing a handler", async () => {
    const existing = account({ handlerProfileId: 43 }), d = database({ users: [existing], pending: [pending({ name: null })], handlers: [handler()] }), f = flow(), done = await f.finish(await f.start());
    expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users).toEqual([existing]); expect(d.rows.handlers).toEqual([handler()]);
  });
  it("legacy null name on first login stays null, not the Google profile name", async () => {
    const d = database({ pending: [pending({ name: null })] }), f = flow({ name: "Provider Name" }), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users[0].name).toBeNull();
  });
  it("legacy null approved name preserves an existing empty name exactly", async () => {
    const existing = account({ name: "" }), d = database({ users: [existing], pending: [pending({ name: null })] }), f = flow(), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users).toEqual([existing]);
  });
  it.each([
    { label: "unknown unapproved", rows: { pending: [] } },
    { label: "approval for other exact email", rows: { pending: [pending({ email: "other@drivewhip.com" })] } },
    { label: "revoked existing admission", rows: { users: [account()], pending: [], identities: [identity()], members: [member()] } },
    { label: "company admin alone", rows: { users: [account()], pending: [], members: [member({ active: true })] } },
    { label: "duplicate normalized approval", rows: { pending: [pending(), pending({ id: 12, email: " NEW@drivewhip.com " })] } },
    { label: "duplicate normalized local email", rows: { users: [account(), account({ id: 8, openId: "other", email: " NEW@drivewhip.com " })] } },
    { label: "subject anchored to another account", rows: { identities: [identity({ userId: 8, email: "other@drivewhip.com" })] } },
    { label: "same email anchored to company identity without matching account", rows: { identities: [identity({ sub: "company-sub", userId: 8 })] } },
    { label: "existing user has different subject", rows: { users: [account()], identities: [identity({ sub: "other-sub" })] } },
    { label: "existing subject has different domain", rows: { users: [account()], identities: [identity({ hd: "drivewhip.page" })] } },
    { label: "existing subject has different email", rows: { users: [account()], identities: [identity({ email: "other@drivewhip.com" })] } },
    { label: "duplicate related bindings", rows: { users: [account()], identities: [identity(), identity({ sub: "other-sub", userId: 8 })] } },
    { label: "new deterministic OpenID collision", rows: { users: [account({ email: "other@drivewhip.com", openId: OPEN_ID })] } },
    { label: "cron local identity", rows: { users: [account({ openId: "cron_untrusted" })] } },
    { label: "unrecognized approved role", rows: { pending: [pending({ role: "owner" as any })] } },
    { label: "invalid approved handler ID", rows: { pending: [pending({ handlerProfileId: -1 })] } },
    { label: "missing approved handler", rows: { pending: [pending({ handlerProfileId: 43 })] } },
    { label: "inactive approved handler", rows: { pending: [pending({ handlerProfileId: 43 })], handlers: [handler({ active: false })] } },
    { label: "handler email identity mismatch", rows: { pending: [pending({ handlerProfileId: 43 })], handlers: [handler({ email: "other@drivewhip.com" })] } },
    { label: "legacy handler name identity mismatch", rows: { pending: [pending({ handlerProfileId: 43 })], handlers: [handler({ email: null, name: "Different Person" })] } },
    { label: "inherited inactive existing handler", rows: { users: [account({ handlerProfileId: 43 })], handlers: [handler({ active: false })] } },
    { label: "inherited mismatched existing handler", rows: { users: [account({ handlerProfileId: 43 })], handlers: [handler({ email: "other@drivewhip.com" })] } },
  ])("denies $label without changing users grants bindings handlers or pending", async ({ rows }) => {
    const d = database(rows as Partial<Rows>), snapshot = structuredClone(d.rows), f = flow(), done = await f.finish(await f.start());
    if (rows.users && rows.users.length > 1) { expect(done.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=account_conflict"); expect(sessionCookie(done)).toBeUndefined(); }
    else denied(done);
    expect(d.rows).toEqual(snapshot); expect(d.writes.filter(row => row.table !== avowGoogleStates)).toEqual([]);
  });
  it("allows active legacy email-less handler only for exact approved name", async () => {
    const d = database({ pending: [pending({ handlerProfileId: 43 })], handlers: [handler({ email: null })] }), f = flow(), done = await f.finish(await f.start()); expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users[0].handlerProfileId).toBe(43);
  });
  it.each(["create", "grant", "link", "consume", "after-consume", "readback", "commit"] as Failure[])("rolls back every account/grant/binding/consumption on %s failure", async failure => {
    const d = database({}, failure), snapshot = structuredClone(d.rows), f = flow(), done = await f.finish(await f.start()); denied(done); expect(d.rows).toEqual(snapshot); expect(d.writes.filter(row => row.table !== avowGoogleStates)).toEqual([]);
  });
  it("failed update rolls back existing approved account and company identity/profile", async () => {
    const d = database({ users: [account()], identities: [identity()], members: [member()] }, "update"), snapshot = structuredClone(d.rows), f = flow(); denied(await f.finish(await f.start())); expect(d.rows).toEqual(snapshot);
  });
  it("independent concurrent callbacks consume approval once and do not regrant on the second login", async () => {
    const d = database(), f = flow(), starts = await Promise.all([f.start(), f.start()]), done = await Promise.all(starts.map(start => f.finish(start)));
    done.forEach(res => expect(res.redirect).toHaveBeenCalledWith(302, "/")); expect(d.rows.users).toHaveLength(1); expect(d.rows.identities).toHaveLength(1); expect(d.rows.pending).toEqual([]);
    expect(d.writes.filter(row => row.table === preAuthorizations && row.kind === "delete")).toHaveLength(1); expect(d.writes.filter(row => row.table === avowWorkspaceMembers)).toHaveLength(1);
  });
  it("a different concurrent Google subject cannot steal the consumed email approval", async () => {
    const d = database(), first = flow(), other = flow({ sub: "other-google-sub" }), a = await first.start(), b = await other.start(), done = await Promise.all([first.finish(a), other.finish(b)]);
    expect(done[0].redirect).toHaveBeenCalledWith(302, "/"); denied(done[1]); expect(d.rows.identities).toMatchObject([{ sub: SUB }]); expect(d.rows.users).toHaveLength(1); expect(d.writes.filter(row => row.table === preAuthorizations)).toHaveLength(1);
  });
  it("ordinary session reads never consume a later pending approval or regrant revoked Claims", async () => {
    const d = database(), f = flow(), done = await f.finish(await f.start()), cookie = sessionCookie(done)!, writes = d.writes.length;
    d.rows.pending.push(pending({ role: "admin", name: "Later Approval" }));
    expect(await f.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toMatchObject({ role: "user", name: "Approved Name" }); expect(d.writes).toHaveLength(writes); expect(d.rows.pending).toHaveLength(1);
    d.rows.members[0].claimsAccess = false; expect(await f.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull(); expect(d.writes).toHaveLength(writes); expect(d.rows.pending).toHaveLength(1);
  });
  it.each(["inactive", "mismatch", "missing"])("session read fails closed for %s handler without applying later approval", async change => {
    const d = database({ pending: [pending({ handlerProfileId: 43 })], handlers: [handler()] }), f = flow(), done = await f.finish(await f.start()), cookie = sessionCookie(done)!, writes = d.writes.length;
    d.rows.pending.push(pending({ handlerProfileId: null, role: "admin" }));
    if (change === "inactive") d.rows.handlers[0].active = false; else if (change === "mismatch") d.rows.handlers[0].email = "other@drivewhip.com"; else d.rows.handlers.length = 0;
    expect(await f.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull(); expect(d.writes).toHaveLength(writes); expect(d.rows.pending).toHaveLength(1);
  });
  it("present malformed native cookie and company cookie/marker cannot materialize pending approval", async () => {
    const d = database(), snapshot = structuredClone(d.rows), f = flow();
    for (const cookie of ["claims_google_session=bad; avow_google_session=company", "claims_google_session=", "claims_google_session=one; claims_google_session=two", "avow_google_session=company"]) expect(await f.auth.authenticateClaimsGoogleRequest(req({}, cookie))).toBeNull();
    expect(d.rows).toEqual(snapshot); expect(d.db.transaction).not.toHaveBeenCalled();
  });
  it.each([{ nonce: "bad" }, { email_verified: false }, { hd: "attacker.test" }, { aud: "other-client" }, { azp: "other-client" }, { iss: "https://attacker.test" }, { email: "new@gmail.com" }, { exp: NOW / 1000 }])("invalid Google proof %j never enters approval transaction", async claims => {
    const d = database(), snapshot = structuredClone(d.rows), f = flow(claims); denied(await f.finish(await f.start())); expect(d.db.transaction).not.toHaveBeenCalled(); expect(d.rows).toEqual(snapshot);
  });
  it("bad state/browser cookie and OAuth denial never access or consume Settings approval", async () => {
    const d = database(), snapshot = structuredClone(d.rows), f = flow(), start = await f.start(); denied(await f.finish(start, {}, "claims_google_oauth_state=bad")); expect(d.db.transaction).not.toHaveBeenCalled(); expect(f.fetcher).not.toHaveBeenCalled();
    const refused = await f.finish(start, { error: "access_denied" }); expect(refused.redirect).toHaveBeenCalledWith(302, "/?claimsGoogleError=denied"); expect(d.rows).toEqual(snapshot); expect(d.db.transaction).not.toHaveBeenCalled();
  });
  it("real local RS256 signature verification gates materialization; wrong signatures/algorithm deny before storage", async () => {
    const trusted = await generateKeyPair("RS256"), wrong = await generateKeyPair("RS256");
    for (const kind of ["valid", "wrong-key", "wrong-algorithm"] as const) {
      const d = database(); let token = "";
      const f = flow({}, async () => (await jwtVerify(token, trusted.publicKey, { algorithms: ["RS256"], issuer: ["accounts.google.com", "https://accounts.google.com"], audience: PAIR.GMAIL_CLIENT_ID, currentDate: new Date(NOW) })).payload), start = await f.start();
      const claims = { iss: "https://accounts.google.com", aud: PAIR.GMAIL_CLIENT_ID, azp: PAIR.GMAIL_CLIENT_ID, sub: SUB, email: EMAIL, email_verified: true, hd: "drivewhip.com", nonce: start.url.searchParams.get("nonce"), iat: NOW / 1000, exp: NOW / 1000 + 3600 };
      token = kind === "wrong-algorithm" ? await new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode("synthetic-not-google-signing-key")) : await new SignJWT(claims).setProtectedHeader({ alg: "RS256" }).sign(kind === "valid" ? trusted.privateKey : wrong.privateKey);
      const done = await f.finish(start); if (kind === "valid") { expect(done.redirect).toHaveBeenCalledWith(302, "/"); expect(d.rows.users).toHaveLength(1); } else { denied(done); expect(d.db.transaction).not.toHaveBeenCalled(); expect(d.rows.pending).toHaveLength(1); }
    }
  });
});
