/* December declaration form helpers. Inlined into the legacy workspace at release. */
const KLUTCH_MODEL_TAG="model-2026-12";
const KLUTCH_MODEL_FIELDS=["declarationModel","vehicles","lessor","dateIssued","garagingSameAsMailing","garagingAddress","operators","operatorsConfirmed","pipDeathBenefit"];
function isModelDeclaration(s){return s?.declarationModel===KLUTCH_MODEL_TAG&&Array.isArray(s.vehicles)}
function vehicleKey(){return crypto.randomUUID?crypto.randomUUID():"vehicle-"+Date.now()+"-"+Math.random().toString(36).slice(2)}
function enableModelDeclaration(s){
 s.declarationModel=KLUTCH_MODEL_TAG;
 if(!Array.isArray(s.vehicles)||!s.vehicles.length)s.vehicles=[{id:vehicleKey(),vehicle:s.vehicle||"",vin:s.vin||"",valueBasis:"acv"}];
 s.lessor=s.lessor==="sunbeam"||s.poiLessor==="sunbeam"?"sunbeam":"metrocars";
 if(typeof s.garagingSameAsMailing!=="boolean")s.garagingSameAsMailing=true;
 s.garagingAddress=s.garagingAddress||{street:"",city:"",state:s.st,zip:""};
 s.dateIssued=s.dateIssued||s.date||today();
 if(!Array.isArray(s.operators))s.operators=[];
 return s;
}
function modelPrimary(s){const v=s.vehicles?.[0];if(v){s.vin=v.vin||"";s.vehicle=v.vehicle||""}}
function hydrateDeclarationModel(r){
 const t=r.raw?.terms||r;
 for(const k of KLUTCH_MODEL_FIELDS)delete F[k];
 delete F.claimVehicleId;
 if(t.declarationModel===KLUTCH_MODEL_TAG&&Array.isArray(t.vehicles)){
  for(const k of KLUTCH_MODEL_FIELDS)if(t[k]!==undefined)F[k]=JSON.parse(JSON.stringify(t[k]));
  F.operatorsConfirmed=Array.isArray(t.operators)&&t.operators.length>0;
  modelPrimary(F);
 }
}
function modelScheduleErrors(s){
 const errors=[],ids=new Set(),vins=new Set();
 if(!s.vehicles?.length||s.vehicles.length>10)return ["between 1 and 10 vehicles"];
 s.vehicles.forEach((v,i)=>{
  const prefix="vehicle "+(i+1)+": ",vin=String(v.vin||"").trim().toUpperCase();
  if(!v.id||ids.has(v.id))errors.push(prefix+"unique vehicle identity");ids.add(v.id);
  if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))errors.push(prefix+"valid full 17-character VIN");
  if(vins.has(vin))errors.push(prefix+"VIN is listed more than once");vins.add(vin);
  if(!String(v.vehicle||"").trim())errors.push(prefix+"year, make and model");
  if(!["acv","stated"].includes(v.valueBasis))errors.push(prefix+"value basis");
  if(v.valueBasis==="stated")for(const k of ["statedValue","baseMsrp"])if(!Number.isFinite(Number(v[k]))||Number(v[k])<=0||Number(v[k])>100000000)errors.push(prefix+(k==="baseMsrp"?"base MSRP":"stated value"));
  if(v.valueBasis==="acv"&&v.baseMsrp!==undefined&&v.baseMsrp!==""&&(!Number.isFinite(Number(v.baseMsrp))||Number(v.baseMsrp)<=0||Number(v.baseMsrp)>100000000))errors.push(prefix+"base MSRP must be a positive amount");
  for(const k of ["comprehensiveDeductible","collisionDeductible"])if(v[k]&&!/^\$?\d+(?:,\d{3})*(?:\.\d{1,2})?$/.test(String(v[k]).trim()))errors.push(prefix+"numeric deductible");
 });
 if(s.garagingSameAsMailing===false){const g=s.garagingAddress||{};if(!g.street||!g.city||!g.state||!g.zip)errors.push("complete garaging address");if(g.state!==s.st)errors.push("garaging address state must match the confirmed policy state")}
 if(!s.operatorsConfirmed||!s.operators?.length||s.operators.some(o=>!String(o.name||"").trim()))errors.push("confirm the listed operators");
 return errors;
}
function modelCoverageRows(s,derived){
 const c=derived.cov,R=derived.R;
 const labels=[["bi","Bodily Injury Liability"],["pd","Property Damage Liability"],...(R.pip?[["pip","Personal Injury Protection"]]:[]),...(R.umIncluded!==false?[["um","Uninsured Motorist"],["uim","Underinsured Motorist"]]:[]),["umpd","UMPD"],["comp","Comprehensive"],["coll","Collision"]];
 return labels.map(([k,label])=>({label,limit:k==="umpd"?"Not included":k==="comp"||k==="coll"?"Actual Cash Value":c[k]||"",deductible:k==="comp"?s.compD||"$500":k==="coll"?s.collD||"$500":undefined,premium:Number(c[k+"P"]||0)}));
}
function modelPremium(s){
 const base=derive(s);if(!base)return {vehicles:[],coverages:[],totalPremium:0,coverageWeeks:0};
 const annual=derive({...s,eff:"2026-01-01",exp:"2027-01-01"});
 const round=v=>Math.round((v+Number.EPSILON)*100)/100,factor=base.wk/52;
 const vehicles=(s.vehicles||[]).map(v=>{
  let rows;
  if(Number(v.baseMsrp)>0){
   const physical=round(Number(v.baseMsrp||0)*(785.91/23325)*factor),comp=round(physical*(268.86/785.91));
   rows=modelCoverageRows(s,annual).map(c=>({...c,premium:c.label==="Comprehensive"?comp:c.label==="Collision"?round(physical-comp):round(c.premium*factor),limit:(c.label==="Comprehensive"||c.label==="Collision")&&v.valueBasis==="stated"?"Stated Value":c.limit}));
   if(s.st==="FL")rows.splice(3,0,{label:"Uninsured Motorist",limit:"Rejected",premium:0});
  }else rows=modelCoverageRows(s,base);
  rows=rows.map(c=>({...c,deductible:c.label==="Comprehensive"?v.comprehensiveDeductible||s.compD||"$500":c.label==="Collision"?v.collisionDeductible||s.collD||"$500":c.deductible}));
  return {...v,vin:String(v.vin||"").trim().toUpperCase(),coverages:rows,totalPremium:round(rows.reduce((a,c)=>a+c.premium,0))};
 });
 const merged=new Map();for(const v of vehicles)for(const c of v.coverages){const old=merged.get(c.label);if(!old)merged.set(c.label,{...c});else{old.premium=round(old.premium+c.premium);if(old.limit!==c.limit)old.limit="See vehicle schedule";if(old.deductible!==c.deductible)old.deductible="See vehicle schedule"}}
 return {vehicles,coverages:[...merged.values()],totalPremium:round(vehicles.reduce((a,v)=>a+v.totalPremium,0)),coverageWeeks:base.wk};
}
function modelField(v,k,label,type="text",options){
 const id="mv-"+v.id+"-"+k,value=v[k]??"";
 return `<div class="mv-field"><label for="${esc(id)}">${label}</label>${options?`<select id="${esc(id)}" data-vehicle-id="${esc(v.id)}" data-vehicle-key="${k}">${options.map(([key,text])=>`<option value="${esc(key)}" ${value===key?"selected":""}>${esc(text)}</option>`).join("")}</select>`:`<input id="${esc(id)}" data-vehicle-id="${esc(v.id)}" data-vehicle-key="${k}" type="${type}" ${type==="number"?'min="0" step="0.01"':k==="vin"?'maxlength="17" autocomplete="off"':''} value="${esc(value)}">`}</div>`;
}
function modelVehiclesForm(){
 const s=F;
 return `<section class="s6 mv-section" aria-labelledby="mv-title"><div class="mv-heading"><div><h3 id="mv-title">Vehicles on this policy</h3><p class="note">One member and term. Add each covered vehicle once; the declaration lists every vehicle and its premiums.</p></div><button type="button" class="b ghost" data-model-action="add" ${s.vehicles.length>=10?"disabled":""}>Add vehicle</button></div>${s.vehicles.map((v,i)=>`<details class="mv-card" data-vehicle-card="${esc(v.id)}" ${i===0||s.openVehicleId===v.id?"open":""}><summary><span>Vehicle ${i+1}${i===0?" · Primary":""}</span><b>${esc(v.vehicle||"Enter vehicle details")}</b><small>${esc(v.vin||"VIN not entered")}</small></summary><div class="mv-grid">${modelField(v,"vin","VIN")}${modelField(v,"vehicle","Year, make and model")}<div class="mv-wide mv-decode"><button type="button" class="b ghost" data-model-action="decode" data-vehicle-id="${esc(v.id)}">Decode this VIN</button><span class="note" id="mv-status-${esc(v.id)}" role="status"></span></div>${modelField(v,"bodyStyle","Body style")}${modelField(v,"baseMsrp","Base MSRP for premium ($)","number")}<details class="mv-wide"><summary>Per-vehicle deductible overrides</summary><div class="mv-grid">${modelField(v,"comprehensiveDeductible","Comprehensive deductible")}${modelField(v,"collisionDeductible","Collision deductible")}</div></details>${s.vehicles.length>1?`<div class="mv-wide"><button type="button" class="b ghost" data-model-action="remove" data-vehicle-id="${esc(v.id)}">Remove vehicle ${i+1}</button></div>`:""}</div></details>`).join("")}<p class="note">Base MSRP is used only to calculate physical-damage premiums and does not print. Leave it blank to retain the existing $35-per-week allocation. VIN decoding does not set coverage or price.</p></section>`;
}

