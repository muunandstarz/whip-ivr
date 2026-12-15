import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { deserialize, serialize } from "node:v8";
import type { PDFParse } from "pdf-parse";

export type IsolatedDvPdfParser = Pick<PDFParse, "getInfo" | "getText" | "getScreenshot" | "destroy">;

const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const MAX_IMAGE_BATCH_BYTES = 30 * 1024 * 1024;
const MAX_OPTIONS_BYTES = 64 * 1024;
const STARTUP_MS = 10_000;
const LIFETIME_MS = 80_000;
const FAILURE = "Isolated PDF parser failed.";

// Embedded plain JavaScript is intentional: the production esbuild bundle needs
// neither a worker source file nor a TypeScript loader. Only PDF bytes use stdin;
// small RPC requests use IPC and bounded binary responses use stdout.
const CHILD_SOURCE = String.raw`
"use strict";
const { serialize } = require("node:v8");
const { createRequire } = require("node:module");
const { readFileSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const MAX_SOURCE = 50 * 1024 * 1024;
const MAX_OUTPUT = 64 * 1024 * 1024;
const MAX_IMAGES = 30 * 1024 * 1024;
let chunks = [], size = 0, source, parser, failed = false;
for (const key of Object.keys(console)) if (typeof console[key] === "function") console[key] = () => {};
function wipe(value) { try { if (value) value.fill(0); } catch {} }
function dropSource() { for (const chunk of chunks) wipe(chunk); chunks = []; wipe(source); source = undefined; }
function writeFrame(value, done = () => {}) {
  const payload = serialize(value);
  if (payload.length > MAX_OUTPUT) { wipe(payload); throw new Error(); }
  const header = Buffer.alloc(4);
  header.writeUInt32BE(payload.length);
  process.stdout.write(header);
  process.stdout.write(payload, () => { wipe(payload); wipe(header); done(); });
}
function fail() {
  if (failed) return;
  failed = true;
  dropSource();
  try { writeFrame({ type: "error" }, () => process.exit(1)); } catch { process.exit(1); }
}
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
process.on("disconnect", () => { dropSource(); process.exit(1); });
process.stdin.on("error", fail);
// Fail closed if this Linux runtime cannot disable core dumps. No application
// secrets, NODE_OPTIONS, debug flags or report-on-crash settings are inherited.
try {
  if (process.platform !== "linux") throw new Error();
  const disabled = () => /^Max core file size\s+0\s+0\s+/m.test(readFileSync("/proc/self/limits", "utf8"));
  if (!disabled()) execFileSync("prlimit", ["--pid", String(process.pid), "--core=0:0"], { stdio: "ignore", timeout: 1000 });
  if (!disabled()) throw new Error();
} catch { fail(); }
process.stdin.on("data", chunk => {
  if (failed) { wipe(chunk); return; }
  size += chunk.length;
  if (size > MAX_SOURCE) { wipe(chunk); fail(); return; }
  chunks.push(chunk);
});
process.stdin.on("end", () => {
  if (failed) return;
  try {
    if (!size) throw new Error();
    source = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { source.set(chunk, offset); offset += chunk.length; wipe(chunk); }
    chunks = [];
    const { PDFParse } = createRequire(process.argv[1])(process.argv[1]);
    parser = new PDFParse({ data: source, verbosity: 0, isEvalSupported: false, stopAtErrors: true });
    writeFrame({ type: "ready" });
  } catch { fail(); }
});
let queue = Promise.resolve();
process.on("message", request => {
  queue = queue.then(async () => {
    if (failed) return;
    if (!parser || !request || !Number.isSafeInteger(request.id) ||
        !["getInfo", "getText", "getScreenshot"].includes(request.method)) throw new Error();
    let result;
    try {
      result = await parser[request.method](request.options);
      const response = { type: "result", id: request.id, result };
      if (request.method === "getInfo") {
        response.dateNode = result.getDateNode();
        if (result.metadata) response.metadata = { all: result.metadata.getAll(), raw: result.metadata.getRaw() };
        delete result.metadata;
      }
      if (request.method === "getScreenshot") {
        let imageBytes = 0;
        for (const page of result.pages) {
          page.dataUrl = "";
          imageBytes += page.data.byteLength;
          if (imageBytes > MAX_IMAGES) throw new Error();
        }
      }
      await new Promise(resolve => writeFrame(response, resolve));
    } finally {
      if (request.method === "getScreenshot" && result) for (const page of result.pages) { wipe(page.data); page.dataUrl = ""; }
      result = undefined;
    }
  }).catch(fail);
});
`;

type Reply = {
  type: "ready" | "error" | "result";
  id?: number;
  result?: any;
  dateNode?: any;
  metadata?: { all: Record<string, unknown>; raw: string };
};

/** Consumes and zeros bytes after stdin flush (also on every early failure).
 * Native parsing/rendering lives only in a disposable Node child. Responses are
 * capped at 64 MiB per RPC, screenshot batches at 30 MiB. destroy never waits for
 * PDF.js cleanup: SIGKILL drops all child-owned PDF copies, including stuck CPU.
 */
