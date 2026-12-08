import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

// No app bootstrap, fetch, API, database, issuance, or browser session is used here.
// Optional actual-browser/PDF harness (outside the repository):
// KLUTCH_LETTER_HARNESS_DIR=/tmp/klutch-letter-spacing pnpm exec vitest run server/klutchLetterSpacing.test.ts
// Open each emitted HTML at 100%, wait for data-ready=true, then print Letter / 100% / no margins / no browser headers.
// The harness executes the actual renderer and pagination against native DOM geometry, using fictional facts only.
// Inspect window.klutchLayoutReport for footer/body bounds. Normal den/car/can = 1 page; carrier-long = multiple pages.
// *.print.html is a separately modeled static print-engine sample, not a substitute for the native-geometry harness.
const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
const styles = source.match(/<style>([\s\S]*?)<\/style>/)![1];
const script = source.slice(source.indexOf("const LOGO="), source.indexOf("</script>", source.indexOf("const LOGO=")));
const logoCode = script.slice(0, script.indexOf("const RULES="));
const renderingCode = source.slice(source.indexOf("const FOOT="), source.indexOf("function ask("));
const existingCode = source.slice(source.indexOf("function buildExistingPoiCorrespondence("), source.indexOf("function buildForm(){"));
const fixture = {
  pn: "KIC-VA-999998", member: "Fictional Member", mno: "MEM-TEST", address: "123 Fictional Street",
  city: "Fictional City", cst: "VA", zip: "22001", vehicle: "2026 Fictional Sedan", vin: "TESTVIN00000000001",
  st: "VA", date: "2026-11-20", dden: "2026-11-20", dol: "2026-11-01", cdate: "2026-11-12", eff: "2026-08-01", exp: "2027-08-01",
  tnc: "Uber", period: "1", tncEvidenceConfirmed: true, carrier: "Fictional Carrier", attn: "Fictional Adjuster, Claims Specialist",
  caddr: "456 Fictional Avenue", ccity: "Fictional City, VA 22001", cclm: "TEST-CARRIER-123", kc: "KIC-CLM-TEST-123",
  cdt: "2026-11-10", rec: "reviewed trip and activity records", hn: "Unapproved Name", ht: "Unapproved Title",
  poiPosition: "The retained determination confirms the reviewed position for this fictional example.",
  poiPositionRef: "TEST-DETERMINATION-123", poiPositionConfirmed: true, poiReference: "TEST-POI-123", poiIssuer: "Klutch Risk Retention Group", poiIssuedOn: "2026-08-01",
};
const policy = {
  number: fixture.pn, member: fixture.member, address: fixture.address, city: `${fixture.city}, VA ${fixture.zip}`,
  vehicle: fixture.vehicle, vin: fixture.vin,
  terms: [{ eff: fixture.eff, exp: fixture.exp, cov: { bi: "50,000 / 100,000", biP: "60", pd: "25,000", pdP: "30", um: "50,000 / 100,000", umP: "15", uim: "50,000 / 100,000", uimP: "15", compD: "$1,000", compP: "50", collD: "$1,000", collP: "80" } }],
};
const helpers = `const klutchSignoffAccess={signoff:{name:"Morgan Ellis",title:"Liability Claims Specialist"}};
const RULES={VA:{pip:false}},PERIODS={1:"waiting for a request",2:"en route to a rider or pickup",3:"carrying a passenger"};
const today=()=>"2026-11-20",ld=iso=>{if(!iso)return "";const [y,m,d]=iso.split("-").map(Number);return ["January","February","March","April","May","June","July","August","September","October","November","December"][m-1]+" "+d+", "+y};
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"$"+Number(n).toFixed(2),total=c=>["bi","pd","um","uim","comp","coll"].reduce((sum,k)=>sum+(parseFloat(c[k+"P"])||0),0);`;
const windows: Window[] = [];
afterEach(async () => { await Promise.all(windows.splice(0).map(w => w.happyDOM.close())); });

