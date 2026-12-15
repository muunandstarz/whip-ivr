import { EventEmitter } from "node:events";
import { readdir } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { createIsolatedDvPdfParser, type IsolatedDvPdfParser } from "./insuranceDirectDvPdfProcess";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, spawn: mocks.spawn };
});
const DB_ALIASES = ["DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL"];
const FAILURE = "Isolated PDF parser failed.";
let parsers: IsolatedDvPdfParser[] = [];
let children: ChildProcess[] = [];
let actualSpawn: typeof import("node:child_process").spawn;

beforeEach(async () => {
  for (const alias of DB_ALIASES) vi.stubEnv(alias, "");
  const actual = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  actualSpawn = actual.spawn;
  mocks.spawn.mockReset().mockImplementation((...args: Parameters<typeof actual.spawn>) => {
    const child = actual.spawn(...args);
    children.push(child);
    return child;
  });
  parsers = []; children = [];
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network forbidden in synthetic parser tests"); }));
});
afterEach(async () => {
  await Promise.all(parsers.map(parser => parser.destroy()));
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
  expect(fetch).not.toHaveBeenCalled();
  for (const alias of DB_ALIASES) expect(process.env[alias], `${alias} must remain blank`).toBe("");
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

async function textPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) doc.addPage([160, 200]).drawText(`Synthetic physical page ${n}`, { x: 10, y: 160, size: 10, font });
  return Buffer.from(await doc.save());
}
function parserFor(bytes: Buffer, signal = new AbortController().signal) {
  const parser = createIsolatedDvPdfParser(bytes, signal);
  parsers.push(parser);
  return parser;
}
function overrideChild(script: string) {
  mocks.spawn.mockImplementationOnce((command: string, args: string[], options: SpawnOptions) => {
    const index = args.indexOf("-e") + 1;
    const child = actualSpawn(command, args.map((arg, n) => n === index ? script : arg), options);
    children.push(child);
    return child;
  });
}
const framedReady = `const { serialize } = require("node:v8"); function frame(x) { const b = serialize(x), h = Buffer.alloc(4); h.writeUInt32BE(b.length); process.stdout.write(h); process.stdout.write(b); } process.stdin.resume(); process.stdin.on("end", () => frame({ type: "ready" }));`;

function onceExit(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolve => child.once("exit", () => resolve()));
}

