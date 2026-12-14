// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { execFileSync } from "node:child_process";

const staleImportMessage = "Failed to fetch dynamically imported module: https://whipclaimsivr.com/assets/jspdf.es.min-D9WRV8vg.js";
let dispose: (() => void) | undefined;
let pdfFactory: ReturnType<typeof vi.fn>;
let captureFactory: ReturnType<typeof vi.fn>;
let capture: ReturnType<typeof vi.fn>;
let pdfConstructor: ReturnType<typeof vi.fn>;
let click: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  capture = vi.fn(async () => {
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "toDataURL").mockReturnValue("data:image/png;base64,test");
    return canvas;
  });
  pdfConstructor = vi.fn();
  pdfFactory = vi.fn(() => ({
    jsPDF: function (options: unknown) {
      pdfConstructor(options);
      return { setProperties: vi.fn(), addPage: vi.fn(), addImage: vi.fn(), output: () => new Blob(["synthetic PDF"]) };
    },
  }));
  captureFactory = vi.fn(() => ({ default: capture }));
  vi.doMock("jspdf", pdfFactory);
  vi.doMock("html2canvas", captureFactory);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:synthetic-pdf");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.doUnmock("jspdf");
  vi.doUnmock("html2canvas");
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function preparedDocument() {
  const doc = document.implementation.createHTMLDocument("Synthetic packet");
  doc.body.innerHTML = '<input value="unsaved synthetic detail"><div id="allroot"><div class="sheet">Synthetic page</div></div>';
  return doc;
}

function bridge(module: typeof import("./klutchPdfExport")) {
  const doc = preparedDocument();
  const frame = document.createElement("iframe");
  const post = vi.fn();
  Object.defineProperties(frame, {
    contentWindow: { value: { postMessage: post }, configurable: true },
    contentDocument: { value: doc, configurable: true },
  });
  dispose = module.installKlutchPdfBridge(frame);
  const send = (requestId: string) => {
    const event = new MessageEvent("message", {
      origin: window.location.origin,
      data: { type: "klutch-export-pdf", requestId, fileName: "Klutch-Policy-Packet.pdf", rootId: "allroot" },
    });
    Object.defineProperty(event, "source", { value: frame.contentWindow });
    window.dispatchEvent(event);
  };
  return { doc, post, send };
}

/** Vitest wraps a rejected vi.mock factory in its own error, so it cannot model
 * the browser failure. Transpile the ACTUAL production module and evaluate its
 * native import() expressions with VM module loading. No network or DB access. */
