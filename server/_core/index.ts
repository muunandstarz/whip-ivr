import "dotenv/config";
import express, { type Express, type RequestHandler } from "express";
import { createServer } from "http";
import net from "net";
import { createHash, timingSafeEqual } from "node:crypto";
import multer from "multer";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { aircallRouter } from "../aircall";
import { startAircallSyncJob } from "../aircallSync";
import { scheduledLossIntakeSyncHandler } from "../lossIntakeScheduled";
import { scheduledLossIntakeDispatchHandler } from "../lossIntakeDispatchScheduled";
import { retiredLossIntakeHttpHandler } from "../lossIntakeRetirement";
import {
  SLACK_LOSS_INTAKE_PATH,
  slackLossIntakeEventsHandler,
} from "../lossIntakeSlackEvents";
import { dailyDigestHandler } from "../scheduled/dailyDigest";
import { weeklyQAPostHandler } from "../scheduled/weeklyQAPost";
import { dailyAnnouncementsHandler } from "../scheduled/dailyAnnouncements";
import { ticketDigestHandler } from "../scheduled/ticketDigest";
import {
  REMOTE_OPS_SLACK_PATH,
  remoteOpsSlackEventsHandler,
} from "../remoteOpsSlackEvents";
import { storagePut } from "../storage";
import { storageGetSignedUrl } from "../storage";
import { aggregateMedicalDemandUploads } from "../medicalDemandUploads";
import { medicalUploadContextSchema } from "../medicalDemandInput";
import { analyzeCarrierRebuttalUpload } from "../carrierRebuttalAnalysis";
import { registerInsuranceDirectDvApi } from "../insuranceDirectDvApi";
import { registerKlutchPolicyApi } from "../klutchPolicyApi";
import { registerRentalRemindersApi } from "../rentalRemindersApi";
import { registerAvowPrintApi, type AvowApiDependencies } from "../avowprintApi";
import { registerAvowPrintSigningApi } from "../avowprintSigningApi";
import { registerAvowWorkspaceDriveApi } from "../avowWorkspaceDrive";
import { avowprintSigningReminderHandler } from "../avowprintRemindersApi";
import { registerRentalHandoffApi } from "../rentalHandoffApi";
import { registerTrainingAcademyApi } from "../trainingAcademyApi";
import { registerAcademyPresenterApi } from "../academyPresenterApi";
import { sdk } from "./sdk";
import {
  MAIL_SLACK_EVENTS_PATH,
  mailSlackEventsHandler,
} from "../mail/slackEventsHandler";
import {
  mailRemindersHandler,
  mailProcessHandler,
  mailIngestSlackHandler,
  mailQaWeeklyHandler,
} from "../mail/jobs";
import { mailIngestGmailHandler } from "../mail/jobs";
import {
  buildGmailOAuthUrl,
  exchangeGmailCode,
} from "../mail/ingestGmail";
import {
  buildClaimsTrackerOAuthUrl,
  exchangeClaimsTrackerCode,
} from "../claimsTrackerCorroboration";
import mysql from "mysql2/promise";
import { assertClaimsAccess, getApplicationAccess } from "../avowWorkspaceAccess";
import { begin as beginAvowGoogle, finish as finishAvowGoogle, beginCompany as beginAvowCompanyGoogle, finishCompany as finishAvowCompanyGoogle, isAvowGoogleState } from "../avowGoogleAuth";
import { beginClaimsGoogle, finishClaimsGoogle } from "../claimsGoogleAuth";
import { createCompanyAvowApiGate } from "./avowCompanyWeb";
import { isCompanyAvowDevelopmentPreview } from "./avowCompanyPreview";
import { isAvowUploadTransportRoute } from "./avowUploadRoutes";

export type HttpApplicationPolicy = "public" | "procedure" | "avow" | "claims" | "scheduled" | "aircallProvider" | "independent" | "static";
const SCHEDULED_CALLBACKS = new Set([
  "/api/scheduled/avowprintsigningreminder", "/api/scheduled/rentalappointmentreminders",
  "/api/scheduled/dailydigest", "/api/scheduled/dailyannouncements", "/api/scheduled/ticketdigest",
  "/api/scheduled/mailingestgmail", "/api/scheduled/mailingestslack", "/api/scheduled/mailreminders",
  "/api/scheduled/mailprocess", "/api/scheduled/mailqaweekly",
]);
const AVOW_HTTP_PATTERNS = [
  /^\/api\/avowprint\/documents\/[a-f0-9-]{36}\/assets$/,
  /^\/api\/avowprint\/artifacts\/[a-f0-9-]{36}$/,
  /^\/api\/avowprint\/requests\/[a-f0-9-]{36}\/(completed|audit)$/,
  /^\/api\/avowprint\/seal\/certificate$/,
  /^\/api\/avowprint\/walkthroughs\/[^/]+\/[^/]+$/,
];

export function isPublicStorageAssetPath(rawPath: string): boolean {
  const path = rawPath.split("?")[0];
  // Never decode an asset exception: encoded separators/dot components or
  // backslashes must go through the Claims gate, not escape the public namespace.
  if (path.includes("%") || path.includes("\\") || path.split("/").some(part => part === "." || part === "..")) return false;
  const normalized = path.toLowerCase();
  if (normalized === "/manus-storage/whip_logo_5e114d45.webp") return true;
  return /^\/manus-storage\/public\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/.test(normalized);
}

