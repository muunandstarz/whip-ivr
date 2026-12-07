import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

// Runs the actual active source in a local iframe with every fetch stubbed.
// No application server, database, account, provider, or customer is contacted.
describe("Active issued DEC browser acceptance (local synthetic iframe)", () => {
  it("selects an issued term, downloads a standalone DEC through the existing bridge, and prints the identical two pages without mapping claims", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "klutch-dec-synthetic-"));
    let server: ReturnType<typeof spawn> | undefined;
    try {
      const terms = { leaseId: "SYNTHETIC RENTAL", memberName: "SYNTHETIC MEMBER", memberNumber: "SYNTHETIC ID", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", state: "VA", memberStreet: "1 SYNTHETIC STREET", memberCity: "SYNTHETIC CITY", memberState: "VA", memberZip: "00000", termMonths: 12, transactionType: "new", effectiveOn: "2025-08-01", expiresOn: "2026-08-01", totalPremium: 1820,
        coverages: [{ label: "Bodily Injury Liability", limit: "$50,000 / $100,000", premium: 546 }, { label: "Property Damage Liability", limit: "$25,000", premium: 218.4 }, { label: "Uninsured Motorist", limit: "$50,000 / $100,000", premium: 127.4 }, { label: "Underinsured Motorist", limit: "$50,000 / $100,000", premium: 91 }, { label: "Comprehensive", limit: "Actual Cash Value", deductible: "$500", premium: 236.6 }, { label: "Collision", limit: "Actual Cash Value", deductible: "$500", premium: 455 }] };
      const term = { id: 101, termId: 101, termNumber: 1, revisionNumber: 2, transactionType: "new", effectiveOn: terms.effectiveOn, expiresOn: terms.expiresOn, terms };
      const policy = { id: 999998, policyNumber: "KIC-VA-999998", state: "VA", memberName: terms.memberName, memberNumber: terms.memberNumber, vin: terms.vin, leaseId: terms.leaseId, vehicle: terms.vehicle, effectiveOn: terms.effectiveOn, expiresOn: terms.expiresOn, status: "active", terms, termsHistory: [term] };
      const form = { sel: "dec", set: "liab", sourceMode: "new", ptype: "n", pn: policy.policyNumber, st: "VA", stateConfirmed: true, confirmedState: "VA", member: terms.memberName, mno: terms.memberNumber, vehicle: terms.vehicle, vin: terms.vin, address: terms.memberStreet, city: terms.memberCity, cst: "VA", zip: terms.memberZip, eff: terms.effectiveOn, exp: terms.expiresOn, term: "12", lease: "a", snap: "SYNTHETIC FILE MAPPED ELSEWHERE", outputMode: "pdf" };
      const setup = `<script>
        window.__calls=[];window.__errors=[];
        window.addEventListener('error',e=>window.__errors.push(e.message));
        localStorage.clear();localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(form)}));
        const syntheticPolicy=${JSON.stringify(policy)},syntheticTerm=${JSON.stringify(term)};
        window.fetch=async(url,options={})=>{
          const endpoint=String(url).replace('/api/klutch-policy-documents','');window.__calls.push({endpoint,body:options.body?JSON.parse(options.body):null});
          let data;
          if(endpoint==='/signoff')data={signoff:{name:'Morgan Ellis',title:'Liability Claims Specialist',revision:0},canEdit:false};
          else if(endpoint==='/register')data={policies:[syntheticPolicy],currentUser:{name:'SYNTHETIC operator'}};
          else if(endpoint==='/policy/999998')data={policy:syntheticPolicy};
          else if(endpoint==='/document'&&JSON.parse(options.body).documentType==='declarations')data={result:{documentId:9001,klutchClaimNumber:null,declaration:{...syntheticTerm,policyNumber:syntheticPolicy.policyNumber},deliveryStatus:'CREATED_NOT_SENT'}};
          else throw new Error('Blocked unexpected synthetic request '+endpoint);
          return {ok:true,json:async()=>data};
        };
        window.print=()=>{parent.__printed=document.querySelector('#allroot').innerHTML};
      <\/script>`;
      const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8").replace(/const LOGO="[\s\S]*?";/, 'const LOGO="data:image/svg+xml,%3Csvg xmlns=\"http://www.w3.org/2000/svg\"/%3E";'.replace('xmlns="http://www.w3.org/2000/svg"', 'xmlns=%27http://www.w3.org/2000/svg%27')).replace('}catch(error){say("Could not copy issued DEC:', '}catch(error){window.__caught=String(error)+" "+error?.stack;say("Could not copy issued DEC:').replace("<script>", setup + "<script>");
      const script = `
        const frame=document.querySelector('iframe');let exported='';let done=false;
        const result=value=>{if(done)return;done=true;document.querySelector('#result').textContent=JSON.stringify(value)};
        window.addEventListener('message',event=>{
          if(event.data?.type==='klutch-export-pdf'){exported=frame.contentDocument.querySelector('#allroot').innerHTML;window.__filename=event.data.fileName;event.source.postMessage({type:'klutch-export-pdf-result',requestId:event.data.requestId,ok:true},location.origin)}
          if(event.data?.type==='klutch-print-title')event.source.postMessage({type:'klutch-print-title-ready',requestId:event.data.requestId,ok:true},location.origin);
        });
        const wait=async(fn)=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw new Error('Synthetic acceptance timed out')};
        frame.onload=async()=>{try{
          const w=frame.contentWindow,d=frame.contentDocument;
          await wait(()=>!d.querySelector('#copydec')?.disabled);
          d.querySelector('#copydec').click();await wait(()=>d.querySelector('#dec-copy-confirm'));
          d.querySelector('#dec-copy-confirm').click();d.querySelector('[data-dec-choice="copy"]').click();
          await wait(()=>exported&&!w.isKlutchPrinting());
          const mode=d.querySelector('#outputmode');mode.value='print';mode.dispatchEvent(new w.Event('change',{bubbles:true}));
          d.querySelector('#copydec').click();await wait(()=>d.querySelector('#dec-copy-confirm'));
          d.querySelector('#dec-copy-confirm').click();d.querySelector('[data-dec-choice="copy"]').click();
          await wait(()=>window.__printed&&!w.isKlutchPrinting());
          const output=new DOMParser().parseFromString(exported,'text/html');
          result({ok:true,filename:window.__filename,pages:output.querySelectorAll('.sheet').length,samePrint:exported===window.__printed,text:output.body.textContent,calls:w.__calls,errors:w.__errors});
        }catch(error){result({ok:false,error:error.message,errors:frame.contentWindow.__errors,caught:frame.contentWindow.__caught,calls:frame.contentWindow.__calls,toast:frame.contentDocument.querySelector('.klutch-toast')?.textContent})}};
        frame.src='/active-source.html';
      `;
      const fixture = `<!doctype html><meta charset="utf-8"><pre id="result">PENDING</pre><iframe></iframe><script>${script.replace(/<\/script/gi, "<\\/script")}</script>`;
      const file = path.join(root, "synthetic-dec.html"); fs.writeFileSync(file, fixture);
      const activeFile = path.join(root, "active-source.html"); fs.writeFileSync(activeFile, source);
      server = spawn(process.execPath, ["-e", `const http=require('http'),fs=require('fs');const s=http.createServer((req,res)=>{res.setHeader('content-type','text/html');fs.createReadStream(req.url==='/active-source.html'?${JSON.stringify(activeFile)}:${JSON.stringify(file)}).pipe(res)});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`], { stdio: ["ignore", "pipe", "pipe"] });
      const port = await new Promise<string>((resolve, reject) => { server!.stdout!.once("data", chunk => resolve(String(chunk).trim())); server!.once("error", reject); });
      const dom = execFileSync("/usr/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${path.join(root, "profile")}`, "--virtual-time-budget=12000", "--dump-dom", `http://127.0.0.1:${port}/synthetic-dec.html`], { encoding: "utf8", timeout: 30000, maxBuffer: 8_000_000, stdio: ["ignore", "pipe", "ignore"] });
      const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom); expect(match, dom.slice(0, 1500)).toBeTruthy();
      const result = JSON.parse(match![1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
      expect(result.ok, JSON.stringify(result)).toBe(true);
      expect(result).toMatchObject({ ok: true, filename: "Klutch-Declarations.pdf", pages: 2, samePrint: true, errors: [] });
      expect(result.text).toContain("SYNTHETIC MEMBER"); expect(result.text).toContain("August 1, 2025"); expect(result.text).toContain("August 1, 2026"); expect(result.text).not.toContain("Denial of Claim");
      const writes = result.calls.filter((call: any) => call.body); expect(writes).toHaveLength(2);
      expect(writes.every((call: any) => call.endpoint === "/document" && call.body.documentType === "declarations" && call.body.termId === 101 && call.body.claimNumber === form.snap)).toBe(true);
    } finally { server?.kill(); fs.rmSync(root, { recursive: true, force: true }); }
  }, 35000);
});
