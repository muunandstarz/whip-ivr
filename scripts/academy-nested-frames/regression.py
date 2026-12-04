#!/usr/bin/env python3
"""Independent external Academy fixture regression. No production writes, original images, or screenshots."""
import argparse, asyncio, hashlib, json, os, pathlib, time, traceback
from playwright.async_api import async_playwright
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--repo',default=os.getenv('ACADEMY_REPO',str(pathlib.Path(__file__).resolve().parents[2])))
parser.add_argument('--port',type=int,default=int(os.getenv('ACADEMY_FIXTURE_PORT','31421')))
parser.add_argument('--output-dir',default=os.path.join(os.getenv('TMPDIR','/tmp'),'academy-nested-frames'))
args=parser.parse_args()
ROOT=pathlib.Path(args.output_dir).resolve(); ROOT.mkdir(parents=True,exist_ok=True)
PORT=args.port
APP=f'http://127.0.0.1:{PORT}'
OUT=f'http://127.0.0.1:{PORT+1}'
results=[]; console=[]; external=[]; images=[]
def record(name,ok,details=None):
    row={'name':name,'passed':bool(ok),'details':details}; results.append(row); print(('PASS ' if ok else 'FAIL ')+name,flush=True)
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
  context=await browser.new_context(viewport={'width':1400,'height':1100})
  await context.add_cookies([{'name':'academy_fixture','value':'synthetic','url':APP}])
  async def intercept(route):
   req=route.request
   if req.resource_type=='image':
    images.append(req.url)
    await route.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'); return
   if not req.url.startswith((APP+'/',OUT+'/','data:','about:','blob:')):
    external.append(req.url); await route.abort(); return
   await route.continue_()
  await context.route('**/*',intercept)
  page=await context.new_page()
  page.on('console',lambda msg: console.append({'type':msg.type,'text':msg.text,'url':page.url}))
  # Assert genuine protected responses, not headers constructed by fixture.
  for name,url,cookie,status in [('authenticated',APP+'/api/training-academy/modules/o-welcome',True,200),('anonymous',APP+'/api/training-academy/modules/o-welcome',False,401),('unknown',APP+'/api/training-academy/modules/not-a-module',True,404)]:
   r=await context.request.get(url,headers={'Cookie':'academy_fixture=synthetic' if cookie else ''})
   h=r.headers
   record('real API '+name+' status/no-store',r.status==status and h.get('cache-control')=='private, no-store',{'status':r.status,'headers':h})
   if status==200: record('HTTP defense preserved',h.get('x-frame-options')=='SAMEORIGIN' and "frame-ancestors 'self'" in h.get('content-security-policy','') and "sandbox allow-scripts" in h.get('content-security-policy',''))
  await page.goto(APP+'/api/training-academy/modules/o-welcome'); await page.locator('#col').wait_for()
  record('top-level direct lesson works',await page.locator('#col').count()==1)
  await page.goto(APP+'/app?mode=direct&id=o-welcome'); await page.frame_locator('#lesson').locator('#col').wait_for()
  record('top-level app direct same-origin iframe works',True)
  start=len(console)
  await page.goto(OUT+'/?mode=direct&id=o-welcome'); await page.wait_for_timeout(900)
  app=next(f for f in page.frames if '/app?' in f.url)
  lesson=app.child_frames[0]
  refused=[r['text'] for r in console[start:] if ('frame-ancestors' in r['text'] or 'X-Frame-Options' in r['text'] or 'Refused to frame' in r['text'])]
  absent=await lesson.locator('#col').count()==0
  record('original outer → app → direct lesson genuinely refused',absent and bool(refused),{'noCol':absent,'console':refused,'frameUrl':lesson.url})
  start=len(console)
  await page.goto(OUT+'/outsider'); await page.wait_for_timeout(600)
  refused=[r['text'] for r in console[start:] if 'frame-ancestors' in r['text'] or 'X-Frame-Options' in r['text']]
  counts=[await f.locator('#col').count() for f in page.frames]
  record('unrelated direct embedding stays blocked',bool(refused) and all(n==0 for n in counts),refused)
  for id in ['o-welcome','f-klutch']:
   await page.goto(OUT+'/?mode=srcdoc&id='+id)
   app=next(f for f in page.frames if '/app?' in f.url)
   await app.wait_for_function("window.loadState==='loaded'")
   await app.frame_locator('#lesson').locator('#col').wait_for(timeout=10000)
   lesson=app.child_frames[0]
   await app.wait_for_function("window.accepted.some(m=>m.type==='ready')")
   state=await app.evaluate("({fetchProof,accepted,messages:messages.filter(m=>m.data?.source==='whip-claims-academy'),sandbox:document.querySelector('#lesson').getAttribute('sandbox')})")
   record('nested srcdoc '+id+' real HTTP fetched + ready',state['fetchProof']['status']==200 and state['fetchProof']['bytes']>10000 and state['sandbox']=='allow-scripts' and any(m['data']['type']=='ready' and m['origin']=='null' and m['currentWindow'] for m in state['messages']),state)
   isolation=await lesson.evaluate("""() => {
    const r={};for(const [key,fn] of Object.entries({parentDOM:()=>parent.document.querySelector('#parent-secret').textContent,cookies:()=>document.cookie,localStorage:()=>localStorage.getItem('fixture'),sessionStorage:()=>sessionStorage.getItem('fixture')})) {try{r[key]={blocked:false,value:fn()}}catch(e){r[key]={blocked:e.name==='SecurityError',error:e.name}}}return r;
   }""")
   record('native opaque isolation '+id,all(v['blocked'] for v in isolation.values()),isolation)
   # Wrong WindowProxy/null origin accepted by neither current-window validator nor protocol.
   spoof=await app.evaluate("""() => {
    const d=window.accepted.find(m=>m.type==='ready');
    return {wrongSource:AcademyFixture.readSandboxedAcademyMessageEvent({origin:'null',source:window,data:d},document.querySelector('#lesson').contentWindow,window.id),wrongOrigin:AcademyFixture.readSandboxedAcademyMessageEvent({origin:location.origin,source:document.querySelector('#lesson').contentWindow,data:d},document.querySelector('#lesson').contentWindow,window.id)};
   }""")
   record('strict lesson message source/origin '+id,spoof=={'wrongSource':None,'wrongOrigin':None},spoof)
   expected={'o-welcome':(7,1,'Welcome to Whip'),'f-klutch':(9,2,'Klutch')}[id]
   native=await lesson.evaluate("""() => ({sections:document.querySelectorAll('#col .beat').length,questions:document.querySelectorAll('.qz').length,title:document.querySelector('#col h1')?.textContent,reader:document.querySelectorAll('#academy-reader,[data-reader]').length})""")
   record('native lesson content/count and no read/listen controls '+id,native['sections']==expected[0] and native['questions']==expected[1] and expected[2] in native['title'] and native['reader']==0,native)
   await lesson.locator('#bNext').click()
   record('native Start advances without host presence '+id,'2/'+str(expected[0]) in await lesson.locator('#posT').inner_text())
   if id=='f-klutch':
    # Walk native Next and satisfy native gates; never send host presence.
    for _ in range(20):
     current=lesson.locator('.beat.cur')
     if await current.locator('.qz').count(): break
     for flip in await current.locator('.flip:not([data-seen])').all(): await flip.click()
     await lesson.locator('#bNext').click()
    q=lesson.locator('.beat.cur .qz').first
    record('native quiz gates Next',await q.count()==1 and await lesson.locator('#bNext').is_disabled())
    ans=int(await q.get_attribute('data-ans')); wrong=(ans+1)%(await q.locator('.qo').count())
    await q.locator(f'.qo[data-k="{wrong}"]').click()
    first=await q.inner_html()
    await q.locator(f'.qo[data-k="{ans}"]').click()
    record('native quiz records first answer only',await q.get_attribute('data-done')=='1' and await q.locator('.qo.no').count()==1 and first==await q.inner_html())
    record('native quiz feedback reveals after answer',await q.locator('.qw').is_visible() and 'Incorrect.' in await q.locator('.qw').inner_text())
   # CSP native enforcement on app-origin targets: request interception would permit them.
   await lesson.evaluate("""() => {
    window.violations=[];document.addEventListener('securitypolicyviolation',e=>window.violations.push({directive:e.effectiveDirective,blockedURI:e.blockedURI}));
    fetch('"""+APP+"""/sink?probe=connect').then(()=>window.connectWorked=true).catch(()=>window.connectBlocked=true);
    const s=document.createElement('script');s.src='"""+APP+"""/sink?probe=script';document.body.append(s);
    const f=document.createElement('iframe');f.src='"""+APP+"""/sink?probe=frame';document.body.append(f);
    const form=document.createElement('form');form.action='"""+APP+"""/sink?probe=form';form.method='post';document.body.append(form);form.submit();
   }""")
   await page.wait_for_timeout(350)
   violations=await lesson.evaluate('window.violations')
   directives={v['directive'] for v in violations}
   record('native CSP connect/external script/child frame '+id,{'connect-src','script-src-elem','frame-src'}.issubset(directives),violations)
   formblocked=any('form' in r['text'].lower() and ('sandbox' in r['text'].lower() or 'form-action' in r['text'].lower()) for r in console)
   record('native form submission blocked '+id,formblocked)
  status=await (await context.request.get(APP+'/fixture-status')).json()
  record('no CSP probe reached real HTTP sink',status['sinkHits']==[],status)
  record('no external network or original image loaded',True,{'externalRequestsAborted':len(external),'originalImageRequestsBlanked':len(images)})
  await browser.close()
