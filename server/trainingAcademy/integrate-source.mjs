import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import ts from 'typescript';
const source=process.env.ACADEMY_SOURCE_DIR;
if(!source) throw Error('Set ACADEMY_SOURCE_DIR to extracted original bundle; this script does not upload assets');
const target=process.cwd();
const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
const assets=JSON.parse(fs.readFileSync(process.env.ACADEMY_ASSET_MAP || path.join(target,'server/trainingAcademy/asset-map.json'),'utf8'));
if(Object.keys(assets).length!==57) throw Error('All 57 images must be uploaded first');
const audit=[];
const catalog=manifest.map(item=>{
 const original=fs.readFileSync(path.join(source,item.file),'utf8');
 const script=original.slice(original.indexOf('<script>')+8,original.lastIndexOf('</script>'));
 const ast=ts.createSourceFile(item.file,script,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const declarations=new Map();
 for(const statement of ast.statements) if(ts.isVariableStatement(statement)) for(const d of statement.declarationList.declarations) if(ts.isIdentifier(d.name)&&d.initializer) declarations.set(d.name.text,d.initializer.getText(ast));
 const data=JSON.parse(declarations.get('M'));
 const single=JSON.parse(declarations.get('SINGLE'));
 const module=data.find(m=>m.id===item.id);
 if(single.id!==item.id||module.title!==item.title||!module)throw Error('Manifest mismatch '+item.id);
 // Mirror buildBeats structurally, with one slide per quiz question and the final slide.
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
 const denied=[/\bfetch\s*\(/i,/XMLHttpRequest/i,/WebSocket/i,/EventSource/i,/sendBeacon/i,/\beval\s*\(/i,/new\s+Function/i,/(?:parent|top)\.\s*(?:document|location)/i,/<script[^>]+src=/i,/\bimport\s*\(/i,/@import/i];
 if(denied.some(p=>p.test(original)))throw Error('Unsafe source '+item.id);
 // Only substitute image paths. No educational text, scripts, or navigation is changed.
 let rewritten=original;
 let rewrites=0;
 for(const [name,url] of Object.entries(assets)){
  const key='img/'+name;
  rewrites+=rewritten.split(key).length-1;
  rewritten=rewritten.split(key).join(url);
 }
 // Dynamic image helper uses n, so preserve its renderer and supply a literal allowlisted map.
 const helper="const I=(n,alt,cls)=>'<img src=\"img/'+n+'\" alt=\"'+alt+'\" class=\"zoom '+(cls||'')+'\" loading=\"lazy\">';";
 if(!rewritten.includes(helper))throw Error('Unknown image helper');
 rewritten=rewritten.replace(helper,"const ACADEMY_IMAGES="+JSON.stringify(assets)+";\nconst I=(n,alt,cls)=>!ACADEMY_IMAGES[n]?'<div class=\"miss\">Image not included in supplied bundle</div>':'<img src=\"'+ACADEMY_IMAGES[n]+'\" alt=\"'+alt+'\" class=\"zoom '+(cls||'')+'\" loading=\"lazy\">';");
 // Other img/ constructions are used by source logo/screenshot renderers.
 rewritten=rewritten.replaceAll("img/'+v.i+'","'+ACADEMY_IMAGES[v.i]+'").replaceAll("img/'+t.i+'","'+ACADEMY_IMAGES[t.i]+'").replaceAll("img/'+b.shot.f+'","'+ACADEMY_IMAGES[b.shot.f]+'");
 rewritten=rewritten.replaceAll("'img/'+s.f",'ACADEMY_IMAGES[s.f]');
 rewritten=rewritten.replace("  if(b.shot)return ","  if(b.shot&&!ACADEMY_IMAGES[b.shot.f])return '<figure class=\"fig rv\"><div class=\"miss\">Image not included in supplied bundle</div><ol>'+b.shot.calls.map(c=>'<li><span>'+c+'</span></li>').join('')+'</ol><figcaption>'+b.shot.cap+'</figcaption></figure>';\n  if(b.shot)return ");
 if(rewritten.includes('img/')) throw Error('Unrewritten image reference '+item.id+' '+rewritten.match(/.{0,70}img\/.{0,80}/g));
 const version=crypto.createHash('sha256').update(original).digest('hex');
 fs.mkdirSync(path.join(target,'server/trainingAcademy/modules'),{recursive:true});
 fs.writeFileSync(path.join(target,'server/trainingAcademy/modules',item.file),rewritten);
 audit.push({id:item.id,slides,quizTotal,sourceSha256:version,rewrites});
 return {...item,slides,quizTotal,version,moduleHref:'/api/training-academy/modules/'+item.id};
});
fs.writeFileSync(path.join(target,'server/trainingAcademy/manifest.source.json'),JSON.stringify(manifest,null,2)+'\n');
fs.writeFileSync(path.join(target,'server/trainingAcademy/asset-map.json'),JSON.stringify(assets,null,2)+'\n');
fs.writeFileSync(path.join(target,'server/trainingAcademy/source-audit.json'),JSON.stringify(audit,null,2)+'\n');
fs.writeFileSync(path.join(target,'shared/trainingAcademyCatalog.ts'),'// Generated from the provided manifest and parsed module source; no progress is seeded.\nexport const ACADEMY_MODULES = '+JSON.stringify(catalog,null,2)+' as const;\n');
console.log(JSON.stringify(audit,null,2));