describe("disposable native DV PDF parser", () => {
  it("uses one child, exact source bytes once, original options and physical text page numbers, without PDF files", async () => {
    const before = await readdir("/tmp");
    const source = await textPdf();
    const original = Buffer.from(source);
    const observed: Buffer[] = [];
    mocks.spawn.mockImplementationOnce((command: string, args: string[], options: SpawnOptions) => {
      const child = actualSpawn(command, args, options);
      children.push(child);
      const end = child.stdin!.end.bind(child.stdin!);
      vi.spyOn(child.stdin!, "end").mockImplementation(((bytes: Buffer, callback: () => void) => {
        observed.push(Buffer.from(bytes));
        return end(bytes, callback);
      }) as typeof end);
      return child;
    });
    const parser = parserFor(source);
    const send = vi.spyOn(children[0], "send");
    const infoOptions = { parsePageInfo: true, partial: [3, 1] };
    const info = await parser.getInfo(infoOptions);
    expect(info.total).toBe(3);
    expect(info.pages.map(page => page.pageNumber)).toEqual([1, 3]);
    expect(info.getDateNode()).toHaveProperty("CreationDate");
    expect(source.every(byte => byte === 0)).toBe(true);
    const options = { first: 2, last: 3, pageJoiner: "PAGE page_number / total_number", lineEnforce: false, cellSeparator: "|", itemJoiner: " " };
    const [text, first] = await Promise.all([parser.getText(options), parser.getText({ partial: [1] })]);
    expect(text.pages.map(page => page.num)).toEqual([2, 3]);
    expect(text.text).toContain("Synthetic physical page 2");
    expect(text.text).toContain("PAGE 3 / 3");
    expect(text.getPageText(3)).toContain("Synthetic physical page 3");
    expect(text.getPageText(99)).toBe("");
    expect(first.pages.map(page => page.num)).toEqual([1]);
    expect(infoOptions).toEqual({ parsePageInfo: true, partial: [3, 1] });
    expect(send.mock.calls.map(call => (call[0] as any).options)).toEqual([infoOptions, options, { partial: [1] }]);
    expect(mocks.spawn).toHaveBeenCalledOnce();
    expect(observed).toHaveLength(1);
    expect(observed[0]).toEqual(original);
    const [command, args, spawnOptions] = mocks.spawn.mock.calls[0];
    expect(command).toBe(process.execPath);
    expect(args).toContain("-e");
    expect(args.join(" ")).not.toContain(original.toString("base64"));
    expect(spawnOptions.stdio).toEqual(["pipe", "pipe", "ignore", "ipc"]);
    for (const alias of DB_ALIASES) expect(spawnOptions.env[alias]).toBe("");
    expect(spawnOptions.env).not.toHaveProperty("NODE_OPTIONS");
    const kill = vi.spyOn(children[0], "kill");
    await parser.destroy();
    expect(kill).toHaveBeenCalledWith("SIGKILL");
    expect(children[0].signalCode).toBe("SIGKILL");
    const after = await readdir("/tmp");
    expect(after.filter(name => !before.includes(name) && /pdf|core/i.test(name))).toEqual([]);
    original.fill(0); observed.forEach(bytes => bytes.fill(0));
  }, 15_000);

  it("natively renders raster-only PDF pages as intact Uint8Array PNGs with blank dataUrl and physical numbers", async () => {
    const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "red" } }).png().toBuffer();
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(png);
    for (let n = 0; n < 3; n++) doc.addPage([120, 150]).drawImage(image, { x: 0, y: 0, width: 120, height: 150 });
    png.fill(0);
    const source = Buffer.from(await doc.save());
    const parser = parserFor(source);
    const text = await parser.getText();
    expect(text.pages.every(page => page.text.trim() === "")).toBe(true);
    const options = { first: 2, last: 3, desiredWidth: 240, imageBuffer: true, imageDataUrl: false };
    const screenshots = await parser.getScreenshot(options);
    expect(screenshots.total).toBe(3);
    expect(screenshots.pages.map(page => page.pageNumber)).toEqual([2, 3]);
    for (const page of screenshots.pages) {
      expect(page.data).toBeInstanceOf(Uint8Array);
      expect(Buffer.from(page.data.subarray(0, 8))).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect(page.dataUrl).toBe("");
      expect(page.width).toBe(240); expect(page.height).toBe(300); expect(page.scale).toBe(2);
      const decoded = await sharp(Buffer.from(page.data)).metadata();
      expect(decoded.width).toBe(240);
      page.data.fill(0);
    }
    const withDataUrl = await parser.getScreenshot({ partial: [1], desiredWidth: 120, imageBuffer: true, imageDataUrl: true });
    expect(withDataUrl.pages[0].dataUrl).toBe("");
    expect(withDataUrl.pages[0].data.some(byte => byte !== 0)).toBe(true);
    withDataUrl.pages[0].data.fill(0);
    expect(source.every(byte => byte === 0)).toBe(true);
  }, 15_000);

  it("aborts an artificial CPU-stuck child promptly, rejects every queued RPC and SIGKILLs", async () => {
    overrideChild(framedReady + `process.on("message", () => { process.send({ busy: true }); while (true) {} });`);
    const source = await textPdf();
    const controller = new AbortController();
    const parser = parserFor(source, controller.signal);
    const child = children[0];
    const kill = vi.spyOn(child, "kill");
    const started = new Promise<void>(resolve => child.once("message", () => resolve()));
    const tasks = [parser.getInfo(), parser.getText(), parser.getScreenshot({ partial: [1] })];
    const settled = Promise.allSettled(tasks);
    await started;
    const exit = onceExit(child);
    const start = performance.now();
    controller.abort(new Error("PRIVATE abort cause"));
    await exit;
    expect(performance.now() - start).toBeLessThan(1500);
    for (const result of await settled) {
      expect(result.status).toBe("rejected");
      if (result.status === "rejected") expect(result.reason.message).toBe(FAILURE);
    }
    expect(kill).toHaveBeenCalledWith("SIGKILL");
    expect(child.signalCode).toBe("SIGKILL");
    expect(source.every(byte => byte === 0)).toBe(true);
  });

  it("destroy hard-kills even during native work and is idempotent", async () => {
    overrideChild(framedReady + `process.on("message", () => { process.send({ busy: true }); while (true) {} });`);
    const source = await textPdf();
    const parser = parserFor(source);
    const child = children[0];
    const started = new Promise<void>(resolve => child.once("message", () => resolve()));
    const result = parser.getText().catch(error => error);
    await started;
    await parser.destroy(); await parser.destroy();
    expect((await result).message).toBe(FAILURE);
    expect(child.signalCode).toBe("SIGKILL");
    await expect(parser.getInfo()).rejects.toThrow(FAILURE);
    expect(source.every(byte => byte === 0)).toBe(true);
  });

  it.each(["empty", "oversized", "already aborted"])("rejects %s input before spawning and zeros it", async kind => {
    const bytes = kind === "empty" ? Buffer.alloc(0) : kind === "oversized" ? Buffer.alloc(50 * 1024 * 1024 + 1, 0x41) : await textPdf();
    const controller = new AbortController();
    if (kind === "already aborted") controller.abort();
    expect(() => parserFor(bytes, controller.signal)).toThrow(FAILURE);
    expect(bytes.every(byte => byte === 0)).toBe(true);
    expect(mocks.spawn).not.toHaveBeenCalled();
  });

  it("reports malformed PDF errors without raw source/errors and kills the native child", async () => {
    const bytes = Buffer.from("%PDF-1.7\nPRIVATE source not a valid PDF");
    const parser = parserFor(bytes);
    await expect(parser.getInfo()).rejects.toThrow(FAILURE);
    await parser.destroy();
    expect(children[0].signalCode === "SIGKILL" || children[0].exitCode === 1).toBe(true);
    expect(bytes.every(byte => byte === 0)).toBe(true);
  });

  it("rejects a declared response over 64 MiB without waiting for payload", async () => {
    overrideChild(framedReady + `process.on("message", () => { const h = Buffer.alloc(4); h.writeUInt32BE(64 * 1024 * 1024 + 1); process.stdout.write(h); });`);
    const bytes = await textPdf();
    const parser = parserFor(bytes);
    await expect(parser.getInfo()).rejects.toThrow(FAILURE);
    await parser.destroy();
    expect(children[0].signalCode).toBe("SIGKILL");
    expect(bytes.every(byte => byte === 0)).toBe(true);
  });

  it("enforces the native child's 30 MiB screenshot batch bound", async () => {
    mocks.spawn.mockImplementationOnce((command: string, args: string[], options: SpawnOptions) => {
      const index = args.indexOf("-e") + 1;
      const script = args[index].replace("result = await parser[request.method](request.options);", "result = { total: 1, pages: [{ pageNumber: 1, data: new Uint8Array(30 * 1024 * 1024 + 1), dataUrl: '', width: 1, height: 1, scale: 1 }] };");
      const child = actualSpawn(command, args.map((arg, n) => n === index ? script : arg), options);
      children.push(child);
      return child;
    });
    const bytes = await textPdf();
    const parser = parserFor(bytes);
    await expect(parser.getScreenshot({ partial: [1] })).rejects.toThrow(FAILURE);
    await parser.destroy();
    expect(bytes.every(byte => byte === 0)).toBe(true);
  });

  it("bounds startup and scrubs bytes even when the child never becomes ready", async () => {
    // Fake only timers and process events here: no ten-second wall-clock delay.
    vi.useFakeTimers();
    const child = new EventEmitter() as ChildProcess;
    const stdin = new EventEmitter() as any;
    stdin.end = vi.fn(); stdin.destroy = vi.fn();
    const stdout = new EventEmitter();
    Object.assign(child, { stdin, stdout, kill: vi.fn(() => { child.emit("exit", null, "SIGKILL"); return true; }) });
    mocks.spawn.mockReturnValueOnce(child);
    try {
      const bytes = await textPdf();
      const parser = parserFor(bytes);
      const result = parser.getInfo().catch(error => error);
      await vi.advanceTimersByTimeAsync(10_001);
      expect((await result).message).toBe(FAILURE);
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
      expect(bytes.every(byte => byte === 0)).toBe(true);
      await parser.destroy();
    } finally { vi.useRealTimers(); }
  });

  it("scrubs bytes and returns a fixed failure on synchronous spawn errors", async () => {
    mocks.spawn.mockImplementationOnce(() => { throw new Error("PRIVATE runtime error"); });
    const bytes = await textPdf();
    expect(() => parserFor(bytes)).toThrow(FAILURE);
    expect(bytes.every(byte => byte === 0)).toBe(true);
  });
});
