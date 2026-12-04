import fs from "node:fs";
import path from "node:path";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
import { enhanceAcademyLessonDelivery } from "./trainingAcademyActiveReading";

const root = path.join(process.cwd(), "server/trainingAcademy/modules");
const windows: Window[] = [];
async function runtime(id = "f-klutch", embeddedHost?: string) {
  const module = ACADEMY_MODULES.find(m => m.id === id)!;
  let html = enhanceAcademyLessonDelivery(id, fs.readFileSync(path.join(root, module.file), "utf8"));
  if (embeddedHost !== undefined) html = html.replace("<head>", '<head><meta name="whip-academy-host-origin" content="' + embeddedHost + '">');
  const w = new Window({ url: embeddedHost === undefined ? "https://academy.test/api/training-academy/modules/" + id : "about:srcdoc",
    settings: { enableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
  windows.push(w);
  let now = 0;
  const intervals: Function[] = [], timeouts: Array<{ fn: Function; ms: number }> = [];
  Object.defineProperty(w, "performance", { configurable: true, value: { now: () => now } });
  Object.defineProperty(w.document, "visibilityState", { configurable: true, value: "visible" });
  w.scrollTo = () => {};
  w.setInterval = ((fn: Function) => { intervals.push(fn); return intervals.length; }) as any;
  w.clearInterval = ((n: number) => { intervals[n - 1] = () => {}; }) as any;
  w.setTimeout = ((fn: Function, ms: number) => { timeouts.push({ fn, ms }); return timeouts.length; }) as any;
  w.clearTimeout = ((n: number) => { if (timeouts[n - 1]) timeouts[n - 1].fn = () => {}; }) as any;
  const messages: any[] = [];
  const parent = { postMessage: (data: unknown) => messages.push(data) };
  Object.defineProperty(w, "parent", { value: parent });
  w.document.write(html.replace(/<script>[\s\S]*<\/script>/, ""));
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  w.eval(script + "\nwindow.__nativeBeat = () => beat;");
  const presence = (active = true, overrides: Record<string, unknown> = {}) => w.dispatchEvent(new w.MessageEvent("message", {
    source: parent as any, origin: "https://academy.test", data: {
      source: "whip-claims-academy-host", version: 1, module: id, type: "presence", active, ...overrides,
    },
  }));
  const tick = (ms = 250, host = true) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 250) { now += Math.min(250, ms - elapsed); if (host) presence(); intervals.forEach(fn => fn()); }
  };
  const gap = (ms: number) => { now += ms; presence(); intervals.forEach(fn => fn()); };
  const evalIn = (code: string) => code === "beat" ? (w as any).__nativeBeat() : w.eval(code);
  const button = (name: string) => w.document.querySelector<HTMLButtonElement>(`[data-reader="${name}"]`)!;
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  presence();
  return { w, module, messages, presence, tick, gap, evalIn, button, flush, timeouts, parent };
}
afterEach(async () => { await Promise.all(windows.splice(0).map(w => w.happyDOM.abort())); });

describe("Klutch active reading delivery pilot", () => {
  it("keeps all other 35 responses byte exact and all 36 native scripts compatible", async () => {
    for (const module of ACADEMY_MODULES) {
      const html = fs.readFileSync(path.join(root, module.file), "utf8");
      const delivered = enhanceAcademyLessonDelivery(module.id, html);
      if (module.id !== "f-klutch") expect(delivered, module.id).toBe(html);
      else expect(delivered).toContain("Klutch training pilot");
      const r = await runtime(module.id);
      expect(r.w.document.querySelectorAll("#col .beat"), module.id).toHaveLength(module.slides);
      expect(r.w.document.querySelectorAll(".qz"), module.id).toHaveLength(module.quizTotal);
      expect(!!r.w.document.querySelector("#academy-reader"), module.id).toBe(module.id === "f-klutch");
    }
  }, 30000);

  it("blocks rapid Next, keyboard, direct jumps, native completion and navigation before coverage", async () => {
    const r = await runtime();
    expect(r.button("continue").disabled).toBe(true);
    r.evalIn("advance();setBeat(7);setBeat(beatsEl().length-1);emit('navigate',{target:'next'});emit('complete',{correct:2,total:2})");
    for (const key of ["ArrowRight", " ", "PageDown"]) r.w.dispatchEvent(new r.w.KeyboardEvent("keydown", { key, bubbles: true }));
    expect(r.evalIn("beat")).toBe(0);
    expect(r.messages.some(m => ["complete", "navigate"].includes(m.type))).toBe(false);
    r.tick(300000);
    expect(r.button("continue").disabled).toBe(true); // no auto-start, even after time passes
    r.button("read").click(); r.tick(30000);
    r.evalIn("setBeat(7)");
    expect(r.evalIn("beat")).toBe(0);
  });

  it("credits Read only when active, pauses while hidden/away/lease expired and requires explicit return resume", async () => {
    const r = await runtime();
    r.button("read").click(); r.tick(1000);
    const before = r.button("pace").textContent;
    r.w.dispatchEvent(new r.w.Event("blur")); r.tick(1000);
    expect(r.button("pace").textContent).not.toBe(before); // iframe blur alone is not away
    r.presence(false); const paused = r.button("pace").textContent; r.tick(10000, false);
    expect(r.button("pace").textContent).toBe(paused);
    r.presence(); r.tick(1000); expect(r.button("pace").textContent).toBe(paused);
    r.button("read").click();
    Object.defineProperty(r.w.document, "visibilityState", { configurable: true, value: "hidden" });
    r.w.document.dispatchEvent(new r.w.Event("visibilitychange"));
    const hidden = r.button("pace").textContent; r.tick(5000);
    expect(r.button("pace").textContent).toBe(hidden);
    Object.defineProperty(r.w.document, "visibilityState", { configurable: true, value: "visible" });
    r.presence(); r.tick(1000); expect(r.button("pace").textContent).toBe(hidden);
    r.button("read").click(); r.tick(3000, false);
    expect(r.button("status").textContent).toContain("away");
    const expired = r.button("pace").textContent; r.presence(); r.tick(1000);
    expect(r.button("pace").textContent).toBe(expired);
  });

  it("requires explicit confirmation, retains backtracking coverage and rejects forward gaps", async () => {
    const r = await runtime();
    r.button("read").click(); r.tick(59000);
    expect(r.button("continue").disabled).toBe(false);
    expect(r.evalIn("beat")).toBe(0); // no auto advance
    r.button("continue").click();
    expect(r.evalIn("beat")).toBe(1);
    r.evalIn("setBeat(0)");
    expect(r.w.document.querySelector<HTMLButtonElement>("#bNext")!.disabled).toBe(false);
    r.evalIn("advance()"); expect(r.evalIn("beat")).toBe(1);
    r.evalIn("setBeat(3)"); expect(r.evalIn("beat")).toBe(1);
    expect(r.button("pace").textContent).toContain("Paused");
  });

  it("preserves native first-answer scoring, hides answers/trainer text until revealed, and only completes after the final confirmation", async () => {
    const r = await runtime();
    expect(r.w.document.querySelector(".qw")!.hasAttribute("hidden")).toBe(true);
    expect(r.button("transcript").textContent).not.toContain("Correct answer:");
    for (let slide = 0; slide < r.module.slides; slide++) {
      expect(r.evalIn("beat"), "slide " + slide).toBe(slide);
      const current = r.w.document.querySelector(".beat.cur")!;
      const answer = current.querySelector<HTMLButtonElement>(".qo");
      if (answer) {
        const feedback = current.querySelector(".qw")!;
        expect(r.button("transcript").textContent).not.toContain(feedback.textContent);
        answer.click(); await r.flush();
        expect(feedback.hasAttribute("hidden")).toBe(false);
        const second = current.querySelectorAll<HTMLButtonElement>(".qo")[1];
        second.click(); // original first answer still determines the score
      }
      current.querySelectorAll<HTMLButtonElement>(".flip").forEach(b => b.click());
      const show = Array.from(current.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent === "Show the answer");
      if (show) {
        const answerText = current.querySelector(".ans p")!.textContent;
        expect(r.button("transcript").textContent).not.toContain(answerText);
        show.click(); await r.flush();
        expect(r.button("transcript").textContent).toContain(answerText);
      }
      r.button("read").click();
      for (let n = 0; n < 15 && r.button("continue").disabled; n++) {
        r.tick(59000); if (r.button("continue").disabled) r.button("read").click();
      }
      expect(r.button("continue").disabled, "ready section " + slide).toBe(false);
      expect(r.messages.some(m => m.type === "complete")).toBe(false);
      r.button("continue").click(); await r.flush();
    }
    expect(r.messages.filter(m => m.type === "complete")).toHaveLength(1);
    expect(r.messages.find(m => m.type === "complete")).toMatchObject({ correct: 0, total: 2, passed: false });
    r.evalIn("emit('complete',{correct:2,total:2});emit('navigate',{target:'next'})");
    expect(r.messages.filter(m => m.type === "complete")).toHaveLength(1);
    expect(r.messages.at(-1)).toMatchObject({ type: "navigate", target: "next" });
  });

  it("has genuine unsupported, no-start, error and stale speech fallback without completing or crediting silence", async () => {
    const r = await runtime();
    r.button("listen").click();
    expect(r.button("status").textContent).toContain("unavailable");
    const noSpeech = r.button("pace").textContent; r.tick(10000);
    expect(r.button("pace").textContent).toBe(noSpeech);
    let u: any; let cancels = 0;
    Object.defineProperty(r.w, "SpeechSynthesisUtterance", { value: class { constructor(public text: string) {} } });
    Object.defineProperty(r.w, "speechSynthesis", { value: { speak: (v: unknown) => { u = v; }, cancel: () => cancels++ } });
    r.button("listen").click();
    const pending = r.button("pace").textContent; r.tick(1000);
    expect(r.button("pace").textContent).toBe(pending);
    r.timeouts.find(t => t.ms === 5000)!.fn();
    expect(r.button("status").textContent).toContain("unavailable");
    r.button("listen").click(); u.onstart(); r.tick(1000);
    expect(r.button("pace").textContent).not.toBe(pending);
    const staleEnd = u.onend, staleError = u.onerror;
    r.button("pause").click(); const stopped = r.button("pace").textContent;
    staleEnd(); staleError(); r.tick(1000);
    expect(r.button("pace").textContent).toBe(stopped);
    r.button("replay").click(); u.onstart(); u.onerror();
    expect(r.button("status").textContent).toContain("Nothing was completed");
    r.button("read").click();
    r.presence(true, { type: "shutdown", active: undefined }); // malformed shutdown cannot end the run
    r.tick(1000); expect(r.button("pause").disabled).toBe(false);
    r.w.dispatchEvent(new r.w.Event("pagehide"));
    const frozen = r.button("pace").textContent; r.tick(59000); r.evalIn("advance();setBeat(1)");
    expect(r.button("pace").textContent).toBe(frozen);
    expect(r.evalIn("beat")).toBe(0);
    expect(cancels).toBeGreaterThan(1);
    expect(r.messages.some(m => m.type === "complete")).toBe(false);
  });

  it("does not use invasive monitoring, external services, eval or persistence in the enhancement", async () => {
    const source = fs.readFileSync(new URL("./trainingAcademyActiveReading.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/getUserMedia|AudioContext|sendBeacon|XMLHttpRequest|\bfetch\s*\(|\beval\s*\(|localStorage\.|sessionStorage\./);
    const r = await runtime();
    r.presence(true, { module: "o-welcome" });
    r.presence(true, { userId: 7 });
    expect(r.w.document.querySelector("#academy-reader")!.textContent).toContain("not proof of attention");
  });

  it("requires exact host Window/origin, does not catch up suspended time, checkpoints long sections and shuts down stale handlers", async () => {
    const r = await runtime();
    r.presence(false);
    const data = { source: "whip-claims-academy-host", version: 1, module: "f-klutch", type: "presence", active: true };
    for (const [source, origin] of [[{}, "https://academy.test"], [r.parent, "null"], [r.parent, "https://evil.test"]] as const) {
      r.w.dispatchEvent(new r.w.MessageEvent("message", { source: source as any, origin, data }));
      r.button("read").click();
      expect(r.button("pause").disabled).toBe(true);
    }
    r.presence();
    r.w.document.querySelector(".beat.cur")!.append(r.w.document.createTextNode("Extra visible lesson reading. ".repeat(100)));
    await r.flush(); r.button("read").click();
    const seconds = () => Number(r.button("pace").textContent!.match(/^\d+/)![0]);
    const before = seconds(); r.gap(300000);
    expect(before - seconds()).toBeLessThanOrEqual(1);
    r.tick(60000);
    expect(r.button("status").textContent).toContain("Take a moment");
    const paused = seconds(); r.tick(30000); expect(seconds()).toBe(paused);
    r.button("read").click();
    r.w.dispatchEvent(new r.w.MessageEvent("message", { source: r.parent as any, origin: "https://academy.test", data: {
      source: "whip-claims-academy-host", version: 1, module: "f-klutch", type: "shutdown",
    } }));
    const frozen = seconds(); r.tick(30000); r.button("read").click();
    expect(seconds()).toBe(frozen);
    expect(r.messages.some(m => m.type === "complete")).toBe(false);
  });

  it("uses only the app-owned exact parent origin in opaque srcDoc and fails closed without a usable host", async () => {
    const r = await runtime("f-klutch", "https://academy.test");
    r.presence(false);
    const data = { source: "whip-claims-academy-host", version: 1, module: "f-klutch", type: "presence", active: true };
    for (const [source, origin] of [[{}, "https://academy.test"], [r.parent, "null"], [r.parent, "https://evil.test"]] as const) {
      r.w.dispatchEvent(new r.w.MessageEvent("message", { source: source as any, origin, data }));
      r.button("read").click();
      expect(r.button("pause").disabled).toBe(true);
    }
    r.presence(); r.button("read").click(); r.tick(1000);
    expect(r.button("pause").disabled).toBe(false);
    for (const invalid of ["", "null", "data:text/html,blocked", "javascript:alert(1)"]) {
      const closed = await runtime("f-klutch", invalid);
      closed.presence(); closed.button("read").click(); closed.tick(1000);
      expect(closed.button("pause").disabled, invalid).toBe(true);
    }
  });
});
