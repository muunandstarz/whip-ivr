import express, { type Express, type Request, type Response } from "express";
import { parse as parseCookie } from "cookie";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { users } from "../drizzle/schema";
import { avowGoogleIdentities, avowGoogleStates } from "../drizzle/avowGoogleSchema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { authenticateAvowGoogleRequest, type GoogleWorkspaceUser } from "./avowGoogleAuth";
import { assertAvowSameOrigin } from "./avowprintApi";
import { MAX_FILE_BYTES } from "./avowprintService";
import {
  AVOW_DRIVE_CALLBACK, AVOW_DRIVE_ORIGIN, AVOW_DRIVE_FILENAME_HEADER,
  AVOW_DRIVE_FILE_MIMES, avowDriveRoutes,
  type AvowDrivePickerToken, type AvowDriveReadiness,
} from "../shared/avowWorkspaceDrive";

const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const FILE_ENDPOINT = "https://www.googleapis.com/drive/v3/files/";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"), { timeoutDuration: 5_000 });
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const LEGACY_ORIGIN = "https://whipclaimsivr.com";
const LEGACY_CALLBACK = `${LEGACY_ORIGIN}/api/avowprint/drive/callback`;
const SCOPE = `openid email profile ${DRIVE_SCOPE}`;
const STATE_MS = 10 * 60 * 1000;
const ACCESS_MS = 60 * 60 * 1000;
const EXPORT_BYTES = 10 * 1024 * 1024;
const GOOGLE_DOC = "application/vnd.google-apps.document";
const RANDOM_RE = /^[A-Za-z0-9_-]{43}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{1,200}$/;
const SUB_RE = /^[\x21-\x7e]{1,255}$/;
const DOMAINS = new Set(["drivewhip.com", "drivewhip.page"]);
export const AVOW_DRIVE_STATE_COOKIE = "__Host-avow_drive_state";
export const AVOW_DRIVE_ACCESS_COOKIE = "__Host-avow_drive_access";

export type AvowDriveBinding = { userId: number; openId: string; email: string; sub: string; hd: string };
export type AvowDriveRepository = {
  /** Read the existing unique avowGoogleIdentities binding, never create/link identities. */
  readBinding(user: GoogleWorkspaceUser): Promise<AvowDriveBinding | undefined>;
  saveState(stateHash: string, expiresAt: number): Promise<void>;
  /** Atomically mark an existing, unconsumed, unexpired avowGoogleStates row used. */
  consumeState(stateHash: string, now: number): Promise<boolean>;
};
export type AvowWorkspaceDriveDependencies = {
  authenticate(req: Request): Promise<GoogleWorkspaceUser | null>;
  repo: AvowDriveRepository;
  fetcher: typeof fetch;
  verifyJWT(token: string, audience: string): Promise<JWTPayload>;
  now(): number;
  cookieSecret: string;
  environment: Record<string, string | undefined>;
};
type Configuration = { clientId: string; clientSecret: string; apiKey: string; appId: string };
type Bound = { binding: AvowDriveBinding; clientId: string; callback: string; origin: string; issuedAt: number; expiresAt: number };
type Intent = Bound & { state: string; verifier: string; nonce: string };
type Access = Bound & { accessToken: string };
class DriveError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
function fail(status: number, code: string, message: string): never { throw new DriveError(status, code, message); }
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const normalized = (value: string) => value.trim().toLowerCase();

function defaultRepo(): AvowDriveRepository {
  return {
    async readBinding(user) {
      const db = await getDb();
      if (!db) throw new Error("Identity storage unavailable");
      const [row] = await db.select({ identity: avowGoogleIdentities, openId: users.openId, email: users.email })
        .from(avowGoogleIdentities).innerJoin(users, eq(users.id, avowGoogleIdentities.userId))
        .where(and(eq(users.id, user.id), eq(users.openId, user.openId))).limit(1);
      if (!row || normalized(row.email ?? "") !== normalized(user.email ?? "")) return undefined;
      return { userId: row.identity.userId, openId: row.openId, email: row.identity.email, sub: row.identity.sub, hd: row.identity.hd };
    },
    async saveState(stateHash, expiresAt) {
      const db = await getDb(); if (!db) throw new Error("State storage unavailable");
      await db.insert(avowGoogleStates).values({ stateHash, expiresAt });
    },
    async consumeState(stateHash, now) {
      const db = await getDb(); if (!db) throw new Error("State storage unavailable");
      const result = await db.update(avowGoogleStates).set({ consumedAt: now })
        .where(and(eq(avowGoogleStates.stateHash, stateHash), isNull(avowGoogleStates.consumedAt), gt(avowGoogleStates.expiresAt, now)));
      return Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0) === 1;
    },
  };
}

