import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { calculateKlutchModelPremium, type KlutchPolicyVehicle } from "@shared/klutchPolicy";

// Actual source, private Chromium, synthetic facts only. No application server,
// live DB, provider, policy issuance, customer, email, or shared user browser.
const artifactRoot = "/home/ubuntu/claims-pdf-msrp-20261210/msrp/source-form";
const dates = { state: "FL" as const, effectiveOn: "2026-06-01", expiresOn: "2027-06-01" };
const vehicle = (index: number, valueBasis: "acv" | "stated", baseMsrp?: number | "") => ({
  id: `synthetic-optional-${index}`, vehicle: `2026 SYNTHETIC Model ${index}`,
  vin: `5YJ3E1EA1RF${String(index).padStart(6, "0")}`, valueBasis,
  ...(valueBasis === "stated" ? { statedValue: 99999 } : {}),
  ...(baseMsrp !== undefined ? { baseMsrp } : {}),
});
const scenarios = [
  { name: "omitted ACV MSRP", vehicles: [vehicle(1, "acv")] },
  { name: "blank ACV MSRP", vehicles: [vehicle(1, "acv", "")] },
  { name: "omitted formerly-stated MSRP", vehicles: [vehicle(1, "stated")] },
  { name: "blank formerly-stated MSRP", vehicles: [vehicle(1, "stated", "")] },
  { name: "mixed blank, omitted, positive MSRP", vehicles: [vehicle(1, "stated", ""), vehicle(2, "acv"), vehicle(3, "stated", 270300)] },
];
const form = {
  sel: "dec", set: "liab", sourceMode: "new", ptype: "n", pn: "", st: "FL", stateConfirmed: true, confirmedState: "FL",
  member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", leaseId: "SYNTHETIC LEASE",
  address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "FL", zip: "00000",
  eff: dates.effectiveOn, exp: dates.expiresOn, term: "12", lease: "a", pip: "a", um: "a", outputMode: "pdf",
  declarationModel: "model-2026-12", lessor: "metrocars", dateIssued: "2026-06-01",
  garagingSameAsMailing: true, operatorsConfirmed: true, operators: [{ name: "SYNTHETIC MEMBER" }],
};
const acceptance = `
(async()=>{
 const iframe=document.querySelector('iframe'),checks=[],evidence=[],calls=[],errors=[];
 let w,d;
 const check=(name,pass,detail)=>checks.push({name,pass:!!pass,detail:detail??null});
 const wait=async(fn,name)=>{for(let i=0;i<300;i++){if(fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('Timed out: '+name)};
 const archive=()=>{if(w){calls.push(...w.__calls);errors.push(...w.__errors)}};
 const reload=async()=>{archive();const loaded=new Promise(r=>iframe.onload=r);if(w)w.location.reload();else iframe.src='/source.html';await loaded;w=iframe.contentWindow;d=iframe.contentDocument;await wait(()=>w.__ready&&w.__msrpPolicyTerms&&!d.querySelector('#prt').disabled,'source ready')};
 const state=()=>w.eval('JSON.parse(JSON.stringify(F))');
 try{
  await reload();
  for(const scenario of ${JSON.stringify(scenarios)}){
   const next={...${JSON.stringify(form)},vehicles:scenario.vehicles,vin:scenario.vehicles[0].vin,vehicle:scenario.vehicles[0].vehicle};
   w.eval('F='+JSON.stringify(next)+';buildForm();preview();');
   const assess=phase=>{
    const terms=JSON.parse(JSON.stringify(w.__msrpPolicyTerms())),s=state();
    const missing=w.eval('result("dec").miss').filter(x=>x!=='policy number');
    check(scenario.name+': '+phase+' issue readiness',missing.length===0&&!d.querySelector('#ban').textContent.includes('base MSRP'),missing);
    check(scenario.name+': '+phase+' all vehicles preview',d.querySelectorAll('#pv .model-vehicle[data-vehicle-id]').length===scenario.vehicles.length);
    check(scenario.name+': '+phase+' MSRP input is optional',!d.querySelector('[data-vehicle-key="baseMsrp"]').required);
    check(scenario.name+': '+phase+' weekly allocation per blank vehicle',terms.vehicles.every((v,i)=>scenario.vehicles[i].baseMsrp>0||v.totalPremium===1820),terms.vehicles.map(v=>v.totalPremium));
    check(scenario.name+': '+phase+' value basis and stated value retained',terms.vehicles.every((v,i)=>v.valueBasis===scenario.vehicles[i].valueBasis&&v.statedValue===scenario.vehicles[i].statedValue));
    check(scenario.name+': '+phase+' positive MSRP unchanged',terms.vehicles.every((v,i)=>!(scenario.vehicles[i].baseMsrp>0)||v.baseMsrp===scenario.vehicles[i].baseMsrp));
    evidence.push({scenario:scenario.name,phase,terms,state:s});
   };
   assess('initial');
   // Exercise the native input handler, not a replacement serialization path.
   const input=d.querySelector('[data-vehicle-key="baseMsrp"]');
   input.value='23325';input.dispatchEvent(new w.Event('input',{bubbles:true}));
   check(scenario.name+': supplied positive input retained',state().vehicles[0].baseMsrp===23325);
   input.value='';input.dispatchEvent(new w.Event('input',{bubbles:true}));
   check(scenario.name+': clearing native field omits MSRP',state().vehicles[0].baseMsrp===undefined);
   assess('cleared');
   w.save();await new Promise(r=>setTimeout(r,1000));
   const saved=JSON.parse(w.localStorage.getItem('klutch_form_v3'));
   check(scenario.name+': saved draft omits cleared MSRP',!Object.hasOwn(saved.vehicles[0],'baseMsrp'));
   const ids=saved.vehicles.map(v=>v.id);await reload();
   check(scenario.name+': reload retains stable identities',JSON.stringify(state().vehicles.map(v=>v.id))===JSON.stringify(ids));
   assess('reloaded');
  }
  // Other required issuance fields remain gates; MSRP removal is not a bypass.
  w.eval('F.operatorsConfirmed=false;preview();');
  let rejected=false;try{w.__msrpPolicyTerms()}catch(e){rejected=/operators/.test(e.message)}
  check('other issuance requirements remain enforced',rejected);
  w.eval('F.operatorsConfirmed=true;F.member="";preview();');
  rejected=false;try{w.__msrpPolicyTerms()}catch(e){rejected=/member name/.test(e.message)}
  check('named insured remains required',rejected);
 }catch(error){errors.push(error.message)}
 archive();
 check('no issuance or nonfixture API call',calls.every(c=>['/signoff','/register','/draft'].includes(c.endpoint)),calls);
 check('source has no uncaught errors',errors.length===0,errors);
 document.querySelector('#result').textContent=JSON.stringify({checks,evidence,calls,errors});
})();`;