export function classifyHttpApplicationAccess(method: string, rawPath: string): HttpApplicationPolicy {
  // Express routing is case-insensitive and accepts a trailing slash. Encoded
  // separators or dot components never broaden an exception.
  const path = rawPath.split("?")[0].toLowerCase().replace(/\/$/, "");
  const verb = method.toUpperCase();
  const read = verb === "GET" || verb === "HEAD";
  if (path === "/api/trpc" || path.startsWith("/api/trpc/")) return "procedure";
  if (read && path === "/api/claims/google/start") return "independent";
  if (read && ["/api/avowprint/google/company-start", "/api/avowprint/google/callback"].includes(path)) return "independent";
  if (read && ["/api/avowprint/drive/readiness", "/api/avowprint/drive/callback"].includes(path)) return "independent";
  if (verb === "POST" && ["/api/avowprint/drive/start", "/api/avowprint/drive/picker-token", "/api/avowprint/drive/download", "/api/avowprint/drive/disconnect"].includes(path)) return "independent";
  if (read && path === "/api/avowprint/google/start") return "public";
  if (read && path === "/api/oauth/callback") return "public";
  if (read && isPublicStorageAssetPath(rawPath)) return "public";
  if (verb === "POST" && path === "/api/avowprint/sign/document") return "public";
  if (verb === "POST" && path === "/api/aircall/webhook") return "aircallProvider";
  // These handlers are deliberately inert; no data/provider work is performed.
  if (verb === "POST" && ["/api/scheduled/mailwarmup", "/api/scheduled/weeklyqapost", "/api/scheduled/loss-intake-sync", "/api/scheduled/loss-intake-dispatch"].includes(path)) return "public";
  if (verb === "POST" && SCHEDULED_CALLBACKS.has(path)) return "scheduled";
  if (read && /^\/api\/rental-handoff\/files\/(asset|packet)\/[1-9]\d*$/.test(path)) return "independent";
  if (read && path === "/api/rental-handoff/gmail/callback") return "independent";
  if (verb === "POST" && /^\/api\/rental-handoff\/sms\/textline\/webhook\/[a-z0-9_-]+$/.test(path)) return "independent";
  if (read && /^\/api\/academy-presenter\/[a-z0-9_-]{43}\/(index\.html|img\/[^/]+)$/.test(path)) return "independent";
  if (isAvowUploadTransportRoute(verb, rawPath)) return "avow";
  if ((read || verb === "POST") && AVOW_HTTP_PATTERNS.some(pattern => pattern.test(path))) return "avow";
  // Every current or future raw API/storage route is Claims-only by default.
  // In particular: upload, Mailroom proxies/OAuth, Aircall, and unknown callbacks.
  if (/^\/api(?:\/|$)/.test(path) || /^\/manus-storage(?:\/|$)/.test(path)) return "claims";
  return "static"; // Public SPA shell/assets contain no server-side private reads.
}

export function verifyAircallWebhookToken(value: unknown, expected: string | undefined): boolean {
  if (!expected || typeof value !== "string" || !value || value.length > 4096) return false;
  return timingSafeEqual(createHash("sha256").update(value).digest(), createHash("sha256").update(expected).digest());
}

export function createAircallWebhookTokenResolver(overrides: Partial<{
  fetcher: typeof fetch;
  credentials: () => { id?: string; token?: string };
  now: () => number;
}> = {}) {
  const deps = { fetcher: fetch, credentials: () => ({ id: process.env.AIRCALL_API_ID, token: process.env.AIRCALL_API_TOKEN }), now: Date.now, ...overrides };
  const origins = new Set(["https://whipivr-tyswfku7.manus.space", "https://whipclaimsdesk.manus.space", "https://whipclaimsivr.com", "https://www.whipclaimsivr.com"]);
  let cached: { token: string; until: number } | undefined;
  let pending: Promise<string | undefined> | undefined;
  return async (): Promise<string | undefined> => {
    if (cached && cached.until > deps.now()) return cached.token;
    if (pending) return pending;
    pending = (async () => {
      const credentials = deps.credentials();
      if (!credentials.id || !credentials.token) return undefined;
      const authorization = `Basic ${Buffer.from(`${credentials.id}:${credentials.token}`).toString("base64")}`;
      const tokens = new Set<string>();
      // Never follow provider-supplied pagination URLs or redirects. All requests
      // stay at the fixed Aircall API origin, with a bounded page count and timeout.
      // One shared deadline keeps the entire lookup below Aircall's 5-second wait.
      const signal = AbortSignal.timeout(2_500);
      for (let page = 1; page <= 4; page++) {
        const response = await deps.fetcher(`https://api.aircall.io/v1/webhooks?per_page=50&page=${page}`, { headers: { Authorization: authorization }, redirect: "error", signal });
        if (!response.ok) return undefined;
        const body = await response.json() as { webhooks?: { url?: unknown; token?: unknown }[]; meta?: { next_page_link?: unknown } };
        if (!Array.isArray(body.webhooks)) return undefined;
        for (const hook of body.webhooks) {
          if (typeof hook.url !== "string" || typeof hook.token !== "string" || !hook.token || hook.token.length > 4096) continue;
          try {
            const url = new URL(hook.url);
            if (origins.has(url.origin) && !url.username && !url.password && !url.search && !url.hash && url.pathname.replace(/\/$/, "").toLowerCase() === "/api/aircall/webhook") tokens.add(hook.token);
          } catch { /* Malformed or foreign webhook registrations confer no access. */ }
        }
        if (!body.meta?.next_page_link) break;
        if (page === 4) return undefined;
      }
      if (tokens.size !== 1) return undefined;
      const token = Array.from(tokens)[0];
      cached = { token, until: deps.now() + 60_000 };
      return token;
    })().catch(() => undefined);
    try { return await pending; } finally { pending = undefined; }
  };
}
const resolveAircallWebhookToken = createAircallWebhookTokenResolver();

