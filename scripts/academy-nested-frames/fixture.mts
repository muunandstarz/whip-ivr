import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
const {values}=parseArgs({options:{repo:{type:'string'},port:{type:'string'}}});
const repo=values.repo || process.env.ACADEMY_REPO || fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
process.chdir(repo);
const require=createRequire(repo+'/package.json');
const express=require('express');
const esbuild=require('esbuild');
const { sdk }=await import(repo+'/server/_core/sdk.ts');
// Process-local override only. Never call original SDK auth or a live provider.
sdk.authenticateRequest=async(req:any)=>{
  if(!(req.headers.cookie||'').split(';').some((s:string)=>s.trim()==='academy_fixture=synthetic')) throw new Error('Fixture unauthenticated');
  return {id:900000001,openId:'fixture-only',role:'user',name:'Synthetic fixture'};
};
await fs.access(repo+'/shared/trainingAcademySecurity.ts');
const bundle=await esbuild.build({stdin:{contents:`export { academyEmbeddedDocument } from ${JSON.stringify(repo+'/shared/trainingAcademySecurity.ts')}; export { readSandboxedAcademyMessageEvent } from ${JSON.stringify(repo+'/shared/trainingAcademy.ts')};`,resolveDir:repo,loader:'ts'},bundle:true,write:false,format:'iife',globalName:'AcademyFixture',platform:'browser'});const { registerTrainingAcademyApi }=await import(repo+'/server/trainingAcademyApi.ts');
const port=Number(values.port||process.env.ACADEMY_FIXTURE_PORT||31421), outerPort=port+1;
if(!Number.isSafeInteger(port)||port<1024||port>65534) throw new Error('Invalid fixture port');
const origin='http://127.0.0.1:'+port;
const app=express(); let sinkHits:any[]=[];
app.get('/helper.js',(_req:any,res:any)=>res.type('js').send(bundle.outputFiles[0].text));
app.get('/sink',(req:any,res:any)=>{sinkHits.push(req.query);res.send('window.externalScriptExecuted=true;');});
app.get('/fixture-status',(_req:any,res:any)=>res.json({sinkHits}));
registerTrainingAcademyApi(app);
app.get('/app',(req:any,res:any)=>{
 const id=String(req.query.id||'o-welcome'), mode=String(req.query.mode||'srcdoc');
 res.type('html').send(`<!doctype html><meta charset="utf-8"><title>Isolated Academy app fixture</title><div id="parent-secret">synthetic parent secret</div><iframe id="lesson" sandbox="allow-scripts" style="width:1100px;height:850px"></iframe><script src="/helper.js"></script><script>
 window.messages=[]; window.accepted=[];window.loadState='starting';window.id=${JSON.stringify(id)};
 const f=document.querySelector('#lesson');
 window.addEventListener('message',e=>{window.messages.push({origin:e.origin,currentWindow:e.source===f.contentWindow,data:e.data});const parsed=AcademyFixture.readSandboxedAcademyMessageEvent(e,f.contentWindow,window.id);if(parsed)window.accepted.push(parsed);});
 window.signal=(active=true,extra={})=>f.contentWindow.postMessage(Object.assign({source:'whip-claims-academy-host',version:1,module:window.id,type:'presence',active},extra),'*');
 window.startPresence=()=>{window.signal();window.presenceTimer=setInterval(()=>window.signal(),500)};
 window.stopPresence=()=>{clearInterval(window.presenceTimer);window.signal(false)};
 (async()=>{try{if(${JSON.stringify(mode)}==='direct'){f.src='/api/training-academy/modules/'+window.id;window.loadState='direct';return;}
 const response=await fetch('/api/training-academy/modules/'+window.id,{credentials:'include',cache:'no-store'});window.fetchProof={status:response.status,cacheControl:response.headers.get('cache-control'),csp:response.headers.get('content-security-policy'),xfo:response.headers.get('x-frame-options')};
 if(!response.ok)throw new Error('HTTP '+response.status);
 const html=await response.text();window.fetchProof.bytes=html.length;
 // Original images are never loaded; route-level browser interception blanks every image.
 f.srcdoc=AcademyFixture.academyEmbeddedDocument(html,location.origin);window.loadState='loaded';
 }catch(e){window.loadState='error:'+e.message}})();
 </script>`);
});
const outer=express();
outer.get('/',(req:any,res:any)=>res.type('html').send(`<!doctype html><title>Cross-origin outer preview</title><iframe id="app" src="${origin}/app?mode=${encodeURIComponent(String(req.query.mode||'srcdoc'))}&id=${encodeURIComponent(String(req.query.id||'o-welcome'))}" style="width:1200px;height:950px"></iframe>`));
outer.get('/outsider',(req:any,res:any)=>res.type('html').send(`<!doctype html><iframe src="${origin}/api/training-academy/modules/o-welcome" sandbox="allow-scripts"></iframe>`));
await new Promise<void>(r=>app.listen(port,'127.0.0.1',r));
await new Promise<void>(r=>outer.listen(outerPort,'127.0.0.1',r));
console.log('ACADEMY_FIXTURE_READY '+origin+' outer='+outerPort);
process.on('SIGTERM',()=>process.exit(0));
