import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

// Tests execute active source only. No app bootstrap, shared browser, live server,
// database, customer facts, original artwork, email, or physical print is used.
const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8");
const section = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const form = {
  sel: "den", set: "liab", sourceMode: "new", ptype: "n", pn: "KIC-VA-999996",
  st: "VA", stateConfirmed: true, confirmedState: "VA", member: "SYNTHETIC TNC MEMBER",
  mno: "SYNTHETIC MEMBER ID", leaseId: "SYNTHETIC RENTAL ID", vehicle: "SYNTHETIC VEHICLE",
  vin: "5YJ3E1EA1RF000002", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "VA", zip: "00000",
  eff: "2026-01-01", exp: "2027-01-01", term: "12", lease: "a", pip: "w", um: "a",
  date: "2026-12-09", dden: "2026-12-09", dol: "2026-11-01", kc: "KC-SYNTHETIC", period: "2",
  tnc: "Uber", tncEvidenceConfirmed: true, outputMode: "pdf", packetSelection: ["den", "end"],
  carrier: "SYNTHETIC CARRIER", attn: "SYNTHETIC ADJUSTER", caddr: "2 SYNTHETIC STREET",
  ccity: "SYNTHETIC CITY, VA 00000", cclm: "SYNTHETIC CARRIER CLAIM", cdt: "2026-11-02", rec: "SYNTHETIC REVIEWED RECORDS",
};
const policy = {
  number: form.pn, member: form.member, address: form.address, city: `${form.city}, VA ${form.zip}`,
  vehicle: form.vehicle, vin: form.vin, terms: [{ eff: form.eff, exp: form.exp, cov: {} }],
};
function model(overrides: Record<string, unknown> = {}) {
  const state = { ...form, ...overrides };
  const storage = new Map([["klutch_form_v3", JSON.stringify(state)]]);
  const context = vm.createContext({
    LOGO: "data:image/png;base64,", RULES: { VA: { pip: false } },
    PERIODS: { 1: "waiting for a ride request", 2: "traveling to pick up a passenger", 3: "transporting a passenger" },
    klutchSignoffAccess: { signoff: { name: "SYNTHETIC SIGNER", title: "SYNTHETIC TITLE" } },
    localStorage: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
    today: () => "2026-12-09", ld: (value: string) => value, total: () => 0, money: () => "$0.00",
    applyKlutchHandlerDefaults: (value: unknown) => value,
  });
  vm.runInContext(section("const esc=", "const $="), context);
  vm.runInContext(section("const FOOT=", "function ask("), context);
  vm.runInContext(section("let F,K;", "function upsert()"), context);
  vm.runInContext("load()", context);
  vm.runInContext(section("function carrierGuideData(", "function carrierGuideEntries("), context);
  return {
    context, state: () => JSON.parse(vm.runInContext("JSON.stringify(F)", context)),
    render: (kind = "den", claim: unknown = null) => context.buildDoc(kind, policy, claim, state),
  };
}