const nativeImportHarness = String.raw`
const fs = require("node:fs");
const vm = require("node:vm");
const { transformSync } = require("esbuild");
const assert = require("node:assert/strict");
const code = transformSync(fs.readFileSync("client/src/lib/klutchPdfExport.ts", "utf8"), { loader: "ts", format: "cjs", target: "esnext" }).code;
const stale = ${JSON.stringify(staleImportMessage)};
async function setup(failureDependency, failureMessage) {
  const counts = { imports: [], capture: 0, construct: 0, download: 0 };
  let failing = Boolean(failureDependency);
  const sheet = { querySelectorAll: () => [] };
  const root = { querySelectorAll: () => [sheet] };
  const doc = { title: "Synthetic workspace", getElementById: id => id === "allroot" ? root : null, body: { appendChild() {} }, createElement: () => ({ click() { counts.download++; }, remove() {} }) };
  const listeners = new Map();
  const posts = [];
  const source = { postMessage: (response, origin) => posts.push({response, origin}) };
  const frame = { contentWindow: source, contentDocument: doc, addEventListener() {}, removeEventListener() {} };
  const host = { location: { origin: "https://synthetic.example" }, document: doc, addEventListener: (type, callback) => listeners.set(type, callback), removeEventListener: type => listeners.delete(type) };
  const context = vm.createContext({ module: { exports: {} }, document: doc, window: host, Error, Blob, URL: { createObjectURL: () => "blob:synthetic", revokeObjectURL() {} }, setTimeout: () => 1, clearTimeout() {} });
  const modules = new Map();
  const script = new vm.Script(code, { importModuleDynamically: async dependency => {
    counts.imports.push(dependency);
    if (failing && dependency === failureDependency) throw new TypeError(failureMessage);
    if (!modules.has(dependency)) {
      const names = dependency === "jspdf" ? ["jsPDF"] : ["default"];
      const loaded = new vm.SyntheticModule(names, function () {
        if (dependency === "jspdf") this.setExport("jsPDF", function () { counts.construct++; return { setProperties() {}, addImage() {}, addPage() {}, output: () => new Blob(["synthetic"]) }; });
        else this.setExport("default", async () => { counts.capture++; return { width: 1, height: 1, toDataURL: () => "data:image/png;base64,test" }; });
      }, { context });
      await loaded.link(() => {});
      await loaded.evaluate();
      modules.set(dependency, loaded);
    }
    return modules.get(dependency);
  } });
  script.runInContext(context);
  return { module: context.module.exports, counts, doc, frame, host, posts, listeners, available: () => { failing = false; } };
}
(async () => {
  const results = [];
  for (const [dependency, message] of [["jspdf", stale], ["html2canvas", "error loading dynamically imported module: /assets/html2canvas-old.js"]]) {
    const state = await setup(dependency, message);
    let caught;
    try { await state.module.exportKlutchPdf(state.doc, "Klutch-Policy-Packet.pdf", "allroot"); } catch (error) { caught = error; }
    assert(caught instanceof state.module.KlutchPdfRuntimeLoadError);
    assert.match(caught.message, /Keep this tab open/);
    assert.equal(state.counts.capture, 0); assert.equal(state.counts.construct, 0); assert.equal(state.counts.download, 0);
    assert.equal(state.counts.imports.filter(item => item === dependency).length, 1);
    results.push(dependency + " native rejection classified before capture/download, no automatic retry");
  }
  {
    const state = await setup("jspdf", stale);
    const dispose = state.module.installKlutchPdfBridge(state.frame, state.host);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.counts.imports.filter(item => item === "jspdf").length, 1);
    state.listeners.get("message")({ origin: state.host.location.origin, source: state.frame.contentWindow, data: { type: "klutch-export-pdf", requestId: "failed-packet", fileName: "Klutch-Policy-Packet.pdf", rootId: "allroot" } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.posts.length, 1);
    const response = state.posts[0].response;
    assert.equal(response.ok, false); assert.equal(response.code, "KLUTCH_PDF_RUNTIME_UNAVAILABLE");
    assert.match(response.message, /Copy or review unsaved details/); assert.match(response.message, /Check the shared Register/);
    assert(!response.message.includes("No policy"));
    assert.equal(state.counts.download, 0); assert.equal(state.frame.contentDocument, state.doc);
    dispose();
    results.push("failed native preload survives and returns safe classified bridge result without replacing frame");
  }
  {
    const state = await setup("jspdf", stale);
    const failed = state.module.loadKlutchPdfRuntime();
    await assert.rejects(failed, state.module.KlutchPdfRuntimeLoadError);
    state.available(); // Simulated current module availability; no claim native old URL caching must recover.
    const next = state.module.loadKlutchPdfRuntime();
    assert.notEqual(failed, next); await next;
    assert.equal(state.counts.download, 0);
    await state.module.exportKlutchPdf(state.doc, "Klutch-Policy-Packet.pdf", "allroot");
    assert.equal(state.counts.download, 1);
    results.push("rejected promise cleared; later explicit available runtime downloads exactly once");
  }
  {
    const state = await setup("jspdf", "PDF runtime evaluation failed");
    await assert.rejects(state.module.loadKlutchPdfRuntime(), /PDF runtime evaluation failed/);
    assert.equal(state.counts.download, 0);
    results.push("ordinary native module failure not relabeled as stale build");
  }
  console.log(JSON.stringify(results));
})().catch(error => { console.error(error); process.exitCode = 1; });
`;