function model() {
  const window = new Window({ url: "http://fictional.invalid", settings: { disableJavaScriptEvaluation: true, disableCSSFileLoading: true, disableJavaScriptFileLoading: true } });
  windows.push(window);
  window.document.write(`<html><head><style>${styles}</style></head><body></body></html>`);
  // happy-dom applies real CSS but has no layout engine. This explicit geometry shim uses computed
  // font/line-height/margins/gutters and conservative wrapping; native layout is checked by the opt-in harness.
  const style = (el: any) => window.getComputedStyle(el);
  const num = (value: string) => parseFloat(value) || 0;
  const font = (el: any): number => {
    if (el.closest(".klutch-denial") && !el.closest(".foot")) return 13.3 - 4 / 3;
    return num(style(el).fontSize) || (el.parentElement ? font(el.parentElement) : 13.3);
  };
  const leading = (el: any) => {
    const value = style(el).lineHeight;
    return value.endsWith("px") ? num(value) : (num(value) || 1.45) * font(el);
  };
  const width = (el: any): number => el.classList.contains("sheet") ? 816 : (el.parentElement ? width(el.parentElement) : 816) - num(style(el).paddingLeft) - num(style(el).paddingRight) - num(style(el).marginLeft) - num(style(el).marginRight);
  const height = (el: any): number => {
    const cs = style(el);
    if (cs.position === "absolute") return 0;
    if (el.classList.contains("sheet")) return 1056;
    if (num(cs.height)) return num(cs.height);
    if (el.children.length) return num(cs.paddingTop) + Array.from(el.children).reduce<number>((sum, child: any) => sum + height(child) + num(style(child).marginTop) + num(style(child).marginBottom), 0) + num(cs.paddingBottom);
    const text = el.textContent?.trim() || "";
    if (!text) return 0;
    return Math.max(1, Math.ceil(text.length * font(el) * 0.51 / Math.max(1, width(el)))) * leading(el);
  };
  const top = (el: any): number => {
    if (el.classList.contains("sheet")) return 0;
    if (el.classList.contains("foot")) return 1056 - num(style(el).bottom) - 22;
    if (!el.parentElement) return 0;
    let y = top(el.parentElement) + num(style(el.parentElement).paddingTop) + num(style(el).marginTop);
    for (const sibling of Array.from(el.parentElement.children) as any[]) {
      if (sibling === el) break;
      if (style(sibling).position !== "absolute") y += height(sibling) + num(style(sibling).marginTop) + num(style(sibling).marginBottom);
    }
    return y;
  };
  Object.defineProperty(window.HTMLElement.prototype, "getBoundingClientRect", { configurable: true, value: function (this: any) { const y = top(this), h = this.classList.contains("foot") ? 22 : height(this); return { x: 0, y, top: y, bottom: y + h, left: 0, right: width(this), width: width(this), height: h, toJSON() {} }; } });
  const context = vm.createContext({ document: window.document, console });
  vm.runInContext(helpers + logoCode + renderingCode + existingCode, context);
  const render = (id: string, overrides: Record<string, unknown> = {}) => context.buildDoc(id, policy, null, { ...fixture, ...overrides });
  const mount = (html: string) => { window.document.body.innerHTML = html; return window.document.body; };
  return { window, context, render, mount, style };
}
const contentText = (node: any): string => node.nodeType === 3 ? (/\S/.test(node.textContent) ? node.textContent : "") : [...node.childNodes].map(contentText).join("");
const bodyText = (root: any) => [...root.querySelectorAll(".ltr")].map(contentText).join("").replace(/\s+/g, " ").trim();
function assertSafe(root: any) {
  for (const sheet of root.querySelectorAll(".sheet")) {
    const footer = sheet.querySelector(".foot");
    expect(footer?.textContent).toBe("Klutch Risk Retention Group  |  424 Church Street, Suite 800, Nashville, Tennessee 37219");
    expect(footer.parentElement).toBe(sheet);
    for (const block of sheet.querySelector(".ltr").children) expect(block.getBoundingClientRect().bottom).toBeLessThanOrEqual(Math.min(980, footer.getBoundingClientRect().top - 16));
  }
}

