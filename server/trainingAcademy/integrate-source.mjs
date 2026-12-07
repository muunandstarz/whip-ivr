import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
import { applyInstructionLayer } from './source-guidance.mjs';
import { applyOwnerReview, applyOwnerLayout, applyOwnerKeyboard, validateOwnerReviewInventory } from './owner-review.mjs';
import { applyDocumentAuthority, validateDocumentAuthorityInventory } from './owner-document-authority.mjs';
import { applyPulseLessonImages, PULSE_IMAGE_BASE_RENDERED_SHA256 } from './owner-pulse-images.mjs';
const source=process.env.ACADEMY_SOURCE_DIR;
if(!source) throw Error('Set ACADEMY_SOURCE_DIR to extracted original bundle; this script does not upload assets');
const target=process.cwd();
const root=path.join(target,'server/trainingAcademy');
const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
const assets=JSON.parse(fs.readFileSync(process.env.ACADEMY_ASSET_MAP || path.join(root,'asset-map.json'),'utf8'));
const review=JSON.parse(fs.readFileSync(path.join(root,'review-patches.json'),'utf8'));
const instructions=JSON.parse(fs.readFileSync(path.join(root,'instruction-additions.json'),'utf8'));
const ownerReviews=JSON.parse(fs.readFileSync(path.join(root,'owner-review.json'),'utf8'));
validateOwnerReviewInventory(ownerReviews);
const documentAuthority=JSON.parse(fs.readFileSync(path.join(root,'owner-document-authority.json'),'utf8'));
validateDocumentAuthorityInventory(documentAuthority);
if(instructions.schemaVersion!==1||instructions.modules.length!==28||new Set(instructions.modules.map(m=>m.id)).size!==28||instructions.modules.reduce((n,m)=>n+m.additions.length,0)!==34||instructions.modules.reduce((n,m)=>n+m.additions.reduce((sum,g)=>sum+g.blocks.length,0),0)!==43)throw Error('Invalid source-guidance inventory');
const dispositions=[...instructions.modules.map(m=>m.id),...instructions.unchangedModuleIds,...instructions.preservedModuleIds];
if(dispositions.length!==36||new Set(dispositions).size!==36||dispositions.some(id=>!manifest.some(m=>m.id===id)))throw Error('Invalid source-guidance dispositions');
if(Object.keys(assets).length!==57) throw Error('All 57 images must be uploaded first');
const check=process.argv.includes('--check');
const outputs=[];
const writeOrCheck=(file,content)=>{
 if(check){if(!fs.existsSync(file)||fs.readFileSync(file,'utf8')!==content)throw Error('Generated Academy file is stale: '+file);}
 else outputs.push([file,content]); // Validate every module before writing any generated file.
};
const sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const replaceOnce=(text,from,to)=>{
 if(text.split(from).length!==2) throw Error('Expected exactly one shell target: '+from.slice(0,110));
 return text.replace(from,()=>to);
};
function reviewedSource(original,item){
 const patch=review.modules.find(p=>p.id===item.id);
 if(!patch)return original;
 if(patch.originalSha256!==sha(original))throw Error('Review baseline changed: '+item.id);
 const match=original.match(/const M=(.*);\n/);
 if(!match)throw Error('Missing lesson declaration '+item.id);
 const data=JSON.parse(match[1]);
 const module=data.find(m=>m.id===item.id);
 for(const change of patch.changes){
  let node=module;
  for(const key of change.path.slice(0,-1))node=node[key];
  const key=change.path.at(-1);
  if(JSON.stringify(node[key])!==JSON.stringify(change.before))throw Error('Review target changed '+item.id+' '+change.path.join('.'));
  node[key]=change.after;
 }
 // Preserve every other embedded lesson byte-for-byte; only the SINGLE lesson
 // is approved for this asset. The original export puts all records on one line.
 const declaration='const M='+match[1]+';';
 const ast=ts.createSourceFile(item.file,declaration,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const array=ast.statements[0].declarationList.declarations[0].initializer;
 const element=array.elements.find(node=>JSON.parse(node.getText(ast)).id===item.id);
 if(!element)throw Error('Missing source record '+item.id);
 const reviewed=declaration.slice(0,element.getStart(ast))+JSON.stringify(module)+declaration.slice(element.getEnd());
 return original.replace(match[0],()=>reviewed+'\n');
}
function integrateShell(text,item){
 // Hosted module IDs are not .html filenames; retain parent data-nav interception.
 text=text.replace(/const SINGLE=(.*);\n/,(_,json)=>{
  const single=JSON.parse(json);
  for(const key of ['prev','next'])if(single[key]){
   const id=single[key][1].replace(/\.html$/,'');
   if(!manifest.some(m=>m.id===id))throw Error('Unknown adjacent module '+id);
   single[key][1]='/api/training-academy/modules/'+id;
  }
  single.hub='/training';
  return 'const SINGLE='+JSON.stringify(single).replaceAll(':',': ')+';\n';
 });
 text=replaceOnce(text,'Review the page and retry any you missed.','Review the explanation for missed answers. This attempt records your first answer. Use Claims Desk to start a new module attempt if you want to retry.');
 text=replaceOnce(text,'<p class="qw" hidden>','<p class="qw" role="status" aria-live="polite" hidden>');
 text=replaceOnce(text,'<p class="qs"></p>','<p class="qs" role="status" aria-live="polite"></p>');
 text=replaceOnce(text,"q.querySelector('.qw').hidden=false;","const feedback=q.querySelector('.qw');feedback.textContent=(+b.dataset.k===a?'Correct. ':'Incorrect. Correct answer: '+q.querySelector('.qo[data-k=\"'+a+'\"]').textContent+'. ')+feedback.textContent;feedback.hidden=false;");
 text=replaceOnce(text,"'<th>'+h+'</th>'","'<th scope=\"col\">'+h+'</th>'");
 // Each native player had the same final-slide replay defect. Keep progress replay,
 // score calculation, fields and parent/server idempotency intact.
 text=replaceOnce(text,'function show(){','let completionSent=false;\nfunction show(){');
 text=replaceOnce(text,'  uid=0;const beats=buildBeats(m);','  completionSent=false;uid=0;const beats=buildBeats(m);');
 text=replaceOnce(text,'if(beat===bs.length-1&&!fresh){','if(beat===bs.length-1&&!fresh&&!completionSent){');
 text=replaceOnce(text,"confetti();emit('complete',","confetti();completionSent=true;emit('complete',");
 if(item.id==='o-welcome'){
  text=replaceOnce(text,'Tap a market. Storefronts are orange. Remote markets are yellow. Bars show 2025 rentals.','Historical 2025 snapshot: storefronts are orange and remote markets yellow. The current directory lists 10 markets across 8 states, including Dallas; Dallas rental counts and classification are not supplied here. Use the current Markets and Policy directory (/kb/markets) for operating details.');
 }
 if(item.id==='o-coverage'){
  // Rendering-only fix for the expanded lesson's long compound references and
  // section banners at 268px iframe width. Keep local table scrolling intact.
  text=replaceOnce(text,'</style>', '/* academy-coverage-mobile-wrap: rendering only */\nbody.single .beat{overflow-wrap:anywhere}body.single .secban>div{min-width:0}\n</style>');
 }
 if(item.id==='o-snapsheet'){
  text=replaceOnce(text,'<div id="lb" role="dialog" aria-label="Enlarged photo"><img alt=""></div>','<div id="lb" role="dialog" aria-modal="true" aria-label="Enlarged screenshot" tabindex="-1" hidden><button id="lbClose" type="button" class="btn" aria-label="Close enlarged screenshot">Close</button><img alt=""></div>');
  text=replaceOnce(text,'#lb.on{display:grid}', '#lb[hidden]{display:none}#lb.on{display:grid}#lbClose{position:absolute;top:16px;right:16px;background:var(--surface);color:var(--ink)}');
  text=replaceOnce(text,'function show(){', 'function prepareZoom(){ $$(\'.zoom,[data-z]\').forEach(z=>{if(!/BUTTON|A/.test(z.tagName)){z.tabIndex=0;z.setAttribute(\'role\',\'button\');z.setAttribute(\'aria-label\',\'Enlarge \'+(z.alt||z.querySelector(\'img\')?.alt||\'screenshot\'));z.onkeydown=e=>{if(e.key===\'Enter\'||e.key===\' \'){e.preventDefault();e.stopPropagation();z.click()}}}}) }\nfunction show(){');
  text=replaceOnce(text,'wireBill();wireMarkets();wirePeriods();wireSpin();countUp();renderCtl();nav();','prepareZoom();wireBill();wireMarkets();wirePeriods();wireSpin();countUp();renderCtl();nav();');
  text=replaceOnce(text,"document.addEventListener('click',e=>{const z=e.target.closest('.zoom,[data-z]');if(z){const src=z.dataset.z||z.src||(z.querySelector('img')||{}).src;if(src){$('#lb img').src=src;$('#lb').classList.add('on')}}});", "let lightboxTrigger=null;\nfunction closeLightbox(){const lb=$('#lb');lb.classList.remove('on');lb.hidden=true;if(lightboxTrigger&&lightboxTrigger.isConnected)lightboxTrigger.focus()}\ndocument.addEventListener('click',e=>{const z=e.target.closest('.zoom,[data-z]');if(z){const src=z.dataset.z||z.src||(z.querySelector('img')||{}).src;if(src){lightboxTrigger=z;$('#lb img').src=src;$('#lb img').alt=z.alt||z.querySelector('img')?.alt||'Enlarged screenshot';$('#lb').hidden=false;$('#lb').classList.add('on');$('#lbClose').focus()}}});");
  text=replaceOnce(text,"$('#lb').onclick=()=>$('#lb').classList.remove('on');", "$('#lbClose').onclick=closeLightbox;\n$('#lb').onclick=e=>{if(e.target===$('#lb'))closeLightbox()};");
  text=replaceOnce(text,"addEventListener('keydown',e=>{", "addEventListener('keydown',e=>{\n  if(!$('#lb').hidden){if(e.key==='Escape'){e.preventDefault();closeLightbox()}else if(e.key==='Tab'){e.preventDefault();$('#lbClose').focus()}return}");
 }
 return text;
}
const denied=[/\bfetch\s*\(/i,/XMLHttpRequest/i,/WebSocket/i,/EventSource/i,/sendBeacon/i,/\beval\s*\(/i,/new\s+Function/i,/(?:parent|top)\.\s*(?:document|location)/i,/<script[^>]+src=/i,/\bimport\s*\(/i,/@import/i];
function renderSource(current,item){
 if(denied.some(p=>p.test(current)))throw Error('Unsafe source '+item.id);
 let rewritten=current;
 let rewrites=0;
 for(const [name,url] of Object.entries(assets)){
  const key='img/'+name;
  rewrites+=rewritten.split(key).length-1;
  rewritten=rewritten.split(key).join(url);
 }
 const helper="const I=(n,alt,cls)=>'<img src=\"img/'+n+'\" alt=\"'+alt+'\" class=\"zoom '+(cls||'')+'\" loading=\"lazy\">';";
 if(!rewritten.includes(helper))throw Error('Unknown image helper');
 rewritten=rewritten.replace(helper,"const ACADEMY_IMAGES="+JSON.stringify(assets)+";\nconst I=(n,alt,cls)=>!ACADEMY_IMAGES[n]?'<div class=\"miss\">Image not included in supplied bundle</div>':'<img src=\"'+ACADEMY_IMAGES[n]+'\" alt=\"'+alt+'\" class=\"zoom '+(cls||'')+'\" loading=\"lazy\">';");
 rewritten=rewritten.replaceAll("img/'+v.i+'","'+ACADEMY_IMAGES[v.i]+'").replaceAll("img/'+t.i+'","'+ACADEMY_IMAGES[t.i]+'").replaceAll("img/'+b.shot.f+'","'+ACADEMY_IMAGES[b.shot.f]+'");
 rewritten=rewritten.replaceAll("'img/'+s.f",'ACADEMY_IMAGES[s.f]');
 rewritten=rewritten.replace("  if(b.shot)return ","  if(b.shot&&!ACADEMY_IMAGES[b.shot.f])return '<figure class=\"fig rv\"><div class=\"miss\">Image not included in supplied bundle</div><ol>'+b.shot.calls.map(c=>'<li><span>'+c+'</span></li>').join('')+'</ol><figcaption>'+b.shot.cap+'</figcaption></figure>';\n  if(b.shot)return ");
 if(rewritten.includes('img/'))throw Error('Unrewritten image reference '+item.id);
 rewritten=integrateShell(rewritten,item);
 if(denied.some(p=>p.test(rewritten)))throw Error('Unsafe integrated source '+item.id);
 return {rewritten,rewrites};
}
const audit=[];
const catalog=manifest.map(item=>{
 const original=fs.readFileSync(path.join(source,item.file),'utf8');
 const baseReviewed=reviewedSource(original,item);
 const instruction=instructions.modules.find(m=>m.id===item.id);
 const patch=review.modules.find(p=>p.id===item.id);
 const previousVersion=patch?.versionPolicy==='material'?sha(baseReviewed):sha(original);
 if(instruction&&instruction.previousVersion!==previousVersion)throw Error('Source guidance previous version changed: '+item.id);
 const baseCurrent=instruction?applyInstructionLayer(original,baseReviewed,renderSource(baseReviewed,item).rewritten,item,instruction):baseReviewed;
 const ownerReview=ownerReviews.modules.find(m=>m.id===item.id);
 if(ownerReview&&(ownerReview.previousVersion!==(instruction||patch?.versionPolicy==='material'?sha(baseCurrent):sha(original))||ownerReview.baseRenderedSha256!==sha(renderSource(baseCurrent,item).rewritten)))throw Error('Owner review previous version/rendering changed: '+item.id);
 const beforeAuthority=ownerReview?applyOwnerReview(baseCurrent,item,ownerReview):baseCurrent;
 const authorityReview=documentAuthority.modules.find(m=>m.id===item.id);
 const authorityPreviousVersion=ownerReview||instruction||patch?.versionPolicy==='material'?sha(beforeAuthority):sha(original);
 const beforeAuthorityRendered=authorityReview?applyOwnerKeyboard(applyOwnerLayout(renderSource(beforeAuthority,item).rewritten,item.id,ownerReview),item.id,ownerReview):undefined;
 const current=authorityReview?applyDocumentAuthority(beforeAuthority,beforeAuthorityRendered,authorityPreviousVersion,item,authorityReview):beforeAuthority;
 const script=current.slice(current.indexOf('<script>')+8,current.lastIndexOf('</script>'));
 const ast=ts.createSourceFile(item.file,script,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const declarations=new Map();
 for(const statement of ast.statements) if(ts.isVariableStatement(statement)) for(const d of statement.declarationList.declarations) if(ts.isIdentifier(d.name)&&d.initializer) declarations.set(d.name.text,d.initializer.getText(ast));
 const data=JSON.parse(declarations.get('M'));
 const single=JSON.parse(declarations.get('SINGLE'));
 const module=data.find(m=>m.id===item.id);
 if(!module||single.id!==item.id||module.title!==item.title)throw Error('Manifest mismatch '+item.id);
 const blocks=module.blocks.flatMap(b=>b.quiz?b.quiz.items.map(it=>({quiz:{items:[it]}})):[b]);
 const beats=[{length:0,onlyTrainer:true}];
 const push=()=>beats.push({length:0,onlyTrainer:true});
 for(const b of blocks){
  const trainer=!!(b.tr||b.ph||(b.note&&b.note.tr));
  if(!trainer&&(b.h||b.pause||b.casefile||b.quiz||b.flip))push();
  beats.at(-1).length++;
  if(!trainer)beats.at(-1).onlyTrainer=false;
  if(b.pause||b.casefile||b.quiz)push();
 }
 for(let i=beats.length-1;i>0;i--)if(beats[i].length&&beats[i].onlyTrainer){beats[i-1].length+=beats[i].length;beats[i].length=0;}
 const slides=beats.filter((b,i)=>b.length||i===0).length+1;
 const quizTotal=module.blocks.reduce((sum,b)=>sum+(b.quiz?.items.length||0),0);
 const rendered=renderSource(current,item);
 let rewritten=applyOwnerKeyboard(applyOwnerLayout(rendered.rewritten,item.id,ownerReview),item.id,ownerReview),rewrites=rendered.rewrites;
 const versionPolicy=authorityReview||ownerReview||instruction?'material':patch?.versionPolicy||'compatible';
 const version=versionPolicy==='material'?sha(current):sha(original);
 rewritten=applyPulseLessonImages(rewritten,item,version);
 if(instruction&&version===previousVersion)throw Error('Source guidance did not change reviewed content: '+item.id);
 if(authorityReview&&version===authorityPreviousVersion)throw Error('Owner document authority did not change content: '+item.id);
 fs.mkdirSync(path.join(root,'modules'),{recursive:true});
 writeOrCheck(path.join(root,'modules',item.file),rewritten);
 audit.push({id:item.id,slides,quizTotal,sourceSha256:sha(original),reviewedSourceSha256:sha(current),renderedSha256:sha(rewritten),version,versionPolicy,reviewedOn:review.reviewedOn,lessonChangeCount:patch?.changes.length||0,rewrites,...(instruction?{baseReviewedSourceSha256:sha(baseReviewed),baseRenderedSha256:instruction.renderedSha256,previousVersion,instructionVersionPolicy:'material',instructionReviewedOn:instructions.reviewedOn,instructionGroupCount:instruction.additions.length,instructionBlockCount:instruction.additions.reduce((n,g)=>n+g.blocks.length,0)}:{}),...(ownerReview?{ownerReviewPreviousVersion:ownerReview.previousVersion,ownerReviewBaseSourceSha256:sha(baseCurrent),ownerReviewBaseRenderedSha256:ownerReview.baseRenderedSha256,ownerReviewVersionPolicy:'material',ownerReviewedOn:ownerReviews.reviewedOn,ownerReviewChangeCount:ownerReview.changes.length,...(item.id==='o-teams'&&ownerReview.additions?.length?{ownerReviewGroupCount:ownerReview.additions.length,ownerReviewBlockCount:ownerReview.additions.reduce((n,g)=>n+g.blocks.length,0)}:{})}:{})});
 if(authorityReview)Object.assign(audit.at(-1),{documentAuthorityPreviousVersion:authorityPreviousVersion,documentAuthorityBaseSourceSha256:sha(beforeAuthority),documentAuthorityBaseRenderedSha256:authorityReview.baseRenderedSha256,documentAuthorityVersionPolicy:'material',documentAuthorityReviewedOn:documentAuthority.reviewedOn,documentAuthorityChangeCount:authorityReview.changes.length});
 if(item.id==='o-pulse')Object.assign(audit.at(-1),{pulseImageBaseRenderedSha256:PULSE_IMAGE_BASE_RENDERED_SHA256,pulseImageReviewedOn:'2026-12-07',pulseImageCount:2});
 return {...item,slides,quizTotal,version,moduleHref:'/api/training-academy/modules/'+item.id};
});
writeOrCheck(path.join(root,'manifest.source.json'),JSON.stringify(manifest,null,2)+'\n');
writeOrCheck(path.join(root,'asset-map.json'),JSON.stringify(assets,null,2)+'\n');
writeOrCheck(path.join(root,'source-audit.json'),JSON.stringify(audit,null,2)+'\n');
writeOrCheck(path.join(target,'shared/trainingAcademyCatalog.ts'),'// Generated from the provided manifest and parsed module source; no progress is seeded.\nexport const ACADEMY_MODULES = '+JSON.stringify(catalog,null,2)+' as const;\n');
for(const [file,content] of outputs)fs.writeFileSync(file,content);
console.log(check?'Academy source/metadata integrity: 36 modules match reviewed generation.':JSON.stringify(audit,null,2));