/** Atomic dedicated credentials only: no rental/Gmail/Manus credential fallback. */
function configuration(env: Record<string, string | undefined>, secret: string): Configuration | null {
  const clientId = env.AVOW_GOOGLE_CLIENT_ID;
  const clientSecret = env.AVOW_GOOGLE_CLIENT_SECRET;
  const apiKey = env.AVOW_GOOGLE_PICKER_API_KEY;
  const appId = env.AVOW_GOOGLE_PROJECT_NUMBER;
  if (secret.length < 16 || typeof clientId !== "string" || clientId.length > 512 ||
      !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId) ||
      typeof clientSecret !== "string" || !/^[A-Za-z0-9_-]{1,512}$/.test(clientSecret) ||
      typeof apiKey !== "string" || !/^[A-Za-z0-9_-]{20,256}$/.test(apiKey) ||
      typeof appId !== "string" || !/^[1-9][0-9]{0,19}$/.test(appId)) return null;
  // A numeric web-client project prefix must agree with Picker's Cloud project.
  const projectPrefix = clientId.match(/^([0-9]+)-/);
  if (projectPrefix && projectPrefix[1] !== appId) return null;
  return { clientId, clientSecret, apiKey, appId };
}
function cookie(req: Request, name: string): string | undefined {
  try { return parseCookie(req.headers.cookie ?? "")[name]; } catch { return undefined; }
}
function setCookie(res: Response, name: string, value: string, maxAge: number) {
  const header = `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=None${maxAge === 0 ? "; Expires=Thu, 01 Jan 1970 00:00:00 GMT" : ""}`;
  if (Buffer.byteLength(header) > 4096) fail(502, "PROVIDER_ERROR", "Google Drive connection could not be completed.");
  res.append("Set-Cookie", header);
}
function clearAccess(res: Response) { setCookie(res, AVOW_DRIVE_ACCESS_COOKIE, "", 0); }
function clearState(res: Response) { setCookie(res, AVOW_DRIVE_STATE_COOKIE, "", 0); }
/** Optional company signout hook. Does not touch BASIC login, Claims, or rental Gmail cookies. */
export function clearAvowWorkspaceDriveCookies(res: Response) { clearAccess(res); clearState(res); }
function key(secret: string, purpose: "state" | "access") {
  return Buffer.from(hkdfSync("sha256", Buffer.from(secret), Buffer.from("avow-company-drive-v1"), Buffer.from(purpose), 32));
}
function seal(data: Intent | Access, secret: string, purpose: "state" | "access"): string {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key(secret, purpose), iv);
  cipher.setAAD(Buffer.from(`avow-drive:${purpose}:${AVOW_DRIVE_ORIGIN}`));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${ciphertext.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}