function modelSharedForm(){
 const g=F.garagingAddress||{};
 const garage=(k,label,type="text")=>`<div class="mv-field"><label for="garage-${k}">${label}</label><input id="garage-${k}" data-garage-key="${k}" type="${type}" value="${esc(g[k]||"")}"></div>`;
 return `${fld("lessor","Vehicle lessor",3,{sel:[["metrocars","MCL — MetroCars Leasing Corp"],["sunbeam","Sunbeam Fleet"]]})}${fld("dateIssued","Date issued",3,{t:"date"})}<div class="s6">${chk("garagingSameAsMailing","Garaging address is the mailing address")}</div>${F.garagingSameAsMailing===false?`<div class="s6 mv-grid">${garage("street","Garaging street")}${garage("city","Garaging city")}${garage("state","Garaging state")}${garage("zip","Garaging ZIP")}</div>`:""}<details class="s6 mv-card" ${!F.operatorsConfirmed?"open":""}><summary>Listed operators <small>${F.operatorsConfirmed?"Confirmed":"Confirm from the issued records"}</small></summary><div class="mv-grid"><div class="mv-wide"><button type="button" class="b ghost" data-model-action="named-operator">Use named insured as the only operator</button></div>${(F.operators||[]).map((o,i)=>`<div class="mv-field"><label for="operator-${i}">Operator ${i+1}</label><input id="operator-${i}" data-operator-index="${i}" value="${esc(o.name||"")}"><button type="button" class="b ghost" data-model-action="remove-operator" data-operator-index="${i}">Remove</button></div>`).join("")}<div class="mv-wide"><button type="button" class="b ghost" data-model-action="add-operator" ${F.operators?.length>=10?"disabled":""}>Add operator</button></div><div class="mv-wide">${chk("operatorsConfirmed","I confirmed the listed operators against the policy records.")}</div></div></details>`;
}
function claimVehicleForm(){if(!isModelDeclaration(F)||F.vehicles.length<2)return "";if(F.sel==="can")return `<div class="s6 note">Cancellation ends the entire policy, including every listed vehicle. Use a policy correction to remove just one vehicle.</div>`;return `<div class="s6"><label for="claimVehicleId">Vehicle for this claim / companion form</label><select id="claimVehicleId" data-k="claimVehicleId"><option value="">Select the applicable vehicle</option>${F.vehicles.map(v=>`<option value="${esc(v.id)}" ${F.claimVehicleId===v.id?"selected":""}>${esc(v.vehicle)} · ${esc(v.vin)}</option>`).join("")}</select><p class="note">The declaration lists all vehicles. Claim letters and Direction of Pay use only this selected vehicle; selecting it does not change the primary vehicle or coverage.</p></div>`}
function invalidateModelReview(operators=false){
 F.poiCoverageReviewed=false;F.poiAttested=false;if(operators)F.operatorsConfirmed=false;
 F.tncEvidenceConfirmed=false;F.poiPositionConfirmed=false;F.annualIssueRequestKey="";
 for(const c of F.mdPipChanges||[])c.confirmed=false;
 for(const k of ["poiCoverageReviewed","poiAttested",...(operators?["operatorsConfirmed"]:[]),"tncEvidenceConfirmed","poiPositionConfirmed"])document.querySelectorAll(`[data-k="${k}"]`).forEach(el=>el.checked=false);
}
function inputModelField(e){
 const el=e.target,k=el.dataset.vehicleKey,id=el.dataset.vehicleId;
 if(!k&&!el.dataset.garageKey&&el.dataset.operatorIndex===undefined)return false;
 if(window.isKlutchPrinting?.())return true;
 let vinCommitted=false;
 if(k){const v=F.vehicles?.find(v=>v.id===id);if(!v)return true;if(k==="vin"&&el.dataset.initialVin===undefined)el.dataset.initialVin=String(v.vin||"").trim().toUpperCase();v[k]=["statedValue","baseMsrp"].includes(k)?(el.value===""?undefined:Number(el.value)):k==="vin"?el.value.toUpperCase():el.value;if(k==="vin"&&e.type==="change"&&/^[A-HJ-NPR-Z0-9]{17}$/.test(el.dataset.initialVin)&&String(v.vin).trim().toUpperCase()!==el.dataset.initialVin){v.id=vehicleKey();F.openVehicleId=v.id;if(F.claimVehicleId===id)delete F.claimVehicleId;el.dataset.vehicleId=v.id;el.dataset.initialVin=String(v.vin).trim().toUpperCase();vinCommitted=true}modelPrimary(F)}
 else if(el.dataset.garageKey){F.garagingAddress=F.garagingAddress||{};F.garagingAddress[el.dataset.garageKey]=el.value}
 else if(F.operators?.[Number(el.dataset.operatorIndex)])F.operators[Number(el.dataset.operatorIndex)].name=el.value;
 invalidateModelReview(el.dataset.operatorIndex!==undefined);if(k!=="vin"||e.type==="change")save();if(k==="valueBasis"||vinCommitted){if(!vinCommitted)F.openVehicleId=id;buildForm()}preview();return true;
}
async function modelFormAction(e){
 const button=e.target.closest("[data-model-action]");if(!button)return false;
 e.preventDefault();e.stopImmediatePropagation();if(window.isKlutchPrinting?.())return true;
 const action=button.dataset.modelAction,id=button.dataset.vehicleId;
 if(action==="add"){if(F.vehicles.length>=10)return true;const v={id:vehicleKey(),vehicle:"",vin:"",valueBasis:"acv"};F.vehicles.push(v);F.openVehicleId=v.id;delete F.claimVehicleId}
 if(action==="remove"){if(F.vehicles.length<=1)return true;F.vehicles=F.vehicles.filter(v=>v.id!==id);if(F.claimVehicleId===id)delete F.claimVehicleId;modelPrimary(F)}
 if(action==="named-operator"){if(!String(F.member||"").trim()){say("Enter the named insured first.");return true}F.operators=[{name:F.member}];F.operatorsConfirmed=false}
 if(action==="add-operator"){F.operators=F.operators||[];if(F.operators.length>=10)return true;F.operators.push({name:""})}
 if(action==="remove-operator")F.operators?.splice(Number(button.dataset.operatorIndex),1);
 if(action==="upgrade"){enableModelDeclaration(F)}
 if(action==="decode"){
  const v=F.vehicles?.find(v=>v.id===id),vin=String(v?.vin||"").trim().toUpperCase(),status=document.getElementById("mv-status-"+id);
  if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)){if(status)status.textContent="Enter the full 17-character VIN.";return true}
  if(status)status.textContent="Decoding…";
  const binding=JSON.stringify([F.pn,F.member,F.mno,F.st]);
  try{const response=await fetch("https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/"+vin+"?format=json"),j=await response.json(),x=j.Results?.[0];
   if(binding!==JSON.stringify([F.pn,F.member,F.mno,F.st])||F.vehicles?.find(v=>v.id===id)!==v||v.vin.trim().toUpperCase()!==vin)return true;
   if(!response.ok||!x?.ModelYear||!x?.Make||!x?.Model){if(status)status.textContent="Could not decode. Enter year, make and model.";return true}
   v.vehicle=x.ModelYear+" "+vtitle(x.Make)+" "+x.Model;if(x.BodyClass)v.bodyStyle=x.BodyClass;modelPrimary(F);F.openVehicleId=id;
  }catch(_){if(status)status.textContent="VIN service unavailable. Enter the vehicle details.";return true}
 }
 invalidateModelReview(["named-operator","add-operator","remove-operator"].includes(action));save();buildForm();preview();
 if(action==="add")document.getElementById("mv-"+F.openVehicleId+"-vin")?.focus();
 return true;
}

