import { beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { classifyHttpApplicationAccess, createAircallWebhookTokenResolver, createHttpApplicationGate, verifyAircallWebhookToken } from "./index";
const hook = { url: "https://whipivr-tyswfku7.manus.space/api/aircall/webhook", token: "synthetic-provider-token" };
const fetcher = vi.fn(), credentials = () => ({ id: "fixture-id", token: "fixture-api-secret" });
beforeEach(() => { vi.clearAllMocks(); });
const response = (webhooks: unknown[], next?: string) => new Response(JSON.stringify({ webhooks, meta: { next_page_link: next } }), { headers: { "Content-Type": "application/json" } });
async function event(body: unknown, tokenResult: string | undefined = hook.token) {
  const bytes = Buffer.from(JSON.stringify(body));
  const req = Readable.from([bytes]) as any;
  req.headers = { "content-type": "application/json", "content-length": String(bytes.length) };
  req.method = "POST"; req.path = "/api/aircall/webhook";
  const authenticate = vi.fn(), claims = vi.fn(), access = vi.fn(), resolve = vi.fn(async () => tokenResult);
  let finish!: () => void; const done = new Promise<void>(r => { finish = r; });
  const res = { setHeader: vi.fn(), status: vi.fn(), json: vi.fn(() => finish()) } as any;
  res.status.mockReturnValue(res); const next = vi.fn(() => finish());
  await createHttpApplicationGate({ authenticate, claims, access, aircallWebhookToken: resolve })(req, res, next);
  await done; return { res, next, resolve, authenticate, claims, access };
}
describe("registered Aircall webhook token resolution", () => {
  it("uses existing API credentials, only the matching registered callback, and a 60-second cache", async () => {
    let now = 0;
    fetcher.mockResolvedValue(response([{ url: "https://foreign.test/api/aircall/webhook", token: "foreign" }, hook]));
    const resolve = createAircallWebhookTokenResolver({ fetcher, credentials, now: () => now });
    await expect(resolve()).resolves.toBe(hook.token); await expect(resolve()).resolves.toBe(hook.token);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("https://api.aircall.io/v1/webhooks?per_page=50&page=1", expect.objectContaining({ redirect: "error", headers: { Authorization: `Basic ${Buffer.from("fixture-id:fixture-api-secret").toString("base64")}` } }));
    now = 60_001; fetcher.mockResolvedValue(response([hook])); await expect(resolve()).resolves.toBe(hook.token); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("accepts the existing Claims Desk domain only at the exact HTTPS webhook path", async () => {
    fetcher.mockResolvedValue(response([{ ...hook, url: "https://whipclaimsdesk.manus.space/api/aircall/webhook" }]));
    await expect(createAircallWebhookTokenResolver({ fetcher, credentials })()).resolves.toBe(hook.token);
  });
  it("uses fixed-origin bounded pagination, never a response-supplied pagination URL", async () => {
    fetcher.mockResolvedValueOnce(response([], "https://foreign.test/page=2")).mockResolvedValueOnce(response([hook]));
    const resolve = createAircallWebhookTokenResolver({ fetcher, credentials });
    await expect(resolve()).resolves.toBe(hook.token);
    expect(fetcher.mock.calls[1][0]).toBe("https://api.aircall.io/v1/webhooks?per_page=50&page=2");
  });
  it.each([
    { webhooks: [{ ...hook, url: "https://foreign.test/api/aircall/webhook" }] },
    { webhooks: [{ ...hook, url: "https://whipivr-tyswfku7.manus.space/api/aircall/process-voicemail" }] },
    { webhooks: [{ ...hook, url: `${hook.url}?token=anything` }] },
    { webhooks: [hook, { ...hook, token: "ambiguous-second-token" }] },
  ])("fails closed on foreign, wrong-path, ambiguous registration %j", async ({ webhooks }) => {
    fetcher.mockResolvedValue(response(webhooks)); await expect(createAircallWebhookTokenResolver({ fetcher, credentials })()).resolves.toBeUndefined();
  });
  it("fails closed on missing credentials or API failures without leaking provider data", async () => {
    await expect(createAircallWebhookTokenResolver({ fetcher, credentials: () => ({}) })()).resolves.toBeUndefined(); expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRejectedValue(new Error("private-provider-data")); await expect(createAircallWebhookTokenResolver({ fetcher, credentials })()).resolves.toBeUndefined();
  });
});
describe("exact independent Aircall event authentication", () => {
  it("allows a provider-verified event without human SSO or Claims access", async () => {
    const result = await event({ token: hook.token, event: "call.ended", data: { id: 1 } });
    expect(result.next).toHaveBeenCalledOnce(); expect(result.resolve).toHaveBeenCalledOnce(); expect(result.authenticate).not.toHaveBeenCalled(); expect(result.claims).not.toHaveBeenCalled();
  });
  it("rejects missing token before API lookup and wrong token before business processing", async () => {
    const missing = await event({ event: "call.ended" }); expect(missing.res.status).toHaveBeenCalledWith(401); expect(missing.resolve).not.toHaveBeenCalled(); expect(missing.next).not.toHaveBeenCalled();
    const wrong = await event({ token: "forged", event: "call.ended" }); expect(wrong.res.status).toHaveBeenCalledWith(401); expect(wrong.next).not.toHaveBeenCalled();
  });
  it("fails closed if registration verification is unavailable", async () => {
    const result = await event({ token: hook.token }, ""); expect(result.res.status).toHaveBeenCalledWith(503); expect(result.next).not.toHaveBeenCalled();
  });
  it("never exempts manual voicemail or adjacent webhook paths", () => {
    expect(classifyHttpApplicationAccess("POST", "/api/aircall/webhook")).toBe("aircallProvider");
    expect(classifyHttpApplicationAccess("POST", "/api/aircall/process-voicemail")).toBe("claims");
    expect(classifyHttpApplicationAccess("POST", "/api/aircall/webhook/extra")).toBe("claims");
    expect(classifyHttpApplicationAccess("GET", "/api/aircall/webhook")).toBe("claims");
    expect(verifyAircallWebhookToken("forged", hook.token)).toBe(false);
    expect(verifyAircallWebhookToken(hook.token, hook.token)).toBe(true);
  });
});
