import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const googleAuth = vi.hoisted(() => vi.fn());
vi.mock("../avowGoogleAuth", () => ({ authenticateAvowGoogleRequest: googleAuth, begin: vi.fn(), finish: vi.fn(), beginCompany: vi.fn(), finishCompany: vi.fn(), isAvowGoogleState: vi.fn() }));
// Import must never initialize the server; vitest sets NODE_ENV=test.
import { classifyHttpApplicationAccess, createHttpApplicationGate, fetchAircallRecording, isAllowedAircallRecordingUrl } from "./index";
const noAccess = { claimsDesk: false, workspace: false, workspaceAdmin: false, companyOwner: false };
const user = { id: 7, openId: "workspace-only", role: "admin" } as any;
const authenticate = vi.fn(), claims = vi.fn(), access = vi.fn();
const gate = createHttpApplicationGate({ authenticate, claims, access });
async function request(path: string, method = "GET") {
  const req = { path, method, headers: {}, user: { role: "admin" } } as any;
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn() } as any;
  res.status.mockReturnValue(res); const next = vi.fn();
  await gate(req, res, next); return { req, res, next };
}
beforeEach(() => { vi.clearAllMocks(); googleAuth.mockResolvedValue(null); authenticate.mockResolvedValue(user); claims.mockRejectedValue(new Error("No Claims admission")); access.mockResolvedValue({ ...noAccess, workspace: true }); });