function renderModelDeclaration(s,retained){
 const premium=retained?{vehicles:s.vehicles}:modelPremium(s),errors=retained?[]:modelScheduleErrors(s);
 const displayLabels={"Bodily Injury Liability":"Bodily injury liability","Property Damage Liability":"Property damage liability","Personal Injury Protection":"Personal injury protection","Uninsured Motorist":"Uninsured motorist bodily injury","Underinsured Motorist":"Underinsured motorist bodily injury","UMPD":"Uninsured motorist property damage","Comprehensive":"Comprehensive","Collision":"Collision"};
 const vehicles=(premium.vehicles||[]).map(v=>({...v,coverages:(v.coverages||[]).map(c=>{
  let limit=c.limit||"";
  if(c.label==="Bodily Injury Liability"&&!/each/i.test(limit)){const parts=limit.split(" / ");limit=parts.length===2?parts[0]+" each person / "+parts[1]+" each accident":limit}
  if(c.label==="Property Damage Liability"&&!/each/i.test(limit)&&/^\$/.test(limit))limit+=" each accident";
  if(c.label==="Personal Injury Protection"&&!/each/i.test(limit)&&/^\$/.test(limit))limit+=" each person";
  if(c.label==="Comprehensive"||c.label==="Collision"){if(limit==="Actual Cash Value")limit="Limit of actual cash value.";if(limit==="Stated Value")limit="Limit of stated value."}
  return {...c,label:displayLabels[c.label]||c.label,limit};
 })}));
 const mailingCity=[s.city,s.cst?", "+String(s.cst).toUpperCase():"",s.zip?" "+s.zip:""].join("").replace(/^, /,"");
 const g=s.garagingAddress||{},garage=s.garagingSameAsMailing!==false?[s.address,mailingCity]:[g.street,[g.city,g.state?", "+g.state:"",g.zip?" "+g.zip:""].join("")];
 const lessor=s.lessor==="sunbeam"?{name:"Sunbeam Fleet",address:"7901 4th N, Suite 300",city:"St. Petersburg, FL 33702"}:{name:"Metrocars Leasing Corp",address:"14670 Southlawn Lane",city:"Rockville, MD 20850"};
 if(!window.KlutchDeclarationModel)return {html:"",miss:["declaration model is unavailable"]};
 const output=window.KlutchDeclarationModel.render({policyNumber:s.pn,member:s.member,address:s.address,city:mailingCity,dateIssued:s.dateIssued,effectiveOn:s.eff,expiresOn:s.exp,state:s.st,transactionType:s.ptype==="r"?"Renewal":s.ptype==="c"?"Correction":"New business",termMonths:Number(s.term||6),logo:LOGO,footer:FOOT,vehicles,garagingAddress:garage,lessor,operators:s.operatorsConfirmed?s.operators:"Not confirmed",pipDeathBenefit:s.pipDeathBenefit||"See policy",policyForms:s.st==="FL"?undefined:"Klutch Risk Retention Group personal auto policy, with endorsements as issued.",fraudWarning:s.st==="FL"?undefined:""},{ld,money});
 output.miss=[...new Set([...output.miss,...errors])];return output;
}
function modelFormTerms(){const calculated=modelPremium(F),errors=modelScheduleErrors(F);if(errors.length)throw new Error(errors.join("; "));return {declarationModel:KLUTCH_MODEL_TAG,vehicles:calculated.vehicles,lessor:F.lessor==="sunbeam"?"sunbeam":"metrocars",dateIssued:F.dateIssued,garagingSameAsMailing:F.garagingSameAsMailing!==false,garagingAddress:F.garagingSameAsMailing===false?F.garagingAddress:undefined,operators:F.operators,coverages:calculated.coverages,totalPremium:calculated.totalPremium,coverageWeeks:calculated.coverageWeeks}}
