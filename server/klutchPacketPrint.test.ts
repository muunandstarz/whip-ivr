import { describe, expect, it } from "vitest";
import fs from "node:fs";
import vm from "node:vm";
const html=fs.readFileSync("client/public/klutch-policy-documents.html","utf8");
const context=vm.createContext({F:{},PRINTABLE_PDF_IDS:["dec","den","car","can","end","dop","pip_history"]});
vm.runInContext(html.slice(html.indexOf("function automaticPacketIds("),html.indexOf("function renderPacketPicker(")),context);
const ids=(all:boolean,s:any)=>Array.from(context.packetDocumentIds(all,s));
const name=(list:string[],s:any={},draft=false)=>context.klutchOutputFilename(list,s,draft);
describe("Klutch packet selection and output",()=>{
 it("downloads only the current declaration rather than silently appending companions",()=>expect(ids(false,{sel:"dec",lease:"a",st:"VA"})).toEqual(["dec"]));
 it("keeps a terminated rental current-document download limited to that declaration",()=>expect(ids(false,{sel:"dec",lease:"t",st:"MD",mdPipSame:"no"})).toEqual(["dec"]));
 it("preselects the standard declaration packet before any explicit choice",()=>expect(ids(true,{lease:"a",st:"VA"})).toEqual(["dec","den","end"]));
 it("preselects cancellation for terminated rentals",()=>expect(ids(true,{lease:"t",st:"VA"})).toEqual(["dec","den","can","end"]));
 it("does not add cancellation for active rentals",()=>expect(ids(true,{sel:"dec",lease:"a",st:"VA"})).not.toContain("can"));
 it("preselects the distinct Maryland history only for documented changes",()=>{
  expect(ids(true,{lease:"a",st:"MD",mdPipSame:"no"})).toEqual(["dec","den","end","pip_history"]);
  expect(ids(true,{lease:"a",st:"MD",mdPipSame:"yes"})).not.toContain("pip_history");
  expect(ids(true,{lease:"a",st:"VA",mdPipSame:"no"})).not.toContain("pip_history");
 });
 it("retains legacy optional printable extras until the handler makes an explicit choice",()=>expect(ids(true,{lease:"a",st:"VA",packetExtras:["car","dop"]})).toEqual(["dec","den","car","end","dop"]));
 it("deduplicates automatic additions and rejects non-PDF/unknown extras",()=>expect(ids(true,{lease:"t",st:"VA",packetExtras:["dec","end","car","car","carrier_email","carrier_guide","unknown"]})).toEqual(["dec","den","car","can","end"]));
 it("uses only explicit selections without restoring automatic companions or old extras",()=>expect(ids(true,{lease:"t",st:"MD",mdPipSame:"no",packetSelection:["dec"],packetExtras:["car","dop"]})).toEqual(["dec"]));
 it("honors an explicitly empty selection rather than treating it as missing",()=>expect(ids(true,{lease:"t",st:"MD",mdPipSame:"no",packetSelection:[]})).toEqual([]));
 it("allows a selected packet without declarations and preserves canonical print order",()=>expect(ids(true,{lease:"t",st:"VA",packetSelection:["dop","end","end"]})).toEqual(["end","dop"]));
 it("rejects copy-only, unknown and nonapplicable Maryland selections",()=>expect(ids(true,{st:"VA",mdPipSame:"no",packetSelection:["carrier_email","carrier_guide","pip_history","unknown","../../private","end"]})).toEqual(["end"]));
 it("does not revive history when Maryland changes are no longer applicable",()=>expect(ids(true,{st:"MD",mdPipSame:"yes",packetSelection:["pip_history","dec"]})).toEqual(["dec"]));
 it("Reset extras leaves declarations only and preserves every nonselection form field",()=>{
  const state={lease:"t",st:"MD",mdPipSame:"no",packetExtras:["car","dop"],member:"SYNTHETIC",pn:"KIC-MD-999999",snap:"SYNTHETIC",dopSignatureAccepted:true};
  const before={...state};context.resetPacketSelection(false,state);
  expect(ids(true,state)).toEqual(["dec"]);expect(state.packetExtras).toEqual([]);
  for(const [key,value] of Object.entries(before))if(key!=="packetExtras")expect((state as any)[key]).toEqual(value);
 });
 it("Restore default packet clears overrides and extras, then applies current rental and state defaults",()=>{
  const state:any={lease:"t",st:"MD",mdPipSame:"no",packetSelection:[],packetExtras:["car"],member:"SYNTHETIC"};
  context.resetPacketSelection(true,state);
  expect(state).not.toHaveProperty("packetSelection");expect(state.packetExtras).toEqual([]);
  expect(ids(true,state)).toEqual(["dec","den","can","end","pip_history"]);expect(state.member).toBe("SYNTHETIC");
 });
 it("unchecking a default form remains effective when another extra is toggled",()=>{
  const state:any={lease:"a",st:"VA",packetExtras:["car"]};
  expect(context.selectPacketDocument("den",false,state)).toBe(true);
  expect(ids(true,state)).toEqual(["dec","car","end"]);
  context.selectPacketDocument("dop",true,state);context.selectPacketDocument("car",false,state);
  expect(ids(true,state)).toEqual(["dec","end","dop"]);expect(state.packetExtras).toEqual([]);
  expect(ids(true,JSON.parse(JSON.stringify(state)))).toEqual(["dec","end","dop"]);
 });
 it("does not mutate the form when asked to select a nonapplicable or unknown document",()=>{
  const state={st:"VA",packetSelection:["dec"],member:"SYNTHETIC"};const before=JSON.stringify(state);
  expect(context.selectPacketDocument("pip_history",true,state)).toBe(false);
  expect(context.selectPacketDocument("carrier_email",true,state)).toBe(false);
  expect(context.selectPacketDocument("unknown",true,state)).toBe(false);expect(JSON.stringify(state)).toBe(before);
 });
 it("can deselect every form and reselect exactly one without resetting defaults",()=>{
  const state={st:"VA"};for(const id of ids(true,state))context.selectPacketDocument(id,false,state);
  expect(ids(true,state)).toEqual([]);context.selectPacketDocument("car",true,state);expect(ids(true,state)).toEqual(["car"]);
 });
 it("keeps current-document output independent from packet selections",()=>{
  expect(ids(false,{sel:"end",packetSelection:["dec","den"]})).toEqual(["end"]);
  expect(ids(false,{sel:"dec",packetSelection:[]})).toEqual(["dec"]);
 });
 it.each(["end","den","car","can","dop","pip_history"])("allows %s to be printed by itself",sel=>expect(ids(false,{sel,lease:"t",st:"MD",mdPipSame:"no",packetExtras:["car"]})).toEqual([sel]));
 it("does not put copy-only reference items into any PDF",()=>expect(ids(false,{sel:"carrier_email"})).toEqual([]));
 it.each([
  ["end","Klutch-END-002.pdf"],["den","Klutch-TNC-Denial.pdf"],["car","Klutch-Carrier-Coverage-Position.pdf"],
  ["can","Klutch-Cancellation-Notice.pdf"],["dop","Klutch-Direction-of-Pay.pdf"],["pip_history","Klutch-MD-PIP-Endorsement.pdf"],
 ])("uses an insurer-specific filename for %s",(id,expected)=>expect(name([id])).toBe(expected));
 it("names multi-document packets with only a validated policy number",()=>{
  expect(name(["dec","den","end"],{pn:"KIC-MD-123456"})).toBe("Klutch-Policy-Packet-KIC-MD-123456.pdf");
  expect(name(["dec","end"],{pn:"../../private?bad"})).toBe("Klutch-Policy-Packet.pdf");
 });
 it("clearly distinguishes a draft filename from final output",()=>expect(name(["end"],{},true)).toBe("Klutch-END-002-DRAFT.pdf"));
 it("offers incomplete print only as a marked draft before any policy persistence or immutable audit",()=>{
  const flow=html.slice(html.indexOf("  async function durablePrint("),html.indexOf('  document.addEventListener("click", async event =>'));
  expect(flow.indexOf('Continue with DRAFT')).toBeLessThan(flow.indexOf('persistTermIfNeeded()'));
  const draft=flow.slice(flow.indexOf('if(issues.length)'),flow.indexOf('const issued='));
  expect(draft).toContain('markDraft(');expect(draft).toContain('return;');expect(draft).not.toContain('recordDocumentForSource(');
  expect(flow).not.toContain('candidates.filter(');expect(flow).toContain('for(const item of printItems)if(item.rendered.err||item.rendered.miss.length)');
  expect(html).toContain('DRAFT — INCOMPLETE / NOT ISSUED — DO NOT USE AS COVERAGE OR SIGNATURE CONFIRMATION');
 });
 it("guards an empty packet before signoff, policy persistence, immutable audit or output",()=>{
  const flow=html.slice(html.indexOf("  async function durablePrint("),html.indexOf('  document.addEventListener("click", async event =>'));
  const guard=flow.indexOf('if(!candidates.length)');expect(guard).toBeGreaterThan(-1);
  for(const operation of ['await refreshApprovedSignoff()','persistTermIfNeeded()','recordDocumentForSource(','await outputKlutchHtml('])expect(guard).toBeLessThan(flow.indexOf(operation));
  expect(html).toContain('F.sourceMode==="existing"||!packetDocumentIds(true).length');
 });
 it("renders editable default checkboxes with reset, restore and focus preservation",()=>{
  const picker=html.slice(html.indexOf("function renderPacketPicker("),html.indexOf("function renderDocs("));
  expect(picker).not.toContain('disabled');expect(picker).toContain('data-act="packetReset"');expect(picker).toContain('data-act="packetDefaults"');
  expect(picker).toContain('only checked documents download or print');expect(picker).toContain('No documents selected.');
  expect(html).toContain('if(window.isKlutchPrinting?.())return;resetPacketSelection(');
  expect(html).toContain('if(window.isKlutchPrinting?.())return;const id=e.target.dataset.packetId');
  expect(html).toContain('?.focus({preventScroll:true})');
 });
 it("keeps final denial claimant-addressed and attributed to Klutch, with reviewed TNC facts",()=>{
  expect(html).toContain('Klutch Risk Retention Group’s denial letter to the claimant / named insured');
  expect(html).toContain('reviewed TNC activity and exclusion applicability');
  expect(html).toContain('${P("Dear "+esc(nm)+":")}');expect(html).toContain('${hand()}${G}${L("cc:  Metrocars Leasing Corp")}');
  expect(html).toContain('if(["dol","tnc","tncOther","period","pn","member","vin","st"].includes(k)){F.tncEvidenceConfirmed=false');
 });
});