export function createHttpApplicationGate(overrides: Partial<{
  authenticate: typeof sdk.authenticateRequest;
  claims: typeof assertClaimsAccess;
  access: typeof getApplicationAccess;
  aircallWebhookToken: () => Promise<string | undefined>;
}> = {}): RequestHandler {
  const deps = { authenticate: sdk.authenticateRequest.bind(sdk), claims: assertClaimsAccess, access: getApplicationAccess, aircallWebhookToken: resolveAircallWebhookToken, ...overrides };
  const providerJson = express.json({ limit: "1mb" });
  return async (req, res, next) => {
    const policy = classifyHttpApplicationAccess(req.method, req.path);
    if (["public", "procedure", "independent", "static"].includes(policy)) { next(); return; }
    res.setHeader("Cache-Control", "private, no-store");
    if (policy === "aircallProvider") {
      // Aircall includes its webhook-specific token in the JSON event envelope.
      // Only this exact route gets a small parser before provider authentication;
      // no database, event processing, uploads, or application handlers run first.
      providerJson(req, res, async error => {
        if (error) { res.status(400).json({ error: "Invalid Aircall event." }); return; }
        const token = req.body?.token;
        if (typeof token !== "string" || !token || token.length > 4096) { res.status(401).json({ error: "Invalid Aircall webhook credential." }); return; }
        const expected = await deps.aircallWebhookToken().catch(() => undefined);
        if (!expected) { res.status(503).json({ error: "Aircall webhook verification is unavailable." }); return; }
        if (!verifyAircallWebhookToken(token, expected)) { res.status(401).json({ error: "Invalid Aircall webhook credential." }); return; }
        next();
      });
      return;
    }
    if (policy === "avow") {
      try {
        const google = await import("../avowGoogleAuth").then(m => m.authenticateAvowGoogleRequest(req)).catch(() => null);
        if (google && (await deps.access(google)).workspace) { next(); return; }
        const claims = await deps.authenticate(req).catch(() => null);
        if (!claims) { res.status(401).json({ error: "Sign in required." }); return; }
        if (!(await deps.access(claims)).claimsDesk) { res.status(403).json({ error: "AvowPrint access required." }); return; }
        // Raw handlers independently select the principal from permanent scope.
        // Passing this outer gate never changes the principal or resource ACL.
        next(); return;
      } catch { res.status(403).json({ error: "Application access required." }); return; }
    }
    const user = await deps.authenticate(req).catch(() => null);
    if (!user) { res.status(401).json({ error: "Sign in required." }); return; }
    try {
      if (policy === "scheduled") {
        // sdk authenticates provider-issued cron identity and taskUid. Downstream
        // callbacks retain their existing task/resource binding and disabled checks.
        const scheduledUser = user as typeof user & { isCron?: boolean; taskUid?: string };
        if (!scheduledUser.isCron || !scheduledUser.taskUid) { res.status(403).json({ error: "Verified scheduled callback required." }); return; }
      } else {
        await deps.claims(user);
      }
      next();
    } catch {
      // Storage failures and absent/revoked admission fail closed before parsing,
      // storage/DB reads, uploads, provider calls, or business handlers.
      res.status(403).json({ error: "Application access required." });
    }
  };
}

export function isAllowedAircallRecordingUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
    const host = url.hostname.toLowerCase();
    // Aircall asset pages and AWS S3 audio endpoints only; never arbitrary URLs,
    // internal hosts, deceptive suffixes, metadata endpoints, or open redirects.
    return host === "assets.aircall.io" ||
      /^(?:[a-z0-9][a-z0-9.-]*\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(host);
  } catch { return false; }
}

