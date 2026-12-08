import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { calculateKlutchModelPremium } from "../shared/klutchPolicy";

// Owned files only: this spec and synthetic fixtures/results outside the repo.
// No application server, DB, real API, provider, customer files, or shared browser.
const artifactRoot = "/home/ubuntu/klutch-model-rebuild-20261208/browser";
const acceptancePath = path.join(artifactRoot, "acceptance.js");
const acceptance = fs.readFileSync(acceptancePath, "utf8");
const profiles = [
  { name: "1440-light", width: 1440, height: 1100, mode: "light" },
  { name: "390-prefers-dark", width: 390, height: 844, mode: "dark" },
  { name: "320-forced-colors", width: 320, height: 844, mode: "forced" },
];
const checkNames = [...acceptance.matchAll(/check\('([^']+)'/g)].map(match => match[1]);
for (const label of ["pages2", "pages3"]) checkNames.push(...[
  `${label}: every page content stays above 1012 footer`,
  `${label}: every footer is exactly unscaled 1012`,
  `${label}: every sheet is clean Letter 816x1056`,
]);
type Acceptance = { checks: Record<string, { pass: boolean; detail: unknown }>; evidence: Record<string, any> };
const results = new Map<string, Acceptance>();
const nativeResults = new Map<string, { pages: number; text: string }>();
const runnerErrors = new Map<string, string>();

async function runProfile(profile: typeof profiles[number]) {
  const root = path.join(artifactRoot, profile.name);
  fs.mkdirSync(root, { recursive: true });
  const legacy = { sel: "dec", set: "liab", sourceMode: "new", ptype: "n", pn: "", st: "FL", stateConfirmed: true, confirmedState: "FL", member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", vehicle: "2026 Synthetic Coupe", vin: "5YJ3E1EA1RF000001", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "FL", zip: "00000", eff: "2026-12-12", exp: "2027-12-12", term: "12", lease: "a", pip: "a", um: "a", outputMode: "pdf" };
  const registerPolicy = { id: 900042, policyNumber: "KIC-FL-900042", state: "FL", status: "active", effectiveOn: "2026-12-12", expiresOn: "2027-12-12", createdAt: "2026-12-08T12:00:00Z", terms: { memberName: "SYNTHETIC LEGACY REGISTER MEMBER", memberNumber: "SYNTHETIC LEGACY ID", memberStreet: "9 SYNTHETIC LEGACY STREET", memberCity: "SYNTHETIC CITY", memberState: "FL", memberZip: "00009", vehicle: "2026 Synthetic Legacy", vin: "5YJ3E1EA1RF000009", termMonths: 12 } };
  const bootstrap = `<script>
    window.__calls=[];window.__errors=[];window.__decoded=[];window.__ready=false;
    addEventListener('error',e=>window.__errors.push(e.message));
    addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason?.message||e.reason)));
    addEventListener('load',()=>window.__ready=true);
    if(!sessionStorage.getItem('acceptance-seeded')){localStorage.clear();sessionStorage.setItem('acceptance-seeded','1');localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(legacy)}));}
    window.fetch=async(url,options={})=>{
      const value=String(url),endpoint=value.startsWith('https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/')?'vpic':value.replace('/api/klutch-policy-documents','').split('?')[0];
      const call={url:value,endpoint,method:options.method||'GET',body:options.body?JSON.parse(options.body):null};window.__calls.push(call);
      let data;
      if(endpoint==='/signoff'&&call.method==='GET')data={signoff:{name:'SYNTHETIC APPROVED HANDLER',title:'SYNTHETIC SPECIALIST',revision:0},canEdit:false};
      else if(endpoint==='/register'&&call.method==='GET')data={policies:[${JSON.stringify(registerPolicy)}]};
      else if(endpoint==='/draft'&&call.method==='POST')data={ok:true};
      else if(endpoint==='vpic'){
        const vin=value.split('DecodeVinValues/')[1].split('?')[0];await new Promise(r=>setTimeout(r,vin.endsWith('000003')?300:20));
        window.__decoded.push(vin);data={Results:[{ModelYear:'2026',Make:'SYNTHETIC',Model:'Model-'+Number(vin.slice(-1)),BodyClass:'Coupe'}]};
      }else{call.unknown=true;window.__errors.push('Blocked unknown fetch '+value);throw Error('Blocked unknown fetch '+value);}
      return {ok:true,status:200,json:async()=>data};
    };
    window.print=()=>parent.__capturePrint(document.querySelector('#allroot').innerHTML);
  <\/script>`;
  // Preserve all active source markup and scripts. Only the source LOGO is replaced.
  const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8")
    .replace(/const LOGO="[\s\S]*?";/, `const LOGO="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/%3E";`)
    .replace("<script>", bootstrap + "<script>");
  fs.writeFileSync(path.join(root, "active-synthetic-source.html"), source);
  const fixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:${profile.width}px;height:${profile.height}px}</style><pre id="result">PENDING</pre><iframe></iframe><script>window.__profile=${JSON.stringify(profile)};${acceptance.replace(/<\/script/gi, "<\\/script")}</script>`;
  fs.writeFileSync(path.join(root, "fixture.html"), fixture);
  const unknownHttp: string[] = [];
  const server = http.createServer((req, res) => {
    const url = (req.url || "").split("?")[0];
    if (url === "/favicon.ico") { res.writeHead(204); res.end(); return; }
    let body: string | undefined;
    if (url === "/fixture.html") body = fixture;
    else if (url === "/active-source.html") body = source;
    else if (url === "/native.html") body = fs.readFileSync(path.join(root, "native-boundary.html"), "utf8");
    if (body === undefined) { unknownHttp.push(url); res.writeHead(451); res.end("Blocked nonfixture path"); return; }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("content-security-policy", "connect-src 'none'; img-src data:; font-src data:; object-src 'none'");
    res.end(body);
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = (server.address() as { port: number }).port;
  // A separate Node process launches Chromium so this process can serve the fixture.
  const launch = (args: string[]) => new Promise<string>((resolve, reject) => {
    import("node:child_process").then(({ execFile }) => execFile("/usr/bin/chromium", args, { encoding: "utf8", timeout: 35000, maxBuffer: 16_000_000 }, (err, stdout, stderr) => {
      fs.appendFileSync(path.join(root, "chromium.stderr.log"), stderr || "");
      if (err) reject(err); else resolve(stdout);
    }));
  });
  const browserFlags = ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--no-first-run", "--no-default-browser-check", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${path.join(root, "private-chromium-profile")}`, `--window-size=${profile.width},${profile.height}`, ...(profile.mode === "dark" ? ["--force-dark-mode"] : []), ...(profile.mode === "forced" ? ["--force-high-contrast"] : [])];
  try {
    const dom = await launch([...browserFlags, "--virtual-time-budget=15000", "--dump-dom", `http://127.0.0.1:${port}/fixture.html`]);
    fs.writeFileSync(path.join(root, "dump-dom.html"), dom);
    const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom);
    if (!match || match[1] === "PENDING") throw Error("Chromium acceptance did not complete; inspect dump-dom.html");
    const result: Acceptance = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
    result.evidence.unknownHttp = unknownHttp;
    results.set(profile.name, result);
    fs.writeFileSync(path.join(root, "results.json"), JSON.stringify(result, null, 2) + "\n");
    for (const key of ["exportHtml", "printHtml", "twoVehicleHtml", "threeVehicleHtml"]) {
      if (result.evidence[key]) fs.writeFileSync(path.join(root, key + ".html"), result.evidence[key]);
    }
    if (result.evidence.printHtml) {
      const native = `<!doctype html><html><head><meta charset="utf-8"><title>SYNTHETIC Klutch native boundary</title><style>@page{size:letter;margin:0}html,body{margin:0;padding:0}.sheet{transform:none!important;margin:0!important;box-shadow:none!important;break-after:page}.sheet:last-child{break-after:auto}</style></head><body>${result.evidence.printHtml}</body></html>`;
      fs.writeFileSync(path.join(root, "native-boundary.html"), native);
      const pdf = path.join(root, "native-boundary.pdf");
      await launch([...browserFlags.filter(flag => !flag.startsWith("--user-data-dir=")), `--user-data-dir=${path.join(root, "native-chromium-profile")}`, "--no-pdf-header-footer", `--print-to-pdf=${pdf}`, "--virtual-time-budget=1000", `http://127.0.0.1:${port}/native.html`]);
      const info = execFileSync("pdfinfo", [pdf], { encoding: "utf8" });
      const pdfText = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
      fs.writeFileSync(path.join(root, "native-boundary.txt"), pdfText);
      fs.writeFileSync(path.join(root, "native-boundary.pdfinfo.txt"), info);
      nativeResults.set(profile.name, { pages: Number(/Pages:\s*(\d+)/.exec(info)?.[1]), text: pdfText });
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    for (const name of ["private-chromium-profile", "native-chromium-profile"]) fs.rmSync(path.join(root, name), { recursive: true, force: true });
  }
}