export function createIsolatedDvPdfParser(bytes: Buffer, signal: AbortSignal): IsolatedDvPdfParser {
  const failure = () => new Error(FAILURE);
  if (!bytes.length || bytes.length > MAX_SOURCE_BYTES || signal.aborted) {
    bytes.fill(0);
    throw failure();
  }
  let source: Buffer | undefined = bytes;
  const dropSource = () => { source?.fill(0); source = undefined; };
  let pdfEntry: string;
  try { pdfEntry = createRequire(import.meta.url).resolve("pdf-parse"); }
  catch { dropSource(); throw failure(); }
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    LANG: "C.UTF-8",
    DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "",
    MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "",
  };
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(process.execPath, ["--max-old-space-size=512", "--no-report-on-fatalerror", "--no-report-on-signal", "--no-report-uncaught-exception", "-e", CHILD_SOURCE, pdfEntry], {
      env, shell: false, stdio: ["pipe", "pipe", "ignore", "ipc"], serialization: "advanced",
    });
  } catch { dropSource(); throw failure(); }

  let closed = false, ready = false, nextId = 0;
  let pending: { id: number; resolve: (reply: Reply) => void; reject: (error: Error) => void } | undefined;
  let chunks: Buffer[] = [], received = 0, expected: number | undefined;
  let resolveReady!: () => void, rejectReady!: (error: Error) => void;
  const startup = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  // An unused parser can still abort/expire without causing an unhandled rejection.
  void startup.catch(() => {});
  let resolveExit!: () => void;
  const exited = new Promise<void>(resolve => { resolveExit = resolve; });
  const clearOutput = () => {
    for (const chunk of chunks) chunk.fill(0);
    chunks = []; received = 0; expected = undefined;
  };
  const stop = () => {
    if (closed) return;
    closed = true;
    clearTimeout(startupTimer); clearTimeout(lifetimeTimer);
    signal.removeEventListener("abort", stop);
    dropSource(); clearOutput();
    // Do not call native destroy or send a cooperative cancellation request.
    child.kill("SIGKILL");
    child.stdin?.destroy();
    rejectReady(failure()); pending?.reject(failure()); pending = undefined;
  };
  const startupTimer = setTimeout(stop, STARTUP_MS);
  const lifetimeTimer = setTimeout(stop, LIFETIME_MS);
  startupTimer.unref(); lifetimeTimer.unref();
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  child.on("error", () => { stop(); resolveExit(); });
  child.on("exit", () => { stop(); resolveExit(); });
  child.stdin!.on("error", stop);
  child.stdout!.on("error", stop);
  child.stdout!.on("data", (chunk: Buffer) => {
    if (closed) { chunk.fill(0); return; }
    try {
      received += chunk.length;
      if (received > MAX_RESPONSE_BYTES + 4) { chunk.fill(0); stop(); return; }
      chunks.push(chunk);
      if (expected === undefined && received >= 4) {
        const header = Buffer.alloc(4);
        let offset = 0;
        for (const part of chunks) {
          const count = Math.min(part.length, 4 - offset);
          part.copy(header, offset, 0, count); offset += count;
          if (offset === 4) break;
        }
        expected = header.readUInt32BE(0) + 4;
        header.fill(0);
        if (expected <= 4 || expected > MAX_RESPONSE_BYTES + 4) { stop(); return; }
      }
      if (expected === undefined || received < expected) return;
      if (received !== expected) { stop(); return; }
      const frame = Buffer.concat(chunks, received);
      clearOutput();
      let reply: Reply;
      // v8.deserialize can return typed arrays aliasing the serialized frame.
      // Copy before wiping it; callers own/clear only these returned images.
      try { reply = structuredClone(deserialize(frame.subarray(4))); }
      finally { frame.fill(0); }
      if (reply.type === "ready" && !ready && !pending) {
        ready = true; clearTimeout(startupTimer); resolveReady(); return;
      }
      if (reply.type !== "result" || !ready || !pending || reply.id !== pending.id || !reply.result) { stop(); return; }
      const current = pending;
      pending = undefined;
      current.resolve(reply);
    } catch { stop(); }
  });
  if (!closed) child.stdin!.end(source, dropSource);

  let queue: Promise<unknown> = Promise.resolve();
  const rpc = (method: "getInfo" | "getText" | "getScreenshot", options: unknown) => {
    const task = queue.then(async () => {
      await startup;
      if (closed || signal.aborted) throw failure();
      let encoded: Buffer | undefined;
      try {
        encoded = serialize(options);
        if (encoded.length > MAX_OPTIONS_BYTES) throw failure();
        // Snapshot options at invocation, before the native parser mutates them.
        options = deserialize(encoded);
      } catch { stop(); throw failure(); }
      finally { encoded?.fill(0); }
      const id = ++nextId;
      const reply = await new Promise<Reply>((resolve, reject) => {
        pending = { id, resolve, reject };
        try { child.send({ id, method, options }, error => { if (error) stop(); }); }
        catch { stop(); }
      });
      const result = reply.result;
      if (method === "getScreenshot") {
        let imageBytes = 0;
        for (const page of result.pages) {
          if (!(page.data instanceof Uint8Array) || page.dataUrl !== "") { stop(); throw failure(); }
          imageBytes += page.data.byteLength;
          if (imageBytes > MAX_IMAGE_BATCH_BYTES) { stop(); throw failure(); }
        }
      } else if (method === "getText") {
        result.getPageText = (num: number) => result.pages.find((page: { num: number }) => page.num === num)?.text ?? "";
      } else {
        result.getDateNode = () => reply.dateNode;
        if (reply.metadata) {
          const { all, raw } = reply.metadata;
          result.metadata = { get: (name: string) => all[name] ?? null, has: (name: string) => Object.hasOwn(all, name), getAll: () => all, getRaw: () => raw };
        }
      }
      return result;
    }).catch(() => { stop(); throw failure(); });
    queue = task.catch(() => {});
    return task;
  };
  return {
    getInfo: options => rpc("getInfo", options),
    getText: options => rpc("getText", options),
    getScreenshot: options => rpc("getScreenshot", options),
    destroy: async () => {
      stop();
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([exited, new Promise<void>(resolve => { timer = setTimeout(resolve, 1000); timer.unref(); })]);
      clearTimeout(timer);
    },
  };
}
