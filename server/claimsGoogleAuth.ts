import type { Request, Response } from "express";
import { parse as parseCookie } from "cookie";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from "jose";
import { handlers, preAuthorizations, users, type Handler, type PreAuthorization, type User } from "../drizzle/schema";
import { avowGoogleIdentities, avowGoogleStates } from "../drizzle/avowGoogleSchema";
import { avowWorkspaceMembers } from "../drizzle/avowWorkspaceSchema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { selectAvowGoogleConfiguration, type AvowGoogleEnvironment } from "./avowGoogleConfiguration";

// This is a native Claims realm, not company proof and not a Gmail authorization.
export const CLAIMS_GOOGLE_SESSION_COOKIE = "claims_google_session";
const STATE_COOKIE = "claims_google_oauth_state";
const ISSUER = "drivewhip.com/claims-google";
const REALM = "claims";
const SESSION_SECONDS = 8 * 60 * 60;
const STATE_MS = 10 * 60 * 1000;
const MAX_BROWSER_INTENTS = 4;
const CANONICAL_HOST = "whipclaimsivr.com";
const CANONICAL_START = `https://${CANONICAL_HOST}/api/claims/google/start`;
const CLAIMS_HOSTS = new Set([CANONICAL_HOST, "www.whipclaimsivr.com", "whipivr-tyswfku7.manus.space", "whipclaimsdesk.manus.space"]);
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SUBJECT_RE = /^[\x21-\x7e]{1,255}$/;
const DOMAINS = new Set(["drivewhip.com", "drivewhip.page"]);
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 5000 });
type Identity = { sub: string; userId: number; email: string; hd: string };
type SessionIdentity = Identity & { openId: string };
type Intent = { state: string; verifier: string; nonce: string; expiresAt: number; callbackUrl: string; clientId: string };
class ClaimsAccountConflict extends Error {}
export type ClaimsGoogleRepoTx = {
  findUsersByEmail(email: string): Promise<User[]>;
  findPendingByEmail(email: string): Promise<PreAuthorization[]>;
  findUsersByOpenId(openId: string): Promise<User[]>;
  getHandler(id: number): Promise<Handler | undefined>;
  createApprovedUser(values: Pick<User, "openId" | "email" | "name" | "role" | "handlerProfileId">, now: Date): Promise<User>;
  applyApprovedFields(user: User, pending: PreAuthorization): Promise<User>;
  grantClaimsAccess(userId: number, now: number): Promise<void>;
  consumePreAuthorization(pending: PreAuthorization): Promise<boolean>;
  getIdentity(sub: string): Promise<Identity | undefined>;
  findRelatedIdentities(userId: number, email: string): Promise<Identity[]>;
  isAdmitted(user: User, ownerOpenId: string): Promise<boolean>;
  linkIdentity(identity: Identity & { now: Date }): Promise<void>;
};
export type ClaimsGoogleAuthRepo = {
  transaction<T>(fn: (tx: ClaimsGoogleRepoTx) => Promise<T>): Promise<T>;
  saveState(hash: string, expiresAt: number): Promise<void>;
  consumeState(hash: string, now: number): Promise<boolean>;
};
export type ClaimsGoogleAuthDeps = {
  repo?: ClaimsGoogleAuthRepo;
  fetcher?: typeof fetch;
  verifyJWT?: (token: string, audience: string) => Promise<JWTPayload>;
  now?: () => number;
  environment?: AvowGoogleEnvironment;
  cookieSecret?: string;
  appId?: string;
  ownerOpenId?: string;
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const normalize = (value: string) => value.trim().toLowerCase();
// Full SHA-256 in base64url keeps the reserved native namespace below varchar(64).
function nativeOpenId(sub: string) { return `claims-google:${createHash("sha256").update(sub).digest("base64url")}`; }
function handlerMatches(handler: Handler | undefined, email: string, name: string | null): boolean {
  if (!handler || handler.active !== true) return false;
  // Legacy profiles without an email need an exact approved/local name match.
  const handlerEmail = handler.email?.trim();
  return handlerEmail ? normalize(handlerEmail) === email : !!name?.trim() && normalize(handler.name) === normalize(name);
}
function approvedFields(user: User | undefined, pending: PreAuthorization) {
  return { role: pending.role, name: pending.name?.trim() || (user?.name ?? null),
    handlerProfileId: pending.handlerProfileId ?? user?.handlerProfileId ?? null };
}
function companyEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 320) return null;
  const email = normalize(value);
  return /^[^\s@]+@(drivewhip\.com|drivewhip\.page)$/.test(email) ? email : null;
}
function key(secret: string, purpose: "state" | "session") {
  return new Uint8Array(hkdfSync("sha256", Buffer.from(secret), Buffer.from("claims-google-v1"), Buffer.from(purpose), 32));
}
function cookieOccurrences(req: Request, name: string) {
  return (req.headers.cookie ?? "").split(";").filter(part => part.trim().split("=")[0].trim() === name).length;
}
export function hasClaimsGoogleSessionCookie(req: Request): boolean {
  // Even an empty, malformed or duplicated native credential blocks Manus fallback.
  return cookieOccurrences(req, CLAIMS_GOOGLE_SESSION_COOKIE) > 0;
}
function cookieValue(req: Request, name: string): string | undefined {
  if (cookieOccurrences(req, name) !== 1) return undefined;
  try { return parseCookie(req.headers.cookie ?? "")[name]; } catch { return undefined; }
}
function setCookie(res: Response, name: string, value: string, seconds: number) {
  res.append("Set-Cookie", `${name}=${encodeURIComponent(value)}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=None${seconds === 0 ? "; Expires=Thu, 01 Jan 1970 00:00:00 GMT" : ""}`);
}
// The published gateway owns X-Original-Host. Never fall back from a present
// malformed value to Host or X-Forwarded-Host, which downstream proxies rewrite.
function startHost(req: Request): "canonical" | "redirect" | "invalid" {
  const headers = req.headers;
  const original = headers["x-original-host"];
  if (original !== undefined) {
    if (typeof original !== "string" || !original || original.includes(",")) return "invalid";
    const host = original.toLowerCase().replace(/:443$/, "");
    if (!CLAIMS_HOSTS.has(host)) return "invalid";
    return host === CANONICAL_HOST ? "canonical" : "redirect";
  }
  const value = headers["x-forwarded-host"] ?? headers.host;
  if (typeof value !== "string" || !value || value.includes(",")) return "invalid";
  const host = value.toLowerCase().replace(/:443$/, "");
  if (CLAIMS_HOSTS.has(host)) return host === CANONICAL_HOST ? "canonical" : "redirect";
  // Preview/local tabs must first move to the already registered callback host,
  // not save a host-only browser intent that can never reach that callback.
  if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+manus\.computer$/.test(host)
    || /^(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/.test(host)) return "redirect";
  return "invalid";
}
function encryptBrowserIntents(intents: Intent[], secret: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key(secret, "state"), iv);
  cipher.setAAD(Buffer.from("claims-google-browser-intents-v2"));
  const body = Buffer.concat([cipher.update(JSON.stringify(intents), "utf8"), cipher.final()]);
  return `v2.${iv.toString("base64url")}.${body.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}
function decryptIntent(raw: string | undefined, state: string, secret: string, now: number): Intent | null {
  if (!raw || raw.length > 4096) return null;
  try {
    const parts = raw.split(".");
    if (parts.length !== 3) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(secret, "state"), Buffer.from(parts[0], "base64url"));
    decipher.setAAD(Buffer.from(state)); decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    const data = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[1], "base64url")), decipher.final()]).toString("utf8")) as Intent;
    if (data.state !== state || !TOKEN_RE.test(data.verifier) || !TOKEN_RE.test(data.nonce) || !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now || data.expiresAt > now + STATE_MS || typeof data.callbackUrl !== "string" || typeof data.clientId !== "string") return null;
    return data;
  } catch { return null; }
}
function readBrowserIntents(raw: string | undefined, secret: string, now: number, legacyState?: string): Intent[] {
  if (!raw || raw.length > 4096) return [];
  if (!raw.startsWith("v2.")) {
    // Keep already-issued single-intent callbacks valid during deployment. A new
    // start cannot recover their encrypted state and replaces only that format.
    const intent = legacyState ? decryptIntent(raw, legacyState, secret, now) : null;
    return intent ? [intent] : [];
  }
  try {
    const parts = raw.slice(3).split(".");
    if (parts.length !== 3) return [];
    const decipher = createDecipheriv("aes-256-gcm", key(secret, "state"), Buffer.from(parts[0], "base64url"));
    decipher.setAAD(Buffer.from("claims-google-browser-intents-v2")); decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
    const data: unknown = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[1], "base64url")), decipher.final()]).toString("utf8"));
    if (!Array.isArray(data) || data.length === 0 || data.length > MAX_BROWSER_INTENTS) return [];
    const states = new Set<string>();
    for (const intent of data) {
      if (!intent || !isClaimsGoogleState(intent.state) || states.has(intent.state) || !TOKEN_RE.test(intent.verifier) || !TOKEN_RE.test(intent.nonce)
        || !Number.isSafeInteger(intent.expiresAt) || intent.expiresAt > now + STATE_MS || typeof intent.callbackUrl !== "string" || typeof intent.clientId !== "string") return [];
      states.add(intent.state);
    }
    return data.filter(intent => intent.expiresAt > now) as Intent[];
  } catch { return []; }
}
export function isClaimsGoogleState(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("claims1.") && TOKEN_RE.test(value.slice(8));
}
function defaultRepo(): ClaimsGoogleAuthRepo {
  return {
    async transaction(fn) {
      const db = await getDb();
      if (!db) throw new Error("Identity storage unavailable");
      return db.transaction(async tx => fn({
        async findUsersByEmail(email) { return tx.select().from(users).where(sql`LOWER(TRIM(${users.email})) = ${email}`).limit(2).for("update"); },
        async findPendingByEmail(email) { return tx.select().from(preAuthorizations).where(sql`LOWER(TRIM(${preAuthorizations.email})) = ${email}`).limit(2).for("update"); },
        async findUsersByOpenId(openId) { return tx.select().from(users).where(eq(users.openId, openId)).limit(2).for("update"); },
        async getHandler(id) { return (await tx.select().from(handlers).where(eq(handlers.id, id)).limit(1).for("update"))[0]; },
        async createApprovedUser(values, now) {
          const [inserted] = await tx.insert(users).values({ ...values, loginMethod: "google", createdAt: now, updatedAt: now, lastSignedIn: now }).$returningId();
          const [user] = await tx.select().from(users).where(eq(users.openId, values.openId)).limit(1).for("update");
          if (!inserted || !user || user.id !== inserted.id) throw new Error("Account creation failed");
          return user;
        },
        async applyApprovedFields(user, pending) {
          const fields = approvedFields(user, pending);
          if (fields.role !== user.role || fields.name !== user.name || fields.handlerProfileId !== user.handlerProfileId) {
            await tx.update(users).set(fields).where(and(eq(users.id, user.id), eq(users.openId, user.openId)));
          }
          return { ...user, ...fields };
        },
        async grantClaimsAccess(userId, now) {
          // Same semantics as grantClaimsAccess, but on this transaction: never
          // modify an existing company role, active flag, profile, or history.
          await tx.insert(avowWorkspaceMembers).values({ userId, claimsAccess: true, role: "none", active: true, createdAt: now, updatedAt: now })
            .onDuplicateKeyUpdate({ set: { claimsAccess: true, updatedAt: now } });
        },
        async consumePreAuthorization(pending) {
          const result = await tx.delete(preAuthorizations).where(and(eq(preAuthorizations.id, pending.id), eq(preAuthorizations.email, pending.email)));
          return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) === 1;
        },
        async getIdentity(sub) { return (await tx.select().from(avowGoogleIdentities).where(eq(avowGoogleIdentities.sub, sub)).limit(1).for("update"))[0]; },
        async findRelatedIdentities(userId, email) { return tx.select().from(avowGoogleIdentities).where(or(eq(avowGoogleIdentities.userId, userId), sql`LOWER(TRIM(${avowGoogleIdentities.email})) = ${email}`)).limit(2).for("update"); },
        async isAdmitted(user, ownerOpenId) {
          const [member] = await tx.select().from(avowWorkspaceMembers).where(eq(avowWorkspaceMembers.userId, user.id)).limit(1).for("update");
          // Workspace active/role are not Claims grants. Only its separate bit or
          // the existing configured owner admits native Claims users.
          if (!(ownerOpenId && user.openId === ownerOpenId) && member?.claimsAccess !== true) return false;
          if (user.handlerProfileId !== null) {
            const [handler] = await tx.select().from(handlers).where(eq(handlers.id, user.handlerProfileId)).limit(1).for("update");
            if (!handlerMatches(handler, normalize(user.email ?? ""), user.name)) return false;
          }
          return true;
        },
        async linkIdentity(identity) {
          await tx.insert(avowGoogleIdentities).values({ sub: identity.sub, userId: identity.userId, email: identity.email, hd: identity.hd, createdAt: identity.now, lastSignedIn: identity.now });
        },
      }));
    },
    async saveState(stateHash, expiresAt) {
      const db = await getDb(); if (!db) throw new Error("Identity storage unavailable");
      await db.insert(avowGoogleStates).values({ stateHash, expiresAt });
    },
    async consumeState(stateHash, now) {
      const db = await getDb(); if (!db) throw new Error("Identity storage unavailable");
      const result = await db.update(avowGoogleStates).set({ consumedAt: now }).where(and(eq(avowGoogleStates.stateHash, stateHash), isNull(avowGoogleStates.consumedAt), gt(avowGoogleStates.expiresAt, now)));
      return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) === 1;
    },
  };
}
async function boundedTokenBody(response: globalThis.Response): Promise<string> {
  if (!response.body) throw new Error("Empty token response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64_000) throw new Error("Oversized token response");
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export function createClaimsGoogleAuth(input: ClaimsGoogleAuthDeps = {}) {
  const deps = { repo: defaultRepo(), fetcher: fetch, now: Date.now, cookieSecret: ENV.cookieSecret, appId: ENV.appId, ownerOpenId: ENV.ownerOpenId, ...input };
  const configuration = () => selectAvowGoogleConfiguration("legacy", input.environment ?? process.env);
  const configured = () => deps.cookieSecret.length >= 16 && !!deps.appId;
  const verifyGoogle = input.verifyJWT ?? (async (token: string, audience: string) => (await jwtVerify(token, GOOGLE_JWKS, { algorithms: ["RS256"], issuer: ["accounts.google.com", "https://accounts.google.com"], audience, currentDate: new Date(deps.now()) })).payload);
  const clearCookie = (_req: Request, res: Response) => {
    setCookie(res, CLAIMS_GOOGLE_SESSION_COOKIE, "", 0);
    setCookie(res, STATE_COOKIE, "", 0);
  };
  function noStore(res: Response) { res.setHeader("Cache-Control", "private, no-store"); res.setHeader("Referrer-Policy", "no-referrer"); }
  function reject(res: Response, reason: "invalid" | "denied" | "account_conflict") { res.redirect(302, `/?claimsGoogleError=${reason}`); return true; }
  async function begin(req: Request, res: Response) {
    noStore(res);
    const host = startHost(req);
    if (host === "invalid") { res.status(400).json({ error: "Google sign-in must start on Claims Desk." }); return; }
    if (host === "redirect") { res.redirect(302, CANONICAL_START); return; }
    const selected = configuration();
    if (!selected || !configured()) { res.status(503).json({ error: "Google sign-in is not configured." }); return; }
    try {
      const intent: Intent = { state: `claims1.${random()}`, verifier: random(), nonce: random(), expiresAt: deps.now() + STATE_MS, callbackUrl: selected.callbackUrl, clientId: selected.clientId };
      // Sequential tab starts retain bounded independent intents. Simultaneous
      // Set-Cookie responses can still race; persisted single-use state is always
      // authoritative, and losing a browser intent must deny rather than bypass.
      const existing = readBrowserIntents(cookieValue(req, STATE_COOKIE), deps.cookieSecret, deps.now())
        .filter(row => row.clientId === selected.clientId && row.callbackUrl === selected.callbackUrl).slice(-(MAX_BROWSER_INTENTS - 1));
      await deps.repo.saveState(hash(intent.state), intent.expiresAt);
      setCookie(res, STATE_COOKIE, encryptBrowserIntents([...existing, intent], deps.cookieSecret), STATE_MS / 1000);
      const params = new URLSearchParams({ client_id: selected.clientId, redirect_uri: selected.callbackUrl, response_type: "code", scope: "openid email profile", state: intent.state, nonce: intent.nonce, code_challenge: createHash("sha256").update(intent.verifier).digest("base64url"), code_challenge_method: "S256", access_type: "online", include_granted_scopes: "false", prompt: "select_account", hd: "*" });
      res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params}`);
    } catch { res.status(503).json({ error: "Google sign-in could not be started. Try again shortly." }); }
  }
  async function resolveExisting(tx: ClaimsGoogleRepoTx, session: Identity, openId?: string, link = false): Promise<User> {
    // Even known subjects must still have exactly one authoritative email match.
    const matches = await tx.findUsersByEmail(session.email);
    if (matches.length > 1) throw new ClaimsAccountConflict();
    const candidate = matches.length === 1 ? matches[0] : undefined;
    if (!candidate || normalize(candidate.email ?? "") !== session.email || !Number.isSafeInteger(candidate.id) || candidate.id <= 0 || !candidate.openId || candidate.openId.startsWith("cron_") || (openId !== undefined && candidate.openId !== openId) || (session.userId !== 0 && candidate.id !== session.userId)) throw new Error("Invalid account");
    const identity = await tx.getIdentity(session.sub);
    const related = await tx.findRelatedIdentities(candidate.id, session.email);
    const matchesBinding = (identity: Identity) => identity.sub === session.sub && identity.userId === candidate.id && identity.email === session.email && identity.hd === session.hd;
    if ((identity && (!matchesBinding(identity) || related.length !== 1)) || related.some(row => !matchesBinding(row)) || (!link && !identity)) throw new Error("Identity conflict");
    if (!(await tx.isAdmitted(candidate, deps.ownerOpenId))) throw new Error("Admission required");
    if (!identity) {
      if (!link || related.length !== 0) throw new Error("Identity required");
      // Without a pending Settings approval this path only links an already
      // admitted local account; company-domain proof alone cannot grant access.
      await tx.linkIdentity({ ...session, userId: candidate.id, now: new Date(deps.now()) });
    }
    return candidate;
  }
  async function resolveCallback(tx: ClaimsGoogleRepoTx, session: Identity): Promise<User> {
    // Lock the exact pending email FIRST: competing callbacks serialize before
    // an absent local user can be created. Only trusted Settings writes this table.
    const pendingRows = await tx.findPendingByEmail(session.email);
    if (pendingRows.length === 0) return resolveExisting(tx, session, undefined, true);
    if (pendingRows.length !== 1) throw new Error("Ambiguous approval");
    const pending = pendingRows[0], matches = await tx.findUsersByEmail(session.email);
    if (matches.length > 1) throw new ClaimsAccountConflict();
    if (!Number.isSafeInteger(pending.id) || pending.id <= 0 || normalize(pending.email) !== session.email || !["user", "admin"].includes(pending.role)
      || (pending.name !== null && (typeof pending.name !== "string" || pending.name.length > 128))
      || (pending.handlerProfileId !== null && (!Number.isSafeInteger(pending.handlerProfileId) || pending.handlerProfileId <= 0)) || matches.length > 1) throw new Error("Invalid approval");
    let candidate = matches[0];
    if (candidate && (normalize(candidate.email ?? "") !== session.email || !Number.isSafeInteger(candidate.id) || candidate.id <= 0 || !candidate.openId || candidate.openId.startsWith("cron_"))) throw new Error("Invalid account");
    const identity = await tx.getIdentity(session.sub), related = await tx.findRelatedIdentities(candidate?.id ?? 0, session.email);
    const matchesBinding = (row: Identity) => !!candidate && row.sub === session.sub && row.userId === candidate.id && row.email === session.email && row.hd === session.hd;
    if ((identity && (!matchesBinding(identity) || related.length !== 1)) || related.some(row => !matchesBinding(row))) throw new Error("Identity conflict");
    const fields = approvedFields(candidate, pending);
    if (fields.handlerProfileId !== null && !handlerMatches(await tx.getHandler(fields.handlerProfileId), session.email, fields.name)) throw new Error("Handler conflict");
    if (!candidate) {
      const openId = nativeOpenId(session.sub);
      if ((await tx.findUsersByOpenId(openId)).length !== 0) throw new Error("OpenID conflict");
      candidate = await tx.createApprovedUser({ openId, email: session.email, ...fields }, new Date(deps.now()));
    } else {
      // Preserve the existing ID/OpenID and history; only live approval fields
      // may intentionally change the local role/name/optional handler.
      candidate = await tx.applyApprovedFields(candidate, pending);
    }
    await tx.grantClaimsAccess(candidate.id, deps.now());
    if (!identity) await tx.linkIdentity({ ...session, userId: candidate.id, now: new Date(deps.now()) });
    if (!(await tx.consumePreAuthorization(pending))) throw new Error("Approval already consumed");
    // Read the actual rows back under the same transaction before issuing any
    // credential. Any mismatch, failed link/grant/CAS/signing rolls everything back.
    const verified = await resolveExisting(tx, { ...session, userId: candidate.id }, candidate.openId);
    if (verified.role !== fields.role || verified.name !== fields.name || verified.handlerProfileId !== fields.handlerProfileId) throw new Error("Approval was not applied");
    return verified;
  }
  async function finish(req: Request, res: Response) {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!state.startsWith("claims1.")) return false;
    noStore(res);
    if (!isClaimsGoogleState(state) || !configured() || startHost(req) !== "canonical") return reject(res, "invalid");
    try {
      const intents = readBrowserIntents(cookieValue(req, STATE_COOKIE), deps.cookieSecret, deps.now(), state);
      const intent = intents.find(row => row.state === state), selected = configuration();
      if (!intent || !selected || intent.clientId !== selected.clientId || intent.callbackUrl !== selected.callbackUrl) return reject(res, "invalid");
      // Only a matched, authenticated browser intent can remove itself. Stale or
      // attacker callbacks must not erase another tab's in-progress sign-in.
      const remaining = intents.filter(row => row.state !== state);
      setCookie(res, STATE_COOKIE, remaining.length ? encryptBrowserIntents(remaining, deps.cookieSecret) : "", remaining.length ? STATE_MS / 1000 : 0);
      if (!(await deps.repo.consumeState(hash(state), deps.now()))) return reject(res, "invalid");
      if (req.query.error !== undefined) return reject(res, "denied");
      const code = typeof req.query.code === "string" && req.query.code.length <= 4096 ? req.query.code : "";
      if (!code) return reject(res, "invalid");
      const response = await deps.fetcher("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: selected.clientId, client_secret: selected.clientSecret, redirect_uri: selected.callbackUrl, grant_type: "authorization_code", code_verifier: intent.verifier }), redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) { await response.body?.cancel(); return reject(res, "invalid"); }
      const body = JSON.parse(await boundedTokenBody(response)) as { id_token?: unknown };
      if (typeof body.id_token !== "string" || !body.id_token || body.id_token.length > 16_384) return reject(res, "invalid");
      const claims = await verifyGoogle(body.id_token, selected.clientId), email = companyEmail(claims.email), now = deps.now(), seconds = Math.floor(now / 1000);
      if (!["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss)) || claims.aud !== selected.clientId || (claims.azp !== undefined && claims.azp !== selected.clientId) || typeof claims.sub !== "string" || !SUBJECT_RE.test(claims.sub) || !email || claims.email_verified !== true || typeof claims.hd !== "string" || !DOMAINS.has(claims.hd) || claims.nonce !== intent.nonce || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp) || Number(claims.iat) <= 0 || Number(claims.iat) > seconds + 60 || Number(claims.iat) < seconds - 7200 || Number(claims.exp) <= seconds || Number(claims.exp) <= Number(claims.iat) || Number(claims.exp) - Number(claims.iat) > 7200 || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || Number(claims.nbf) > seconds))) return reject(res, "invalid");
      const identity: Identity = { sub: claims.sub, userId: 0, email, hd: claims.hd };
      const session = await deps.repo.transaction(async tx => {
        const user = await resolveCallback(tx, identity);
        return new SignJWT({ appId: deps.appId, realm: REALM, userId: user.id, openId: user.openId, email, hd: claims.hd }).setSubject(claims.sub!).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer(ISSUER).setAudience(deps.appId).setIssuedAt(seconds).setExpirationTime(seconds + SESSION_SECONDS).sign(key(deps.cookieSecret, "session"));
      });
      setCookie(res, CLAIMS_GOOGLE_SESSION_COOKIE, session, SESSION_SECONDS);
      res.redirect(302, "/"); return true;
    } catch (error) { return reject(res, error instanceof ClaimsAccountConflict ? "account_conflict" : "invalid"); }
  }
  const requestSessions = new WeakMap<Request, Promise<User | null>>();
  async function readSession(req: Request): Promise<User | null> {
    const token = cookieValue(req, CLAIMS_GOOGLE_SESSION_COOKIE);
    if (!token || token.length > 16_384 || !configured()) return null;
    try {
      const now = Math.floor(deps.now() / 1000);
      const { payload: p } = await jwtVerify(token, key(deps.cookieSecret, "session"), { algorithms: ["HS256"], issuer: ISSUER, audience: deps.appId, currentDate: new Date(deps.now()) });
      if (p.appId !== deps.appId || p.aud !== deps.appId || p.realm !== REALM || !Number.isSafeInteger(p.userId) || Number(p.userId) <= 0 || typeof p.openId !== "string" || typeof p.sub !== "string" || !SUBJECT_RE.test(p.sub) || typeof p.hd !== "string" || !DOMAINS.has(p.hd) || companyEmail(p.email) !== p.email || !Number.isSafeInteger(p.iat) || !Number.isSafeInteger(p.exp) || Number(p.iat) <= 0 || Number(p.iat) > now || Number(p.exp) <= now || Number(p.exp) <= Number(p.iat) || Number(p.exp) - Number(p.iat) > SESSION_SECONDS || (p.nbf !== undefined && (!Number.isSafeInteger(p.nbf) || Number(p.nbf) > now))) return null;
      const identity: SessionIdentity = { userId: Number(p.userId), openId: p.openId, sub: p.sub, email: String(p.email), hd: p.hd };
      return await deps.repo.transaction(tx => resolveExisting(tx, identity, identity.openId));
    } catch { return null; }
  }
  function authenticateClaimsGoogleRequest(req: Request): Promise<User | null> {
    let pending = requestSessions.get(req);
    if (!pending) { pending = readSession(req); requestSessions.set(req, pending); }
    return pending;
  }
  return { begin, finish, authenticateClaimsGoogleRequest, clearCookie };
}
const defaultAuth = createClaimsGoogleAuth();
export const beginClaimsGoogle = defaultAuth.begin;
export const finishClaimsGoogle = defaultAuth.finish;
export const authenticateClaimsGoogleRequest = defaultAuth.authenticateClaimsGoogleRequest;
export const clearClaimsGoogleSessionCookie = defaultAuth.clearCookie;