function unseal<T>(raw: string | undefined, secret: string, purpose: "state" | "access"): T | null {
  if (!raw || raw.length > 4096 || secret.length < 16) return null;
  try {
    const parts = raw.split(".");
    if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null;
    const iv = Buffer.from(parts[0], "base64url"); const tag = Buffer.from(parts[2], "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key(secret, purpose), iv);
    decipher.setAAD(Buffer.from(`avow-drive:${purpose}:${AVOW_DRIVE_ORIGIN}`)); decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[1], "base64url")), decipher.final()]).toString("utf8")) as T;
  } catch { return null; }
}
function sameBinding(a: AvowDriveBinding | undefined, b: AvowDriveBinding): boolean {
  return !!a && a.userId === b.userId && a.openId === b.openId && a.email === b.email && a.sub === b.sub && a.hd === b.hd;
}
function callbackFor(origin: unknown, env: Record<string, string | undefined>): string | null {
  if (origin === AVOW_DRIVE_ORIGIN) return AVOW_DRIVE_CALLBACK;
  if (origin === LEGACY_ORIGIN && env.AVOW_GOOGLE_DRIVE_LEGACY_CALLBACK === LEGACY_CALLBACK) return LEGACY_CALLBACK;
  return null;
}
function validBound(data: Bound | null, binding: AvowDriveBinding, cfg: Configuration, now: number, maxMs: number, env: Record<string, string | undefined>, expectedOrigin?: string): boolean {
  return !!data && sameBinding(data.binding, binding) && data.clientId === cfg.clientId &&
    callbackFor(data.origin, env) === data.callback && (!expectedOrigin || data.origin === expectedOrigin) &&
    Number.isSafeInteger(data.issuedAt) && data.issuedAt <= now && Number.isSafeInteger(data.expiresAt) &&
    data.expiresAt > now && data.expiresAt > data.issuedAt && data.expiresAt - data.issuedAt <= maxMs;
}
function privateHeaders(res: Response) {
  res.set({ "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Vary": "Cookie, Origin" });
}
function errorResponse(res: Response, error: unknown) {
  if (error instanceof DriveError) { res.status(error.status).json({ error: error.code, message: error.message }); return; }
  res.status(502).json({ error: "PROVIDER_ERROR", message: "Google Drive could not complete this request. No file was uploaded or sent." });
}
function companyBrowser(req: Request, mutation: boolean, env: Record<string, string | undefined>): string {
  if (Object.keys(req.headers).some(name => name.toLowerCase() === "x-impersonate-handler-id")) fail(403, "FORBIDDEN", "Exit Handler View before using company Drive import.");
  if (mutation) {
    try { assertAvowSameOrigin(req); } catch { fail(403, "FORBIDDEN", "A same-origin company browser request is required."); }
    if (!callbackFor(req.headers.origin, env)) fail(403, "FORBIDDEN", "A same-origin company browser request is required.");
    return req.headers.origin!;
  }
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none") fail(403, "FORBIDDEN", "A same-origin company browser request is required.");
  if (callbackFor(req.headers.origin, env) || req.headers.origin === LEGACY_ORIGIN) return req.headers.origin!;
  if (req.headers.origin !== undefined) fail(403, "FORBIDDEN", "A same-origin company browser request is required.");
  // GET fetches may omit Origin; their browser Referer must be the fixed company site.
  try { if (typeof req.headers.referer === "string") { const origin = new URL(req.headers.referer).origin; if (callbackFor(origin, env) || origin === LEGACY_ORIGIN) return origin; } } catch { /* deny below */ }
  fail(403, "FORBIDDEN", "A same-origin company browser request is required.");
}
function emptyBody(req: Request) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length !== 0 || Object.keys(req.query).length !== 0) fail(400, "BAD_REQUEST", "An empty JSON object is required.");
}
/** Bounded DURING streaming, including chunked bodies and dishonest/missing Content-Length. */
async function readBounded(response: globalThis.Response, limit: number): Promise<Buffer> {
  const declared = response.headers.get("content-length");
  if (declared !== null && (!/^[0-9]+$/.test(declared) || !Number.isSafeInteger(Number(declared)) || Number(declared) > limit)) {
    await response.body?.cancel().catch(() => undefined);
    fail(413, "FILE_LIMIT", "The selected file exceeds the allowed import size.");
  }
  if (!response.body) fail(502, "PROVIDER_ERROR", "Google Drive returned no file content.");
  const reader = response.body.getReader(); const chunks: Buffer[] = []; let size = 0;
  try {
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) fail(413, "FILE_LIMIT", "The selected file exceeds the allowed import size.");
      chunks.push(Buffer.from(chunk.value));
    }
    return Buffer.concat(chunks, size);
  } catch (error) { chunks.length = 0; await reader.cancel().catch(() => undefined); throw error; }
  finally { reader.releaseLock(); }
}
async function jsonBounded(response: globalThis.Response): Promise<Record<string, unknown>> {
  const body: unknown = JSON.parse((await readBounded(response, 64 * 1024)).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(502, "PROVIDER_ERROR", "Google Drive returned an invalid response.");
  return body as Record<string, unknown>;
}
function exactGrantedScope(scope: unknown): boolean {
  if (typeof scope !== "string" || scope.length > 1024) return false;
  const allowed = new Set(["openid", "email", "profile", DRIVE_SCOPE, "https://www.googleapis.com/auth/userinfo.email", "https://www.googleapis.com/auth/userinfo.profile"]);
  const scopes = scope.split(/\s+/).filter(Boolean);
  return scopes.includes(DRIVE_SCOPE) && scopes.includes("openid") && scopes.every(item => allowed.has(item));
}
function safeFilename(name: string, mime: string): string {
  const extension = mime === "application/pdf" ? ".pdf" : mime === "image/png" ? ".png" : mime === "image/jpeg" ? ".jpg" : ".docx";
  const base = name.replace(/[^a-zA-Z0-9._ -]/g, "_").replace(/^\.+/, "").trim().slice(0, 180) || "document";
  return base.toLowerCase().endsWith(extension) || (mime === "image/jpeg" && base.toLowerCase().endsWith(".jpeg")) ? base : `${base}${extension}`;
}

/** Register only the explicit company Drive import surface. No list/create/write/refresh APIs. */
export function registerAvowWorkspaceDriveApi(app: Express, overrides: Partial<AvowWorkspaceDriveDependencies> = {}) {
  const deps: AvowWorkspaceDriveDependencies = {
    authenticate: authenticateAvowGoogleRequest, repo: defaultRepo(), fetcher: fetch,
    verifyJWT: async (token, audience) => (await jwtVerify(token, GOOGLE_JWKS, { algorithms: ["RS256"], issuer: ["accounts.google.com", "https://accounts.google.com"], audience, currentDate: new Date(deps.now()) })).payload,
    now: Date.now, cookieSecret: ENV.cookieSecret, environment: process.env, ...overrides,
  };
  const getConfiguration = () => configuration(deps.environment, deps.cookieSecret);
  async function current(req: Request, res: Response): Promise<AvowDriveBinding> {
    if (Object.keys(req.headers).some(name => name.toLowerCase() === "x-impersonate-handler-id")) fail(403, "FORBIDDEN", "Exit Handler View before using company Drive import.");
    const user = await deps.authenticate(req).catch(() => null);
    if (!user || user.avowGoogleVerified !== true || !Number.isSafeInteger(user.id) || user.id <= 0 ||
        typeof user.openId !== "string" || !user.openId || user.openId.length > 255 ||
        typeof user.email !== "string" || user.email.length > 320 ||
        (user as GoogleWorkspaceUser & { isImpersonating?: boolean; handlerProfileId?: number | null }).isImpersonating ||
        (user as GoogleWorkspaceUser & { handlerProfileId?: number | null }).handlerProfileId != null) {
      clearAccess(res); clearState(res); fail(401, "UNAUTHORIZED", "Sign in with your verified company Google account.");
    }
    const binding = await deps.repo.readBinding(user);
    if (!binding || binding.userId !== user.id || binding.openId !== user.openId ||
        binding.email !== normalized(user.email) || !/^[^\s@]+@(drivewhip\.com|drivewhip\.page)$/.test(binding.email) ||
        typeof binding.hd !== "string" || !DOMAINS.has(binding.hd) || typeof binding.sub !== "string" || !SUB_RE.test(binding.sub)) {
      clearAccess(res); clearState(res); fail(403, "IDENTITY_MISMATCH", "Your verified company identity must match the connected Google account.");
    }
    return binding;
  }
  function connected(req: Request, res: Response, binding: AvowDriveBinding, cfg: Configuration): Access | null {
    const data = unseal<Access>(cookie(req, AVOW_DRIVE_ACCESS_COOKIE), deps.cookieSecret, "access");
    const origin = companyBrowser(req, req.method === "POST", deps.environment);
    if (!validBound(data, binding, cfg, deps.now(), ACCESS_MS, deps.environment, origin) || typeof data?.accessToken !== "string" || !/^[\x21-\x7e]{1,2800}$/.test(data.accessToken)) {
      if (cookie(req, AVOW_DRIVE_ACCESS_COOKIE)) clearAccess(res);
      return null;
    }
    return data;
  }
  async function provider(url: string, token: string): Promise<globalThis.Response> {
    const response = await deps.fetcher(url, { method: "GET", headers: { Authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(30_000) });
    if (!response.ok) { await response.body?.cancel().catch(() => undefined); fail(response.status === 401 ? 401 : 502, response.status === 401 ? "CONNECT_REQUIRED" : "PROVIDER_ERROR", "Google Drive could not download this selected file. Reconnect or choose another file."); }
    return response;
  }
  const json = express.json({ limit: "2kb", strict: true, type: "application/json" });
  // Parse only after checking origin and current real company identity.
  function mutation(route: string, handler: (req: Request, res: Response, binding: AvowDriveBinding) => Promise<void>) {
    app.post(route, async (req, res) => {
      privateHeaders(res);
      try {
        companyBrowser(req, true, deps.environment); const binding = await current(req, res);
        if (!req.is("application/json")) fail(400, "BAD_REQUEST", "A JSON request is required.");
        const length = req.headers["content-length"];
        if (length && (!/^[0-9]+$/.test(length) || Number(length) > 2048)) fail(413, "BAD_REQUEST", "The request is too large.");
        await new Promise<void>((resolve, reject) => json(req, res, err => err ? reject(new DriveError(400, "BAD_REQUEST", "Invalid or oversized JSON request.")) : resolve()));
        // Existing deployments may register a global JSON parser before this helper.
        // Retain the narrow DTO bound even when that parser already consumed a chunked body.
        if (Buffer.byteLength(JSON.stringify(req.body) ?? "") > 2048) fail(413, "BAD_REQUEST", "The request is too large.");
        await handler(req, res, binding);
      } catch (error) { if (error instanceof DriveError && error.code === "CONNECT_REQUIRED") clearAccess(res); errorResponse(res, error); }
    });
  }
  app.get(avowDriveRoutes.readiness, async (req, res) => {
    privateHeaders(res);
    try {
      const origin = companyBrowser(req, false, deps.environment); const binding = await current(req, res);
      const cfg = callbackFor(origin, deps.environment) ? getConfiguration() : null;
      if (!cfg) { clearAccess(res); res.json({ configured: false, connected: false, reason: "configuration_required" } satisfies AvowDriveReadiness); return; }
      const access = connected(req, res, binding, cfg);
      res.json({ configured: true, connected: !!access, ...(!access ? { reason: "connect_required" as const } : {}) } satisfies AvowDriveReadiness);
    } catch (error) { errorResponse(res, error); }
  });
  mutation(avowDriveRoutes.start, async (req, res, binding) => {
    emptyBody(req); const cfg = getConfiguration();
    if (!cfg) { clearAccess(res); fail(503, "CONFIGURATION_REQUIRED", "Dedicated company Google Drive and Picker configuration is required."); }
    const now = deps.now();
    const origin = companyBrowser(req, true, deps.environment); const callback = callbackFor(origin, deps.environment)!;
    const intent: Intent = { binding, clientId: cfg.clientId, callback, origin, issuedAt: now, expiresAt: now + STATE_MS, state: `avowdrive1.${random()}`, verifier: random(), nonce: random() };
    const value = seal(intent, deps.cookieSecret, "state");
    await deps.repo.saveState(hash(intent.state), intent.expiresAt);
    clearAccess(res); setCookie(res, AVOW_DRIVE_STATE_COOKIE, value, STATE_MS / 1000);
    const params = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: callback, response_type: "code", scope: SCOPE, state: intent.state, nonce: intent.nonce, code_challenge: createHash("sha256").update(intent.verifier).digest("base64url"), code_challenge_method: "S256", access_type: "online", include_granted_scopes: "false", prompt: "consent select_account", login_hint: binding.email, hd: binding.hd });
    res.json({ authorizationUrl: `${AUTH_ENDPOINT}?${params}` });
  });
  app.get(avowDriveRoutes.callback, async (req, res) => {
    privateHeaders(res); const raw = cookie(req, AVOW_DRIVE_STATE_COOKIE); clearState(res);
    try {
      const binding = await current(req, res); const cfg = getConfiguration();
      const state = req.query.state;
      const intent = unseal<Intent>(raw, deps.cookieSecret, "state");
      if (!cfg || typeof state !== "string" || !state.startsWith("avowdrive1.") || !RANDOM_RE.test(state.slice(11)) ||
          !validBound(intent, binding, cfg, deps.now(), STATE_MS, deps.environment) || intent?.state !== state || !RANDOM_RE.test(intent.verifier) || !RANDOM_RE.test(intent.nonce)) fail(400, "INVALID_STATE", "Start a new company Drive connection.");
      // OAuth top-level GET normally has no Origin. An explicit Origin must still
      // be the encrypted initiating company origin, never a different browser site.
      if (req.headers.origin !== undefined && req.headers.origin !== intent.origin) fail(403, "FORBIDDEN", "Start a new company Drive connection.");
      // Browser/identity/client/callback validation and atomic SINGLE USE occur BEFORE code exchange.
      if (!(await deps.repo.consumeState(hash(state), deps.now()))) fail(400, "INVALID_STATE", "Start a new company Drive connection.");
      if (req.query.error !== undefined) fail(400, "CONSENT_DENIED", "Google Drive connection was not approved.");
      const code = req.query.code;
      if (typeof code !== "string" || !/^[\x21-\x7e]{1,4096}$/.test(code) || Object.keys(req.query).some(name => !["state", "code", "scope", "authuser", "prompt", "hd"].includes(name))) fail(400, "BAD_REQUEST", "Start a new company Drive connection.");
      const response = await deps.fetcher(TOKEN_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: intent.callback, grant_type: "authorization_code", code_verifier: intent.verifier }), redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!response.ok) { await response.body?.cancel().catch(() => undefined); fail(502, "PROVIDER_ERROR", "Google Drive connection could not be completed."); }
      const body = await jsonBounded(response);
      if (typeof body.id_token !== "string" || body.id_token.length > 16384 || typeof body.access_token !== "string" ||
          !/^[\x21-\x7e]{1,2800}$/.test(body.access_token) || body.token_type !== "Bearer" ||
          !Number.isInteger(body.expires_in) || Number(body.expires_in) <= 0 || !exactGrantedScope(body.scope)) fail(502, "PROVIDER_ERROR", "Google Drive connection could not be completed.");
      const claims = await deps.verifyJWT(body.id_token, cfg.clientId);
      const now = deps.now();
      if (!["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss)) || claims.aud !== cfg.clientId ||
          (claims.azp !== undefined && claims.azp !== cfg.clientId) || claims.sub !== binding.sub || claims.email_verified !== true ||
          typeof claims.email !== "string" || normalized(claims.email) !== binding.email || claims.hd !== binding.hd || !DOMAINS.has(String(claims.hd)) ||
          claims.nonce !== intent.nonce || !Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat) ||
          Number(claims.exp) * 1000 <= now || Number(claims.iat) * 1000 > now + 60_000 || Number(claims.iat) * 1000 < intent.issuedAt - 60_000) fail(403, "IDENTITY_MISMATCH", "Your verified company identity must match the connected Google account.");
      // No refresh_token is retained, even if the provider unexpectedly includes one.
      const expiresAt = Math.min(now + Number(body.expires_in) * 1000, now + ACCESS_MS, Number(claims.exp) * 1000);
      const access: Access = { binding, clientId: cfg.clientId, callback: intent.callback, origin: intent.origin, issuedAt: now, expiresAt, accessToken: body.access_token };
      // Re-read proof after provider I/O, so no changed identity binding is installed.
      if (!sameBinding(await current(req, res), binding)) fail(403, "IDENTITY_MISMATCH", "Your verified company identity must match the connected Google account.");
      const active = getConfiguration();
      if (!active || active.clientId !== cfg.clientId || active.clientSecret !== cfg.clientSecret || active.apiKey !== cfg.apiKey || active.appId !== cfg.appId || callbackFor(intent.origin, deps.environment) !== intent.callback) fail(503, "CONFIGURATION_REQUIRED", "Start a new company Drive connection.");
      setCookie(res, AVOW_DRIVE_ACCESS_COOKIE, seal(access, deps.cookieSecret, "access"), Math.floor((expiresAt - now) / 1000));
      res.redirect(302, `${intent.origin}/avowprint/workspace?drive=connected`);
    } catch {
      clearAccess(res);
      // Fixed redirect only. Never echo provider URLs, codes, tokens, or error descriptions.
      const rejected = unseal<Intent>(raw, deps.cookieSecret, "state");
      const origin = rejected && callbackFor(rejected.origin, deps.environment) === rejected.callback ? rejected.origin : AVOW_DRIVE_ORIGIN;
      res.redirect(302, `${origin}/avowprint/workspace?drive=error`);
    }
  });
  mutation(avowDriveRoutes.pickerToken, async (req, res, binding) => {
    emptyBody(req); const cfg = getConfiguration();
    if (!cfg) { clearAccess(res); fail(503, "CONFIGURATION_REQUIRED", "Dedicated company Google Drive and Picker configuration is required."); }
    const access = connected(req, res, binding, cfg);
    if (!access) fail(401, "CONNECT_REQUIRED", "Connect your company Google Drive account first.");
    res.json({ accessToken: access.accessToken, apiKey: cfg.apiKey, appId: cfg.appId, expiresAt: access.expiresAt } satisfies AvowDrivePickerToken);
  });
  mutation(avowDriveRoutes.download, async (req, res, binding) => {
    const input = req.body;
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 1 || typeof input.fileId !== "string" || !FILE_ID_RE.test(input.fileId) || Object.keys(req.query).length) fail(400, "BAD_REQUEST", "Only one bounded Google file ID is accepted.");
    const cfg = getConfiguration();
    if (!cfg) { clearAccess(res); fail(503, "CONFIGURATION_REQUIRED", "Dedicated company Google Drive and Picker configuration is required."); }
    const access = connected(req, res, binding, cfg);
    if (!access) fail(401, "CONNECT_REQUIRED", "Connect your company Google Drive account first.");
    const fileId: string = input.fileId;
    const metadataUrl = `${FILE_ENDPOINT}${fileId}?${new URLSearchParams({ fields: "id,name,mimeType,size,trashed,capabilities(canDownload)", supportsAllDrives: "true" })}`;
    const metadata = await jsonBounded(await provider(metadataUrl, access.accessToken));
    const capabilities = metadata.capabilities as { canDownload?: unknown } | undefined;
    if (metadata.id !== fileId || metadata.trashed !== false || !capabilities || capabilities.canDownload !== true || typeof metadata.name !== "string" || !metadata.name || metadata.name.length > 1024 || typeof metadata.mimeType !== "string" || !(AVOW_DRIVE_FILE_MIMES as readonly string[]).includes(metadata.mimeType)) fail(400, "UNSUPPORTED_FILE", "Choose a downloadable PDF, PNG, JPEG, DOCX or Google Docs document that is not trashed.");
    const nativeDoc = metadata.mimeType === GOOGLE_DOC;
    const limit = nativeDoc ? EXPORT_BYTES : metadata.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ? 20 * 1024 * 1024 : MAX_FILE_BYTES;
    let declaredSize: number | undefined;
    if (!nativeDoc) {
      if (typeof metadata.size !== "string" || !/^[0-9]+$/.test(metadata.size) || !Number.isSafeInteger(Number(metadata.size)) || Number(metadata.size) <= 0) fail(400, "UNSUPPORTED_FILE", "The selected file has an invalid size.");
      declaredSize = Number(metadata.size);
      if (declaredSize > limit) fail(413, "FILE_LIMIT", "The selected file exceeds the allowed import size.");
    }
    const url = nativeDoc ? `${FILE_ENDPOINT}${fileId}/export?mimeType=application%2Fpdf` : `${FILE_ENDPOINT}${fileId}?alt=media&supportsAllDrives=true`;
    const response = await provider(url, access.accessToken);
    const mime = nativeDoc ? "application/pdf" : metadata.mimeType;
    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (contentType && contentType !== mime && contentType !== "application/octet-stream") { await response.body?.cancel().catch(() => undefined); fail(502, "PROVIDER_ERROR", "Google Drive returned an unexpected file type."); }
    const bytes = await readBounded(response, limit);
    if (!bytes.length || (declaredSize !== undefined && bytes.length !== declaredSize)) fail(502, "PROVIDER_ERROR", "Google Drive returned incomplete file content.");
    const actual = await current(req, res);
    const active = getConfiguration();
    if (!active || active.clientId !== cfg.clientId || active.clientSecret !== cfg.clientSecret || active.apiKey !== cfg.apiKey || active.appId !== cfg.appId || !sameBinding(actual, binding) || !connected(req, res, actual, active)) fail(401, "CONNECT_REQUIRED", "Reconnect your company Google Drive account.");
    if (res.destroyed) return;
    const filename = safeFilename(metadata.name, mime);
    res.set({ "Content-Type": mime, "Content-Length": String(bytes.length), "Content-Disposition": `attachment; filename="${filename}"`, [AVOW_DRIVE_FILENAME_HEADER]: encodeURIComponent(filename), "Content-Security-Policy": "default-src 'none'; sandbox" });
    res.status(200).end(bytes);
  });
  mutation(avowDriveRoutes.disconnect, async (req, res) => {
    emptyBody(req); clearAccess(res); clearState(res); res.json({ connected: false });
  });
}