describe("HTTP authorization precedes parsing and business handlers", () => {
  it.each([
    ["POST", "/api/upload/document"], ["GET", "/api/mail/file-proxy"], ["GET", "/api/aircall-recording"],
    ["POST", "/api/aircall/process-voicemail"], ["POST", "/api/aircall/webhook/extra"], ["GET", "/manus-storage/claims.pdf"],
    ["GET", "/api/mail/gmail-oauth-start"], ["GET", "/api/mail/gmail-oauth-callback"], ["GET", "/api/mail/gmail-status"],
    ["POST", "/api/insurance-direct/dv-report/analyze"], ["GET", "/api/training-academy/modules/1"],
    ["GET", "/api/academy-tools/1/video"], ["POST", "/api/scheduled/newBusinessTask"],
    ["POST", "/api/rental-handoff/unknown"], ["GET", "/api/academy-presenter/unknown"],
  ])("gates Claims path %s %s for anonymous and workspace-only users", async (method, path) => {
    expect(classifyHttpApplicationAccess(method, path)).toBe("claims");
    const member = await request(path, method); expect(member.res.status).toHaveBeenCalledWith(403); expect(member.next).not.toHaveBeenCalled();
    authenticate.mockRejectedValueOnce(new Error("anonymous"));
    const anonymous = await request(path, method); expect(anonymous.res.status).toHaveBeenCalledWith(401); expect(anonymous.next).not.toHaveBeenCalled();
  });
  it("uses async Claims admission and never trusts an administrator role", async () => {
    claims.mockResolvedValueOnce(undefined);
    const allowed = await request("/api/upload/document", "POST"); expect(allowed.next).toHaveBeenCalledOnce();
    const denied = await request("/api/upload/document", "POST"); expect(denied.next).not.toHaveBeenCalled();
    expect(claims).toHaveBeenCalledTimes(2);
  });
  it("passes exact external signer download with no native login but not adjacent paths", async () => {
    const signer = await request("/api/avowprint/sign/document", "POST"); expect(signer.next).toHaveBeenCalledOnce(); expect(authenticate).not.toHaveBeenCalled();
    expect(classifyHttpApplicationAccess("GET", "/api/avowprint/sign/document")).toBe("claims");
    expect(classifyHttpApplicationAccess("POST", "/api/avowprint/sign/document/private")).toBe("claims");
    expect(classifyHttpApplicationAccess("POST", "/api/avowprint/sign/document%2fprivate")).toBe("claims");
  });
  it("passes raw tRPC only to its per-operation gate and keeps SPA shell public", () => {
    expect(classifyHttpApplicationAccess("POST", "/api/trpc/qa.scores,avowprint.list")).toBe("procedure");
    expect(classifyHttpApplicationAccess("GET", "/avowprint/workspace")).toBe("static");
  });
  it("admits exact native Avow artifacts through either app and denies no-access actors", async () => {
    const id = "12345678-1234-1234-1234-123456789012";
    const path = `/api/avowprint/requests/${id}/completed`;
    googleAuth.mockResolvedValueOnce({ ...user, avowGoogleVerified: true });
    const member = await request(path); expect(member.next).toHaveBeenCalledOnce();
    access.mockResolvedValueOnce({ ...noAccess, claimsDesk: true }); const legacy = await request(path); expect(legacy.next).toHaveBeenCalledOnce();
    access.mockResolvedValueOnce(noAccess); const denied = await request(path); expect(denied.res.status).toHaveBeenCalledWith(403);
    expect(classifyHttpApplicationAccess("GET", `/api/avowprint/walkthroughs/intro/video`)).toBe("avow");
    expect(classifyHttpApplicationAccess("GET", "/api/avowprint/futurePrivateRead")).toBe("claims");
  });
  it("an unrelated nonmember Google cookie cannot block an admitted Claims raw request", async () => {
    const google = { ...user, id: 99, avowGoogleVerified: true };
    googleAuth.mockResolvedValueOnce(google);
    access.mockResolvedValueOnce(noAccess).mockResolvedValueOnce({ ...noAccess, claimsDesk: true });
    const result = await request("/api/avowprint/seal/certificate");
    expect(result.next).toHaveBeenCalledOnce(); expect(access).toHaveBeenNthCalledWith(1, google); expect(access).toHaveBeenNthCalledWith(2, user);
  });
  it("a Manus-only workspace entitlement does not admit company raw endpoints", async () => {
    const result = await request("/api/avowprint/artifacts/12345678-1234-1234-1234-123456789012");
    expect(result.res.status).toHaveBeenCalledWith(403); expect(result.next).not.toHaveBeenCalled();
  });
  it.each(["GET", "HEAD"])("only the exact Google login entry is public for %s", async method => {
    const result = await request("/api/avowprint/google/start", method);
    expect(result.next).toHaveBeenCalledOnce(); expect(authenticate).not.toHaveBeenCalled();
    expect(classifyHttpApplicationAccess(method, "/api/avowprint/google/start/extra")).toBe("claims");
    expect(classifyHttpApplicationAccess("POST", "/api/avowprint/google/start")).toBe("claims");
  });
  it.each(["/api/avowprint/google/company-start", "/api/avowprint/google/callback"])("treats exact %s as independently authenticated only for GET/HEAD", async path => {
    for (const method of ["GET", "HEAD"]) {
      expect(classifyHttpApplicationAccess(method, path)).toBe("independent");
      const result = await request(path, method);
      expect(result.next).toHaveBeenCalledOnce(); expect(authenticate).not.toHaveBeenCalled();
      expect(classifyHttpApplicationAccess(method, `${path.toUpperCase()}/`)).toBe("independent");
      for (const suffix of ["/extra", "%2fextra", "/../start", "%2f"]) expect(classifyHttpApplicationAccess(method, `${path}${suffix}`)).toBe("claims");
    }
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) expect(classifyHttpApplicationAccess(method, path)).toBe("claims");
    expect(googleAuth).not.toHaveBeenCalled(); expect(access).not.toHaveBeenCalled();
  });
  it.each([
    ["GET", "/api/avowprint/drive/readiness"], ["HEAD", "/api/avowprint/drive/readiness"],
    ["GET", "/api/avowprint/drive/callback"], ["HEAD", "/api/avowprint/drive/callback"],
    ["POST", "/api/avowprint/drive/start"], ["POST", "/api/avowprint/drive/picker-token"],
    ["POST", "/api/avowprint/drive/download"], ["POST", "/api/avowprint/drive/disconnect"],
  ])("uses independent company authentication for exact Drive %s %s only", async (method, path) => {
    expect(classifyHttpApplicationAccess(method, path)).toBe("independent");
    expect(classifyHttpApplicationAccess(method, `${path.toUpperCase()}/`)).toBe("independent");
    const result = await request(path, method);
    expect(result.next).toHaveBeenCalledOnce();
    expect(authenticate).not.toHaveBeenCalled(); expect(googleAuth).not.toHaveBeenCalled();
    for (const suffix of ["/extra", "%2fextra", "/../start", "%2f", "%252f"]) {
      expect(classifyHttpApplicationAccess(method, `${path}${suffix}`)).toBe("claims");
    }
  });
  it("does not expose Drive actions through read methods or unrelated API exceptions", () => {
    for (const action of ["start", "picker-token", "download", "disconnect"]) {
      for (const method of ["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]) expect(classifyHttpApplicationAccess(method, `/api/avowprint/drive/${action}`)).toBe("claims");
    }
    for (const action of ["readiness", "callback"]) expect(classifyHttpApplicationAccess("POST", `/api/avowprint/drive/${action}`)).toBe("claims");
    expect(classifyHttpApplicationAccess("POST", "/api/avowprint/drive/unknown")).toBe("claims");
    expect(classifyHttpApplicationAccess("GET", "/api/avowprint/drive")).toBe("claims");
  });
  it("mounts Drive after the app gate and before general large-body parsing", () => {
    const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(source).toContain('import { registerAvowWorkspaceDriveApi } from "../avowWorkspaceDrive";');
    const gate = source.indexOf("app.use(createHttpApplicationGate());");
    const drive = source.indexOf("registerAvowWorkspaceDriveApi(app);");
    const parser = source.indexOf('app.use(express.json({ limit: "50mb" }));');
    expect(gate).toBeGreaterThan(0); expect(drive).toBeGreaterThan(gate); expect(parser).toBeGreaterThan(drive);
  });
  it("registers the two fixed company OAuth handlers and preserves reserved-state rental dispatch", () => {
    const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    expect(source).toContain('app.get("/api/avowprint/google/start", (req, res) => { void beginAvowGoogle(req, res); });');
    expect(source).toContain('app.get("/api/avowprint/google/company-start", (req, res) => { void beginAvowCompanyGoogle(req, res); });');
    const company = source.slice(source.indexOf('app.get("/api/avowprint/google/callback"'), source.indexOf('app.post("/api/scheduled/avowprintSigningReminder"'));
    expect(company).toContain('if (!isAvowGoogleState(req.query.state))');
    expect(company).toContain('await finishAvowCompanyGoogle(req, res);');
    expect(company).not.toContain("next()"); expect(company).not.toContain("finishAvowGoogle(");
    const rental = source.slice(source.indexOf('app.get("/api/rental-handoff/gmail/callback"'), source.indexOf("registerRentalHandoffApi(app)"));
    expect(rental).toContain('if (state.startsWith("avow1."))');
    expect(rental).toContain('if (!isAvowGoogleState(state))');
    expect(rental).toContain('await finishAvowGoogle(req, res); return;');
    expect(rental).toContain("next();"); expect(rental).not.toContain("finishAvowCompanyGoogle(");
  });
  it("requires verified cron identity for exact callbacks, including the formerly anonymous digest", async () => {
    const path = "/api/scheduled/dailyDigest";
    const member = await request(path, "POST"); expect(member.res.status).toHaveBeenCalledWith(403);
    authenticate.mockRejectedValueOnce(new Error("anonymous")); const anonymous = await request(path, "POST"); expect(anonymous.res.status).toHaveBeenCalledWith(401);
    authenticate.mockResolvedValueOnce({ id: -1, isCron: true, taskUid: "provider-verified-task" });
    const cron = await request(path, "POST"); expect(cron.next).toHaveBeenCalledOnce();
    authenticate.mockResolvedValueOnce({ id: -1, isCron: true }); const missing = await request(path, "POST"); expect(missing.res.status).toHaveBeenCalledWith(403);
    expect(classifyHttpApplicationAccess("POST", "/api/scheduled/dailyDigest/extra")).toBe("claims");
    expect(classifyHttpApplicationAccess("GET", path)).toBe("claims");
  });
  it("preserves only exact rental and presenter independently authenticated routes", () => {
    expect(classifyHttpApplicationAccess("GET", "/api/rental-handoff/files/packet/1")).toBe("independent");
    expect(classifyHttpApplicationAccess("GET", "/api/rental-handoff/gmail/callback")).toBe("independent");
    expect(classifyHttpApplicationAccess("POST", "/api/rental-handoff/sms/textline/webhook/secret")).toBe("independent");
    expect(classifyHttpApplicationAccess("GET", `/api/academy-presenter/${"A".repeat(43)}/index.html`)).toBe("independent");
    expect(classifyHttpApplicationAccess("GET", "/api/rental-handoff/files/secret/1")).toBe("claims");
    expect(classifyHttpApplicationAccess("GET", `/api/academy-presenter/${"A".repeat(43)}/private`)).toBe("claims");
  });
  it("matches Express case and trailing-slash behavior without broad exclusions", () => {
    expect(classifyHttpApplicationAccess("POST", "/API/AVOWPRINT/SIGN/DOCUMENT/")).toBe("public");
    expect(classifyHttpApplicationAccess("GET", "/API/MAIL/FILE-PROXY/")).toBe("claims");
  });
  it.each(["/manus-storage/public/whip-official-email_e2c32253.png", "/manus-storage/public/avowprint/logo.png", "/manus-storage/whip_logo_5e114d45.webp"])("permits intended public branding %s without a cookie", async path => {
    expect(classifyHttpApplicationAccess("GET", path)).toBe("public");
    expect(classifyHttpApplicationAccess("HEAD", path)).toBe("public");
    const result = await request(path);
    expect(result.next).toHaveBeenCalledOnce(); expect(authenticate).not.toHaveBeenCalled();
    expect(classifyHttpApplicationAccess("POST", path)).toBe("claims");
  });
  it.each([
    "/manus-storage/public/../claims.pdf", "/manus-storage/public/%2e%2e/claims.pdf",
    "/manus-storage/public/%252e%252e%252fclaims.pdf", "/manus-storage/public/logo%2fclaims.pdf",
    "/manus-storage/public\\..\\claims.pdf", "/manus-storage/public/./claims.pdf",
    "/manus-storage/avowprint-private/doc.pdf", "/manus-storage/docgen-uploads/claim.pdf",
    "/manus-storage/mail/claim.pdf", "/manus-storage/publicity/claim.pdf",
  ])("does not exempt private or ambiguous storage path %s", path => {
    expect(classifyHttpApplicationAccess("GET", path)).toBe("claims");
  });
  it.each([
    "avowprintSigningReminder", "rentalAppointmentReminders", "dailyDigest", "dailyAnnouncements", "ticketDigest",
    "mailIngestGmail", "mailIngestSlack", "mailReminders", "mailProcess", "mailQaWeekly",
  ])("preserves exact existing %s callback behind cron verification", task => {
    expect(classifyHttpApplicationAccess("POST", `/api/scheduled/${task}`)).toBe("scheduled");
    expect(classifyHttpApplicationAccess("POST", `/api/scheduled/${task}/future`)).toBe("claims");
  });
  it("keeps verified provider raw handlers before the gate and all general parsers/registrations after it", () => {
    const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const pos = source.indexOf("app.use(createHttpApplicationGate())");
    expect(pos).toBeGreaterThan(source.indexOf("mailSlackEventsHandler,\n  );"));
    expect(pos).toBeLessThan(source.indexOf('app.use(express.json({ limit: "50mb" }))'));
    expect(pos).toBeLessThan(source.indexOf("registerStorageProxy(app)"));
    expect(pos).toBeLessThan(source.indexOf('app.post("/api/upload/document"'));
  });
});

describe("recording proxy upstream allowlist", () => {
  it.each(["https://assets.aircall.io/calls/1/recording", "https://bucket.s3.amazonaws.com/file", "https://bucket.s3.eu-west-1.amazonaws.com/file"])("allows %s", url => expect(isAllowedAircallRecordingUrl(url)).toBe(true));
  it.each(["http://assets.aircall.io/calls/1/recording", "https://assets.aircall.io.evil.test/file", "https://user:pass@assets.aircall.io/file", "https://127.0.0.1/file", "http://169.254.169.254/latest/meta-data", "https://evil.test/file", "https://assets.aircall.io:8443/file"])("denies %s", url => expect(isAllowedAircallRecordingUrl(url)).toBe(false));
  it("does not follow an allowed host's redirect to an unapproved destination", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }));
    await expect(fetchAircallRecording("https://bucket.s3.amazonaws.com/file", {}, fetcher as any)).rejects.toThrow("Unapproved");
    expect(fetcher).toHaveBeenCalledOnce(); expect(fetcher.mock.calls[0]).toEqual(["https://bucket.s3.amazonaws.com/file", expect.objectContaining({ redirect: "manual" })]);
  });
});