export async function fetchAircallRecording(value: string, headers: Record<string, string>, fetcher: typeof fetch = fetch): Promise<Response> {
  let url = value;
  for (let hop = 0; hop < 5; hop++) {
    if (!isAllowedAircallRecordingUrl(url)) throw new Error("Unapproved recording host");
    const response = await fetcher(url, { headers, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location) throw new Error("Invalid recording redirect");
    url = new URL(location, url).toString();
  }
  throw new Error("Too many recording redirects");
}

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

/** Shared with integration tests so production cannot accidentally restore the
 * general parser BEFORE native upload authentication/bounded local parsers. */
export function registerAvowTransportBeforeGeneralParsers(app: Express, overrides?: Partial<AvowApiDependencies>) {
  registerAvowPrintApi(app, overrides);
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.use(createCompanyAvowApiGate());

  // Slack signs the exact raw bytes, so this endpoint must precede express.json().
  // Remote Ops @claims-intake event handler — must precede express.json()
  app.post(
    REMOTE_OPS_SLACK_PATH,
    express.raw({ type: "application/json", limit: "1mb" }),
    remoteOpsSlackEventsHandler,
  );

  app.post(SLACK_LOSS_INTAKE_PATH,
    express.raw({ type: "application/json", limit: "1mb" }),
    slackLossIntakeEventsHandler,
  );

  app.post(
    MAIL_SLACK_EVENTS_PATH,
    express.raw({ type: "application/json", limit: "1mb" }),
    mailSlackEventsHandler,
  );

  // Verified raw-byte Slack handlers above are the only pre-gate business routes.
  // This gate must precede every general parser, upload, and registered API.
  app.use(createHttpApplicationGate());

  // Drive checks the actual company identity and exact origin before its own
  // 2 KiB JSON parser, rather than consuming a general-purpose upload body.
  registerAvowWorkspaceDriveApi(app);
  // Native transport similarly owns its bounded manifest/raw/multipart parsers.
  // Admission, exact origin, persisted principal and document WRITE ACL must all
  // run before a general parser can consume incoming document/staging data.
  registerAvowTransportBeforeGeneralParsers(app);

  registerStorageProxy(app);
  registerOAuthRoutes(app);
  registerKlutchPolicyApi(app);
  registerAvowPrintSigningApi(app);
  app.get("/api/claims/google/start", (req, res) => { void beginClaimsGoogle(req, res); });
  app.get("/api/avowprint/google/start", (req, res) => { void beginAvowGoogle(req, res); });
  app.get("/api/avowprint/google/company-start", (req, res) => { void beginAvowCompanyGoogle(req, res); });
  app.get("/api/avowprint/google/callback", async (req, res) => {
    if (!isAvowGoogleState(req.query.state)) { res.status(400).send("Invalid Google login state."); return; }
    await finishAvowCompanyGoogle(req, res);
  });
  app.post("/api/scheduled/avowprintSigningReminder", avowprintSigningReminderHandler);
  registerInsuranceDirectDvApi(app);
  // This exact canonical callback is shared with legacy Rental Gmail. Dispatch
  // only reserved claims1.* / avow1.* states; malformed states fail closed and
  // all other states continue to the untouched legacy handler.
  app.get("/api/rental-handoff/gmail/callback", async (req, res, next) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (state.startsWith("claims1.")) { await finishClaimsGoogle(req, res); return; }
    if (state.startsWith("avow1.")) {
      if (!isAvowGoogleState(state)) { res.status(400).send("Invalid Google login state."); return; }
      await finishAvowGoogle(req, res); return;
    }
    next();
  });
  registerRentalHandoffApi(app);
  registerRentalRemindersApi(app);
  registerTrainingAcademyApi(app);
  registerAcademyPresenterApi(app);

  // ─── Document File Upload Endpoint ─────────────────────────────────────────
  // Used by Medical Bills Review, Carrier Rebuttal, PIP Exhaustion, TL Settlement
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  });

  app.post("/api/upload/document", upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "No file provided" });
        return;
      }
      const { originalname, mimetype, buffer } = req.file;
      const safeFilename = originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      const key = `docgen-uploads/${Date.now()}_${safeFilename}`;
      const { url, key: storageKey } = await storagePut(key, buffer, mimetype);
      // storagePut appends a collision-safe suffix. The model and server fallback
      // must use that final object key rather than the pre-upload filename.
      const signedUrl = await storageGetSignedUrl(storageKey).catch(() => url);
      res.json({ url, signedUrl, key: storageKey, filename: originalname, mimetype });
    } catch (err) {
      console.error("[upload/document] Error:", err);
      res.status(500).json({ error: "Upload failed" });
    }
  });

  // PIP medical-record uploads are analyzed in-memory and deliberately are not
  // retained in document storage or analyzer history.
  app.post("/api/pip-bill-review/extract", upload.array("files", 6), async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req).catch(() => null);
      if (!user) {
        res.status(401).json({ error: "Sign in to extract PIP bill lines." });
        return;
      }
      const context = medicalUploadContextSchema.safeParse({
        mode: req.body?.mode ?? "PIP", state: String(req.body?.state ?? "").trim().toUpperCase(),
      });
      if (!context.success) {
        res.status(400).json({ error: "Choose PA, MD, FL, or MA for PIP, or enter a jurisdiction for BI evidence review." });
        return;
      }
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (!files.length) {
        res.status(400).json({ error: "Add at least one bill or medical-record file." });
        return;
      }
      if (files.reduce((total, file) => total + file.size, 0) > 100 * 1024 * 1024) {
        res.status(413).json({ error: "The complete demand upload may contain at most 100 MB across all files. Split larger packets into explicitly identified sources." });
        return;
      }
      res.json(await aggregateMedicalDemandUploads(files, context.data.state));
    } catch (error) {
      // Provider errors may contain clinical source text. Do not log raw errors.
      console.error("[PIP bill extraction] Demand extraction failed; no complete result returned.");
      res.status(500).json({ error: "Could not extract bill lines. Add or correct bill lines manually." });
    }
  });

  // Carrier Rebuttal sources are intentionally analyzed only in request memory.
  // Do not route these uploads through /api/upload/document or object storage.
  // The handler receives normalized facts/exhibit suggestions only; source bytes
  // and source metadata are discarded once the response is constructed.
  app.post("/api/carrier-rebuttal/analyze", upload.fields([
    { name: "ourEstimate", maxCount: 1 },
    { name: "supportingEvidence", maxCount: 1 },
    { name: "carrierResponse", maxCount: 1 },
  ]), async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req).catch(() => null);
      if (!user) {
        res.status(401).json({ error: "Sign in to analyze Carrier Rebuttal sources." });
        return;
      }
      const uploaded = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const files = (["ourEstimate", "supportingEvidence", "carrierResponse"] as const)
        .flatMap((kind) => (uploaded[kind] ?? []).slice(0, 1).map((file) => ({ kind, file })));
      if (!files.length) {
        res.status(400).json({ error: "Add at least one PDF, PNG, JPG, or WEBP source document." });
        return;
      }
      const analyses = await Promise.all(files.map(async ({ kind, file }) => ({
        kind,
        result: await analyzeCarrierRebuttalUpload({
          bytes: Buffer.from(file.buffer),
          fileName: file.originalname,
          mimeType: file.mimetype,
          kind,
        }),
      })));
      const estimate = analyses.find((analysis) => analysis.kind === "ourEstimate")?.result.estimate;
      const carrier = analyses.find((analysis) => analysis.kind === "carrierResponse")?.result.carrier;
      const evidenceSuggestions = analyses.flatMap((analysis) => analysis.result.evidenceSuggestions);
      const warnings = analyses.flatMap((analysis) => analysis.result.warning ? [analysis.result.warning] : []);
      res.json({ estimate, carrier, evidenceSuggestions, warnings });
    } catch (error) {
      console.error("[CarrierRebuttal] transient analyzer error", error);
      res.status(500).json({ error: "Could not analyze the source documents. Enter the required facts and marked exhibit details manually." });
    } finally {
      const uploaded = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      for (const file of Object.values(uploaded).flat()) file.buffer.fill(0);
    }
  });

  // ─── Mail item file upload ─────────────────────────────────────────────────
  app.post("/api/mail/:id/files", upload.single("file"), async (req, res) => {
    try {
      if (!req.file) { res.status(400).json({ error: "No file provided" }); return; }
      // Auth: must be signed in
      let user: any = null;
      try { user = await sdk.authenticateRequest(req); } catch {}
      if (!user) { res.status(401).json({ error: "Unauthorized" }); return; }

      const itemId = parseInt(req.params.id, 10);
      if (isNaN(itemId)) { res.status(400).json({ error: "Invalid item id" }); return; }

      // Load item to check permission
      const conn = await mysql.createConnection(process.env.DATABASE_URL!);
      try {
        const [[item]] = await conn.execute<any[]>(
          "SELECT id, assigned_handler_id FROM mail_items WHERE id = ?",
          [itemId]
        );
        if (!item) { res.status(404).json({ error: "Item not found" }); return; }
        const isAdmin = user.role === "admin";
        const isAssigned = user.handlerProfileId != null && item.assigned_handler_id === user.handlerProfileId;
        if (!isAdmin && !isAssigned) { res.status(403).json({ error: "Forbidden" }); return; }

        const { originalname, mimetype, buffer } = req.file!;
        const safeFilename = originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
        const key = `mail/uploads/${itemId}/${Date.now()}_${safeFilename}`;
        const { key: storageKey } = await storagePut(key, buffer, mimetype);

        await conn.execute(
          "INSERT INTO mail_item_files (item_id, storage_key, filename, content_type, size_bytes) VALUES (?, ?, ?, ?, ?)",
          [itemId, storageKey, originalname, mimetype, buffer.length]
        );
        const fileId = (await conn.execute<any>("SELECT LAST_INSERT_ID() AS id"))[0][0].id;

        // Append note
        await conn.execute(
          "INSERT INTO mail_item_notes (item_id, by_user_id, note) VALUES (?, ?, ?)",
          [itemId, user.id, `File added by ${user.name ?? user.email ?? "user"}: ${originalname}`]
        );

        res.json({ ok: true, fileId, storageKey, filename: originalname, contentType: mimetype, sizeBytes: buffer.length });
      } finally {
        await conn.end();
      }
    } catch (err) {
      console.error("[mail/files] Error:", err);
      res.status(500).json({ error: "Upload failed" });
    }
  });

  app.use("/api/aircall", aircallRouter);
  app.post("/api/scheduled/loss-intake-sync", scheduledLossIntakeSyncHandler);
  app.post("/api/scheduled/loss-intake-dispatch", scheduledLossIntakeDispatchHandler);

  // Scheduled endpoints — must be registered before tRPC/Vite fallthrough
  app.post("/api/scheduled/dailyDigest", dailyDigestHandler);
  app.post("/api/scheduled/weeklyQAPost", weeklyQAPostHandler);
  app.post("/api/scheduled/dailyAnnouncements", dailyAnnouncementsHandler);
  app.post("/api/scheduled/ticketDigest", ticketDigestHandler);
  // ─── Claims Mail Triage jobs ─────────────────────────────────────────────────
  // Keep the autoscaling service warm before the source-recovery callbacks. This
  // route intentionally avoids database and third-party work so a cold start is
  // absorbed by the once-per-minute pulse instead of a mail-processing run.
  app.post("/api/scheduled/mailWarmup", (_req, res) => {
    res.status(204).end();
  });
  app.post("/api/scheduled/mailIngestGmail", mailIngestGmailHandler);
  app.post("/api/scheduled/mailIngestSlack", mailIngestSlackHandler);
  app.post("/api/scheduled/mailReminders", mailRemindersHandler);
  app.post("/api/scheduled/mailProcess", mailProcessHandler);
  app.post("/api/scheduled/mailQaWeekly", mailQaWeeklyHandler);

  // Permanently retired Dispatch endpoints: do not exchange tokens or read source state.
  app.use("/api/loss-intake", retiredLossIntakeHttpHandler);

  // ─── Gmail OAuth connect ──────────────────────────────────────────────────
  const APP_BASE_URL = process.env.VITE_APP_URL ?? "https://whipivr-tyswfku7.manus.space";
  const GMAIL_REDIRECT_URI = `${APP_BASE_URL}/api/mail/gmail-oauth-callback`;
  const CLAIMS_TRACKER_REDIRECT_URI = `${APP_BASE_URL}/api/loss-intake/claims-tracker-oauth-callback`;
  const CLAIMS_TRACKER_OAUTH_START_PATH = "/api/loss-intake/claims-tracker-oauth-start";

  /** Step 1: redirect admin to Google consent screen */
  // File proxy: stream S3 file to browser without X-Frame-Options blocking iframe preview
  app.get("/api/mail/file-proxy", async (req, res) => {
    try {
      const { storageKey: requestedStorageKey, fileId, download } = req.query as { storageKey?: string; fileId?: string; download?: string };
      if (!requestedStorageKey && !fileId) { res.status(400).json({ error: 'storageKey or fileId required' }); return; }
      const { storageGetSignedUrl, storagePut } = await import('../storage.js');
      let finalStorageKey = requestedStorageKey || '';
      let resolvedFileId = fileId && /^\d+$/.test(fileId) ? Number(fileId) : null;
      if (resolvedFileId) {
        const lookupConn = await mysql.createConnection(process.env.DATABASE_URL!);
        try {
          const [[file]] = await lookupConn.execute<any[]>(
            'SELECT storage_key FROM mail_item_files WHERE id = ? LIMIT 1',
            [resolvedFileId],
          );
          if (!file?.storage_key) { res.status(404).json({ error: 'Attachment record not found' }); return; }
          finalStorageKey = file.storage_key;
        } finally {
          await lookupConn.end();
        }
      }
      let upstream: Response | null = null;
      let recoveredBuffer: Buffer | null = null;
      let recoveredContentType: string | null = null;
      let recoveredFilename: string | null = null;
      const isUsableFileResponse = (response: Response) => {
        const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
        return response.ok && !contentType.includes('xml') && !contentType.includes('text/html');
      };
      // Try to get from S3 first — wrap in try-catch since presign may fail for dev-env keys
      try {
        const signedUrl = await storageGetSignedUrl(finalStorageKey);
        const resp = await fetch(signedUrl);
        if (isUsableFileResponse(resp)) upstream = resp;
      } catch { /* fall through to Slack re-download */ }
      // If S3 failed (file was stored in a different environment), try lazy re-download from Slack
      if (!upstream) {
        try {
          const conn = await mysql.createConnection(process.env.DATABASE_URL!);
          // Look up the file record to get slackFileId
          const [fileRow] = await conn.execute<any[]>(
            `SELECT mf.id, mf.slack_file_id, mf.filename, mf.content_type,
                    mi.source, mi.external_id
             FROM mail_item_files mf
             JOIN mail_items mi ON mi.id = mf.item_id
             WHERE ${resolvedFileId ? 'mf.id = ?' : 'mf.storage_key = ?'} LIMIT 1`,
            [resolvedFileId ?? requestedStorageKey]
          );
          const fileRec = Array.isArray(fileRow) ? fileRow[0] : null;
          if (fileRec?.slack_file_id) {
            // Get the Slack bot token
            const [cfgRow] = await conn.execute<any[]>('SELECT slack_bot_token FROM mail_bot_config LIMIT 1');
            const cfg = Array.isArray(cfgRow) ? cfgRow[0] : null;
            const slackToken = cfg?.slack_bot_token || process.env.SLACK_BOT_TOKEN;
            if (slackToken) {
              // Fetch fresh download URL from Slack
              const infoResp = await fetch(`https://slack.com/api/files.info?file=${fileRec.slack_file_id}`, {
                headers: { Authorization: `Bearer ${slackToken}` }
              });
              const infoData = await infoResp.json() as any;
              const dlUrl = infoData?.file?.url_private_download || infoData?.file?.url_private;
              if (dlUrl) {
                const dlResp = await fetch(dlUrl, { headers: { Authorization: `Bearer ${slackToken}` } });
                if (isUsableFileResponse(dlResp)) {
                  const buf = Buffer.from(await dlResp.arrayBuffer());
                  const ct = fileRec.content_type || dlResp.headers.get('content-type') || 'application/pdf';
                  const fname = fileRec.filename || finalStorageKey.split('/').pop() || 'file.pdf';
                  // Serve the recovered original immediately. Re-uploading is best-effort only;
                  // attachment access must never fail merely because the storage write or a second
                  // signed-URL read fails.
                  recoveredBuffer = buf;
                  recoveredContentType = ct;
                  recoveredFilename = fname;
                  try {
                    const { key: newKey } = await storagePut(`mail/slack/redownload/${fname}`, buf, ct);
                    await conn.execute('UPDATE mail_item_files SET storage_key = ? WHERE id = ?', [newKey, fileRec.id]);
                    finalStorageKey = newKey;
                  } catch (storageRecoveryErr) {
                    console.warn('[file-proxy] Slack file served but storage refresh failed:', storageRecoveryErr);
                  }
                }
              }
            }
          }
          // Email attachments can also be stranded after a preview/prod storage boundary.
          // Re-fetch the original Gmail attachment by message ID and filename, then replace
          // its stale key so all subsequent opens use the live project bucket.
          if (!upstream && fileRec?.source === 'email' && fileRec.external_id) {
            const { buildRealGmailFetch } = await import('../mail/ingestGmail.js');
            const gmail = buildRealGmailFetch(conn);
            const token = await gmail.getAccessToken();
            const message = await gmail.getMessage(token, fileRec.external_id);
            const findAttachment = (parts: any[]): any | null => {
              for (const part of parts ?? []) {
                if (part.filename === fileRec.filename && part.body) return part;
                const nested = findAttachment(part.parts ?? []);
                if (nested) return nested;
              }
              return null;
            };
            const part = findAttachment(message.payload?.parts ?? []);
            if (part?.body?.attachmentId || part?.body?.data) {
              const encoded = part.body.attachmentId
                ? (await gmail.getAttachment(token, fileRec.external_id, part.body.attachmentId)).data
                : part.body.data;
              const buffer = Buffer.from(String(encoded).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
              const contentType = fileRec.content_type || part.mimeType || 'application/octet-stream';
              const { key: newKey } = await storagePut(
                `mail/email/recovered/${fileRec.external_id}/${fileRec.filename || 'attachment'}`,
                buffer,
                contentType,
              );
              await conn.execute('UPDATE mail_item_files SET storage_key = ? WHERE id = ?', [newKey, fileRec.id]);
              finalStorageKey = newKey;
              const recoveredResponse = await fetch(await storageGetSignedUrl(finalStorageKey));
              if (isUsableFileResponse(recoveredResponse)) upstream = recoveredResponse;
            }
          }
          await conn.end();
        } catch (redownloadErr) {
          console.error('[file-proxy] Re-download failed:', redownloadErr);
        }
      }
      if (!upstream && !recoveredBuffer) { res.status(404).json({ error: 'File not found or could not be recovered' }); return; }
      const contentType = recoveredContentType ?? upstream?.headers.get('content-type') ?? 'application/octet-stream';
      res.setHeader('Content-Type', contentType);
      const filename = recoveredFilename ?? finalStorageKey.split('/').pop() ?? 'file.pdf';
      if (download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      } else {
        res.setHeader('Content-Disposition', 'inline');
        res.removeHeader('X-Frame-Options');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      }
      const buffer = recoveredBuffer ?? Buffer.from(await upstream!.arrayBuffer());
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  app.get("/api/mail/gmail-oauth-start", (req, res) => {
    const url = buildGmailOAuthUrl(GMAIL_REDIRECT_URI);
    res.redirect(url);
  });

  /** Step 2: Google redirects here with ?code=... — exchange for tokens and store */
  app.get("/api/mail/gmail-oauth-callback", async (req, res) => {
    // This legacy state belongs only to retired Dispatch, not Gmail/Mailroom.
    if (req.query.state === "claims-tracker-readonly") {
      retiredLossIntakeHttpHandler(req, res);
      return;
    }
    const code = req.query.code as string;
    if (!code) {
      res.status(400).send("Missing code parameter");
      return;
    }
    let conn: mysql.Connection | null = null;
    try {
      if (req.query.state === "claims-tracker-readonly") {
        const tokens = await exchangeClaimsTrackerCode(code, GMAIL_REDIRECT_URI);
        if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Reconnect and approve the read-only Sheets permission.");
        conn = await mysql.createConnection(process.env.DATABASE_URL!);
        await conn.execute(
          `INSERT INTO mail_settings (\`key\`, value) VALUES ('claims_tracker_refresh_token', ?)
           ON DUPLICATE KEY UPDATE value = VALUES(value)`,
          [tokens.refresh_token],
        );
        res.redirect("/#/loss-intake?claimsTracker=connected");
        return;
      }
      const tokens = await exchangeGmailCode(code, GMAIL_REDIRECT_URI);
      conn = await mysql.createConnection(process.env.DATABASE_URL!);
      // Upsert the refresh token into mail_settings
      await conn.execute(
        `INSERT INTO mail_settings (\`key\`, value) VALUES ('gmail_refresh_token', ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [tokens.refresh_token]
      );
      // Also store the connected email if available (best-effort)
      res.redirect("/#/mailroom?gmail=connected");
    } catch (e) {
      console.error("[gmail-oauth-callback] error:", e);
      res.redirect(`/#/mailroom?gmail=error&msg=${encodeURIComponent(String(e))}`);
    } finally {
      if (conn) await conn.end();
    }
  });

  /** Admin endpoint: check Gmail connection status */
  app.get("/api/mail/gmail-status", async (req, res) => {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection(process.env.DATABASE_URL!);
      const [[row]] = await conn.execute<any[]>(
        "SELECT value FROM mail_settings WHERE `key` = 'gmail_refresh_token'"
      );
      res.json({ connected: !!row?.value });
    } catch (e) {
      res.json({ connected: false, error: String(e) });
    } finally {
      if (conn) await conn.end();
    }
  });

  /** Starts a dedicated, read-only Google Sheets grant for Claims Tracker corroboration. */
  app.get(CLAIMS_TRACKER_OAUTH_START_PATH, (_req, res) => {
    // Reuse the existing registered Google redirect URI. `state` routes the callback
    // to a separate Sheets-only token store, so this never replaces Gmail access.
    res.redirect(buildClaimsTrackerOAuthUrl(GMAIL_REDIRECT_URI));
  });

  /** Stores the Claims Tracker refresh token separately from claims-mail OAuth. */
  app.get("/api/loss-intake/claims-tracker-oauth-callback", async (req, res) => {
    const code = req.query.code as string;
    if (!code) { res.status(400).send("Missing authorization code."); return; }
    let conn: mysql.Connection | null = null;
    try {
      const tokens = await exchangeClaimsTrackerCode(code, CLAIMS_TRACKER_REDIRECT_URI);
      if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Reconnect and approve the read-only Sheets permission.");
      conn = await mysql.createConnection(process.env.DATABASE_URL!);
      await conn.execute(
        `INSERT INTO mail_settings (\`key\`, value) VALUES ('claims_tracker_refresh_token', ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [tokens.refresh_token],
      );
      res.redirect("/#/loss-intake?claimsTracker=connected");
    } catch (error) {
      console.error("[claims-tracker-oauth-callback] error:", error);
      res.redirect(`/#/loss-intake?claimsTracker=error&msg=${encodeURIComponent(String(error))}`);
    } finally {
      if (conn) await conn.end();
    }
  });

  app.get("/api/loss-intake/claims-tracker-status", async (_req, res) => {
    let conn: mysql.Connection | null = null;
    try {
      conn = await mysql.createConnection(process.env.DATABASE_URL!);
      const [[row]] = await conn.execute<any[]>("SELECT value FROM mail_settings WHERE `key` = 'claims_tracker_refresh_token'");
      res.json({ connected: Boolean(row?.value), mode: "read_only" });
    } catch (error) {
      res.json({ connected: false, mode: "read_only", error: String(error) });
    } finally {
      if (conn) await conn.end();
    }
  });

  // Aircall recording proxy — accepts ?url=<encoded assets.aircall.io URL> or ?callId=<id>
  // Resolves the Aircall asset URL to a fresh signed S3 URL via the Aircall API, then
  // streams the audio back to the browser using fetch() (which follows redirects automatically).
  // CORS headers are added so the <audio> element can play cross-origin.
  // Handles both GET (streaming) and HEAD (pre-flight check from VoicemailPlayer).
  app.all("/api/aircall-recording", async (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }
    const rawUrl = req.query.url as string;
    const callId = req.query.callId as string;

    // Helper: resolve an Aircall call ID to a fresh signed S3 audio URL
    async function resolveCallIdToAudioUrl(id: string): Promise<string | null> {
      const apiId = process.env.AIRCALL_API_ID;
      const apiToken = process.env.AIRCALL_API_TOKEN;
      if (!apiId || !apiToken) return null;
      try {
        const auth = Buffer.from(`${apiId}:${apiToken}`).toString("base64");
        const apiRes = await fetch(`https://api.aircall.io/v1/calls/${id}`, {
          headers: { Authorization: `Basic ${auth}` },
        });
        if (!apiRes.ok) {
          console.warn(`[recording-proxy] Aircall API ${apiRes.status} for call ${id}`);
          return null;
        }
        const callData = (await apiRes.json()) as { call?: { voicemail?: string; recording?: string } };
        const resolved = callData?.call?.voicemail ?? callData?.call?.recording ?? null;
        // Only return if it's a real S3 URL (not another assets.aircall.io page)
        if (resolved && isAllowedAircallRecordingUrl(resolved) && new URL(resolved).hostname !== "assets.aircall.io") return resolved;
        return null;
      } catch (err) {
        console.warn("[recording-proxy] Aircall API lookup failed:", err);
        return null;
      }
    }

    let audioUrl: string | null = null;

    if (rawUrl) {
      try {
        audioUrl = decodeURIComponent(rawUrl);
        if (!isAllowedAircallRecordingUrl(audioUrl)) throw new Error("Unapproved host");
      } catch {
        res.status(400).json({ error: "Invalid url parameter" });
        return;
      }
      // If it's an Aircall asset page URL, resolve to a fresh S3 URL
      const assetMatch = new URL(audioUrl).hostname === "assets.aircall.io"
        ? new URL(audioUrl).pathname.match(/^\/calls\/(\d+)\/(voicemail|recording)\/?$/) : null;
      if (assetMatch) {
        audioUrl = await resolveCallIdToAudioUrl(assetMatch[1]);
      }
    } else if (callId && /^\d+$/.test(callId)) {
      audioUrl = await resolveCallIdToAudioUrl(callId);
    } else {
      res.status(400).json({ error: "Provide ?url= or ?callId= parameter" });
      return;
    }

    if (!audioUrl) {
      res.status(404).json({ error: "No audio available for this call" });
      return;
    }

    // CORS headers so the browser <audio> element can play the stream
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD");
    res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Type, Accept-Ranges");

    try {
      // Use fetch() — it follows 307/302 redirects automatically (unlike http.get)
      // Forward Range header if the browser is seeking
      const fetchHeaders: Record<string, string> = {};
      if (req.headers.range) fetchHeaders["Range"] = req.headers.range;

      const upstream = await fetchAircallRecording(audioUrl, fetchHeaders);
      const ct = upstream.headers.get("content-type") || "audio/mpeg";

      if (ct.includes("text/html") || ct.includes("application/xml")) {
        // S3 returned an error XML or HTML page — the signed URL may have expired
        console.error("[recording-proxy] upstream returned non-audio content-type:", ct);
        res.status(502).json({ error: "Audio URL expired or invalid" });
        return;
      }

      res.setHeader("Content-Type", ct);
      res.setHeader("Accept-Ranges", "bytes");
      const cl = upstream.headers.get("content-length");
      if (cl) res.setHeader("Content-Length", cl);
      const cr = upstream.headers.get("content-range");
      if (cr) res.setHeader("Content-Range", cr);
      // Short cache — signed URLs expire in ~1 hour, so don't cache longer than 5 min
      res.setHeader("Cache-Control", "private, max-age=300");
      res.status(upstream.status);

      // HEAD requests only need headers, not the body
      if (req.method === "HEAD" || !upstream.body) {
        res.end();
        return;
      }
      // Stream the response body
      const reader = upstream.body.getReader();
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) { res.end(); break; }
            const ok = res.write(Buffer.from(value));
            if (!ok) await new Promise((r) => res.once("drain", r));
          }
        } catch (err) {
          console.error("[recording-proxy] stream error:", (err as Error).message);
          if (!res.headersSent) res.status(502).end();
        }
      };
      pump();
    } catch (err) {
      console.error("[recording-proxy] fetch error:", err);
      if (!res.headersSent) res.status(502).json({ error: "Upstream fetch failed" });
    }
  });

  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );

  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
    // The dedicated company Preview must not run Claims synchronization.
    if (!isCompanyAvowDevelopmentPreview()) startAircallSyncJob();
  });
}

// Importing classifiers in isolated tests must never open a listener or start jobs.
if (process.env.NODE_ENV !== "test") startServer().catch(console.error);