describe("Klutch PDF lazy runtime import recovery", () => {
  it("exercises actual native dynamic import failures, bounded explicit recovery, and the real bridge", () => {
    const results = JSON.parse(execFileSync(process.execPath, ["--experimental-vm-modules", "-"], {
      cwd: process.cwd(), input: nativeImportHarness, encoding: "utf8", timeout: 15_000,
      env: { ...process.env, DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "", MYSQL_URL: "", TIDB_DATABASE_URL: "" },
      stdio: ["pipe", "pipe", "pipe"],
    }));
    expect(results).toHaveLength(5);
  });

  it("keeps heavyweight dependencies lazy until the active workspace or export requests them", async () => {
    const module = await import("./klutchPdfExport");
    expect(pdfFactory).not.toHaveBeenCalled();
    expect(captureFactory).not.toHaveBeenCalled();
    bridge(module);
    await vi.waitFor(() => expect(pdfFactory).toHaveBeenCalledOnce());
    expect(captureFactory).toHaveBeenCalledOnce();
    expect(capture).not.toHaveBeenCalled();
    expect(pdfConstructor).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it("shares concurrent imports and reuses loaded code without duplicate downloads", async () => {
    const module = await import("./klutchPdfExport");
    const first = module.loadKlutchPdfRuntime();
    expect(module.loadKlutchPdfRuntime()).toBe(first);
    await first;
    expect(module.loadKlutchPdfRuntime()).toBe(first);
    await module.exportKlutchPdf(preparedDocument(), "Klutch-Policy-Packet.pdf", "allroot");
    expect(pdfFactory).toHaveBeenCalledOnce();
    expect(captureFactory).toHaveBeenCalledOnce();
    expect(capture).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
  });

  it.each([
    new TypeError(staleImportMessage),
    new TypeError("Importing a module script failed."),
    { name: "ChunkLoadError", message: "Loading chunk 123 failed" },
    new TypeError("Error loading dynamically imported module: /assets/old.js"),
  ])("recognizes browser module-load failures without matching unrelated TypeErrors or validation", async error => {
    const module = await import("./klutchPdfExport");
    expect(module.isKlutchPdfRuntimeLoadFailure(error)).toBe(true);
    for (const unrelated of [null, "Failed to fetch", new Error("Capture failed"), new Error("Complete required fields"), new TypeError("Cannot read properties of undefined")])
      expect(module.isKlutchPdfRuntimeLoadFailure(unrelated)).toBe(false);
  });

  it("keeps capture failures on the ordinary bridge path after successful preloading", async () => {
    const module = await import("./klutchPdfExport");
    const { send, post } = bridge(module);
    await module.loadKlutchPdfRuntime();
    capture.mockRejectedValueOnce(new Error("Synthetic capture failed"));
    send("capture-failed");
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith({
      type: "klutch-export-pdf-result", requestId: "capture-failed", ok: false, message: "Synthetic capture failed",
    }, window.location.origin));
    expect(click).not.toHaveBeenCalled();
  });
});

const html = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
function recoveryPage() {
  const parent = { postMessage: vi.fn() };
  const frameWindow = { parent, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const context = vm.createContext({
    document, window: frameWindow, location: { origin: window.location.origin },
    key: () => "synthetic-request", setTimeout, clearTimeout, Error,
  });
  vm.runInContext(html.slice(html.indexOf("  function showKlutchPdfRecovery("), html.indexOf("  async function outputKlutchHtml(")), context);
  const request = () => vm.runInContext('bridgeRequest("klutch-export-pdf",{fileName:"Klutch-Policy-Packet.pdf",rootId:"allroot"})', context) as Promise<unknown>;
  const receive = () => frameWindow.addEventListener.mock.calls.find(([type]) => type === "message")![1];
  return { context, parent, request, receive };
}

describe("active Klutch page runtime recovery notice", () => {
  it("keeps classified failures visible and dismissible without changing unsaved inputs, packet choice or output mode", async () => {
    document.body.innerHTML = '<input id="synthetic-detail" value="unsaved"><select id="outputmode"><option value="pdf">PDF</option></select><input type="checkbox" id="packet-choice" checked>';
    const before = document.body.innerHTML;
    const { parent, request, receive } = recoveryPage();
    const work = request();
    const rejection = expect(work).rejects.toThrow("Keep this tab open");
    receive()({ origin: window.location.origin, source: parent, data: {
      type: "klutch-export-pdf-result", requestId: "synthetic-request", ok: false,
      code: "KLUTCH_PDF_RUNTIME_UNAVAILABLE", message: "Keep this tab open; copy unsaved details before refreshing.",
    } });
    await rejection;
    const notice = document.querySelector<HTMLElement>(".klutch-pdf-recovery")!;
    expect(notice.getAttribute("role")).toBe("alert");
    expect(notice.textContent).toContain("copy unsaved details");
    notice.querySelector<HTMLButtonElement>("button")!.click();
    expect(document.body.innerHTML).toBe(before);
    expect(parent.postMessage).toHaveBeenCalledOnce();
  });

  it("ignores wrong origins, sources and request IDs and leaves validation on its existing error path", async () => {
    const { parent, request, receive } = recoveryPage();
    const work = request();
    const rejection = expect(work).rejects.toThrow("Complete required fields");
    const data = { type: "klutch-export-pdf-result", requestId: "synthetic-request", ok: false, code: "KLUTCH_PDF_RUNTIME_UNAVAILABLE", message: "Untrusted" };
    receive()({ origin: "https://other.example", source: parent, data });
    receive()({ origin: window.location.origin, source: {}, data });
    receive()({ origin: window.location.origin, source: parent, data: { ...data, requestId: "other" } });
    expect(document.querySelector(".klutch-pdf-recovery")).toBeNull();
    receive()({ origin: window.location.origin, source: parent, data: { ...data, code: undefined, message: "Complete required fields" } });
    await rejection;
    expect(document.querySelector(".klutch-pdf-recovery")).toBeNull();
  });

  it("clears old guidance after a successful explicit PDF result", async () => {
    const { context, parent, request, receive } = recoveryPage();
    vm.runInContext('showKlutchPdfRecovery("Old runtime failure")', context);
    const work = request();
    receive()({ origin: window.location.origin, source: parent, data: { type: "klutch-export-pdf-result", requestId: "synthetic-request", ok: true } });
    await work;
    expect(document.querySelector(".klutch-pdf-recovery")).toBeNull();
    expect(parent.postMessage).toHaveBeenCalledOnce();
  });
});
