import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
import { Window } from "happy-dom";

const source = fs.readFileSync("client/public/klutch-declarations-model.js", "utf8");
const windows: Window[] = [];
afterEach(async () => { for (const w of windows.splice(0)) await w.happyDOM.close(); });
function model() {
  const window: Record<string, any> = {};
  vm.runInNewContext(source, { window });
  return window.KlutchDeclarationModel;
}
function dom(html: string) {
  const w = new Window({ settings: { disableJavaScriptEvaluation: true } });
  windows.push(w); w.document.body.innerHTML = html;
  return w.document;
}
function vehicle(index = 0) {
  const premiums = index === 0 ? [620.46, 248.18, 165.45, 3115.66, 5991.8] : [620.46, 248.18, 165.45, 2717.99, 5227.03];
  return {
    id: "synthetic-" + index, vehicle: "2026 Example " + (index === 0 ? "Model Alpha" : "Model Beta " + index),
    vin: "SYNTHETICVIN" + String(index).padStart(6, "0"), bodyStyle: "Coupe", use: "Personal use",
    valueBasis: "stated value", statedValue: index === 0 ? 270300 : 235800,
    coverages: [
      { label: "Bodily injury liability", limit: "$10,000 each person / $20,000 each accident", premium: premiums[0] },
      { label: "Property damage liability", limit: "$10,000 each accident", premium: premiums[1] },
      { label: "Personal injury protection", limit: "$10,000 each person", premium: premiums[2] },
      { label: "Uninsured motorist bodily injury", limit: "Rejected" },
      { label: "Uninsured motorist property damage", limit: "Not included" },
      { label: "Comprehensive", limit: "Limit of stated value.", deductible: "$1,000", premium: premiums[3] },
      { label: "Collision", limit: "Limit of stated value.", deductible: "$1,000", premium: premiums[4] },
    ],
    totalPremium: index === 0 ? 10141.55 : 8979.11,
  };
}
function config(n = 1): Record<string, any> {
  return {
    logo: "data:image/png;base64,AA==", footer: "Synthetic footer", policyNumber: "FL-SYNTHETIC-0001",
    member: "SYNTHETIC MEMBER", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY, FL 00000",
    dateIssued: "2026-12-08", effectiveOn: "2026-12-12", expiresOn: "2027-12-11", termMonths: 12,
    transactionType: "New business", vehicles: Array.from({ length: n }, (_, i) => vehicle(i)),
    lessor: { name: "SYNTHETIC LESSOR", address: "2 SYNTHETIC AVENUE", city: "SYNTHETIC CITY, FL 00000" },
    garagingAddress: { address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY, FL 00000" },
    operators: [{ name: "SYNTHETIC MEMBER" }],
  };
}

describe("isolated Klutch declarations model", () => {
  it("exposes only a pure browser renderer and inline scoped CSS", () => {
    const m = model(); expect(typeof m.render).toBe("function"); expect(typeof m.css).toBe("string");
    expect(Object.isFrozen(m)).toBe(true);
    for (const forbidden of ["fetch(", "localStorage", "document.", "require(", "import "]) expect(source).not.toContain(forbidden);
    expect(source).not.toContain(".dec{");
    const d = config(); const before = JSON.stringify(d); const a = m.render(d); const b = m.render(d);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b)); expect(JSON.stringify(d)).toBe(before);
    expect(a.html).toContain('<style data-klutch-declarations-model="true">');
  });

  it("matches source page-one wording, ordering, dates and exact single premium with latest metadata omission", () => {
    const result = model().render(config()); expect(result.miss).toEqual([]);
    const doc = dom(result.html), pages = doc.querySelectorAll(".sheet"); expect(pages).toHaveLength(2);
    const p1 = pages[0].textContent!;
    for (const phrase of [
      "Policy number FL-SYNTHETIC-0001 | Date issued December 8, 2026",
      "Auto insurance policy declarations",
      "Your coverage begins on December 12, 2026 at 12:01am. It expires on December 11, 2027 at 12:01am.",
      "Named insured", "Garaging address", "Coupe",
      "The following coverages apply to the vehicle shown unless otherwise noted.",
      "Premium: $620.46", "Premium: $248.18", "Premium: $165.45", "Premium: $3,115.66", "Premium: $5,991.80",
      "$1,000 deductible. Limit of stated value.", "Total premium for policy period", "$10,141.55",
    ]) expect(p1).toContain(phrase);
    expect([...pages[0].querySelectorAll(".model-label")].map(e => e.textContent)).toEqual([
      "Bodily injury liability *", "Property damage liability *", "Personal injury protection *",
      "Uninsured motorist bodily injury", "Uninsured motorist property damage", "Comprehensive *", "Collision *", "Total premium for policy period",
    ]);
    expect(p1).not.toContain("Underinsured"); expect(p1).not.toContain("actual cash value");
    expect(p1).not.toContain("Personal use"); expect(p1).not.toContain("Stated value: ");
    expect(pages[0].querySelectorAll(".model-coverage-premium")).toHaveLength(5);
  });

  it("matches every new page-two section and removes signature / standalone RRG notice", () => {
    const doc = dom(model().render(config()).html), p2 = doc.querySelectorAll(".sheet")[1];
    expect([...p2.querySelectorAll("h2")].map(e => e.textContent)).toEqual([
      "Vehicle lessor", "Policy information", "Other coverages", "Policy forms", "Premium", "Florida law", "Cancellation", "Fraud warning", "Policy Documents",
    ]);
    for (const phrase of [
      "Policy number FL-SYNTHETIC-0001", "SYNTHETIC LESSOR", "2 SYNTHETIC AVENUE", "Transaction", "New business", "Policy term", "12 months",
      "SYNTHETIC MEMBER, named insured. No additional operators.", "PIP death benefit", "See policy",
      "Medical payments", "Rental reimbursement", "Towing and labor",
      "Klutch Risk Retention Group Florida personal auto policy, with endorsements as issued.",
      "The total premium is the sum of the coverage premiums shown on the first page. No policy fees, taxes, surcharges or discounts apply.",
      "This policy may be cancelled or nonrenewed as provided in the policy and in section 627.728, Florida Statutes.",
      "Any person who knowingly and with intent to injure, defraud, or deceive any insurer files a statement of claim or an application containing any false, incomplete, or misleading information is guilty of a felony of the third degree.",
      "These declarations summarize your coverage. Refer to your policy for complete terms, conditions, limits, and exclusions. For policy documents or to report a claim, email claims@klutchinsurance.com.",
      "Coverage applies to the vehicle(s) listed in these declarations during the applicable policy period, subject to the terms of the lessor’s agreement and the policy’s terms and conditions.",
    ]) expect(p2.textContent).toContain(phrase);
    expect(p2.querySelectorAll(".model-footer")).toHaveLength(1);
    for (const phrase of ["Authorized representative", "signature", "Risk retention group notice", "DRAFT", "review pending", "Prepared by"]) expect(p2.textContent).not.toContain(phrase);
  });

  it("shows two per-vehicle coverage premiums and totals plus the combined $19,120.66", () => {
    const doc = dom(model().render(config(2)).html), p1 = doc.querySelectorAll(".sheet")[0];
    expect(doc.querySelectorAll(".sheet")).toHaveLength(2);
    expect(p1.textContent).toContain("vehicles shown"); expect(p1.querySelectorAll(".model-vehicle")).toHaveLength(2);
    expect(p1.querySelectorAll(".model-coverage-premium")).toHaveLength(10);
    for (const phrase of ["Model Alpha premium: $620.46", "Model Beta 1 premium: $620.46", "Model Alpha: $10,141.55", "Model Beta 1: $8,979.11", "Total premium for policy period, all vehicles", "$19,120.66"]) expect(p1.textContent).toContain(phrase);
    expect(p1.textContent).not.toContain("Premium: ");
    const custom = dom(model().render(config(2), { vehicleLabel: (_v: unknown, i: number) => i === 0 ? "911 Turbo S" : "911 GT3" }).html);
    expect(custom.querySelector(".sheet")!.textContent).toContain("911 Turbo S premium: $620.46");
    expect(custom.querySelector(".sheet")!.textContent).toContain("911 GT3 premium: $620.46");
  });

  it("prints the updated 12pt total and Florida statute references in the supplied section order", () => {
    const doc = dom(model().render(config(2)).html), pages = doc.querySelectorAll(".sheet");
    expect(pages[0].querySelector(".model-total .model-label")!.textContent).toBe("Total premium for policy period, all vehicles");
    expect(pages[0].querySelector(".model-total-amount")!.textContent).toBe("$19,120.66");
    expect(model().css).toContain('.model-total-amount{font-size:16px;line-height:1.2;font-weight:700}');
    expect(pages[1].textContent).toContain("Total premium for policy period: $19,120.66 (Model Alpha $10,141.55; Model Beta 1 $8,979.11).");
    for (const phrase of ["Florida law", "Chapter 324, Florida Statutes", "sections 627.730 through 627.7405, Florida Statutes", "section 627.727, Florida Statutes", "section 627.728, Florida Statutes", "Section 817.234, Florida Statutes"])
      expect(pages[1].textContent).toContain(phrase);
    expect(pages[1].textContent).not.toContain("unused PIP limit");
    const nonFlorida = config(); nonFlorida.state = "MD"; nonFlorida.policyForms = "SYNTHETIC MD FORM"; nonFlorida.fraudWarning = "";
    const other = dom(model().render(nonFlorida).html);
    expect(other.body.textContent).not.toContain("Florida law"); expect(other.body.textContent).not.toContain("section 627.728");
  });

  it.each([3, 4, 5, 6, 7, 8, 9, 10])("keeps all %i vehicles in labeled two-page continuation pairs without duplicated overall totals", n => {
    const d = config(n), result = model().render(d); expect(result.miss).toEqual([]);
    const doc = dom(result.html), pages = doc.querySelectorAll(".sheet"); expect(pages).toHaveLength(Math.ceil(n / 2) * 2);
    for (let i = 0; i < pages.length; i++) {
      expect(pages[i].getAttribute("data-model-page")).toBe(String(i + 1));
      expect(pages[i].querySelectorAll(".model-footer")).toHaveLength(1);
      expect(pages[i].textContent).toContain("Vehicle schedule " + (Math.floor(i / 2) + 1));
    }
    for (const v of d.vehicles) {
      expect([...pages].filter(p => p.textContent!.includes(v.vin))).toHaveLength(2);
      expect([...pages].filter(p => p.textContent!.includes(v.vehicle))).toHaveLength(2);
    }
    expect(doc.querySelectorAll(".model-page1 .model-vehicle")).toHaveLength(n);
    expect(doc.querySelectorAll(".model-policy-total")).toHaveLength(1);
    const total = (1014155 + (n - 1) * 897911) / 100;
    expect(doc.querySelector(".model-policy-total")!.textContent).toContain(total.toLocaleString("en-US", { style: "currency", currency: "USD" }));
    expect(doc.querySelectorAll(".model-page2")[0].textContent).toContain("coverage pages");
  });

  it("guards unsupported counts, rows, duplicate coverages and long fields rather than truncating", () => {
    for (const n of [0, 11]) { const result = model().render(config(n)); expect(result.html).toBe(""); expect(result.miss.join(" ")).toContain("one to ten"); }
    const tooMany = config(10); tooMany.vehicles[0].coverages.push({ label: "Synthetic extra", limit: "Not included" });
    tooMany.vehicles[0].coverages.push({ label: "Another synthetic extra", limit: "Not included" });
    expect(model().render(tooMany).html).toBe("");
    const duplicate = config(); duplicate.vehicles[0].coverages.push(duplicate.vehicles[0].coverages[0]);
    expect(model().render(duplicate).miss.join(" ")).toContain("Duplicate coverage");
    const long = config(3); long.vehicles[2].vehicle = "X".repeat(101);
    expect(model().render(long).html).toBe("");
    const wrong = config(); wrong.vehicles[0].coverages = undefined;
    expect(model().render(wrong).html).toBe("");
    const longLimit = config(); longLimit.vehicles[0].coverages[0].limit = "X".repeat(141);
    expect(model().render(longLimit).html).toBe("");
    const longFooter = config(); longFooter.footer = "X".repeat(181);
    expect(model().render(longFooter).html).toBe("");
  });

  it("preserves supplied ACV physical coverage without requiring or displaying body / use / stated values", () => {
    const d = config(); delete d.vehicles[0].bodyStyle;
    for (const c of d.vehicles[0].coverages) if (["Comprehensive", "Collision"].includes(c.label)) c.limit = "Limit of actual cash value.";
    const result = model().render(d); expect(result.miss).toEqual([]);
    const doc = dom(result.html); expect(doc.body.textContent).toContain("$1,000 deductible. Limit of actual cash value.");
    for (const metadata of ["Personal use", "Stated value:", "Coupe", "Limit of stated value."]) expect(doc.body.textContent).not.toContain(metadata);
    expect(doc.body.textContent).toContain("$10,141.55");
  });

  it("does not infer UM rejection, personal use, stated value, PIP, or coverages for another state", () => {
    const d = config(); d.policyNumber = "MD-SYNTHETIC-0001"; d.city = "SYNTHETIC CITY, MD 00000";
    d.vehicles[0].use = ""; d.vehicles[0].bodyStyle = ""; d.vehicles[0].valueBasis = ""; d.vehicles[0].statedValue = "";
    d.vehicles[0].coverages = [{ label: "Bodily injury liability", limit: "$30,000 each person / $60,000 each accident", premium: 100 }]; d.vehicles[0].totalPremium = 100;
    const result = model().render(d), doc = dom(result.html);
    for (const phrase of ["Rejected", "Personal use", "Stated value", "PIP death benefit", "Florida personal auto", "felony of the third degree", "Personal injury protection"]) expect(doc.body.textContent).not.toContain(phrase);
    expect(result.miss).toContain("policy forms");
    d.vehicles[0].coverages.push({ label: "Uninsured motorist bodily injury", limit: "", premium: "" });
    expect(model().render(d).miss.join(" ")).toContain("Uninsured motorist bodily injury limit");
    expect(dom(model().render(d).html).body.textContent).not.toContain("Rejected");
  });

  it("accepts confirmed state-specific death benefit, fraud warning, forms, operators, and other coverage strings", () => {
    const d = config(); d.pipDeathBenefit = "$5,000 in addition to medical and disability benefits"; d.fraudWarning = "Confirmed synthetic warning.";
    d.policyForms = ["CONFIRMED FORM A", "CONFIRMED FORM B"]; d.operators = [{ name: d.member, role: "named insured" }, { name: "SYNTHETIC OPERATOR", role: "listed operator" }];
    const doc = dom(model().render(d).html);
    expect(doc.body.textContent).toContain(d.pipDeathBenefit); expect(doc.body.textContent).not.toContain("unused PIP limit");
    expect(doc.body.textContent).toContain(d.fraudWarning); expect(doc.body.textContent).not.toContain("felony of the third degree");
    expect(doc.body.textContent).toContain("CONFIRMED FORM A"); expect(doc.body.textContent).toContain("SYNTHETIC OPERATOR, listed operator.");
    expect(doc.body.textContent).not.toContain("No additional operators");
    d.policyNumber = "VA-SYNTHETIC-0001"; d.otherCoverages = { "Medical payments": "$2,000 each person" };
    expect(dom(model().render(d).html).body.textContent).toContain("$2,000 each person");
    expect(dom(model().render(d).html).body.textContent).not.toContain("PIP death benefit");
  });

  it("prints only explicitly listed operators without inventing the named insured as an operator", () => {
    const d = config(); d.operators = [{ name: "EXPLICIT SYNTHETIC OPERATOR" }];
    const doc = dom(model().render(d).html);
    const row = [...doc.querySelectorAll(".model-page2 .model-row")].find(e => e.querySelector(".model-label")?.textContent === "Listed operators")!;
    expect(row.textContent).toContain("EXPLICIT SYNTHETIC OPERATOR");
    expect(row.textContent).not.toContain("SYNTHETIC MEMBER"); expect(row.textContent).not.toContain("No additional operators");
    d.operators = []; expect(model().render(d).miss).toContain("listed operators");
  });

  it("escapes fields, helper output and logo attributes on every page", () => {
    const d = config(3); d.member = '<script>alert("x")</script>'; d.address = '<img src=x onerror="x">'; d.footer = '<b>Footer</b>';
    d.vehicles[2].vin = '<svg onload="x">'; d.vehicles[2].coverages[0].limit = '<a href="javascript:x">bad</a>';
    d.lessor.name = '<img src=x>'; d.logo = 'https://synthetic.test/logo.png" onerror="bad';
    const result = model().render(d, { ld: () => "<i>DATE</i>", money: (n: number) => "$" + n, vehicleLabel: () => "<i>VEHICLE</i>" });
    const doc = dom(result.html); expect(doc.querySelectorAll(".sheet")).toHaveLength(4);
    expect(doc.querySelectorAll("script,svg,a,i,b > img")).toHaveLength(0);
    expect(doc.querySelector(".model-company img")!.getAttribute("onerror")).toBe(null);
    for (const p of doc.querySelectorAll(".sheet")) expect(p.textContent).toContain(d.member);
    expect(doc.body.textContent).toContain(d.vehicles[2].vin); expect(doc.body.textContent).toContain("<i>VEHICLE</i>");
    expect(doc.body.textContent).toContain("<b>Footer</b>");
  });

  it("takes the legacy footer wrapper safely and keeps one inset footer per page", () => {
    const d = config(2); d.footer = '<div class="foot">Synthetic footer text</div>';
    const doc = dom(model().render(d).html);
    expect(doc.querySelectorAll(".foot")).toHaveLength(0); expect(doc.querySelectorAll(".model-footer")).toHaveLength(2);
    for (const footer of doc.querySelectorAll(".model-footer")) expect(footer.textContent).toBe("Synthetic footer text");
  });

  it("sums zero / string currency / fractional premiums in cents and exposes mismatches", () => {
    const d = config(); d.vehicles[0].coverages = [
      { label: "Bodily injury liability", limit: "$10,000", premium: "$0.10" },
      { label: "Property damage liability", limit: "$10,000", premium: 0.2 },
      { label: "Uninsured motorist bodily injury", limit: "$10,000", premium: 0 },
    ]; d.vehicles[0].totalPremium = 99;
    const result = model().render(d), doc = dom(result.html);
    expect(result.miss.join(" ")).toContain("total premium does not match coverage premiums");
    expect(doc.querySelector(".model-total")!.textContent).toContain("$0.30");
    expect(doc.querySelectorAll(".model-coverage-premium")).toHaveLength(3);
    expect(doc.body.textContent).toContain("Premium: $0.00");
  });

  it("suppresses inactive zero premiums and stars while retaining eight-row continuation schedules", () => {
    const d = config(10);
    for (const v of d.vehicles) {
      v.coverages[3].premium = 0; v.coverages[4].premium = "0.00";
      v.coverages.push({ label: "Underinsured motorist bodily injury", limit: "Rejected", premium: 0 });
    }
    const result = model().render(d); expect(result.miss).toEqual([]);
    const doc = dom(result.html); expect(doc.querySelectorAll(".sheet")).toHaveLength(10);
    for (const row of doc.querySelectorAll(".model-page1 .model-row")) {
      if (/^(Uninsured|Underinsured)/.test(row.textContent || "")) {
        expect(row.querySelector(".model-label")!.textContent).not.toContain("*");
        expect(row.querySelectorAll(".model-coverage-premium")).toHaveLength(0);
      }
    }
    expect(doc.querySelectorAll(".model-page1 .model-coverage-premium")).toHaveLength(50);
  });

  it("provides a usable blank preview and misses only declaration facts, without signing / claims gates", () => {
    const result = model().render({ vehicles: [{ id: "blank", vehicle: "", vin: "", coverages: [] }] });
    expect(dom(result.html).querySelectorAll(".sheet")).toHaveLength(2);
    for (const field of ["policy number", "named insured", "street address", "city / state / ZIP", "date issued", "effective date", "expiration date", "vehicle lessor", "lessor address", "garaging address", "Vehicle 1: VIN", "Vehicle 1: coverages"]) expect(result.miss).toContain(field);
    for (const field of ["handler name", "handler title", "date of loss", "claim number", "member number", "annual mileage"]) expect(result.miss).not.toContain(field);
    expect(result.miss.length).toBe(new Set(result.miss).size);
    expect(dom(result.html).body.textContent).not.toContain("pending");
  });

  it("documents and enforces exact Letter/source columns, logo position and fixed footer geometry", () => {
    for (const comment of ["612 x 792 pt = 816 x 1056 CSS px", "54 pt = 72 px", "504 pt = 672 px", "258/246 pt = 344/328 px", "252/252 pt = 336/336 px", "385.5 pt = 514 px", "759 pt = 1012 px"]) expect(source).toContain(comment);
    const css = model().css;
    for (const rule of ["width:816px;height:1056px", "padding:48px 72px 0", "width:344px;flex:0 0 344px", "width:328px;flex:0 0 328px", "width:336px;flex:0 0 336px", "gap:0", "width:230px;flex:0 0 230px", "height:54px", "left:72px;right:72px;top:1012px", "font-size:12.5px", 'font-family:"SS","Source Sans 3"', "margin-top:17.333333px", "break-after:page"]) expect(css).toContain(rule);
    expect(css).not.toContain(".dec "); expect(css).not.toContain("padding:48px 48px");
  });
});
