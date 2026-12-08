import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

// Actual active HTML, synthetic facts, no external requests, DB, app server, or source/customer assets.
describe("Existing-POI lessor isolated Chromium acceptance", () => {
  it.each([{ name: "desktop", width: 1440, height: 1100 }, { name: "mobile", width: 390, height: 844 }])("preserves name-only Sunbeam preview/PDF/print and local reload on $name", async viewport => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "klutch-lessor-synthetic-"));
    let server: ReturnType<typeof spawn> | undefined;
    try {
      const form = { sel: "dec", set: "liab", sourceMode: "new", ptype: "n", pn: "", st: "FL", stateConfirmed: true, confirmedState: "FL", member: "SYNTHETIC MEMBER", mno: "SYNTHETIC ID", vehicle: "SYNTHETIC VEHICLE", vin: "5YJ3E1EA1RF000001", address: "1 SYNTHETIC STREET", city: "SYNTHETIC CITY", cst: "FL", zip: "00000", eff: "2026-12-02", exp: "2027-12-01", term: "12", lease: "a", pip: "a", um: "a", outputMode: "pdf" };
      const setup = `<script>
        window.__calls=[];window.__errors=[];
        window.addEventListener('error',e=>window.__errors.push(e.message));
        if(!localStorage.getItem('synthetic-lessor-seeded')){localStorage.clear();localStorage.setItem('synthetic-lessor-seeded','1');localStorage.setItem('klutch_form_v3',JSON.stringify(${JSON.stringify(form)}))}
        window.fetch=async(url,options={})=>{
          const endpoint=String(url).replace('/api/klutch-policy-documents','');window.__calls.push({endpoint,body:options.body?JSON.parse(options.body):null});
          let data;
          if(endpoint==='/signoff')data={signoff:{name:'Morgan Ellis',title:'Liability Claims Specialist',revision:0},canEdit:false};
          else if(endpoint==='/register')data={policies:[]};
          else if(endpoint==='/draft')data={ok:true};
          else throw new Error('Blocked unexpected synthetic request '+endpoint);
          return {ok:true,json:async()=>data};
        };
        window.print=()=>{parent.__printed=document.querySelector('#allroot').innerHTML};
      <\/script>`;
      const source = fs.readFileSync("client/public/klutch-policy-documents.html", "utf8").replace(/const LOGO="[\s\S]*?";/, `const LOGO="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/%3E";`).replace("<script>", setup + "<script>");
      const script = `
        const frame=document.querySelector('iframe');let exported='',done=false;
        const result=value=>{if(done)return;done=true;document.querySelector('#result').textContent=JSON.stringify(value)};
        const assert=(condition,message)=>{if(!condition)throw new Error(message)};
        const wait=async(fn)=>{for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,15))}throw new Error('Synthetic lessor acceptance timed out')};
        const parse=html=>new DOMParser().parseFromString(html,'text/html');
        const lessor=d=>d.querySelectorAll('.sheet')[1].querySelector('.secx .two > div:last-child').innerHTML;
        window.addEventListener('message',event=>{
          if(event.data?.type==='klutch-export-pdf'){exported=frame.contentDocument.querySelector('#allroot').innerHTML;window.__filename=event.data.fileName;event.source.postMessage({type:'klutch-export-pdf-result',requestId:event.data.requestId,ok:true},location.origin)}
          if(event.data?.type==='klutch-print-title')event.source.postMessage({type:'klutch-print-title-ready',requestId:event.data.requestId,ok:true},location.origin);
        });
        frame.onload=async()=>{try{
          let w=frame.contentWindow,d=frame.contentDocument;
          await wait(()=>!d.querySelector('#prt')?.disabled);
          assert(!d.querySelector('[data-k="poiLessor"]'),'Selector leaked into new-policy workflow');
          d.querySelector('[data-seg="sourceMode"][data-v="poi"]').click();
          const selector=d.querySelector('#poiLessor');
          assert(selector&&selector.value==='metrocars','MetroCars must be default');
          assert(lessor(d.querySelector('#pv')).includes('14670 Southlawn Lane'),'Default address changed');
          const number=d.querySelector('[data-k="pn"]');number.value='FL-SYNTHETIC-0042';number.dispatchEvent(new w.Event('input',{bubbles:true}));
          d.querySelector('[data-k="poiCoverageReviewed"]').click();
          assert(!d.querySelector('#prt').disabled,'Existing baseline gate not satisfied');
          selector.value='sunbeam';selector.dispatchEvent(new w.Event('change',{bubbles:true}));
          assert(lessor(d.querySelector('#pv'))==='Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702','Sunbeam preview must contain the exact supplied address');
          assert(!d.querySelector('#prt').disabled,'Lessor added an unexpected gate');
          for(const key of ['member','mno','vin','vehicle','eff','exp','pn'])assert(d.querySelectorAll('[data-k="'+key+'"]').length===1,'Duplicate input '+key);
          const preview=d.querySelector('#pv').innerHTML;
          d.querySelector('#prt').click();await wait(()=>exported&&!w.isKlutchPrinting());
          const mode=d.querySelector('#outputmode');mode.value='print';mode.dispatchEvent(new w.Event('change',{bubbles:true}));
          d.querySelector('#prt').click();await wait(()=>window.__printed&&!w.isKlutchPrinting());
          const calls=w.__calls.slice(),errors=w.__errors.slice();
          const reloaded=new Promise(resolve=>frame.onload=resolve);frame.contentWindow.location.reload();await reloaded;
          w=frame.contentWindow;d=frame.contentDocument;
          await wait(()=>d.querySelector('#poiLessor'));
          assert(d.querySelector('#poiLessor').value==='sunbeam','Local reload lost lessor');
          assert(lessor(d.querySelector('#pv'))==='Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702','Reload preview changed lessor');
          const reloadLessor=lessor(d.querySelector('#pv'));
          d.querySelector('[data-seg="sourceMode"][data-v="new"]').click();
          assert(!d.querySelector('#poiLessor'),'Selector leaked after source switch');
          assert(lessor(d.querySelector('#pv')).includes('14670 Southlawn Lane'),'New-policy lessor changed');
          const output=parse(exported),printed=parse(window.__printed);
          result({ok:true,filename:window.__filename,pages:output.querySelectorAll('.sheet').length,footers:output.querySelectorAll('.foot').length,previewLessor:lessor(parse(preview)),exportLessor:lessor(output),printLessor:lessor(printed),reloadLessor,samePrint:exported===window.__printed,text:output.body.textContent,calls:calls.concat(w.__calls),errors:errors.concat(w.__errors),frameWidth:w.innerWidth});
        }catch(error){result({ok:false,error:error.message,calls:frame.contentWindow.__calls,errors:frame.contentWindow.__errors,toast:frame.contentDocument.querySelector('.klutch-toast')?.textContent})}};
        frame.src='/active-source.html#coverage';
      `;
      const fixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:${viewport.width}px;height:${viewport.height}px}</style><pre id="result">PENDING</pre><iframe></iframe><script>${script.replace(/<\/script/gi, "<\\/script")}</script>`;
      const fixtureFile = path.join(root, "fixture.html"), activeFile = path.join(root, "active-source.html");
      fs.writeFileSync(fixtureFile, fixture); fs.writeFileSync(activeFile, source);
      server = spawn(process.execPath, ["-e", `const http=require('http'),fs=require('fs');const s=http.createServer((req,res)=>{res.setHeader('content-type','text/html');fs.createReadStream(req.url==='/active-source.html'?${JSON.stringify(activeFile)}:${JSON.stringify(fixtureFile)}).pipe(res)});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));`], { stdio: ["ignore", "pipe", "pipe"] });
      const port = await new Promise<string>((resolve, reject) => { server!.stdout!.once("data", chunk => resolve(String(chunk).trim())); server!.once("error", reject); });
      const dom = execFileSync("/usr/bin/chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-background-networking", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", `--user-data-dir=${path.join(root, "profile")}`, `--window-size=${viewport.width},${viewport.height}`, "--virtual-time-budget=15000", "--dump-dom", `http://127.0.0.1:${port}/fixture.html`], { encoding: "utf8", timeout: 30000, maxBuffer: 8_000_000, stdio: ["ignore", "pipe", "ignore"] });
      const match = /<pre id="result">([\s\S]*?)<\/pre>/.exec(dom); expect(match, dom.slice(0, 1200)).toBeTruthy();
      const result = JSON.parse(match![1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
      expect(result.ok, JSON.stringify(result)).toBe(true);
      expect(result).toMatchObject({ ok: true, filename: "Klutch-Declarations.pdf", pages: 2, footers: 2, previewLessor: "Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702", exportLessor: "Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702", printLessor: "Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702", reloadLessor: "Sunbeam Fleet<br>7901 4th N, Suite 300<br>St. Petersburg, FL 33702", samePrint: true, errors: [] });
      expect(result.frameWidth).toBe(viewport.width);
      expect(result.text).toContain("SYNTHETIC MEMBER"); expect(result.text).toContain("FL-SYNTHETIC-0042");
      expect(result.text).not.toMatch(/Southlawn|Rockville|Metrocars|Prepared by|Morgan Ellis|uninsured motorist bodily|underinsured/i);
      expect(result.text).toContain("Uninsured motorist property damage"); expect(result.text).toContain("Not included");
      expect(result.calls.every((call: any) => ["/signoff", "/register", "/draft"].includes(call.endpoint))).toBe(true);
      expect(result.calls.filter((call: any) => call.body).every((call: any) => call.endpoint === "/draft")).toBe(true);
    } finally { server?.kill(); fs.rmSync(root, { recursive: true, force: true }); }
  }, 35000);
});
