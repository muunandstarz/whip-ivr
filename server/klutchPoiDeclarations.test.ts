import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { Window } from "happy-dom";

const html = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
const windows: Window[] = [];
afterEach(async () => { for (const window of windows.splice(0)) await window.happyDOM.close(); });

async function ui(overrides: Record<string, unknown> = {}) {
  const window = new Window({ url: "https://synthetic.test/klutch-policy-documents.html#coverage", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window); window.document.write(html);
  const form = { sourceMode: "existing", sel: "car", ptype: "n", pn: "OUTSIDE-123456", st: "VA", stateConfirmed: true, confirmedState: "VA", member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "VA", zip: "22001", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", eff: "2026-08-01", exp: "2027-08-01", term: "12", date: "2026-12-08", lease: "a", pip: "w", um: "a", poiIssuer: "UNRELATED OUTSIDE INSURER", poiMember: "STALE DUPLICATE", poiVin: "5YJ3E1EA1RF000002", poiEffective: "2025-01-01", poiExpires: "2026-01-01", ...overrides };
  window.localStorage.setItem("klutch_form_v3", JSON.stringify(form));
  const calls: string[] = [];
  const context = vm.createContext({ window, document: window.document, localStorage: window.localStorage, location: window.location, history: window.history, navigator: window.navigator, crypto: webcrypto, console, innerWidth: 1440, Image: window.Image, FileReader: window.FileReader, setTimeout: () => 1, clearTimeout: () => {}, fetch: async (url: string) => {
    const path = url.replace("/api/klutch-policy-documents", ""); calls.push(path);
    const data = path === "/signoff" ? { signoff: { name: "Morgan Ellis", title: "Liability Claims Specialist", revision: 0 }, canEdit: false } : path === "/register" ? { policies: [] } : (() => { throw new Error("Unexpected synthetic API " + path); })();
    return { ok: true, json: async () => data };
  } });
  for (const [, script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) vm.runInContext(script, context);
  await vi.waitFor(() => expect(vm.runInContext("klutchSignoffAccess.ready", context)).toBe(true));
  return { window, context, calls, form, evaluate: (js: string) => vm.runInContext(js, context) };
}

describe("POI facts reused for Klutch declarations", () => {
  it("opens DEC from legacy correspondence with one member/vehicle/date entry and no external number adoption", async () => {
    const m = await ui();
    (m.window.document.querySelector('#docs [data-act="doc"][data-v="dec"]') as any).click();
    expect(m.evaluate("F.sourceMode")).toBe("poi"); expect(m.evaluate("F.sel")).toBe("dec"); expect(m.evaluate("F.pn")).toBe("");
    for (const key of ["member", "mno", "vin", "vehicle", "eff", "exp"]) expect(m.evaluate(`F.${key}`)).toBe((m.form as any)[key]);
    for (const key of ["member", "mno", "vin", "vehicle", "eff", "exp"]) expect(m.window.document.querySelectorAll(`[data-k="${key}"]`)).toHaveLength(1);
    expect(m.window.document.querySelectorAll('[data-k="poiMember"],[data-k="poiVin"],[data-k="poiEffective"],[data-k="poiExpires"],[data-k="poiIssuer"]')).toHaveLength(0);
    expect(m.window.document.querySelectorAll("#pv .sheet")).toHaveLength(2);
    expect((m.window.document.querySelector("#prt") as any).disabled).toBe(false);
    const preview = m.window.document.querySelector("#pv")!.textContent;
    expect(preview).toContain("Klutch Risk Retention Group"); expect(preview).not.toContain("Morgan Ellis"); expect(preview).not.toContain("Prepared by"); expect(preview).not.toContain("OUTSIDE-123456"); expect(preview).not.toContain("UNRELATED OUTSIDE INSURER");
    expect(m.calls.every(path => ["/signoff", "/register"].includes(path))).toBe(true);
  });

  it("migrates legacy source-only identity/dates once and removes stale duplicate fields", async () => {
    const m = await ui({ member: "", mno: "", vin: "", eff: "", exp: "", poiMember: "SOURCE MEMBER", poiMemberNumber: "SOURCE ID", poiVin: "5YJ3E1EA1RF000001", poiEffective: "2026-01-01", poiExpires: "2027-01-01" });
    expect(m.evaluate("F.member")).toBe("SOURCE MEMBER"); expect(m.evaluate("F.mno")).toBe("SOURCE ID"); expect(m.evaluate("F.eff")).toBe("2026-01-01"); expect(m.evaluate("F.exp")).toBe("2027-01-01"); expect(m.evaluate("F.term")).toBe("12");
    for (const key of ["poiMember", "poiMemberNumber", "poiVin", "poiEffective", "poiExpires", "poiState"]) expect(m.evaluate(`Object.hasOwn(F,'${key}')`)).toBe(false);
  });

  it("preserves exact existing POI dates without silently changing expiry or requiring a new-policy anniversary", async () => {
    const m = await ui({ sourceMode: "poi", sel: "dec", exp: "2027-07-31" });
    expect(m.evaluate("F.exp")).toBe("2027-07-31");
    expect(m.window.document.querySelector("#ban")!.textContent).not.toContain("6- or 12-month");
    expect(m.window.document.querySelector("#ban")!.textContent).not.toContain("preview ready");
  });

  it("keeps garaging-state and canonical signoff gates while missing denial facts do not block DEC", async () => {
    const m = await ui({ sourceMode: "poi", sel: "dec" });
    expect(m.window.document.querySelector("#ban")!.textContent).toContain("review and confirm the displayed issued Klutch coverages");
    expect(m.window.document.querySelector("#ban")!.textContent).not.toContain("date of loss");
    m.evaluate('F.stateConfirmed=false;buildForm();preview()');
    expect((m.window.document.querySelector("#prt") as any).disabled).toBe(true);
    expect(m.window.document.querySelector('[data-k="member"]')).toBeNull();
    m.evaluate('F.stateConfirmed=true;klutchSignoffAccess.ready=false;buildForm();preview()');
    expect((m.window.document.querySelector("#prt") as any).disabled).toBe(true);
  });

  it("enters actual issued-number / exact-date declarations directly from a fresh new-policy form", async () => {
    const m = await ui({ sourceMode: "new", sel: "dec", pn: "", poiIssuer: "", poiNumber: "", poiMember: "", poiVin: "", poiEffective: "", poiExpires: "", eff: "2026-12-02", exp: "2027-12-01" });
    m.evaluate('choosePolicySource("poi")');
    expect(m.evaluate("F.poiExistingKlutch")).toBe(true);
    const number = m.window.document.querySelector('[data-k="pn"]') as any;
    expect(number.readOnly).toBe(false);
    number.value="FL-SYNTHETIC-0001";number.dispatchEvent(new m.window.Event("input", { bubbles:true }));
    expect(m.evaluate("F.pn")).toBe("FL-SYNTHETIC-0001");
    expect(m.window.document.querySelector('[data-act="genpol"]')).toBeNull();
    expect(m.window.document.querySelectorAll('[data-k="eff"],[data-k="exp"]')).toHaveLength(2);
    expect(m.calls.every(path => ["/signoff", "/register"].includes(path))).toBe(true);
  });

  it("does not replace an already-known shared-register policy number when selecting reusable POI facts", async () => {
    const m = await ui({ sourceMode: "new", sel: "dec", pn: "KIC-VA-999999" });
    m.evaluate('K.pols[F.pn]={pn:F.pn};choosePolicySource("poi")');
    expect(m.evaluate("F.pn")).toBe("KIC-VA-999999");
  });

  it("retains the actual non-register Klutch number and exact source term without new-number issuance", async () => {
    const m = await ui({ pn: "FL-SYNTHETIC-0001", poiNumber: "FL-SYNTHETIC-0001", poiIssuer: "Klutch Risk Retention Group", st: "FL", confirmedState: "FL", eff: "2026-12-02", exp: "2027-12-01", poiEffective: "2026-12-02", poiExpires: "2027-12-01" });
    m.evaluate('choosePolicySource("poi")');
    expect(m.evaluate("F.poiExistingKlutch")).toBe(true); expect(m.evaluate("F.pn")).toBe("FL-SYNTHETIC-0001");
    expect(m.evaluate("F.exp")).toBe("2027-12-01");
    expect(m.window.document.querySelector('[data-act="genpol"]')).toBeNull();
    expect(m.window.document.querySelector("#pv")!.textContent).toContain("FL-SYNTHETIC-0001");
    expect(m.window.document.querySelector("#ban")!.textContent).not.toContain("6- or 12-month");
    expect(m.calls.every(path => ["/signoff", "/register"].includes(path))).toBe(true);
  });

  it("requires one explicit source-fact conflict choice rather than discarding a correct saved POI identity", async () => {
    const m = await ui({ member: "WRONG FIRST NAME", mno: "WRONG LAST NAME", poiMember: "CORRECT SYNTHETIC NAME", poiMemberNumber: "CORRECT ID", poiIssuer: "Klutch Risk Retention Group" });
    m.evaluate('choosePolicySource("poi")');
    expect(m.window.document.querySelector('[data-act="poiUseSource"]')).not.toBeNull();
    expect(m.window.document.querySelector("#form")!.textContent).toContain("CORRECT SYNTHETIC NAME");
    (m.window.document.querySelector('[data-act="poiUseSource"]') as any).click();
    expect(m.evaluate("F.member")).toBe("CORRECT SYNTHETIC NAME"); expect(m.evaluate("F.mno")).toBe("CORRECT ID");
    expect(m.evaluate("F.poiFactReview")).toBeUndefined();
    expect(m.window.document.querySelectorAll('[data-k="member"]')).toHaveLength(1);
  });
});
