import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

// Actual active HTML in a synthetic same-origin iframe, never the application server.
// Every fetch is mocked; CSP and Chromium DNS rules also prohibit external traffic.
// Only a generated data-URL logo replaces an asset. No customer/uploaded images,
// provider, account, database, or real policy/claim endpoints are used.
const syntheticForm = {
  sel: "dec", set: "liab", sourceMode: "new", ptype: "n",
  pn: "KIC-VA-999997", st: "VA", stateConfirmed: true, confirmedState: "VA",
  member: "SYNTHETIC PACKET MEMBER", mno: "SYNTHETIC MEMBER ID",
  leaseId: "SYNTHETIC RENTAL ID", vehicle: "SYNTHETIC VEHICLE",
  vin: "5YJ3E1EA1RF000002", address: "1 SYNTHETIC STREET",
  city: "SYNTHETIC CITY", cst: "VA", zip: "00000",
  eff: "2026-01-01", exp: "2027-01-01", term: "12", lease: "a",
  pip: "w", um: "a", date: "2026-02-01", outputMode: "pdf",
  // Intentionally incomplete TNC and DOP facts: excluding these forms must suffice.
  dol: "", tncEvidenceConfirmed: false, dopSignatureAccepted: false,
};

type BrowserResult = {
  ok: boolean;
  checks: string[];
  error?: string;
  errors: string[];
  blocked: string[];
  calls: { endpoint: string; body: any }[];
  outputs: { mode: string; filename: string; pages: number; draft: boolean }[];
};

