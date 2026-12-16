import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeInsuranceDirectRepairUpload, REPAIR_ANALYSIS_TIMEOUT_MS } from "./insuranceDirectRepairAnalysis";

const mocks = vi.hoisted(() => ({ pdf: vi.fn(), isolated: vi.fn(), info: vi.fn(), text: vi.fn(), render: vi.fn(), destroy: vi.fn(), catalog: vi.fn(), invoke: vi.fn(), spawn: vi.fn(), input: undefined as Uint8Array | undefined, isolatedInput: undefined as Buffer | undefined, signal: undefined as AbortSignal | undefined }));
vi.mock("pdf-parse", () => ({ PDFParse: mocks.pdf }));
vi.mock("./insuranceDirectDvPdfProcess", () => ({ createIsolatedDvPdfParser: mocks.isolated }));
vi.mock("./_core/llm", () => ({ listLLMModels: mocks.catalog, invokeLLM: mocks.invoke }));
vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<typeof import("node:child_process")>(), spawn: mocks.spawn }));
const DB_ALIASES = ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"];
const VIN = "5YJ3E1EA0PF000001";
const text = `Repair Invoice\nVehicle: 2024 Tesla Model 3\nVIN: ${VIN}\nBody Labor and Parts\nSynthetic repair testing only, never a customer document.`;
const never = () => new Promise<any>(() => undefined);
const stages = ["info", "text", "catalog", "render", "provider", "image validation"] as const;
const WORK_MS = REPAIR_ANALYSIS_TIMEOUT_MS - 1_000;
let child: any;
let extraction: { total: number; text: string; pages: { num: number; text: string }[] };
let image: { pageNumber: number; data: Uint8Array; dataUrl: string };
function response() {
  const facts = { documentKind: "repair_invoice", claimNumber: "", claimNumberRole: "unknown", carrier: "", carrierRole: "unknown", carrierClaimNumber: "", carrierClaimNumberRole: "unknown", adjuster: "", adjusterRole: "unknown", insuredName: "", insuredNameRole: "unknown", driver: "", driverRole: "unknown", vin: VIN, vehicle: "2024 Tesla Model 3", dateOfLoss: "", repairFacility: "", roNumber: "", invoiceNumber: "", invoiceDate: "", estimateDate: "", estimateDateKind: "unknown", repairStart: "", repairStartSource: "unknown", returnedToService: "", repairCompleted: "", repairTotal: "", sourcePages: { vin: "1", vehicle: "1" }, warnings: [] };
  return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ facts, vinCandidates: [VIN], ambiguousDocument: false }) } }] };
}
function begin(options: { signal?: AbortSignal; isolatePdf?: boolean; image?: boolean } = {}) {
  const { image: imageInput, ...upload } = options;
  const bytes = imageInput ? Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]) : Buffer.from("%PDF-1.7 synthetic request-only bytes");
  return { bytes, result: analyzeInsuranceDirectRepairUpload({ bytes, mimeType: imageInput ? "image/png" : "application/pdf", ...upload }) };
}
function hang(stage: typeof stages[number]) {
  if (stage === "info") mocks.info.mockImplementationOnce(never);
  if (stage === "text") mocks.text.mockImplementationOnce(never);
  if (stage === "catalog") mocks.catalog.mockImplementationOnce(never);
  if (stage === "provider") mocks.invoke.mockImplementationOnce(never);
  if (stage === "render") { extraction.pages[0].text = ""; mocks.render.mockImplementationOnce(never); }
}
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks();
  for (const alias of DB_ALIASES) vi.stubEnv(alias, "");
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in synthetic repair lifecycle tests"); }));
  extraction = { total: 1, text, pages: [{ num: 1, text }] };
  image = { pageNumber: 1, data: new Uint8Array([9, 8, 7]), dataUrl: "" };
  mocks.input = undefined; mocks.isolatedInput = undefined; mocks.signal = undefined;
  const parser = () => ({ getInfo: mocks.info, getText: mocks.text, getScreenshot: mocks.render, destroy: mocks.destroy });
  mocks.pdf.mockReset().mockImplementation(options => { mocks.input = options.data; return parser(); });
  mocks.isolated.mockReset().mockImplementation((bytes, signal) => { mocks.isolatedInput = bytes; mocks.signal = signal; signal.addEventListener("abort", () => bytes.fill(0), { once: true }); return parser(); });
  mocks.info.mockReset().mockResolvedValue({ total: 1 });
  mocks.text.mockReset().mockResolvedValue(extraction);
  mocks.render.mockReset().mockResolvedValue({ total: 1, pages: [image] });
  mocks.destroy.mockReset().mockResolvedValue(undefined);
  mocks.catalog.mockReset().mockResolvedValue({ data: [{ id: "gpt-5-mini" }, { id: "gemini-3-flash-preview" }] });
  mocks.invoke.mockReset().mockResolvedValue(response());
  child = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), { end: vi.fn(), destroy: vi.fn() });
  child.stdout = new EventEmitter(); child.kill = vi.fn(() => true);
  mocks.spawn.mockReset().mockReturnValue(child);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  for (const alias of DB_ALIASES) expect(process.env[alias]).toBe("");
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("repair reader absolute lifecycle budget", () => {
  it.each(stages)("retires an indefinitely pending %s without partial facts or downstream work", async stage => {
    hang(stage);
    const test = begin({ image: stage === "image validation", isolatePdf: stage !== "image validation" });
    let settled = false; void test.result.then(() => { settled = true; });
    // Image validation has its own tighter 15s native decoder limit.
    const limit = stage === "image validation" ? 15_000 : WORK_MS;
    await vi.advanceTimersByTimeAsync(limit - 1); expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const result = await test.result;
    expect(result.facts).toBeUndefined(); expect(result.error).toBeTruthy();
    if (stage !== "image validation") expect(result.error).toContain("timed out");
    expect(test.bytes.every(byte => byte === 0)).toBe(true);
    if (stage === "image validation") { expect(child.kill).toHaveBeenCalledWith("SIGKILL"); expect(mocks.pdf).not.toHaveBeenCalled(); }
    else { expect(mocks.destroy).toHaveBeenCalledOnce(); expect(mocks.signal?.aborted).toBe(true); expect(mocks.isolatedInput?.every(byte => byte === 0)).toBe(true); }
    if (stage !== "provider") expect(mocks.invoke).not.toHaveBeenCalled();
    if (["info", "text", "image validation"].includes(stage)) expect(mocks.catalog).not.toHaveBeenCalled();
  });

  it.each(stages)("cancels pending %s promptly, removes the caller listener and erases input", async stage => {
    hang(stage);
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const test = begin({ signal: controller.signal, image: stage === "image validation", isolatePdf: stage !== "image validation" });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort(new Error("PRIVATE cancellation cause"));
    await vi.advanceTimersByTimeAsync(0);
    const result = await test.result;
    expect(result.facts).toBeUndefined(); expect(result.error).toBe("Reading cancelled; no repair values were applied.");
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(test.bytes.every(byte => byte === 0)).toBe(true);
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    if (stage === "image validation") { expect(child.kill).toHaveBeenCalledWith("SIGKILL"); expect(child.stdin.destroy).toHaveBeenCalledOnce(); }
    else { expect(mocks.signal?.aborted).toBe(true); expect(mocks.destroy).toHaveBeenCalledOnce(); }
    if (stage !== "provider") expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("does not start parsing or native validation for an already cancelled request", async () => {
    const controller = new AbortController(); controller.abort();
    const test = begin({ signal: controller.signal, isolatePdf: true });
    expect((await test.result).error).toContain("cancelled");
    expect(mocks.isolated).not.toHaveBeenCalled(); expect(mocks.pdf).not.toHaveBeenCalled(); expect(mocks.spawn).not.toHaveBeenCalled();
    expect(test.bytes.every(byte => byte === 0)).toBe(true);
  });

  it("shares time consumed by parsing and catalog with the provider and cleanup", async () => {
    mocks.info.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ total: 1 }), 25_000)));
    mocks.catalog.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ data: [{ id: "gpt-5-mini" }] }), 25_000)));
    mocks.invoke.mockImplementationOnce(never); mocks.destroy.mockImplementationOnce(never);
    const test = begin(); let settled = false; void test.result.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(50_000);
    expect(mocks.invoke.mock.calls[0][0].timeoutMs).toBe(49_000);
    await vi.advanceTimersByTimeAsync(REPAIR_ANALYSIS_TIMEOUT_MS - 50_000 - 1); expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await test.result).error).toContain("timed out"); expect(test.bytes.every(byte => byte === 0)).toBe(true);
    expect(mocks.input?.every(byte => byte === 0)).toBe(true);
  });

  it.each(["pending", "sync throw", "reject"])("bounds %s cleanup and still wipes text, bytes and messages", async kind => {
    extraction.pages[0].text += "\nInvoice Number: TEST-1\nRepair Total: $123.45";
    if (kind === "pending") mocks.destroy.mockImplementationOnce(never);
    if (kind === "sync throw") mocks.destroy.mockImplementationOnce(() => { throw new Error("PRIVATE cleanup"); });
    if (kind === "reject") mocks.destroy.mockRejectedValueOnce(new Error("PRIVATE cleanup"));
    const page = extraction.pages[0]; const test = begin();
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await test.result;
    expect(result.modelId).toBe("deterministic-repair"); expect(result.facts?.repairTotal).toBe("123.45");
    expect(page.text).toBe(""); expect(extraction.text).toBe(""); expect(extraction.pages).toHaveLength(0);
    expect(test.bytes.every(byte => byte === 0)).toBe(true); expect(mocks.input?.every(byte => byte === 0)).toBe(true);
  });

  it("drops previously grounded text and images when a later provider hangs", async () => {
    extraction.pages[0].text += "\nInvoice Number: TEST-1\nRepair Total: $123.45";
    extraction.pages.push({ num: 2, text: "" }); extraction.total = 2;
    mocks.info.mockResolvedValue({ total: 2 });
    const second = { ...image, pageNumber: 2, data: new Uint8Array([5, 4]) };
    mocks.render.mockResolvedValue({ total: 2, pages: [image, second] });
    mocks.invoke.mockImplementationOnce(never);
    const test = begin(); await vi.advanceTimersByTimeAsync(WORK_MS);
    expect((await test.result).facts).toBeUndefined();
    expect(image.data.every(byte => byte === 0)).toBe(true); expect(second.data.every(byte => byte === 0)).toBe(true);
    expect(extraction.pages).toHaveLength(0);
    expect(mocks.invoke.mock.calls[0][0].messages).toHaveLength(0);
  });

  it.each(["text", "render"])("erases late %s output without restarting a retired pipeline", async stage => {
    let resolve!: (value: any) => void;
    const deferred = new Promise<any>(done => { resolve = done; });
    if (stage === "text") mocks.text.mockReturnValueOnce(deferred);
    else { extraction.pages[0].text = ""; mocks.render.mockReturnValueOnce(deferred); }
    const test = begin(); await vi.advanceTimersByTimeAsync(WORK_MS);
    expect((await test.result).facts).toBeUndefined();
    const lateText = { total: 1, text: "PRIVATE source", pages: [{ num: 1, text: "PRIVATE source" }] };
    const lateImage = { pageNumber: 1, data: new Uint8Array([9, 8]), dataUrl: "PRIVATE data URL" };
    const late = stage === "text" ? lateText : { total: 1, pages: [lateImage] };
    resolve(late); await vi.advanceTimersByTimeAsync(0);
    expect(late.pages).toHaveLength(0);
    if (stage === "text") expect(lateText.text).toBe("");
    else { expect(lateImage.data.every(byte => byte === 0)).toBe(true); expect(lateImage.dataUrl).toBe(""); }
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it.each(["catalog", "provider", "cleanup"])("observes late %s rejection after cancellation", async stage => {
    let reject!: (error: Error) => void;
    const deferred = new Promise<any>((_resolve, fail) => { reject = fail; });
    if (stage === "catalog") mocks.catalog.mockReturnValueOnce(deferred);
    if (stage === "provider") mocks.invoke.mockReturnValueOnce(deferred);
    if (stage === "cleanup") mocks.destroy.mockReturnValueOnce(deferred);
    const controller = new AbortController(); const test = begin({ signal: controller.signal });
    await vi.advanceTimersByTimeAsync(0); controller.abort(); await vi.advanceTimersByTimeAsync(1_000);
    expect((await test.result).facts).toBeUndefined();
    reject(new Error("PRIVATE retired error")); await vi.advanceTimersByTimeAsync(0);
    expect(mocks.invoke).toHaveBeenCalledTimes(stage === "catalog" ? 0 : 1);
    expect(test.bytes.every(byte => byte === 0)).toBe(true);
  });

  it("kills native image validation on oversized output and keeps process environment scrubbed", async () => {
    const test = begin({ image: true }); await vi.advanceTimersByTimeAsync(0);
    const options = mocks.spawn.mock.calls[0][2];
    for (const alias of DB_ALIASES) expect(options.env[alias]).toBe("");
    expect(options.env).not.toHaveProperty("NODE_OPTIONS");
    child.stdout.emit("data", Buffer.from("PRIVATE decoder output"));
    expect((await test.result).facts).toBeUndefined(); expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    expect(mocks.catalog).not.toHaveBeenCalled(); expect(test.bytes.every(byte => byte === 0)).toBe(true);
  });
  it.each(["spawn error", "stdin error", "stdout error"])("kills native validation on %s and observes late process events", async kind => {
    const test = begin({ image: true }); await vi.advanceTimersByTimeAsync(0);
    const emitter = kind === "spawn error" ? child : kind === "stdin error" ? child.stdin : child.stdout;
    emitter.emit("error", new Error("PRIVATE native process failure"));
    const result = await test.result;
    expect(result.facts).toBeUndefined(); expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    const late = Buffer.from("PRIVATE late output"); child.stdout.emit("data", late); child.emit("close", 0);
    expect(late.every(byte => byte === 0)).toBe(true); expect(mocks.catalog).not.toHaveBeenCalled();
    expect(test.bytes.every(byte => byte === 0)).toBe(true);
  });
});
