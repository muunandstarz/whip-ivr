import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { Window } from "happy-dom";
import { calculateKlutchPremium } from "../shared/klutchPolicy";

const html = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
const windows: Window[] = [];
afterEach(async () => { for (const window of windows.splice(0)) await window.happyDOM.close(); });

// Only synthetic form facts and stubbed requests; never starts the app or uses a DB.
async function ui(overrides: Record<string, unknown> = {}) {
  const window = new Window({ url: "https://synthetic.test/klutch-policy-documents.html#coverage", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window); window.document.write(html);
  const form = { sourceMode: "poi", sel: "dec", ptype: "n", pn: "FL-SYNTHETIC-0042", st: "FL", stateConfirmed: true, confirmedState: "FL", member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "FL", zip: "00000", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", eff: "2026-12-02", exp: "2027-12-01", term: "12", date: "2026-12-08", lease: "a", pip: "a", um: "a", poiIssuer: "Klutch Risk Retention Group", ...overrides };
  window.localStorage.setItem("klutch_form_v3", JSON.stringify(form));
  const calls: Array<{ path: string; body?: any }> = [];
  const timers = new Map<number, { run: () => unknown; delay: number }>();
  let timerId = 0;
  const context = vm.createContext({ window, document: window.document, localStorage: window.localStorage, location: window.location, history: window.history, navigator: window.navigator, crypto: webcrypto, console, innerWidth: 1440, Image: window.Image, FileReader: window.FileReader,
    setTimeout: (run: () => unknown, delay: number) => { timers.set(++timerId, { run, delay }); return timerId; }, clearTimeout: (id: number) => timers.delete(id),
    fetch: async (url: string, options: { body?: string } = {}) => {
      const path = url.replace("/api/klutch-policy-documents", ""); calls.push({ path, body: options.body ? JSON.parse(options.body) : undefined });
      const data = path === "/signoff" ? { signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist", revision: 0 }, canEdit: false } : path === "/register" ? { policies: [] } : path === "/draft" ? { ok: true } : (() => { throw new Error("Unexpected synthetic API " + path); })();
      return { ok: true, json: async () => data };
    },
  });
  for (const [, script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) vm.runInContext(script, context);
  // VM globalThis is separate from happy-dom's window; browsers share the save binding.
  vm.runInContext("save=window.save", context);
  await vi.waitFor(() => expect(vm.runInContext("klutchSignoffAccess.ready", context)).toBe(true));
  const evaluate = (js: string) => vm.runInContext(js, context);
  const select = (value: string, event = "change") => {
    const input = window.document.querySelector<HTMLSelectElement>('[data-k="poiLessor"]')!;
    input.value = value; input.dispatchEvent(new window.Event(event, { bubbles: true }));
  };
  const lessor = () => window.document.querySelectorAll("#pv .sheet")[1].querySelector(".secx .two > div:last-child")!;
  return { window, form, calls, evaluate, select, lessor, timers };
}

describe("Existing-POI DEC vehicle lessor", () => {
  it("offers exactly one labeled selector with MetroCars default, including the actual Klutch-number path", async () => {
    const m = await ui();
    const input = m.window.document.querySelector<HTMLSelectElement>("#poiLessor")!;
    expect(m.window.document.querySelectorAll('[data-k="poiLessor"]')).toHaveLength(1);
    expect(m.window.document.querySelector('label[for="poiLessor"]')!.textContent).toBe("Vehicle lessor");
    expect(Array.from(input.options).map(option => [option.value, option.textContent])).toEqual([["metrocars", "MetroCars Leasing Corp"], ["sunbeam", "Sunbeam Fleet"]]);
    expect(input.value).toBe("metrocars"); expect(m.evaluate("F.poiExistingKlutch")).toBe(true);
    expect(m.lessor().innerHTML).toBe("Metrocars Leasing Corp<br>14670 Southlawn Lane<br>Rockville, MD 20850");
    expect(m.window.document.querySelector('[data-act="genpol"]')).toBeNull();
  });

  it.each(["input", "change"])("updates the preview through %s without another gate, identity input or register edit", async event => {
    const m = await ui();
    m.evaluate("F.poiCoverageReviewed=true;buildForm();preview()");
    const before = m.evaluate("JSON.stringify({pn:F.pn,eff:F.eff,exp:F.exp,member:F.member,vin:F.vin,K})");
    expect((m.window.document.querySelector("#prt") as any).disabled).toBe(false);
    m.select("sunbeam", event);
    expect(m.lessor().innerHTML).toBe("Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702");
    expect(m.evaluate("F.poiCoverageReviewed")).toBe(true);
    expect((m.window.document.querySelector("#prt") as any).disabled).toBe(false);
    expect(m.evaluate("JSON.stringify({pn:F.pn,eff:F.eff,exp:F.exp,member:F.member,vin:F.vin,K})")).toBe(before);
    for (const key of ["member", "mno", "vehicle", "vin", "eff", "exp", "pn"]) expect(m.window.document.querySelectorAll(`[data-k="${key}"]`)).toHaveLength(1);
    const preview = m.window.document.querySelector("#pv")!;
    expect(preview.querySelectorAll(".sheet")).toHaveLength(2); expect(preview.querySelectorAll(".foot")).toHaveLength(2);
    expect(preview.textContent).not.toMatch(/Southlawn|Rockville|Metrocars|Prepared by|Morgan Ellis|uninsured motorist bodily|underinsured/i);
    expect(preview.textContent).toContain("Uninsured motorist property damage"); expect(preview.textContent).toContain("Not included");
    expect(m.calls.every(call => ["/signoff", "/register"].includes(call.path))).toBe(true);
  });

  it("retains selection across source changes, tab edits and a local reload without changing the new-policy default", async () => {
    const m = await ui(); m.select("sunbeam");
    m.evaluate('F.sel="end";buildForm();preview()');
    expect(m.window.document.querySelector('[data-k="poiLessor"]')).toBeNull();
    m.evaluate('F.sel="dec";choosePolicySource("new")');
    expect(m.window.document.querySelector('[data-k="poiLessor"]')).toBeNull();
    expect(m.lessor().textContent).toContain("Metrocars Leasing Corp");
    m.evaluate('choosePolicySource("poi")');
    expect(m.lessor().innerHTML).toBe("Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702");
    const stored = JSON.parse(m.window.localStorage.getItem("klutch_form_v3")!);
    expect(stored.poiLessor).toBe("sunbeam");
    const reloaded = await ui(stored);
    expect((reloaded.window.document.querySelector("#poiLessor") as any).value).toBe("sunbeam");
    expect(reloaded.lessor().innerHTML).toBe("Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702");
    reloaded.select("metrocars");
    expect(reloaded.lessor().innerHTML).toBe("Metrocars Leasing Corp<br>14670 Southlawn Lane<br>Rockville, MD 20850");
  });

  it.each([undefined, "", "SUNBEAM", "Sunbeam Fleet", "<img src=x onerror=alert(1)>", { name: "sunbeam" }])("normalizes untrusted saved enum %j to MetroCars", async poiLessor => {
    const m = await ui({ poiLessor });
    expect(m.evaluate("F.poiLessor")).toBe("metrocars");
    expect((m.window.document.querySelector("#poiLessor") as any).value).toBe("metrocars");
    expect(m.lessor().textContent).toContain("Metrocars Leasing Corp");
    expect(m.window.document.querySelector("#pv img[src=x]")).toBeNull();
  });

  it("persists only the safe enum in local and existing form-draft payloads, never policy terms", async () => {
    const m = await ui(); m.select("sunbeam");
    expect(JSON.parse(m.window.localStorage.getItem("klutch_form_v3")!).poiLessor).toBe("sunbeam");
    await [...m.timers.values()].find(timer => timer.delay === 800)!.run();
    expect(m.calls.find(call => call.path === "/draft")!.body.draft.poiLessor).toBe("sunbeam");
    m.evaluate('F.poiLessor="UNTRUSTED";save()');
    await [...m.timers.values()].find(timer => timer.delay === 800)!.run();
    expect(JSON.parse(m.window.localStorage.getItem("klutch_form_v3")!).poiLessor).toBe("metrocars");
    expect(m.calls.filter(call => call.path === "/draft").at(-1)!.body.draft.poiLessor).toBe("metrocars");
    expect(html.slice(html.indexOf("  const policyTerms ="), html.indexOf("  const snapshot ="))).not.toContain("poiLessor");
    expect(m.calls.every(call => ["/signoff", "/register", "/draft"].includes(call.path))).toBe(true);
  });

  it.each(["new", "existing"])("does not expose the selector in %s workflows despite a saved Sunbeam selection", async sourceMode => {
    const m = await ui({ sourceMode, poiLessor: "sunbeam", sel: sourceMode === "existing" ? "car" : "dec" });
    expect(m.window.document.querySelector('[data-k="poiLessor"]')).toBeNull();
    if (sourceMode === "new") expect(m.lessor().innerHTML).toContain("Metrocars Leasing Corp<br>14670 Southlawn Lane");
    else expect(m.window.document.querySelector("#pv")!.textContent).not.toContain("Sunbeam Fleet");
  });

  it("leaves all non-DEC documents byte-identical and excludes the choice from retained-source correspondence payloads", async () => {
    const m = await ui();
    const before = m.evaluate('JSON.stringify(["den","car","can","end","dop"].map(d=>result(d)))');
    const sourceBefore = m.evaluate("JSON.stringify({facts:existingPoiFacts(),source:existingPoiSource()})");
    m.select("sunbeam");
    expect(m.evaluate('JSON.stringify(["den","car","can","end","dop"].map(d=>result(d)))')).toBe(before);
    expect(m.evaluate("JSON.stringify({facts:existingPoiFacts(),source:existingPoiSource()})")).toBe(sourceBefore);
    expect(m.evaluate('result("dop").html')).toContain("Metrocars Leasing Corp.");
  });

  it("ignores a saved Sunbeam choice when copying immutable historical issued terms", async () => {
    const m = await ui({ poiLessor: "sunbeam" });
    const premium = calculateKlutchPremium({ state: "FL", effectiveOn: m.form.eff, expiresOn: m.form.exp });
    m.evaluate(`globalThis.entry={policyNumber:"KIC-FL-999999",effectiveOn:F.eff,expiresOn:F.exp,terms:{state:F.st,memberName:F.member,memberNumber:F.mno,vehicle:F.vehicle,vin:F.vin,memberStreet:F.address,memberCity:F.city,memberState:F.st,memberZip:F.zip,coverages:${JSON.stringify(premium.coverages)}}}`);
    const original = m.evaluate("JSON.stringify(entry)");
    const output = m.evaluate("declarationResultForIssuedTerm(entry).html");
    expect(output).toContain("Metrocars Leasing Corp<br>14670 Southlawn Lane<br>Rockville, MD 20850");
    expect(output).not.toContain("Sunbeam Fleet"); expect(m.evaluate("JSON.stringify(entry)")).toBe(original);
    m.evaluate('F.poiLessor="metrocars"');
    expect(m.evaluate("declarationResultForIssuedTerm(entry).html")).toBe(output);
  });
});