async function runSyntheticPacketBrowser(overrides: Record<string, unknown>, scenario: string): Promise<BrowserResult> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "klutch-packet-synthetic-"));
  let server: ReturnType<typeof spawn> | undefined;
  let browser: ReturnType<typeof spawn> | undefined;
  const stop = async (child: ReturnType<typeof spawn> | undefined, group = false) => {
    if (!child?.pid) return;
    // Kill the complete Chromium process group, including on timeout/failure.
    try { group ? process.kill(-child.pid, "SIGKILL") : child.kill("SIGKILL"); } catch { /* already exited */ }
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise<void>(resolve => child.once("close", () => resolve()));
    }
  };
  try {
    const form: typeof syntheticForm & Record<string, unknown> = { ...syntheticForm, ...overrides };
    const terms = {
      leaseId: form.leaseId, memberName: form.member, memberNumber: form.mno,
      vehicle: form.vehicle, vin: form.vin, state: form.st,
      memberStreet: form.address, memberCity: form.city, memberState: form.cst,
      memberZip: form.zip, termMonths: 12, transactionType: "new",
      effectiveOn: form.eff, expiresOn: form.exp, totalPremium: 1820,
    };
    const policy = {
      id: 999997, policyNumber: form.pn, state: form.st,
      memberName: form.member, memberNumber: form.mno, vehicle: form.vehicle,
      vin: form.vin, leaseId: form.leaseId, effectiveOn: form.eff,
      expiresOn: form.exp, status: form.lease === "t" ? "cancelled" : "active",
      cancelledOn: form.lease === "t" ? form.cdate : undefined, terms,
    };
    const setup = `<script>
      if(!parent.__seeded){localStorage.clear();localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(form)}));parent.__seeded=true}
      window.addEventListener('error',e=>parent.__errors.push(e.message));
      window.addEventListener('unhandledrejection',e=>parent.__errors.push(String(e.reason)));
      const syntheticPolicy=${JSON.stringify(policy)};
      window.fetch=async(url,options={})=>{
        const raw=String(url),prefix='/api/klutch-policy-documents';
        if(!raw.startsWith(prefix+'/')){parent.__blocked.push(raw);throw new Error('Blocked unexpected synthetic URL '+raw)}
        const endpoint=raw.slice(prefix.length),body=options.body?JSON.parse(options.body):null;
        parent.__calls.push({endpoint,body});let data;
        if(endpoint==='/signoff'&&!body)data={signoff:{name:'SYNTHETIC APPROVED SIGNER',title:'SYNTHETIC TITLE',revision:0},canEdit:false};
        else if(endpoint==='/register'&&!body)data={policies:[syntheticPolicy],currentUser:{name:'SYNTHETIC OPERATOR'}};
        else if(endpoint==='/draft'&&body)data={ok:true};
        else if(endpoint==='/document'&&body)data={result:{documentId:9000+parent.__calls.length,klutchClaimNumber:null,deliveryStatus:'CREATED_NOT_SENT'}};
        else {parent.__blocked.push(endpoint);throw new Error('Blocked unexpected synthetic request '+endpoint)}
        return {ok:true,json:async()=>data};
      };
      window.print=()=>parent.__capture('print',document.querySelector('#allroot').innerHTML,document.title+'.pdf');
    <\/script>`;
    const fakeLogo = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="black"/></svg>').toString("base64")}`;
    const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8")
      .replace(/const LOGO="[\s\S]*?";/, `const LOGO=${JSON.stringify(fakeLogo)};`)
      .replace("<script>", setup + "<script>");
    const script = `
      window.__calls=[];window.__errors=[];window.__blocked=[];window.__outputs=[];
      const frame=document.querySelector('iframe'),checks=[];let finished=false;
      const w=()=>frame.contentWindow,d=()=>frame.contentDocument;
      const check=(condition,label)=>{if(!condition)throw new Error(label);checks.push(label)};
      const equal=(actual,expected,label)=>check(JSON.stringify(actual)===JSON.stringify(expected),label+'; got '+JSON.stringify(actual));
      const wait=async(fn,label)=>{for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw new Error('Timed out: '+label)};
      const finish=value=>{if(finished)return;finished=true;document.querySelector('#result').textContent=JSON.stringify(value)};
      window.__capture=(mode,html,filename)=>{const doc=new DOMParser().parseFromString(html,'text/html');window.__outputs.push({mode,html,filename,pages:doc.querySelectorAll('.sheet').length,draft:!!doc.querySelector('.klutch-draft')})};
      window.addEventListener('message',event=>{
        if(event.source!==w()||event.origin!==location.origin)return;
        if(event.data?.type==='klutch-export-pdf'){window.__capture('pdf',d().querySelector('#allroot').innerHTML,event.data.fileName);event.source.postMessage({type:'klutch-export-pdf-result',requestId:event.data.requestId,ok:true},location.origin)}
        if(event.data?.type==='klutch-print-title')event.source.postMessage({type:'klutch-print-title-ready',requestId:event.data.requestId,ok:true},location.origin);
      });
      const loadFrame=async(reload=false)=>{
        await new Promise(resolve=>{frame.addEventListener('load',resolve,{once:true});if(reload)w().location.reload();else frame.src='/active-source.html#coverage'});
        await wait(()=>typeof w().isKlutchPrinting==='function'&&!d().querySelector('#prt')?.disabled,'synthetic page ready');
      };
      const state=()=>JSON.parse(w().localStorage.getItem('klutch_form_v3'));
      const boxes=()=>[...d().querySelectorAll('[data-packet-id]')];
      const checked=()=>boxes().filter(el=>el.checked).map(el=>el.dataset.packetId);
      const packet=()=>w().packetDocumentIds(true);
      const click=selector=>{const el=d().querySelector(selector);check(!!el,'control exists '+selector);el.focus();el.click()};
      const toggle=id=>click('[data-packet-id="'+id+'"]');
      const select=ids=>{for(const el of boxes()){if(el.checked!==ids.includes(el.dataset.packetId))toggle(el.dataset.packetId)}};
      const mode=value=>{const el=d().querySelector('#outputmode');el.value=value;el.dispatchEvent(new (w().Event)('change',{bubbles:true}))};
      const refresh=async()=>{const before=window.__calls.length;w().postMessage({type:'klutch-permission-refresh'},location.origin);await wait(()=>window.__calls.length>before&&!d().querySelector('#prt').disabled,'permission refresh')};
      const output=async(selector,ids)=>{
        const before=window.__outputs.length,start=window.__calls.length,expected=ids.map(id=>w().result(id).html).join('');
        click(selector);
        await wait(()=>window.__outputs.length>before||!!d().querySelector('[data-r]')||(!w().isKlutchPrinting()&&[...d().querySelectorAll('.klutch-toast')].some(el=>el.textContent.startsWith('Could not prepare'))),'output or explicit rejection');
        check(!d().querySelector('[data-r]'),'omitted incomplete forms do not open draft dialog');
        await wait(()=>!w().isKlutchPrinting(),'output cleanup');
        check(window.__outputs.length===before+1,'exactly one output');
        const out=window.__outputs[before];check(out.html===expected,'output includes exactly checked forms '+ids.join(','));check(!out.draft,'final output is not a draft');
        const writes=window.__calls.slice(start).filter(call=>call.body&&call.endpoint!=='/draft');
        const types={dec:'declarations',den:'tnc_denial',car:'carrier_position',can:'cancellation_notice',end:'endorsement',dop:'direction_of_pay',pip_history:'endorsement'};
        equal(writes.map(call=>[call.endpoint,call.body.documentType]),ids.map(id=>['/document',types[id]]),'immutable writes contain only selected forms');
        check(writes.every(call=>call.body.policyId===999997),'writes reference only synthetic policy');
        return out;
      };
      (async()=>{try{await loadFrame();${scenario}
        finish({ok:true,checks,errors:window.__errors,blocked:window.__blocked,calls:window.__calls,outputs:window.__outputs.map(({html,...rest})=>rest)});
      }catch(error){finish({ok:false,error:error.message,checks,errors:window.__errors,blocked:window.__blocked,calls:window.__calls,outputs:window.__outputs.map(({html,...rest})=>rest),toast:d()?.querySelector('.klutch-toast')?.textContent})}})();
    `;
    const fixture = `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre><iframe></iframe><script>${script.replace(/<\/script/gi, "<\\/script")}</script>`;
    const fixtureFile = path.join(root, "synthetic-packet.html");
    const activeFile = path.join(root, "active-source.html");
    fs.writeFileSync(fixtureFile, fixture);
    fs.writeFileSync(activeFile, source);
    server = spawn(process.execPath, ["-e", `
      const http=require('http'),fs=require('fs');
      const s=http.createServer((req,res)=>{
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-src 'self'; connect-src 'none'");
        const file=req.url==='/active-source.html'?${JSON.stringify(activeFile)}:req.url==='/synthetic-packet.html'?${JSON.stringify(fixtureFile)}:null;
        if(!file){res.writeHead(404);res.end();return}
        res.setHeader('Content-Type','text/html; charset=utf-8');res.end(fs.readFileSync(file));
      });s.listen(0,'127.0.0.1',()=>console.log(s.address().port));
    `], { stdio: ["ignore", "pipe", "pipe"] });
    const port = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Synthetic server did not start")), 3000);
      server!.stdout!.once("data", chunk => { clearTimeout(timer); resolve(String(chunk).trim()); });
      server!.once("error", error => { clearTimeout(timer); reject(error); });
      server!.once("exit", code => { clearTimeout(timer); reject(new Error(`Synthetic server exited ${code}`)); });
    });
    browser = spawn("/usr/bin/chromium", [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking",
      "--disable-component-update", "--disable-sync", "--no-first-run", "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      `--user-data-dir=${path.join(root, "profile")}`, "--virtual-time-budget=18000", "--dump-dom",
      `http://127.0.0.1:${port}/synthetic-packet.html`,
    ], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
    const dom = await new Promise<string>((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error("Chromium exceeded the finite 28-second budget")), 28000);
      browser!.stdout!.on("data", chunk => {
        output += String(chunk);
        if (output.length > 8_000_000) { clearTimeout(timer); reject(new Error("Synthetic browser DOM exceeded size budget")); }
      });
      browser!.once("error", error => { clearTimeout(timer); reject(error); });
      browser!.once("close", code => { clearTimeout(timer); code === 0 ? resolve(output) : reject(new Error(`Chromium exited ${code}`)); });
    });
    const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom);
    expect(match, dom.slice(0, 1500)).toBeTruthy();
    const decoded = match![1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    expect(decoded, "Synthetic browser did not finish within virtual-time budget").not.toBe("PENDING");
    const result: BrowserResult = JSON.parse(decoded);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.errors, JSON.stringify(result)).toEqual([]);
    expect(result.blocked, JSON.stringify(result)).toEqual([]);
    return result;
  } finally {
    await stop(browser, true);
    await stop(server);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

describe("Active packet selection browser acceptance (local synthetic iframe)", () => {
  it("edits defaults and extras, resets to DEC, retains focus and persists an arbitrary subset across refresh and reload", async () => {
    const result = await runSyntheticPacketBrowser({}, `
      equal(checked(),['dec','den','end'],'initial VA defaults');
      check(boxes().every(el=>!el.disabled),'all packet checkboxes are editable');
      check(!d().querySelector('[data-packet-id="pip_history"]'),'PIP history unavailable outside MD');
      check(!d().querySelector('[data-packet-id="carrier_email"]')&&!d().querySelector('[data-packet-id="carrier_guide"]'),'copy-only references excluded from packet picker');
      toggle('car');toggle('dop');toggle('can');
      equal(checked(),['dec','den','car','can','end','dop'],'actual clicks select extras');
      click('[data-act="packetReset"]');
      equal(checked(),['dec'],'reset checks exactly DEC');equal(packet(),['dec'],'reset packet is exactly DEC');
      equal(state().packetSelection,['dec'],'reset stores explicit DEC selection');equal(state().packetExtras,[],'reset clears legacy extras');
      check(d().activeElement?.dataset.act==='packetReset','reset retains keyboard focus');
      equal(w().packetDocumentIds(false),['dec'],'current DEC never expands automatic forms');
      click('[data-act="packetDefaults"]');
      equal(checked(),['dec','den','end'],'restore standard VA defaults');check(!Object.hasOwn(state(),'packetSelection'),'restore removes explicit override');equal(state().packetExtras,[],'restore clears legacy extras');
      check(d().activeElement?.dataset.act==='packetDefaults','restore defaults retains keyboard focus');
      toggle('den');toggle('end');equal(checked(),['dec'],'default denial and endorsement can be unchecked');
      select(['car','can']);equal(checked(),['car','can'],'arbitrary subset without DEC');
      mode('print');equal(checked(),['car','can'],'output mode does not restore exclusions');
      click('#docs [data-act="doc"][data-v="end"]');equal(checked(),['car','can'],'document rerender does not restore exclusions');
      click('#docs [data-act="doc"][data-v="dec"]');await refresh();equal(checked(),['car','can'],'permission refresh retains override');
      await loadFrame(true);equal(checked(),['car','can'],'localStorage reload retains arbitrary subset');equal(packet(),['car','can'],'reloaded helper matches checkbox subset');
      click('[data-act="packetDefaults"]');equal(checked(),['dec','den','end'],'explicit restore after reload returns defaults');
      equal(w().packetDocumentIds(true,{sel:'dec',st:'VA',lease:'a',packetExtras:['dop','carrier_email','bogus','pip_history']}),['dec','den','end','dop'],'legacy extras retain defaults but filter nonprintable and unavailable history');
      equal(w().packetDocumentIds(true,{sel:'dec',st:'VA',lease:'t',packetSelection:[],packetExtras:['dop']}),[],'explicit empty overrides defaults and legacy extras');
      equal(w().packetDocumentIds(true,{sel:'dec',st:'VA',lease:'a',packetSelection:['end','end','carrier_guide','pip_history','bogus']}),['end'],'explicit selection filters and deduplicates allowed printable forms');
    `);
    expect(result.checks.length).toBeGreaterThanOrEqual(35);
    expect(result.outputs).toEqual([]);
    expect(result.calls.filter(call => call.body && call.endpoint !== "/draft")).toEqual([]);
  }, 35000);

  it("outputs current DEC only and exactly the selected final packet through PDF and print, while empty selection blocks output and audit", async () => {
    const result = await runSyntheticPacketBrowser({ packetExtras: ["dop"] }, `
      equal(checked(),['dec','den','end','dop'],'legacy extras use standard defaults before override');
      check(w().result('den').miss.length>0&&w().result('dop').miss.length>0,'synthetic TNC and DOP are incomplete');
      const current=await output('#prt',['dec']);equal(current.pages,2,'current DEC has exactly two pages');equal(current.filename,'Klutch-Declarations.pdf','current DEC filename');
      click('[data-act="packetReset"]');equal(checked(),['dec'],'reset removes incomplete unselected forms');
      toggle('end');toggle('dec');equal(checked(),['end'],'packet may contain endorsement without DEC');
      const standalone=await output('#prtall',['end']);equal(standalone.pages,2,'selected standalone endorsement has two pages');
      toggle('dec');const pdf=await output('#prtall',['dec','end']);equal(pdf.pages,4,'selected packet contains DEC and END pages only');
      mode('print');const printed=await output('#prtall',['dec','end']);equal(printed.mode,'print','native print path captured');check(printed.html===pdf.html,'PDF bridge and print receive identical selected packet HTML');
      mode('pdf');select([]);equal(checked(),[],'all documents can be unchecked');equal(state().packetSelection,[],'empty selection is persisted');
      check(d().querySelector('#prtall').disabled,'empty selected packet button is disabled');check(!d().querySelector('#prt').disabled,'empty packet does not disable current document');
      const outputsBefore=window.__outputs.length,callsBefore=window.__calls.length;d().querySelector('#prtall').click();
      await w().doPrint(true);
      equal(window.__outputs.length,outputsBefore,'empty selection blocks UI and direct packet output');
      equal(window.__calls.slice(callsBefore).filter(call=>call.body&&call.endpoint!=='/draft'),[],'empty selection performs no immutable write or issuance');
      equal(window.__calls.length,callsBefore,'empty selection is guarded before signoff or any API call');
      check(!d().querySelector('[data-r]'),'empty selection does not offer an empty draft');
      check([...d().querySelectorAll('.klutch-toast')].some(el=>/Select at least one/i.test(el.textContent)),'empty packet explains selection requirement');
      await loadFrame(true);equal(checked(),[],'reload preserves explicit empty packet');check(d().querySelector('#prtall').disabled,'reloaded empty packet stays disabled');
      const dec=await output('#prt',['dec']);equal(dec.pages,2,'current DEC remains available with empty packet');equal(checked(),[],'current output does not restore excluded packet docs');
    `);
    expect(result.checks.length).toBeGreaterThanOrEqual(50);
    expect(result.outputs).toHaveLength(5);
    expect(result.outputs.map(output => output.mode)).toEqual(["pdf", "pdf", "pdf", "print", "pdf"]);
    expect(result.outputs.every(output => !output.draft)).toBe(true);
    expect(result.calls.filter(call => call.endpoint === "/document").map(call => call.body.documentType))
      .toEqual(["declarations", "endorsement", "declarations", "endorsement", "declarations", "endorsement", "declarations"]);
  }, 35000);

  it("keeps terminated Maryland cancellation and documentary history as editable defaults, with explicit empty/reset persistence", async () => {
    const result = await runSyntheticPacketBrowser({
      pn: "KIC-MD-999997", st: "MD", cst: "MD", confirmedState: "MD", lease: "t", cdate: "2026-06-01",
      mdPipSame: "no", mdPipRentalStart: "2026-01-01", mdPipInitial: "elected",
      mdPipChanges: [{ selection: "waived", effectiveOn: "2026-03-01", signedOn: "2026-02-28", sourceReference: "SYNTHETIC SIGNED SOURCE REFERENCE", electionDetails: "", confirmed: true }],
    }, `
      equal(checked(),['dec','den','can','end','pip_history'],'terminated MD defaults include cancellation and documented history');
      check(boxes().every(el=>!el.disabled),'all terminated MD defaults remain editable');
      toggle('can');toggle('pip_history');toggle('den');equal(checked(),['dec','end'],'MD cancellation history and denial can be excluded');
      mode('print');await refresh();equal(checked(),['dec','end'],'MD refresh does not restore excluded defaults');
      await loadFrame(true);equal(checked(),['dec','end'],'MD exclusions persist through reload');
      click('[data-act="packetDefaults"]');equal(checked(),['dec','den','can','end','pip_history'],'restore uses terminated MD status');
      check(!Object.hasOwn(state(),'packetSelection'),'MD restore deletes explicit override');
      check(d().activeElement?.dataset.act==='packetDefaults','MD restore retains keyboard focus');
      click('[data-act="packetReset"]');equal(checked(),['dec'],'MD reset means DEC only, not automatic packet');
      equal(state().packetSelection,['dec'],'MD reset persists explicit DEC override');equal(state().packetExtras,[],'MD reset clears extras');
      check(d().activeElement?.dataset.act==='packetReset','MD reset retains keyboard focus');
      await loadFrame(true);equal(checked(),['dec'],'MD reset persists through reload');
      click('[data-act="packetDefaults"]');select([]);await loadFrame(true);equal(checked(),[],'MD empty override persists through reload');check(d().querySelector('#prtall').disabled,'MD empty packet output disabled');
      click('[data-act="packetDefaults"]');
      equal(w().packetDocumentIds(true,{st:'MD',lease:'a',mdPipSame:'no'}),['dec','den','end','pip_history'],'active MD defaults omit cancellation');
      equal(w().packetDocumentIds(true,{st:'MD',lease:'t',mdPipSame:'yes',packetSelection:['pip_history','can']}),['can'],'history only allowed for documented MD changes');
      equal(w().packetDocumentIds(true,{st:'MD',lease:'a',mdPipSame:'yes'}),['dec','den','end'],'unchanged MD defaults omit history');
      equal(w().packetDocumentIds(false,{sel:'dec',st:'MD',lease:'t',mdPipSame:'no',packetSelection:['dop']}),['dec'],'current MD DEC remains standalone regardless of defaults');
    `);
    expect(result.checks.length).toBeGreaterThanOrEqual(30);
    expect(result.outputs).toEqual([]);
    expect(result.calls.filter(call => call.body && call.endpoint !== "/draft")).toEqual([]);
  }, 35000);
});