beforeAll(async () => {
  fs.mkdirSync(artifactRoot, { recursive: true });
  for (const profile of profiles) {
    try { await runProfile(profile); } catch (error) { runnerErrors.set(profile.name, String(error)); }
  }
  fs.writeFileSync(path.join(artifactRoot, "summary.json"), JSON.stringify({
    generatedAt: new Date().toISOString(), checksPerProfile: checkNames.length,
    profiles: profiles.map(profile => ({ profile: profile.name, runnerError: runnerErrors.get(profile.name), passed: Object.values(results.get(profile.name)?.checks || {}).filter(c => c.pass).length, failed: Object.entries(results.get(profile.name)?.checks || {}).filter(([,c]) => !c.pass).map(([name,c]) => ({ name, ...c })), exceptions: results.get(profile.name)?.evidence.exceptions, nativePages: nativeResults.get(profile.name)?.pages })),
  }, null, 2) + "\n");
}, 180000);

for (const profile of profiles) {
  describe(`isolated actual model form acceptance ${profile.name}`, () => {
    it.each(checkNames)("%s", name => {
      expect(runnerErrors.get(profile.name), "fixture runner must complete").toBeUndefined();
      const result = results.get(profile.name);
      expect(result?.checks[name], `No case may be dropped: ${name}; ${JSON.stringify(result?.evidence.exceptions)}`).toBeDefined();
      expect(result?.checks[name].pass, JSON.stringify(result?.checks[name].detail)).toBe(true);
    });
    it("has no uncaught stage errors or unknown local server requests", () => {
      expect(results.get(profile.name)?.evidence.exceptions).toEqual([]);
      expect(results.get(profile.name)?.evidence.unknownHttp).toEqual([]);
    });
    it("actual UI model premium matches pure server calculation at every row and combined cent", () => {
      const result = results.get(profile.name)?.evidence.calculation;
      expect(result).toBeDefined();
      const calculated = calculateKlutchModelPremium({ state: "FL", effectiveOn: "2026-12-12", expiresOn: "2027-12-12", comprehensiveDeductible: "$1,000", collisionDeductible: "$500", vehicles: result.vehicles });
      expect(result.totalPremium).toBe(calculated.totalPremium);
      expect(result.coverageWeeks).toBe(calculated.coverageWeeks);
      const displayRows = (rows: typeof calculated.coverages) => rows.map(row => ({ ...row,
        limit: row.label === "Bodily Injury Liability" ? row.limit.replace(" / ", " each person / ") + " each accident"
          : row.label === "Property Damage Liability" ? row.limit + " each accident"
          : row.label === "Personal Injury Protection" ? row.limit + " each person" : row.limit,
      }));
      expect(result.vehicles.map((v: any) => ({ id: v.id, totalPremium: v.totalPremium, coverages: v.coverages }))).toEqual(calculated.vehicles.map(v => ({ id: v.id, totalPremium: v.totalPremium, coverages: displayRows(v.coverages) })));
      expect(result.coverages).toEqual(displayRows(calculated.coverages));
    });
    it("native Chromium PDF of exact print payload is two Letter pages with both vehicles", () => {
      const native = nativeResults.get(profile.name);
      expect(native).toBeDefined();
      expect(native?.pages).toBe(2);
      expect(native?.text).toContain("5YJ3E1EA1RF000001");
      expect(native?.text).toContain("5YJ3E1EA1RF000002");
      expect(native?.text).toContain("FL-SYNTHETIC-0042");
      expect(native?.text).toContain("19,120.66");
      expect(native?.text).toContain("Sunbeam Fleet");
      const textPages = native!.text.split("\f").filter(page => page.trim());
      expect(textPages).toHaveLength(2);
      expect(textPages[0]).toContain("Coverage premiums, limits and deductibles");
      expect(textPages[1]).toContain("Policy information");
      expect(textPages.every(page => page.includes("424 Church Street"))).toBe(true);
    });
  });
}