describe("Klutch scoped correspondence spacing and renderer geometry", () => {
  it("executes all embedded scripts' syntax checks without bootstrapping the app", () => {
    for (const [, code] of source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) expect(() => new vm.Script(code)).not.toThrow();
  });
  // Captured from actual buildDoc/buildExistingPoiCorrespondence at 4ad5b717 for the fictional fixture.
  // DEC alone updated 2026-12-08 for the owner's requested removal of the Prepared by block.
  it.each([
    ["den", "d1352cae290609e406a659b8d5b21bf334baaf2d1d3fc0e3443725be0f894940"],
    ["car", "38311ad8ecf1a4a72c309f81591240cf7fdc5346f588396db7d7cd7c26ebc73f"],
    ["can", "9d065d87f076f94be15a5245026535bd3147db0c3af3ea7ca076a67fed43647e"],
    ["dec", "6c75423852d784966bf84a563ac65766874b7461b803ad869da6a8d42c59f912"],
    ["dop", "8366f0be2db5d9a1ecd072411c09ad7068c811bc035400255a605f1ebffcb3bb"],
    ["existing", "32f500e703606159fa2ded8877a9223eaba5ffb14f87b181152f2202a52c5e7d"],
  ])("preserves the original %s rendered text including the exact footer", (id, digest) => {
    const m = model(), result = id === "existing" ? m.context.buildExistingPoiCorrespondence(policy, fixture) : m.render(id);
    const text = contentText(m.mount(result.html)).replace(/\s+/g, " ").trim();
    expect(createHash("sha256").update(text).digest("hex")).toBe(digest);
  });
  it("applies readable letter leading and block rhythm at unchanged body, logo and footer sizes", () => {
    const m = model(); const root = m.mount(m.render("car").html);
    const letter = root.querySelector(".ltr")!, p = letter.querySelector("p")!, ln = letter.querySelector(".ln")!, gap = letter.querySelector(".gap")!;
    expect(m.style(letter).fontSize).toBe("13.3px"); expect(m.style(letter).lineHeight).toBe("1.6");
    expect(m.style(letter).paddingTop).toBe("56px"); expect(m.style(letter).paddingLeft).toBe("56px");
    expect(m.style(p).marginTop).toBe("0px"); expect(m.style(p).marginBottom).toBe("12px");
    expect(m.style(ln).lineHeight).toBe("1.45"); expect(m.style(gap).height).toBe("14px");
    expect(m.style(letter.querySelector(".lg")!).height).toBe("53px"); expect(m.style(letter.querySelector(".lg")!).marginBottom).toBe("20px");
    const closing = letter.querySelector(".ltr-closing")!;
    expect(m.style(closing).marginTop).toBe("18px"); expect(m.style(closing.querySelector("p")!).marginBottom).toBe("18px");
    expect(m.style(root.querySelector(".foot")!).fontSize).toBe("10px");
  });
  it.each(["den", "car", "can"])("keeps a normal actual %s renderer on one footer-safe page with locked signoff", id => {
    const m = model(), result = m.render(id), root = m.mount(result.html);
    expect(result.miss).toEqual([]); expect(root.querySelectorAll(".sheet")).toHaveLength(1); assertSafe(root);
    const closing = root.querySelector(".ltr-closing")!;
    expect(closing.textContent).toContain("Sincerely,Morgan EllisLiability Claims SpecialistKlutch Risk Retention Groupclaims@klutchinsurance.com");
    expect(root.textContent).not.toContain("Unapproved");
    if (id === "den") { expect(root.querySelector(".klutch-denial")).not.toBeNull(); expect(root.textContent).toContain("denies liability and physical damage coverage"); }
    if (id === "car") expect(closing.textContent).toContain("Enclosures:  Policy Declarations; Coverage Denial");
    if (id === "can") expect(root.textContent).toContain("November 12, 2026 at 11:59 p.m.");
  });

  it("keeps enhanced cancellation policy-wide and lists all vehicles without requiring a claim selection", () => {
    const m = model();
    m.context.isModelDeclaration = (s: any) => s.declarationModel === "model-2026-12";
    const vehicles = [
      { id: "one", vehicle: "2026 SYNTHETIC Sedan", vin: "1HGCM82633A000001" },
      { id: "two", vehicle: "2026 SYNTHETIC Coupe", vin: "1HGCM82633A000002" },
    ];
    const result = m.render("can", { declarationModel: "model-2026-12", vehicles, claimVehicleId: "two" });
    expect(result.miss).toEqual([]);
    const root = m.mount(result.html); assertSafe(root);
    for (const vehicle of vehicles) expect(root.textContent).toContain(vehicle.vin);
    expect(root.textContent).toContain("Vehicles:");
    expect(root.textContent).toContain("All coverage under this policy ends.");
    expect(root.textContent).toContain("your leases of the vehicles listed above have been terminated");
    expect(root.textContent).not.toContain("Coverage applied only to the vehicle listed above.");
  });

  it.each(["den", "car", "can"])("preserves actual %s letter text when pagination is disabled versus enabled", id => {
    const m = model(); const actual = bodyText(m.mount(m.render(id).html));
    vm.runInContext("paginateLetter=html=>html", m.context);
    expect(bodyText(m.mount(m.render(id).html))).toBe(actual);
  });
  it("paginates long supporting records without truncation, duplicate text, footer collision or split closing", () => {
    const m = model(), rec = "Fictional reviewed supporting record with retained source reference. ".repeat(110);
    const result = m.render("car", { rec }); const root = m.mount(result.html);
    expect(root.querySelectorAll(".sheet").length).toBeGreaterThan(2); assertSafe(root);
    expect(root.querySelectorAll(".ltr-closing")).toHaveLength(1);
    expect(root.querySelector(".sheet:last-child .ltr-closing")).not.toBeNull();
    const text = bodyText(root); vm.runInContext("paginateLetter=html=>html", m.context);
    expect(bodyText(m.mount(m.render("car", { rec }).html))).toBe(text);
    expect(m.window.document.querySelectorAll('body>div[style*="-30000px"]')).toHaveLength(0);
  });
  it.each(["den", "can"])("paginates oversized plain %s vehicle fields with no lost text or split signoff", id => {
    const m = model(), longPolicy = { ...policy, vehicle: "Fictional vehicle specification ".repeat(150) };
    const result = m.context.buildDoc(id, longPolicy, null, fixture), root = m.mount(result.html), text = bodyText(root);
    expect(root.querySelectorAll(".sheet").length).toBeGreaterThan(1); assertSafe(root);
    expect(root.querySelectorAll(".ltr-closing")).toHaveLength(1);
    vm.runInContext("paginateLetter=html=>html", m.context);
    expect(bodyText(m.mount(m.context.buildDoc(id, longPolicy, null, fixture).html))).toBe(text);
  });
  it("moves an intact closing to a new page instead of allowing it over the footer", () => {
    const m = model(), footer = vm.runInContext("FOOT", m.context);
    const root = m.mount(m.context.paginateLetter('<div class="sheet"><div class="ltr"><div style="height:825px">Fictional body</div><div class="ltr-closing"><p>Sincerely,</p><div class="ln">Morgan Ellis</div><div class="ln">Liability Claims Specialist</div><div class="ln">Klutch Risk Retention Group</div><div class="ln">claims@klutchinsurance.com</div></div></div>'+footer+'</div>'));
    expect(root.querySelectorAll(".sheet")).toHaveLength(2);
    expect(root.querySelector(".sheet:first-child .ltr-closing")).toBeNull();
    expect(root.querySelector(".sheet:last-child .ltr-closing")?.textContent).toContain("Morgan Ellis");
    assertSafe(root);
  });
  it("rejects an indivisible oversized block and always removes its measurement container", () => {
    const m = model(); expect(() => m.context.paginateLetter('<div class="sheet"><div class="ltr"><div class="ltr-closing" style="height:1200px">Oversized fictional closing</div></div></div>')).toThrow("no clipped document");
    expect(m.window.document.querySelectorAll('body>div[style*="-30000px"]')).toHaveLength(0);
  });
  it("shares spacing with existing-POI correspondence without changing its reviewed content or validation", () => {
    const m = model(), result = m.context.buildExistingPoiCorrespondence(policy, fixture), root = m.mount(result.html);
    expect(result.miss).toEqual([]); expect(m.style(root.querySelector(".ltr")!).lineHeight).toBe("1.6");
    expect(m.style(root.querySelector(".ltr-closing")!).marginTop).toBe("18px");
    expect(m.style(root.querySelector(".ltr-closing>p")!).marginBottom).toBe("18px");
    expect(root.textContent).toContain(fixture.poiPosition); expect(root.textContent).toContain("does not issue, register, renew, endorse, cancel");
    expect(root.textContent).toContain("Morgan Ellis"); expect(root.querySelectorAll(".sheet")).toHaveLength(1);
  });
  it("preserves actual declaration and DOP two-page style behavior and geometry lanes", () => {
    const m = model(); let root = m.mount(m.render("dec").html), dec = root.querySelector(".dec")!;
    expect(root.querySelectorAll(".sheet")).toHaveLength(2); expect(root.querySelector(".ltr")).toBeNull();
    expect(m.style(dec).fontSize).toBe("12.5px"); expect(m.style(dec).lineHeight).toBe("1.4"); expect(m.style(dec).paddingTop).toBe("48px");
    expect(m.style(root.querySelector(".dec>.foot")!).left).toBe("48px"); expect(root.textContent).toContain("$250.00");
    root = m.mount(m.render("dop").html); const dop = root.querySelector(".dopdoc")!;
    expect(root.querySelectorAll(".sheet")).toHaveLength(2); expect(root.querySelector(".ltr")).toBeNull();
    expect(m.style(dop).fontSize).toBe("13.3px"); expect(m.style(dop).lineHeight).toBe("1.48"); expect(m.style(dop).paddingTop).toBe("42px"); expect(m.style(dop).paddingLeft).toBe("68px");
    expect(m.style(root.querySelector(".dop-signature-wrap")!).height).toBe("22px"); expect(m.style(root.querySelector(".dop-print-block")!).marginTop).toBe("24px");
    expect(m.style(root.querySelector(".dop-signatures")!).gridTemplateAreas).toContain('"signature date"');
    expect(m.style(root.querySelector(".dopdoc p")!).marginBottom).toBe("10px"); expect(root.textContent).toContain("E-signature certification pending");
  });
});