describe("Other TNC source rendering and saved draft compatibility", () => {
  it.each([undefined, "", "  \t\n "])("rejects missing/whitespace Other name %j before denial or carrier preview", tncOther => {
    const m = model({ tnc: "Other", tncOther });
    for (const kind of ["den", "car"]) {
      expect(m.render(kind).html).toBe("");
      expect(m.render(kind).miss).toContain("applicable TNC name for Other");
    }
    expect(m.context.applicableTncName({ tnc: "Other", tncOther })).toBe("");
  });
  it.each(["Uber", "Lyft"])("retains %s draft selection and original denial wording with stale Other text ignored", tnc => {
    const m = model({ tnc, tncOther: "STALE OTHER NAME" });
    expect(m.state().tnc).toBe(tnc);
    expect(m.context.applicableTncName(m.state())).toBe(tnc);
    expect(m.render().miss).toEqual([]);
    expect(m.render().html).toContain(`Our review of the ${tnc} trip and activity records`);
    expect(m.render().html).not.toContain("STALE OTHER NAME");
  });
  it("trims the name, safely escapes all repeated denial/carrier references, and overrides a stale claim projection", () => {
    const entered = '  SYNTHETIC <img src=x onerror="window.__injected=1"> & "Transit"  ';
    const m = model({ tnc: "Other", tncOther: entered });
    const escaped = 'SYNTHETIC &lt;img src=x onerror=&quot;window.__injected=1&quot;&gt; &amp; &quot;Transit&quot;';
    const stale = { kc: form.kc, dol: form.dol, period: 2, tnc: "Other" };
    expect(m.context.applicableTncName(m.state())).toBe(entered.trim());
    for (const kind of ["den", "car"]) {
      const result = m.render(kind, stale);
      expect(result.miss).toEqual([]);
      expect(result.html).toContain(escaped);
      expect(result.html).not.toContain("<img src=x");
      expect(result.html).not.toContain("the Other platform");
      expect(result.html).not.toContain("the Uber platform");
    }
    expect(m.render().html.split(escaped)).toHaveLength(4);
  });
  it("restores the manual name and review state in a new draft, and maps a legacy free-text platform without losing it", () => {
    const current = model({ tnc: "Other", tncOther: "  SYNTHETIC RIDES  ", tncEvidenceConfirmed: true });
    expect(current.state().tnc).toBe("Other");
    expect(current.state().tncOther).toBe("  SYNTHETIC RIDES  ");
    expect(current.state().tncEvidenceConfirmed).toBe(true);
    const legacy = model({ tnc: "  LEGACY SYNTHETIC RIDES  " });
    expect(legacy.state().tnc).toBe("Other");
    expect(legacy.state().tncOther).toBe("LEGACY SYNTHETIC RIDES");
    expect(legacy.context.applicableTncName(legacy.state())).toBe("LEGACY SYNTHETIC RIDES");
  });
  it("resolves the shared carrier guide fallback while retaining explicitly edited guide language", () => {
    const m = model({ tnc: "Other", tncOther: "  SYNTHETIC RIDES  " });
    const guide = m.context.carrierGuideData(m.state());
    expect(guide.tnc).toBe("SYNTHETIC RIDES");
    expect(guide.coverage).toContain("SYNTHETIC RIDES's physical-damage coverage");
    const edited = m.context.carrierGuideData({ ...m.state(), guideTnc: "MANUALLY REVIEWED GUIDE", guideCoverage: "RETAINED EDIT" });
    expect(edited.tnc).toBe("MANUALLY REVIEWED GUIDE");
    expect(edited.coverage).toBe("RETAINED EDIT");
  });
  it.each(["0", "", "4"])("preserves period guard for %j with a valid manual platform", period => {
    expect(model({ tnc: "Other", tncOther: "SYNTHETIC RIDES", period }).render().miss)
      .toContain("applicable reviewed TNC period (1, 2 or 3)");
  });
  it("retains evidence review, companion document logic, and the earlier full-width operator rule", () => {
    expect(model({ tnc: "Other", tncOther: "SYNTHETIC RIDES", tncEvidenceConfirmed: false }).render().miss)
      .toContain("reviewed TNC activity and exclusion applicability");
    for (const kind of ["dec", "end", "can"]) {
      expect(model({ tnc: "Other", tncOther: "" }).render(kind)).toEqual(model().render(kind));
    }
    expect(source).toContain("@media screen{.f>details.mv-card{grid-column:1/-1}}");
    expect(section("const snapshot = () =>", "async function refreshApprovedSignoff()")).toContain("tncName: applicableTncName(F)");
  });
});

