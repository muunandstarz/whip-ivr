import type { Request, Response } from "express";
import { parse as parseCookie } from "cookie";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { jwtVerify, createRemoteJWKSet, SignJWT, type JWTPayload } from "jose";
import { users, type User } from "../drizzle/schema";
import { avowGoogleIdentities, avowGoogleStates } from "../drizzle/avowGoogleSchema";
import { getDb, getUserByOpenId } from "./db";
import { ENV } from "./_core/env";
import { getSessionCookieOptions } from "./_core/cookies";
import { AVOW_GOOGLE_COMPANY_CALLBACK, AVOW_GOOGLE_LEGACY_CALLBACK, selectAvowGoogleConfiguration, type AvowGoogleEnvironment, type AvowGoogleRoute } from "./avowGoogleConfiguration";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 5000 });
const WORKSPACE = "/avowprint/workspace";
const STATE_COOKIE = "avow_google_oauth_state";
export const AVOW_GOOGLE_SESSION_COOKIE = "avow_google_session";
const SESSION_MS = 8 * 60 * 60 * 1000;
const STATE_MS = 10 * 60 * 1000;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const DOMAINS = new Set(["drivewhip.com", "drivewhip.page"]);
const ISSUER = "drivewhip.com/avow-google";

export type GoogleWorkspaceUser = User & { avowGoogleVerified: true };
type Identity = { sub: string; userId: number; email: string; hd: string };
type ManusProof = { userId: number; openId: string; email: string };
type Intent = { state: string; verifier: string; nonce: string; expiresAt: number; callbackUrl: string; clientId: string; joinToken?: string; proven?: ManusProof };
type SessionIdentity = Identity & { openId: string };
type AuthRepoTx = {
  getIdentity(sub: string): Promise<Identity | undefined>;
  findUsersByEmail(email: string): Promise<User[]>;
  getUserById(id: number): Promise<User | undefined>;
  createUser(input: { openId: string; email: string; name: string | null; now: Date }): Promise<User>;
  linkIdentity(input: Identity & { now: Date }): Promise<void>;
  touchIdentity(sub: string, now: Date): Promise<void>;
  touchUser(userId: number, now: Date): Promise<void>;
};
type AuthRepo = {
  transaction<T>(fn: (tx: AuthRepoTx) => Promise<T>): Promise<T>;
  consumeState(stateHash: string, now: number): Promise<boolean>;
  saveState(stateHash: string, expiresAt: number): Promise<void>;
  readSession?(session: SessionIdentity): Promise<User | undefined>;
};
export type AvowGoogleAuthDeps = {
  repo?: AuthRepo;
  fetcher?: typeof fetch;
  verifyJWT?: (token: string, audience: string) => Promise<JWTPayload>;
  now?: () => number;
  clientId?: string;
  clientSecret?: string;
  cookieSecret?: string;
  route?: AvowGoogleRoute;
  environment?: AvowGoogleEnvironment;
  appId?: string;
  manusProof?: (req: Request) => Promise<ManusProof | null>;
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const normalize = (value: string) => value.trim().toLowerCase();
function verifiedCompanyEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 320) return null;
  const email = normalize(value);
  return /^[^\s@]+@(drivewhip\.com|drivewhip\.page)$/.test(email) ? email : null;
}
function key(secret: string, purpose: "state" | "session") {
  return new Uint8Array(hkdfSync("sha256", Buffer.from(secret), Buffer.from("avow-google-v1"), Buffer.from(purpose), 32));
}
function cookieValue(req: Request, name: string): string | undefined {
  try { return parseCookie(req.headers.cookie ?? "")[name]; } catch { return undefined; }
}
function cookieOptions(req: Request) {
  // Login always returns from Google's HTTPS endpoint to the canonical HTTPS site.
  return { ...getSessionCookieOptions(req), secure: true, sameSite: "none" as const, httpOnly: true, path: "/" };
}
function setCookie(req: Request, res: Response, name: string, value: string, maxAgeSeconds: number) {
  const options = cookieOptions(req);
  // Use seconds in the wire header, independently of Express's millisecond option.
  res.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=${options.path}; HttpOnly; Secure; SameSite=None${maxAgeSeconds === 0 ? "; Expires=Thu, 01 Jan 1970 00:00:00 GMT" : ""}`);
}
function encryptIntent(intent: Intent, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret, "state"), iv);
  cipher.setAAD(Buffer.from(intent.state));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(intent), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${ciphertext.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}
function decryptIntent(raw: string | undefined, state: string, secret: string, now: number): Intent | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const parts = raw.split(".");
    if (parts.length !== 3) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(secret, "state"), Buffer.from(parts[0], "base64url"));
    decipher.setAAD(Buffer.from(state));
    decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[1], "base64url")), decipher.final()]).toString("utf8")) as Intent;
    if (data.state !== state || !TOKEN_RE.test(data.verifier) || !TOKEN_RE.test(data.nonce) || !Number.isFinite(data.expiresAt) || data.expiresAt <= now || data.expiresAt > now + STATE_MS) return null;
    if (data.joinToken !== undefined && !TOKEN_RE.test(data.joinToken)) return null;
    if (data.proven && (!Number.isSafeInteger(data.proven.userId) || data.proven.userId <= 0 || typeof data.proven.openId !== "string" || typeof data.proven.email !== "string")) return null;
    // Unbound pre-upgrade intents cannot prove which client initiated them.
    // Reject without consuming state; the browser must start a fresh sign-in.
    if (typeof data.callbackUrl !== "string" || typeof data.clientId !== "string") return null;
    return data;
  } catch { return null; }
}
export function isAvowGoogleState(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("avow1.") && TOKEN_RE.test(value.slice(6));
}
function defaultRepo(): AuthRepo {
  return {
    async transaction(fn) {
      const db = await getDb();
      if (!db) throw new Error("Google identity storage unavailable");
      return db.transaction(async tx => fn({
        async getIdentity(sub) { return (await tx.select().from(avowGoogleIdentities).where(eq(avowGoogleIdentities.sub, sub)).limit(1).for("update"))[0]; },
        async findUsersByEmail(email) { return tx.select().from(users).where(sql`LOWER(TRIM(${users.email})) = ${email}`).limit(2).for("update"); },
        async getUserById(id) { return (await tx.select().from(users).where(eq(users.id, id)).limit(1).for("update"))[0]; },
        async createUser(input) {
          const result = await tx.insert(users).values({ openId: input.openId, email: input.email, name: input.name, loginMethod: "avow-google", role: "user", lastSignedIn: input.now });
          const id = Number((result as unknown as [{ insertId: number }])[0].insertId);
          const user = (await tx.select().from(users).where(eq(users.id, id)).limit(1))[0];
          if (!user) throw new Error("Google identity creation failed");
          return user;
        },
        async linkIdentity(input) { await tx.insert(avowGoogleIdentities).values({ sub: input.sub, userId: input.userId, email: input.email, hd: input.hd, createdAt: input.now, lastSignedIn: input.now }); },
        async touchIdentity(sub, now) { await tx.update(avowGoogleIdentities).set({ lastSignedIn: now }).where(eq(avowGoogleIdentities.sub, sub)); },
        async touchUser(id, now) { await tx.update(users).set({ lastSignedIn: now }).where(eq(users.id, id)); },
      }));
    },
    async consumeState(stateHash, now) {
      const db = await getDb();
      if (!db) throw new Error("Google identity storage unavailable");
      const result = await db.update(avowGoogleStates).set({ consumedAt: now }).where(and(eq(avowGoogleStates.stateHash, stateHash), isNull(avowGoogleStates.consumedAt), gt(avowGoogleStates.expiresAt, now)));
      return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) === 1;
    },
    async saveState(stateHash, expiresAt) {
      const db = await getDb();
      if (!db) throw new Error("Google identity storage unavailable");
      await db.insert(avowGoogleStates).values({ stateHash, expiresAt });
    },
    async readSession(session) {
      const db = await getDb();
      if (!db) throw new Error("Google identity storage unavailable");
      const [row] = await db.select({ user: users }).from(users).innerJoin(avowGoogleIdentities, eq(users.id, avowGoogleIdentities.userId)).where(and(eq(users.id, session.userId), eq(users.openId, session.openId), eq(avowGoogleIdentities.sub, session.sub), eq(avowGoogleIdentities.email, session.email), eq(avowGoogleIdentities.hd, session.hd))).limit(1);
      return row && normalize(row.user.email ?? "") === session.email ? row.user : undefined;
    },
  };
}
async function defaultManusProof(req: Request): Promise<ManusProof | null> {
  try {
    const { sdk } = await import("./_core/sdk");
    const { COOKIE_NAME } = await import("@shared/const");
    const session = await sdk.verifySession(cookieValue(req, COOKIE_NAME));
    if (!session || session.openId.startsWith("cron_")) return null;
    const user = await getUserByOpenId(session.openId);
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0 || !user.email) return null;
    return { userId: user.id, openId: user.openId, email: normalize(user.email) };
  } catch { return null; }
}
export function createAvowGoogleAuth(input: AvowGoogleAuthDeps = {}) {
  const deps = {
    repo: defaultRepo(), fetcher: fetch, now: Date.now,
    cookieSecret: ENV.cookieSecret, appId: ENV.appId, manusProof: defaultManusProof,
    ...input,
  };
  const route = input.route ?? "legacy";
  const callbackUrl = route === "company" ? AVOW_GOOGLE_COMPANY_CALLBACK : AVOW_GOOGLE_LEGACY_CALLBACK;
  function configuration() {
    // Explicit atomic dependency injection is for synthetic tests, never requests.
    if (input.clientId !== undefined || input.clientSecret !== undefined) {
      if (typeof input.clientId !== "string" || !/^[A-Za-z0-9_.-]{1,4096}$/.test(input.clientId) || typeof input.clientSecret !== "string" || !/^[A-Za-z0-9_-]{1,4096}$/.test(input.clientSecret)) return null;
      return { clientId: input.clientId, clientSecret: input.clientSecret, callbackUrl };
    }
    return selectAvowGoogleConfiguration(route, input.environment ?? process.env);
  }
  const verifyGoogle = input.verifyJWT ?? (async (token: string, audience: string) => (await jwtVerify(token, GOOGLE_JWKS, { algorithms: ["RS256"], issuer: ["accounts.google.com", "https://accounts.google.com"], audience, currentDate: new Date(deps.now()) })).payload);
  const clearCookie = (req: Request, res: Response) => setCookie(req, res, AVOW_GOOGLE_SESSION_COOKIE, "", 0);
  function reject(res: Response, reason: "invalid" | "denied" | "link_required") {
    res.redirect(302, `${WORKSPACE}?googleError=${reason}`);
    return true;
  }
  async function begin(req: Request, res: Response) {
    res.setHeader?.("Cache-Control", "private, no-store");
    res.setHeader?.("Referrer-Policy", "no-referrer");
    const selected = configuration();
    if (!selected || deps.cookieSecret.length < 16 || !deps.appId) {
      res.status(503).json({ error: "Google sign-in is not configured." });
      return;
    }
    try {
      const joinToken = typeof req.query.joinToken === "string" && TOKEN_RE.test(req.query.joinToken) ? req.query.joinToken : undefined;
      const intent: Intent = { state: `avow1.${random()}`, verifier: random(), nonce: random(), expiresAt: deps.now() + STATE_MS, callbackUrl: selected.callbackUrl, clientId: selected.clientId, joinToken };
      const proven = await deps.manusProof(req);
      if (proven) intent.proven = proven;
      await deps.repo.saveState(hash(intent.state), intent.expiresAt);
      setCookie(req, res, STATE_COOKIE, encryptIntent(intent, deps.cookieSecret), STATE_MS / 1000);
      const params = new URLSearchParams({ client_id: selected.clientId, redirect_uri: selected.callbackUrl, response_type: "code", scope: "openid email profile", state: intent.state, nonce: intent.nonce, code_challenge: createHash("sha256").update(intent.verifier).digest("base64url"), code_challenge_method: "S256", access_type: "online", include_granted_scopes: "false", prompt: "select_account", hd: "*" });
      res.redirect(302, `${AUTH_ENDPOINT}?${params}`);
    } catch { res.status(503).json({ error: "Google sign-in could not be started. Try again shortly." }); }
  }
  async function finish(req: Request, res: Response) {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!state.startsWith("avow1.")) return false;
    res.setHeader?.("Cache-Control", "private, no-store");
    res.setHeader?.("Referrer-Policy", "no-referrer");
    const rawIntent = cookieValue(req, STATE_COOKIE);
    setCookie(req, res, STATE_COOKIE, "", 0);
    if (!isAvowGoogleState(state) || deps.cookieSecret.length < 16 || !deps.appId) return reject(res, "invalid");
    try {
      const intent = decryptIntent(rawIntent, state, deps.cookieSecret, deps.now());
      const selected = configuration();
      if (!intent || !selected || intent.callbackUrl !== selected.callbackUrl || intent.clientId !== selected.clientId) return reject(res, "invalid");
      if (!(await deps.repo.consumeState(hash(state), deps.now()))) return reject(res, "invalid");
      if (typeof req.query.error === "string") return reject(res, "denied");
      const code = typeof req.query.code === "string" && req.query.code.length <= 4096 ? req.query.code : "";
      if (!code) return reject(res, "invalid");
      const response = await deps.fetcher(TOKEN_ENDPOINT, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: selected.clientId, client_secret: selected.clientSecret, redirect_uri: selected.callbackUrl, grant_type: "authorization_code", code_verifier: intent.verifier }), redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return reject(res, "invalid");
      const rawBody = await response.text();
      if (rawBody.length > 64_000) return reject(res, "invalid");
      const body = JSON.parse(rawBody) as { id_token?: unknown };
      if (typeof body.id_token !== "string" || body.id_token.length > 16_384) return reject(res, "invalid");
      const claims = await verifyGoogle(body.id_token, selected.clientId);
      const email = verifiedCompanyEmail(claims.email);
      const hd = typeof claims.hd === "string" ? claims.hd.toLowerCase() : "";
      const now = deps.now();
      if (!["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss)) || claims.aud !== selected.clientId || (claims.azp !== undefined && claims.azp !== selected.clientId) || typeof claims.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(claims.sub) || !email || claims.email_verified !== true || !DOMAINS.has(hd) || claims.nonce !== intent.nonce || !Number.isFinite(claims.exp) || !Number.isFinite(claims.iat) || Number(claims.exp) * 1000 <= now || Number(claims.iat) * 1000 > now + 60_000) return reject(res, "invalid");
      const user = await deps.repo.transaction(async tx => {
        const identity = await tx.getIdentity(claims.sub!);
        if (identity) {
          if (identity.email !== email || identity.hd !== hd) throw new Error("Identity conflict");
          const existing = await tx.getUserById(identity.userId);
          if (!existing || normalize(existing.email ?? "") !== email) throw new Error("Identity conflict");
          await tx.touchIdentity(identity.sub, new Date(now));
          await tx.touchUser(existing.id, new Date(now));
          return existing;
        }
        const matches = await tx.findUsersByEmail(email);
        if (matches.length > 1) throw new Error("Ambiguous identity");
        const candidate = matches[0];
        if (candidate) {
          const proof = intent.proven ? await deps.manusProof(req) : null;
          if (!proof || !intent.proven || proof.userId !== intent.proven.userId || proof.openId !== intent.proven.openId || proof.userId !== candidate.id || proof.openId !== candidate.openId || normalize(proof.email) !== email || normalize(intent.proven.email) !== email) throw new Error("link_required");
        }
        const account = candidate ?? await tx.createUser({ openId: `avow-google:${hash(claims.sub!).slice(0, 43)}`, email, name: typeof claims.name === "string" ? claims.name.slice(0, 256) : null, now: new Date(now) });
        await tx.linkIdentity({ sub: claims.sub!, userId: account.id, email, hd, now: new Date(now) });
        await tx.touchUser(account.id, new Date(now));
        return account;
      });
      const seconds = Math.floor(now / 1000);
      const session = await new SignJWT({ appId: deps.appId, userId: user.id, openId: user.openId, email, hd }).setSubject(claims.sub).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer(ISSUER).setAudience(deps.appId).setIssuedAt(seconds).setExpirationTime(seconds + SESSION_MS / 1000).sign(key(deps.cookieSecret, "session"));
      setCookie(req, res, AVOW_GOOGLE_SESSION_COOKIE, session, SESSION_MS / 1000);
      res.redirect(302, intent.joinToken ? `/avowprint/join?token=${intent.joinToken}` : WORKSPACE);
      return true;
    } catch (error) { return reject(res, error instanceof Error && error.message === "link_required" ? "link_required" : "invalid"); }
  }
  const requestSessions = new WeakMap<Request, Promise<GoogleWorkspaceUser | null>>();
  async function readSession(req: Request): Promise<GoogleWorkspaceUser | null> {
    const token = cookieValue(req, AVOW_GOOGLE_SESSION_COOKIE);
    if (!token || token.length > 16_384 || deps.cookieSecret.length < 16 || !deps.appId) return null;
    try {
      const { payload } = await jwtVerify(token, key(deps.cookieSecret, "session"), { algorithms: ["HS256"], issuer: ISSUER, audience: deps.appId, currentDate: new Date(deps.now()) });
      if (payload.appId !== deps.appId || !Number.isSafeInteger(payload.userId) || Number(payload.userId) <= 0 || typeof payload.openId !== "string" || typeof payload.sub !== "string" || typeof payload.hd !== "string" || !DOMAINS.has(payload.hd) || verifiedCompanyEmail(payload.email) !== payload.email || !Number.isFinite(payload.iat) || !Number.isFinite(payload.exp) || Number(payload.iat) * 1000 > deps.now() + 60_000 || Number(payload.exp) - Number(payload.iat) > SESSION_MS / 1000) return null;
      const session: SessionIdentity = { userId: Number(payload.userId), openId: payload.openId, sub: payload.sub, email: String(payload.email), hd: payload.hd };
      // Production: one joined read, no preauthorization, handler linking or writes.
      const user = deps.repo.readSession ? await deps.repo.readSession(session) : await deps.repo.transaction(async tx => {
        const identity = await tx.getIdentity(session.sub);
        if (!identity || identity.userId !== session.userId || identity.email !== session.email || identity.hd !== session.hd) return undefined;
        const row = await tx.getUserById(session.userId);
        return row && row.openId === session.openId && normalize(row.email ?? "") === session.email ? row : undefined;
      });
      return user ? { ...user, avowGoogleVerified: true } : null;
    } catch { return null; }
  }
  function authenticateAvowGoogleRequest(req: Request): Promise<GoogleWorkspaceUser | null> {
    let pending = requestSessions.get(req);
    if (!pending) { pending = readSession(req); requestSessions.set(req, pending); }
    return pending;
  }
  return { begin, finish, authenticateAvowGoogleRequest, clearCookie, sessionCookieName: AVOW_GOOGLE_SESSION_COOKIE };
}
const defaultAuth = createAvowGoogleAuth();
export const begin = defaultAuth.begin;
export const finish = defaultAuth.finish;
export const authenticateAvowGoogleRequest = defaultAuth.authenticateAvowGoogleRequest;
export const clearAvowGoogleSessionCookie = defaultAuth.clearCookie;
const companyAuth = createAvowGoogleAuth({ route: "company" });
export const beginCompany = companyAuth.begin;
export const finishCompany = companyAuth.finish;