if (process.env.KLUTCH_LETTER_HARNESS_DIR) {
  const dir = path.resolve(process.env.KLUTCH_LETTER_HARNESS_DIR); fs.mkdirSync(dir, { recursive: true });
  const samples = [["denial", "den", {}], ["carrier", "car", {}], ["cancellation", "can", {}], ["carrier-long", "car", { rec: "Fictional reviewed supporting record with retained source reference. ".repeat(110) }], ["existing-poi", "existing", {}], ["declarations", "dec", {}], ["dop", "dop", {}]] as const;
  for (const [name, id, overrides] of samples) {
    const draft = { ...fixture, ...overrides, pn: "DRAFT-KIC-VA-999998" }, draftPolicy = { ...policy, number: draft.pn };
    const call = id === "existing" ? `buildExistingPoiCorrespondence(${JSON.stringify(policy)},${JSON.stringify(fixture)})` : `buildDoc(${JSON.stringify(id)},${JSON.stringify(draftPolicy)},null,${JSON.stringify(draft)})`;
    const code = `${helpers}\n${logoCode}\n${renderingCode}\n${existingCode}\nconst result=${call};document.body.innerHTML=result.html;
document.querySelectorAll(".sheet").forEach(sheet=>{sheet.classList.add("klutch-draft");const stamp=document.createElement("div");stamp.className="klutch-draft-stamp";stamp.textContent="DRAFT — FICTIONAL LAYOUT TEST ONLY — NOT ISSUED";sheet.prepend(stamp)});
window.klutchLayoutReport=[...document.querySelectorAll(".sheet")].map(sheet=>{const body=sheet.querySelector(".ltr"),footer=sheet.querySelector(".foot");return {letter:!!body,footerTop:footer?.getBoundingClientRect().top-sheet.getBoundingClientRect().top,bodyBottom:body?Math.max(...[...body.children].filter(el=>el!==footer).map(el=>el.getBoundingClientRect().bottom-sheet.getBoundingClientRect().top)):null}});
console.assert(window.klutchLayoutReport.every(page=>!page.letter||page.bodyBottom<=Math.min(980,page.footerTop-16)),"Letter overlaps footer",window.klutchLayoutReport);document.documentElement.dataset.ready="true";`;
    fs.writeFileSync(path.join(dir, `${name}.html`), `<!doctype html><html><head><meta charset="utf-8"><title>Fictional Klutch ${name} layout check</title><style>${styles}</style></head><body><script>${code.replace(/<\/script/gi, "<\\/script")}</script></body></html>\n`);
    const m = model(), rendered = id === "existing" ? m.context.buildExistingPoiCorrespondence(policy, fixture) : m.context.buildDoc(id, draftPolicy, null, draft);
    const root = m.mount(rendered.html);
    root.querySelectorAll(".sheet").forEach(sheet => {
      sheet.classList.add("klutch-draft"); const stamp = m.window.document.createElement("div"); stamp.className = "klutch-draft-stamp";
      stamp.textContent = "DRAFT — FICTIONAL LAYOUT TEST ONLY — NOT ISSUED"; sheet.prepend(stamp);
    });
    fs.writeFileSync(path.join(dir, `${name}.print.html`), `<!doctype html><html><head><meta charset="utf-8"><title>Fictional Klutch ${name}</title><style>${styles}</style></head><body>${root.innerHTML}</body></html>\n`);
  }
  console.log(`Offline native-geometry browser/PDF harness written to ${dir}`);
}