async function runBrowser(overrides: Record<string, unknown>, scenario: string, browserFlags: string[] = []) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "klutch-other-tnc-"));
  const children: ReturnType<typeof spawn>[] = [];
  try {
    const state = { ...form, ...overrides };
    const terms = { leaseId: state.leaseId, memberName: state.member, memberNumber: state.mno, vehicle: state.vehicle, vin: state.vin, state: state.st, memberStreet: state.address, memberCity: state.city, memberState: state.cst, memberZip: state.zip, termMonths: 12, transactionType: "new", effectiveOn: state.eff, expiresOn: state.exp, totalPremium: 1820 };
    const registered = { id: 999996, policyNumber: state.pn, status: "active", state: state.st, vin: state.vin, memberName: state.member, memberNumber: state.mno, vehicle: state.vehicle, effectiveOn: state.eff, expiresOn: state.exp, terms };
    const setup = `<script>
      if(!parent.__seeded){localStorage.clear();localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(state)}));parent.__seeded=true}
      window.addEventListener('error',e=>parent.errors.push(e.message));window.addEventListener('unhandledrejection',e=>parent.errors.push(String(e.reason)));
      window.fetch=async(url,options={})=>{
        const prefix='/api/klutch-policy-documents',raw=String(url),endpoint=raw.slice(prefix.length),body=options.body?JSON.parse(options.body):null;
        if(!raw.startsWith(prefix+'/')){parent.blocked.push(raw);throw new Error('Unexpected URL '+raw)}
        parent.calls.push({endpoint,body});let data;
        if(endpoint==='/signoff'&&!body)data={signoff:{name:'SYNTHETIC SIGNER',title:'SYNTHETIC TITLE',revision:0},canEdit:false};
        else if(endpoint==='/register'&&!body)data={policies:[${JSON.stringify(registered)}],currentUser:{name:'SYNTHETIC OPERATOR'}};
        else if(endpoint==='/draft'&&body)data={ok:true};
        else if(endpoint==='/document'&&body&&body.policyId===999996)data={result:{documentId:999996,klutchClaimNumber:null,deliveryStatus:'CREATED_NOT_SENT'}};
        else {parent.blocked.push(endpoint);throw new Error('Unexpected endpoint '+endpoint)}
        return {ok:true,json:async()=>data};
      };
      window.print=()=>parent.capture('print',document.querySelector('#allroot').innerHTML,document.title+'.pdf');
    <\/script>`;
    const fakeLogo = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="black"/></svg>').toString("base64");
    fs.writeFileSync(path.join(root, "active.html"), source.replace(/const LOGO="[\s\S]*?";/, `const LOGO=${JSON.stringify(fakeLogo)};`).replace("<script>", setup + "<script>"));
    const script = `
      window.calls=[];window.errors=[];window.blocked=[];window.outputs=[];const checks=[];const frame=document.querySelector('iframe');
      const w=()=>frame.contentWindow,d=()=>frame.contentDocument;
      const check=(value,label)=>{if(!value)throw new Error(label);checks.push(label)};
      const equal=(a,b,label)=>check(JSON.stringify(a)===JSON.stringify(b),label+'; actual '+JSON.stringify(a));
      const wait=async(fn,label)=>{for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw new Error('Timeout '+label)};
      const state=()=>JSON.parse(w().localStorage.getItem('klutch_form_v3'));
      const click=selector=>{const el=d().querySelector(selector);check(!!el,'exists '+selector);el.focus();el.click()};
      const input=(key,value,type='input')=>{const el=d().querySelector('[data-k="'+key+'"]');check(!!el,'field exists '+key);el.focus();if(el.type==='checkbox')el.checked=value;else el.value=value;el.dispatchEvent(new (w().Event)(type,{bubbles:true}));return el};
      const load=async(reload=false)=>{await new Promise(resolve=>{frame.addEventListener('load',resolve,{once:true});if(reload)w().location.reload();else frame.src='/active.html#coverage'});await wait(()=>typeof w().isKlutchPrinting==='function'&&!d().querySelector('#prt').disabled,'ready')};
      window.capture=(mode,html,filename)=>{const doc=new DOMParser().parseFromString(html,'text/html');outputs.push({mode,html,filename,text:doc.body.textContent,pages:doc.querySelectorAll('.sheet').length})};
      window.addEventListener('message',e=>{if(e.source!==w()||e.origin!==location.origin)return;if(e.data?.type==='klutch-export-pdf'){capture('pdf',d().querySelector('#allroot').innerHTML,e.data.fileName);e.source.postMessage({type:'klutch-export-pdf-result',requestId:e.data.requestId,ok:true},location.origin)}if(e.data?.type==='klutch-print-title')e.source.postMessage({type:'klutch-print-title-ready',requestId:e.data.requestId,ok:true},location.origin)});
      const output=async(all=false)=>{const before=outputs.length;await w().doPrint(all);check(outputs.length===before+1,'one output');check(!d().querySelector('[data-r]'),'no draft bypass');return outputs[before]};
      (async()=>{try{await load();${scenario}
        document.querySelector('#result').textContent=JSON.stringify({ok:true,checks,calls,errors,blocked,outputs:outputs.map(({html,...rest})=>rest)});
      }catch(error){document.querySelector('#result').textContent=JSON.stringify({ok:false,error:error.message,checks,calls,errors,blocked,toast:d()?.querySelector('.klutch-toast')?.textContent})}})();
    `;
    fs.writeFileSync(path.join(root, "test.html"), `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre><iframe style="width:1280px;height:900px"></iframe><script>${script.replace(/<\/script/gi, "<\\/script")}</script>`);
    const server = spawn(process.execPath, ["-e", `
      const http=require('http'),fs=require('fs'),path=require('path');
      const s=http.createServer((req,res)=>{res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src 'self'; connect-src 'none'");
        const name=req.url==='/active.html'?'active.html':req.url==='/test.html'?'test.html':null;if(!name){res.writeHead(404);res.end();return}
        res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fs.readFileSync(path.join(${JSON.stringify(root)},name)))});
      s.listen(0,'127.0.0.1',()=>console.log(s.address().port));
    `], { stdio: ["ignore", "pipe", "ignore"] });
    children.push(server);
    const port = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Local fixture startup timeout")), 3000);
      server.stdout!.once("data", chunk => { clearTimeout(timer); resolve(String(chunk).trim()); });
      server.once("error", error => { clearTimeout(timer); reject(error); });
    });
    const browser = spawn("/usr/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${path.join(root, "profile")}`, ...browserFlags, "--virtual-time-budget=22000", "--dump-dom", `http://127.0.0.1:${port}/test.html`], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    children.push(browser);
    const dom = await new Promise<string>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error("Finite Chromium timeout")), 32000);
      browser.stdout!.on("data", chunk => { output += String(chunk); });
      browser.once("error", error => { clearTimeout(timer); reject(error); });
      browser.once("close", code => { clearTimeout(timer); code === 0 ? resolve(output) : reject(new Error(`Chromium exit ${code}`)); });
    });
    const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom);
    expect(match, dom.slice(0, 1200)).toBeTruthy();
    const text = match![1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    expect(text).not.toBe("PENDING");
    const result = JSON.parse(text);
    if (process.env.KLUTCH_TNC_QA_DIR) {
      fs.mkdirSync(process.env.KLUTCH_TNC_QA_DIR, { recursive: true });
      fs.writeFileSync(path.join(process.env.KLUTCH_TNC_QA_DIR, `browser-${browserFlags.length ? "forced-colors" : "standard"}-${String(state.tnc).replace(/\W+/g, "-")}.json`), JSON.stringify(result, null, 2) + "\n");
    }
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.errors, JSON.stringify(result)).toEqual([]);
    expect(result.blocked, JSON.stringify(result)).toEqual([]);
    return result;
  } finally {
    for (const child of children.reverse()) {
      if (!child.pid) continue;
      try { child.spawnfile === "/usr/bin/chromium" ? process.kill(-child.pid, "SIGKILL") : child.kill("SIGKILL"); } catch { /* already finished */ }
      if (child.exitCode === null && child.signalCode === null) await new Promise<void>(resolve => child.once("close", () => resolve()));
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe("Other TNC local synthetic native Chromium acceptance", () => {
  it("switches controls, blocks blank preview/output, preserves keyboard focus and drafts, and sends escaped names to PDF/print and compatibility snapshots", async () => {
    const result = await runBrowser({}, `
      equal([...d().querySelector('#tnc-platform').options].map(o=>o.value),['Uber','Lyft','Other'],'three exact choices');
      check(!d().querySelector('#tnc-other'),'Uber hides manual field');
      input('tnc','Other');
      check(d().activeElement.id==='tnc-platform','selection retains keyboard focus');
      const manual=d().querySelector('#tnc-other');check(manual&&manual.required,'Other reveals required manual field');
      check(manual.labels[0].textContent==='Applicable TNC name','manual field has associated label');
      check(manual.getAttribute('aria-describedby')==='tnc-other-help','manual field has instructions');
      check(!state().tncEvidenceConfirmed,'platform change invalidates evidence');
      for(const blank of ['', '   ']){
        input('tncOther',blank);input('tncEvidenceConfirmed',true);
        check(!w().result('den').html&&!d().querySelector('#pv .sheet'),'blank Other has no denial preview');
        const callsBefore=calls.length,outputsBefore=outputs.length;await w().doPrint(false);await w().doPrint(true);
        equal(outputs.length,outputsBefore,'blank blocks current and packet including draft output');equal(calls.length,callsBefore,'blank blocks all API activity at print entry');
        check(!d().querySelector('[data-r]'),'blank cannot use draft override');
      }
      const typed='  SYNTHETIC <img src=x onerror="window.__injected=1"> & "Transit"  ',name=typed.trim();
      input('tncOther',typed);check(d().activeElement.id==='tnc-other','typing retains keyboard focus');
      check(!state().tncEvidenceConfirmed&&!d().querySelector('[data-k="tncEvidenceConfirmed"]').checked,'manual edit invalidates evidence');
      check(d().querySelector('#tnc-other').getAttribute('aria-invalid')==='false','nonblank updates validity');
      check(d().querySelector('#pv').textContent.includes(name),'preview displays entered name literally');
      check(!d().querySelector('#pv img[src="x"]')&&!w().__injected,'no injected image or handler');
      input('tncEvidenceConfirmed',true);await new Promise(r=>setTimeout(r,900));
      const draft=calls.filter(c=>c.endpoint==='/draft').at(-1).body.draft;equal(draft.tnc,'Other','server draft keeps selection');equal(draft.tncOther,typed,'server draft keeps entered name');
      await load(true);equal(state().tncOther,typed,'reload retains manual name');equal(d().querySelector('#tnc-other').value,typed,'reload restores escaped field safely');
      check(state().tncEvidenceConfirmed,'unchanged draft retains evidence');
      const pdf=await output();check(pdf.text.includes(name)&&!pdf.text.includes('the Other platform'),'PDF bridge uses resolved name');
      check(pdf.html.includes('&lt;img src=x')&&!pdf.html.includes('<img src=x'),'PDF HTML safely escaped');
      const saved=calls.filter(c=>c.endpoint==='/document').at(-1).body.snapshot;equal(saved.tnc,'Other','snapshot retains selection');equal(saved.tncOther,typed,'snapshot retains draft name');equal(saved.tncName,name,'compatibility snapshot is trimmed resolved name');
      const outputMode=d().querySelector('#outputmode');outputMode.value='print';outputMode.dispatchEvent(new (w().Event)('change',{bubbles:true}));
      const print=await output();equal(print.mode,'print','native print intercepted locally');equal(print.html,pdf.html,'print and PDF use identical validated HTML');
      click('#docs [data-v="car"]');check(d().querySelector('#pv').textContent.includes(name),'carrier position follows shared manual name');
      click('#docs [data-v="carrier_guide"]');check(d().querySelector('#pv').textContent.includes(name),'carrier guide fallback follows manual name');
      click('#docs [data-v="den"]');input('tnc','Lyft','change');check(!d().querySelector('#tnc-other'),'change-only Lyft hides manual input');
      equal(state().tncOther,typed,'switching preserves manual draft');check(!state().tncEvidenceConfirmed,'Lyft change invalidates evidence');input('tncEvidenceConfirmed',true);
      const lyft=await output();check(lyft.text.includes('the Lyft platform')&&!lyft.text.includes(name),'Lyft ignores stale manual name');
      input('tnc','Uber');input('tncEvidenceConfirmed',true);const uber=await output();check(uber.text.includes('the Uber platform'),'Uber behavior retained');
      input('tnc','Other');equal(d().querySelector('#tnc-other').value,typed,'return to Other restores draft');input('tncEvidenceConfirmed',true);
      const packet=await output(true);check(packet.text.includes(name)&&packet.text.includes('KIC-END-002'),'selected packet includes resolved denial and unchanged endorsement');
      check(!calls.some(c=>['/issue','/renew','/correct','/cancel','/pip-history'].includes(c.endpoint)),'no policy mutation routes requested');
      input('tncOther','Changed synthetic name','change');check(!state().tncEvidenceConfirmed,'change-only manual edit invalidates review');
    `);
    expect(result.outputs).toHaveLength(5);
    expect(result.checks.length).toBeGreaterThanOrEqual(70);
  }, 40000);
  it("maps an older free-text draft and keeps native controls readable in forced-colors and dark preference", async () => {
    const result = await runBrowser({ tnc: "  LEGACY SYNTHETIC RIDES  " }, `
      equal(state().tnc,'Other','legacy platform mapped to Other');equal(state().tncOther,'LEGACY SYNTHETIC RIDES','legacy name retained');
      equal(d().querySelector('#tnc-platform').value,'Other','legacy selection is visible');equal(d().querySelector('#tnc-other').value,'LEGACY SYNTHETIC RIDES','legacy field populated');
      check(w().matchMedia('(forced-colors: active)').matches,'forced colors enabled');
      const control=d().querySelector('#tnc-other'),style=w().getComputedStyle(control);check(style.color!==style.backgroundColor,'manual field contrast uses native forced colors');
      check(control.labels.length===1&&d().querySelector('#tnc-platform').labels.length===1,'both controls labelled');
      control.focus();check(d().activeElement===control,'manual input keyboard focusable');
      const result=await output();check(result.text.includes('the LEGACY SYNTHETIC RIDES platform'),'legacy output uses saved name');
    `, ["--force-high-contrast", "--force-dark-mode"]);
    expect(result.outputs).toHaveLength(1);
  }, 40000);
});