describe("actual Klutch source form optional MSRP (isolated synthetic browser)", () => {
  it("previews, passes real issue readiness, clears MSRP, saves and reloads all value bases and mixed vehicles", async () => {
    fs.mkdirSync(artifactRoot, { recursive: true });
    const seed = { ...form, vehicles: scenarios[0].vehicles, vin: scenarios[0].vehicles[0].vin, vehicle: scenarios[0].vehicles[0].vehicle };
    const bootstrap = `<script>
window.__calls=[];window.__errors=[];window.__ready=false;
addEventListener('error',e=>window.__errors.push(e.message));
addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason?.message||e.reason)));
addEventListener('load',()=>window.__ready=true);
if(!sessionStorage.getItem('msrp-seeded')){localStorage.clear();sessionStorage.setItem('msrp-seeded','1');localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(seed)}))}
window.fetch=async(url,options={})=>{
 const value=String(url),endpoint=value.replace('/api/klutch-policy-documents','').split('?')[0],method=options.method||'GET';
 const call={endpoint,method,body:options.body?JSON.parse(options.body):null};window.__calls.push(call);
 let data;
 if(endpoint==='/signoff'&&method==='GET')data={signoff:{name:'SYNTHETIC HANDLER',title:'SYNTHETIC SPECIALIST',revision:0},canEdit:false};
 else if(endpoint==='/register'&&method==='GET')data={policies:[]};
 else if(endpoint==='/draft'&&method==='POST')data={ok:true};
 else{window.__errors.push('Blocked API '+value);throw Error('Blocked API '+value)}
 return {ok:true,status:200,json:async()=>data};
};
<\/script>`;
    // Readiness instrumentation exposes the actual pure policyTerms closure only;
    // no source policy/document issue action is called or substituted.
    const original = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
    expect(original).toContain("  const snapshot = () => {");
    const source = original
      .replace(/const LOGO="[\s\S]*?";/, `const LOGO="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/%3E";`)
      .replace("<script>", bootstrap + "<script>")
      .replace("  const snapshot = () => {", "  window.__msrpPolicyTerms = policyTerms;\n  const snapshot = () => {");
    const fixture = `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre><iframe style="width:1440px;height:1100px"></iframe><script>${acceptance.replace(/<\/script/gi, "<\\/script")}</script>`;
    fs.writeFileSync(path.join(artifactRoot, "source.html"), source);
    fs.writeFileSync(path.join(artifactRoot, "fixture.html"), fixture);
    const unknownHttp: string[] = [];
    const server = http.createServer((req, res) => {
      const url = (req.url || "").split("?")[0];
      if (url === "/favicon.ico") { res.writeHead(204); res.end(); return; }
      const body = url === "/fixture.html" ? fixture : url === "/source.html" ? source : undefined;
      if (!body) { unknownHttp.push(url); res.writeHead(451); res.end("Blocked nonfixture path"); return; }
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.setHeader("content-security-policy", "connect-src 'none'; img-src data:; font-src data:; object-src 'none'");
      res.end(body);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
    const port = (server.address() as { port: number }).port;
    const profile = path.join(artifactRoot, "private-chromium-profile");
    try {
      const dom = await new Promise<string>((resolve, reject) => {
        execFile("/usr/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--no-first-run", "--no-default-browser-check", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${profile}`, "--window-size=1440,1100", "--virtual-time-budget=30000", "--dump-dom", `http://127.0.0.1:${port}/fixture.html`], { encoding: "utf8", timeout: 60000, maxBuffer: 16_000_000 }, (error, stdout, stderr) => {
          fs.writeFileSync(path.join(artifactRoot, "chromium.stderr.log"), stderr);
          if (error) reject(error); else resolve(stdout);
        });
      });
      fs.writeFileSync(path.join(artifactRoot, "dump-dom.html"), dom);
      const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom);
      expect(match?.[1]).not.toBe("PENDING");
      expect(match).not.toBeNull();
      const result = JSON.parse(match![1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
      fs.writeFileSync(path.join(artifactRoot, "results.json"), JSON.stringify({ ...result, unknownHttp }, null, 2) + "\n");
      expect(result.errors).toEqual([]);
      expect(unknownHttp).toEqual([]);
      expect(result.checks).toHaveLength(114);
      expect(result.checks.filter((check: { pass: boolean }) => !check.pass)).toEqual([]);
      expect(result.evidence).toHaveLength(15);
      for (const evidence of result.evidence) {
        const terms = evidence.terms;
        const serverPremium = calculateKlutchModelPremium({ ...dates, comprehensiveDeductible: "$500", collisionDeductible: "$500", vehicles: terms.vehicles as KlutchPolicyVehicle[] });
        expect(terms.totalPremium).toBe(serverPremium.totalPremium);
        expect(terms.vehicles.map((v: KlutchPolicyVehicle) => v.totalPremium)).toEqual(serverPremium.vehicles.map(v => v.totalPremium));
        const clientRows = terms.vehicles.flatMap((v: KlutchPolicyVehicle) => v.coverages!.map(c => ({ label: c.label, premium: c.premium, deductible: c.deductible })));
        const serverRows = serverPremium.vehicles.flatMap(v => v.coverages.map(c => ({ label: c.label, premium: c.premium, deductible: c.deductible })));
        expect(clientRows).toEqual(serverRows);
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      fs.rmSync(profile, { recursive: true, force: true });
    }
  }, 90000);
});