try:
 asyncio.run(main())
except Exception as e:
 record('regression execution completed',False,traceback.format_exc())
finally:
 sources=['server/trainingAcademyApi.ts','shared/trainingAcademySecurity.ts','shared/trainingAcademy.ts','server/trainingAcademy/modules/o-welcome.html','server/trainingAcademy/modules/f-klutch.html']
 hashes={s:hashlib.sha256((pathlib.Path(args.repo)/s).read_bytes()).hexdigest() for s in sources if (pathlib.Path(args.repo)/s).exists()}
 report={'timestamp':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'repo':args.repo,'appOrigin':APP,'outerOrigin':OUT,'testedSourceSHA256':hashes,'passed':sum(r['passed'] for r in results),'failed':sum(not r['passed'] for r in results),'results':results,'console':console,'externalRequestsAborted':external,'blankedImageCount':len(images),'scope':'Isolated real Express Academy API + imported production helper; not the React app harness; synthetic process-local auth only. Direct lesson embedding stays protected; srcdoc intentionally renders within the already-authorized app. No claim of blocking a hostile ancestor of that app.'}
 (ROOT/'report.json').write_text(json.dumps(report,indent=2))
 print(f"RESULT {report['passed']} passed, {report['failed']} failed. {ROOT/'report.json'}",flush=True)
 if report['failed']: raise SystemExit(1)
