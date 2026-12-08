import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { claimsDeskGroups, referenceResources } from "@shared/claimsDeskNavigation";

const docGenerator = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/DocGenerator.tsx"), "utf8");
const app = fs.readFileSync(path.resolve(process.cwd(), "client/src/App.tsx"), "utf8");
const hub = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/ReferenceHub.tsx"), "utf8");
const documentNavigation = fs.readFileSync(path.resolve(process.cwd(), "client/src/components/DocumentWorkspaceNavigation.tsx"), "utf8");
const sidebar = fs.readFileSync(path.resolve(process.cwd(), "client/src/components/ClaimsDeskSidebar.tsx"), "utf8");
const knowledgeBasePage = fs.readFileSync(path.resolve(process.cwd(), "client/src/pages/kb/KlutchPolicyDocuments.tsx"), "utf8");
const sourcePage = fs.readFileSync(path.resolve(process.cwd(), "client/public/klutch-policy-documents.html"), "utf8");
const legacyWorkspace = fs.readFileSync(path.resolve(process.cwd(), "client/src/components/KlutchPolicyDocumentsWorkspace.tsx"), "utf8");
const api = fs.readFileSync(path.resolve(process.cwd(), "server/klutchPolicyApi.ts"), "utf8");
const contract = fs.readFileSync(path.resolve(process.cwd(), "shared/klutchPolicy.ts"), "utf8");

describe("Klutch policy documents source integration", () => {
  it("retains Klutch's dedicated route and original workspace with discovery nested under Document Generator", () => {
    expect(docGenerator).not.toContain('{ id: "klutch-policy-documents", label: "Klutch Policy Documents"');
    expect(docGenerator).not.toContain('case "klutch-policy-documents": return <iframe');
    expect(docGenerator).toContain('navigate("/kb/klutch-policy-documents")');
    expect(docGenerator).toContain("LEGACY_KLUTCH_TAB_IDS");
    expect(docGenerator).toContain('return "klutch-policy-documents"');

    expect(app).toContain('import KlutchPolicyDocuments from "./pages/kb/KlutchPolicyDocuments"');
    expect(app).toContain('<Route path="/kb/klutch-policy-documents" component={KlutchPolicyDocuments} />');
    expect(app).toContain('<Route path="/reference-hub" component={ResourceIndex} />');
    expect(hub).toContain('referenceResources({');
    expect(hub).toContain('href={match?.href ?? item.href}');
    expect(hub).toContain('aria-label="Document workspace location"');
    expect(hub).toContain('href="/doc-generator"');
    expect(hub).not.toContain('href="/kb/klutch-policy-documents"');
    expect(docGenerator.match(/<DocumentWorkspaceNavigation \/>/g)).toHaveLength(2);
    expect(documentNavigation).toContain('aria-label="Policy documents and certificates"');
    expect(documentNavigation).toContain('href="/kb/klutch-policy-documents"');
    expect(documentNavigation).toContain('Klutch Policy Documents');
    expect(sidebar).toContain('const documents = item.href === "/doc-generator";');
    expect(sidebar).toContain('{documents &&');
    expect(sidebar).toMatch(/<DocumentWorkspaceNavigation\s+sidebar\s+onNavigate=\{onNavigate\}\s*\/>/);
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const paths = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      expect(paths).toContain("/doc-generator");
      expect(paths).not.toContain("/kb/klutch-policy-documents");
      expect(referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href))
        .not.toContain("/kb/klutch-policy-documents");
    }
    expect(knowledgeBasePage).toContain('src="/klutch-policy-documents.html"');
    expect(knowledgeBasePage).toContain('title="Klutch Policy Documents"');
  });

  it("keeps all six document types in the supplied page while routing persistence to Whip", () => {
    for (const title of ["Policy Declarations", "TNC Coverage Denial", "Carrier Coverage Position", "Policy Cancellation Notice", "Endorsement KIC-END-002", "Direction of Pay & Vehicle Ownership Notice"]) {
      expect(contract).toContain(title);
    }
    for (const sourceId of ["dec", "den", "car", "can", "end", "dop"]) expect(sourcePage).toContain(`"${sourceId}"`);
    expect(sourcePage).toContain('const API = "/api/klutch-policy-documents"');
    expect(sourcePage).toContain('dop: "direction_of_pay"');
    expect(sourcePage).toContain("async function durablePrint");
    expect(sourcePage).toContain('window.print()');
    expect(sourcePage).not.toContain("Handler note: Created is not sent to the member.");
    expect(legacyWorkspace).not.toContain("Created is not sent");
    expect(sourcePage).toContain("shared Klutch register");
  });

  it("does not treat browser storage as the policy register", () => {
    expect(sourcePage).toContain('localStorage.setItem("klutch_form_v3"');
    expect(sourcePage).not.toContain('localStorage.setItem("klutch_policies"');
    expect(sourcePage).not.toContain('localStorage.setItem("klutch_policy_register"');
    expect(api).toContain("registerKlutchPolicyApi");
    expect(api).toContain("issueKlutchPolicy");
    expect(api).toContain("recordKlutchDocument");
    expect(api).toContain("cancelKlutchPolicy");
  });

  it("makes every form previewable in All forms without manager or claim-document gates", () => {
    expect(sourcePage).toContain('const SETS=[["liab","Standard declaration packet"],["all","All document forms"]]');
    expect(sourcePage).toContain('const NON_PDF_REFERENCE_IDS=["carrier_email","carrier_guide"]');
    expect(sourcePage).toContain('function setDocs(){return DOCS.map(([id])=>id)}');
    expect(sourcePage).toContain('function automaticPacketIds(s=F){return ["dec","end","den",...(s.lease==="t"?["can"]:[]),...(s.st==="MD"&&s.mdPipSame==="no"?["pip_history"]:[])]}');
    expect(sourcePage).toContain('const denialClaim=claim||{kc:s.kc||"[Klutch claim number]"');
    expect(sourcePage).toContain('if(d==="end")h+=sec("Endorsement")');
    expect(sourcePage).toContain('This form is available for preview and creation without a manager-approval or carrier-evidence field.');
    expect(sourcePage).not.toContain("Manager approval is required.");
    expect(sourcePage).not.toContain("Carrier request evidence is required for KIC-END-002.");
    expect(sourcePage).not.toContain("Enter the Whip / SnapSheet claim number before creating a claim document.");
    expect(api).not.toContain('type === "endorsement" && user.role !== "admin"');
    expect(api).not.toContain("endorsement-approval");
  });

  it("retains structured policy terms and insurer references from the updated source workflow", () => {
    expect(sourcePage).toContain("memberStreet");
    expect(sourcePage).toContain("memberCity");
    expect(sourcePage).toContain("memberZip");
    expect(sourcePage).toContain("weeklyMembershipFee: 35");
    expect(contract).toContain("memberStreet?: string");
    expect(contract).toContain("memberZip?: string");
  });

  it("starts a new policy with garaging state and places policy-number creation last", () => {
    const formStart = sourcePage.indexOf("function buildForm()");
    const garagingState = sourcePage.indexOf('h+=fld("st","Garaging state"', formStart);
    const documentSet = sourcePage.indexOf('All forms are available above the preview.', formStart);
    const coverageElections = sourcePage.indexOf('h+=sec("Coverage elections")', formStart);
    const policyNumber = sourcePage.indexOf('h+=sec("Policy number")', formStart);

    expect(garagingState).toBeGreaterThan(formStart);
    expect(garagingState).toBeLessThan(documentSet);
    expect(policyNumber).toBeGreaterThan(coverageElections);
    expect(sourcePage).toContain('data-act="genpol">Create policy number</button>');
    expect(sourcePage).toContain("Create policy number works on declarations and letter tabs after the required policy inputs are complete.");
    expect(sourcePage).toContain("prepare a marked draft without issuance.");
  });

  it("requires an explicit garaging-state confirmation and invalidates an unissued state-specific draft", () => {
    expect(sourcePage).toContain('stateConfirmed:false,confirmedState:""');
    expect(sourcePage).toContain('const isStateConfirmed=()=>F.stateConfirmed===true&&F.confirmedState===F.st&&!!RULES[F.st];');
    expect(sourcePage).toContain('I confirm that ${esc(R.n)} is the vehicle’s correct garaging state.');
    expect(sourcePage).toContain("Confirm garaging state to continue.");
    expect(sourcePage).toContain('F.confirmedState=F.stateConfirmed?F.st:"";save();buildForm();preview();return');
    expect(sourcePage).toContain('if(F.st!==priorState){F.mdPipSame="";F.mdPipChanges=[];F.mdPipInitial="";F.mdPipInitialDetails="";F.mdPipRentalStart="";F.stateConfirmed=false;F.confirmedState="";if(/^DRAFT-KIC-[A-Z]{2}-\\d{6}$/.test(F.pn||"")){F.pn="";say("Garaging state changed. The unissued draft policy number was cleared.")}}');
    expect(sourcePage).toContain('Confirm the garaging state before preparing a draft policy number.');
    expect(sourcePage).toContain('Confirm the garaging state before creating or printing a policy document.');
    expect(sourcePage).toContain('Garaging state is locked after a shared policy number is issued. Start a correction workflow for a verified policy-record issue.');
    expect(sourcePage).toContain('st:r.st,stateConfirmed:true,confirmedState:r.st');
  });

  it("gives the Policy Type selector enough room for New policy, Renewal, and Correction", () => {
    expect(sourcePage).toContain('.seg.policy-type{min-width:330px;width:100%}');
    expect(sourcePage).toContain('seg("ptype",[["n","New policy"],["r","Renewal"],["c","Correction"]],undefined,"policy-type")');
    expect(sourcePage).toContain('<div class="s6"><label>Policy type</label>');
  });

  it("keeps missing-fact drafts unissued and requires explicit confirmation before assigning a real policy number", () => {
    expect(sourcePage).toContain('F.pn = `DRAFT-KIC-${F.st}-${String(Date.now()).slice(-6)}`');
    expect(sourcePage).toContain('Draft policy number prepared. Print / Save PDF assigns the final shared policy number.');
    expect(sourcePage).toContain('if (F.ptype === "n" && !isIssuedPolicyNumber(F.pn)) {if(F.pn&&!/^DRAFT-KIC-/.test(F.pn))');
    expect(sourcePage).toContain('if (action === "genpol") { event.preventDefault(); event.stopImmediatePropagation(); try { await createPolicyNumber(); }');
    expect(sourcePage).toContain('"Prepare marked draft"))await prepareDraftPolicyNumber();return');
    expect(sourcePage).toContain('"Confirm policy issuance"))return');
    expect(sourcePage).toContain('An existing POI must use its actual number, not create a new number.');
    expect(sourcePage).not.toContain('if (action === "genpol") { event.preventDefault(); event.stopImmediatePropagation(); try { await issueCurrent(); }');
  });

  it("creates a single-policy original-plus-renewal declaration packet for long leases", () => {
    expect(sourcePage).toContain("original declaration plus each needed contiguous renewal declaration under the same policy number");
    expect(sourcePage).toContain('referenceOn: today()');
    expect(sourcePage).toContain('let automaticDeclarationTerms = [];');
    expect(sourcePage).toContain('function declarationResultForIssuedTerm(entry)');
    expect(sourcePage).toContain('issued.declarationTerms.slice().sort((a,b)=>a.termNumber-b.termNumber||a.revisionNumber-b.revisionNumber)');
    expect(sourcePage).toContain('recordDocumentForSource(item.sourceId,policy,item.term?.termId)');
    expect(sourcePage).toContain("automatic renewal declaration");
    expect(api).toContain("referenceOn: stringValue(body.referenceOn)");
  });

  it("prints through the single durable path without a footer toast or a terminal blank page", () => {
    expect(sourcePage).toContain('t.className="noprint klutch-toast"');
    expect(sourcePage).toContain('.sheet:last-child{page-break-after:auto;break-after:auto}');
    expect(sourcePage).toContain('body.pall #allroot .sheet:last-child{page-break-after:auto;break-after:auto}');
    expect(sourcePage).toContain('if (event.target.closest("#prt")) { event.preventDefault(); event.stopImmediatePropagation(); durablePrint(false); }');
    expect(sourcePage).toContain('if (event.target.closest("#prtall")) { event.preventDefault(); event.stopImmediatePropagation(); durablePrint(true); }');
    expect(sourcePage).not.toContain("function doPrint(all)");
    expect(sourcePage).not.toContain('$("#prt").addEventListener("click",()=>doPrint(false));');
    expect(sourcePage).not.toContain('$("#prtall").addEventListener("click",()=>doPrint(true));');
  });

  it("does not auto-fill the signed-in user as the Klutch document handler", () => {
    expect(sourcePage).not.toContain('if (!F.hn && currentUser?.name) F.hn = currentUser.name;');
    expect(sourcePage).toContain('const KLUTCH_DEFAULT_HANDLER={name:"Morgan Ellis",title:"Liability Claims Specialist"};');
    expect(sourcePage).toContain('applyKlutchHandlerDefaults(F);');
    expect(sourcePage).not.toContain('const autoFilledHandlerName = String(currentUser?.name || "").trim();');
    expect(sourcePage).not.toContain('if(k==="hn"||k==="ht")F.handlerNameEntered=true;');
    expect(sourcePage).toContain('refreshApprovedSignoff()');
    expect(sourcePage).toContain('F={ptype:"n",set:F.set,sel:F.sel,st:F.st,stateConfirmed:false,confirmedState:"",term:"6",pip:"w",um:"a",lease:"a",date:today(),tnc:"Uber",period:"2",eff:today()}');
    expect(legacyWorkspace).toContain('const signer = approved.name;');
    expect(legacyWorkspace).toContain('value={docForm.handlerName} readOnly');
    expect(legacyWorkspace).toContain('value={docForm.handlerTitle} readOnly');
    expect(legacyWorkspace).not.toContain('impersonating?.name || user?.name');
  });

  it("does not render PIP controls or declaration rows for Virginia", () => {
    expect(sourcePage).toContain('VA:{n:"Virginia",bi:[50000,100000],pd:25000,pip:null,umReject:false}');
    expect(sourcePage).toContain('if(R.pip&&!(F.st==="MD"&&F.mdPipSame==="no"))h+=`<div class="s3"><label>PIP</label>');
    expect(sourcePage).toContain('RULES[s.st]?.pip?rowv("pip","Personal injury protection"):""');
    expect(sourcePage).toContain('...(z.R.pip ? { "Personal Injury Protection": z.cov.pip } : {})');
  });

  it("shows declined UM and UIM bodily-injury coverage as REJECTED on declarations", () => {
    expect(sourcePage).toContain('um:umOn?usd(R.bi[0])+" each person / "+usd(R.bi[1])+" each accident":"REJECTED"');
    expect(sourcePage).toContain('uim:umOn?usd(R.bi[0])+" each person / "+usd(R.bi[1])+" each accident":"REJECTED"');
  });

  it("uses the Nashville mailing address and no phone or CEO signature in all active Klutch forms", () => {
    expect(sourcePage).toContain("424 Church Street, Suite 800");
    expect(sourcePage).toContain("Nashville, Tennessee 37219");
    expect(sourcePage).not.toContain("P.O. Box 10622");
    expect(sourcePage).not.toContain("(855) 906-5949");
    expect(sourcePage).not.toContain("Bobby Taheri");
    expect(legacyWorkspace).toContain("424 Church Street, Suite 800");
    expect(legacyWorkspace).toContain("Nashville, Tennessee 37219");
    expect(legacyWorkspace).not.toContain("(855) 906-5949");
    expect(legacyWorkspace).not.toContain("Bobby Taheri");
  });

  it("matches the approved Dec Page without the page-one TNC exclusion or a loss-payee block", () => {
    const buildDocStart = sourcePage.indexOf("function buildDoc(");
    const decStart = sourcePage.indexOf('if(d==="dec")', buildDocStart);
    const decRenderer = sourcePage.slice(decStart, sourcePage.indexOf('if(d==="dop")', decStart));
    expect(decRenderer).toContain('<h2>Vehicle lessor</h2>');
    expect(decRenderer).toContain('Metrocars Leasing Corp<br>14670 Southlawn Lane<br>Rockville, MD 20850');
    expect(decRenderer).not.toContain('Transportation network company use');
    expect(decRenderer).not.toContain('Lessor / Loss Payee');
    expect(decRenderer).not.toContain('designated loss payee');
    expect(legacyWorkspace).toContain('doc.text("Vehicle lessor", 15, y);');
    expect(legacyWorkspace).not.toContain('doc.text("Transportation network company use", 15, y);');
  });

  it("offers a fillable two-page Metrocars Direction of Pay with selectable payment and attachment checkboxes", () => {
    const buildDocStart = sourcePage.indexOf("function buildDoc(");
    const dopStart = sourcePage.indexOf('if(d==="dop")', buildDocStart);
    const dopRenderer = sourcePage.slice(dopStart, sourcePage.indexOf('if(d==="end")', dopStart));

    expect(sourcePage).toContain('["dop","Direction of Pay & Vehicle Ownership Notice"]');
    expect(sourcePage).toContain('dopFld("dopWhipClaim","Metrocars / Whip claim number"');
    expect(sourcePage).toContain('dopFld("dopRegistration","Registration / plate"');
    expect(sourcePage).toContain('dopFld("dopRepairFacility","Repair facility"');
    expect(dopRenderer).toContain('Metrocars Leasing Corp. | Claims Department');
    expect(dopRenderer).toContain('DIRECTION OF PAY AND VEHICLE OWNERSHIP NOTICE');
    expect(dopRenderer).toContain('Physical-damage claim');
    expect(dopRenderer).toContain('TO (CARRIER AND CLAIMS DEPARTMENT)');
    expect(dopRenderer).toContain('REPAIR PAYMENT — make payment directly to Total Recon — Laurel, 3521 Whiskey Bottom Rd, Laurel, MD 20724.');
    expect(dopRenderer).toContain('REPAIR PAYMENT — make payment directly to Total Recon — Rockville, 627 Southlawn Lane, Rockville, MD 20850.');
    expect(dopRenderer).toContain('TOTAL LOSS — make payment payable to Metrocars Leasing Corp., 14670 Southlawn Lane, Rockville, MD 20850, as owner.');
    expect(dopRenderer).toContain('SUBROGATION RECOVERY — make payment payable to Metrocars Leasing Corp., 14670 Southlawn Lane, Rockville, MD 20850.');
    expect(dopRenderer).toContain('Title, electronic-title, or lien/ownership record when available, requested, or necessary to resolve ownership or a total loss');
    expect(dopRenderer).toContain('This notice is limited to payment administration and protection of the vehicle owner’s documented interest.');
    expect(dopRenderer).toContain('Authorized representative (signature)');
    expect(dopRenderer).not.toContain('Email / direct phone');
    expect(dopRenderer).not.toContain('signerContact');
    expect(dopRenderer).not.toContain('<img class="lg" src="${LOGO}"');
    expect(dopRenderer).not.toContain('Klutch Insurance Company');
    expect(sourcePage).toContain('chk("dopPayLaurel"');
    expect(sourcePage).toContain('chk("dopAttachRegistration"');
    expect(sourcePage).not.toContain('chk("dopAttachPoi"');
  });

  it("captures a compact internal Direction of Pay e-signature indicator without personal contact data", () => {
    const buildDocStart = sourcePage.indexOf("function buildDoc(");
    const dopStart = sourcePage.indexOf('if(d==="dop")', buildDocStart);
    const dopRenderer = sourcePage.slice(dopStart, sourcePage.indexOf('if(d==="end")', dopStart));

    expect(sourcePage).toContain('Authorized representative e-signature');
    expect(sourcePage).toContain('id="dopSignatureCanvas"');
    expect(sourcePage).toContain('Draw signature');
    expect(sourcePage).toContain('Use typed signature');
    expect(sourcePage).toContain('dopSignatureAccepted');
    expect(sourcePage).toContain('I certify that I am authorized to sign this Direction of Pay for Metrocars Leasing Corp.');
    expect(sourcePage).toContain('dopSignatureCertificateId');
    expect(sourcePage).toContain('data:image\\/png;base64');
    expect(dopRenderer).toContain('signatureCertified');
    expect(dopRenderer).toContain('E-signature certified');
    expect(dopRenderer).toContain('E-signature certification pending');
    expect(dopRenderer).toContain('dop-cert');
    expect(dopRenderer).toContain('dop-signature-wrap');
    expect(dopRenderer).not.toContain('DocuSign');
    expect(sourcePage).not.toContain('dopFld("dopSignerContact"');
    expect(sourcePage).not.toContain('["dopSignerName","dopSignerTitle","dopSignerContact","dopSignerDate"]');
    expect(sourcePage).toContain('const { dopSignerContact: _legacyDopSignerContact, ...documentState } = F;');
  });

  it("matches the supplied MetroCars form scale and keeps certification, signatures, dates, and printed names in distinct lanes", () => {
    expect(sourcePage).toContain('.dopdoc{font-size:13.3px;line-height:1.48}');
    expect(sourcePage).toContain('.dopdoc-p2{font-size:12px;line-height:1.45}');
    expect(sourcePage).toContain('.dop-department{font-size:13.3px;margin-top:24px;margin-bottom:0}');
    expect(sourcePage).toContain('grid-template-areas:"signature date" "printed ."');
    expect(sourcePage).toContain('.dop-print-block{grid-area:printed;margin-top:24px}');
    expect(sourcePage).toContain('.dop-signature-wrap{height:22px}');
    expect(sourcePage).toContain('.dop-signature-ink{height:20px}');
    expect(sourcePage).toContain('.dop-sign-image{position:absolute;left:4px;bottom:calc(100% + 1px)');
    expect(sourcePage).toContain('.dop-typed-sign{position:absolute;left:5px;bottom:calc(100% + 1px)');
    expect(sourcePage).toContain('.dop-date-value{top:auto;bottom:calc(100% + 2px)}');
    expect(sourcePage).toContain('.dop-sign-label,.dop-date-label{margin-top:3px}');
    expect(sourcePage).toContain('.dop-cert{left:auto;right:0;top:auto;bottom:calc(100% + 2px)');
    const buildDocStart = sourcePage.indexOf("function buildDoc(");
    const dopStart = sourcePage.indexOf('if(d==="dop")', buildDocStart);
    const dopRenderer = sourcePage.slice(dopStart, sourcePage.indexOf('if(d==="end")', dopStart));
    expect(dopRenderer).toContain('dop-line-value dop-date-value');
    expect(dopRenderer).toContain('const certifiedAtLabel=');
    expect(dopRenderer).toContain('E-signature certified</b> · ${esc(certifiedAtLabel)}');
    expect(dopRenderer).toContain('class="dop-signature-block"');
    expect(dopRenderer).toContain('class="dop-print-block"');
    expect(dopRenderer).toContain('class="dop-date-block"');
  });

  it("turns the carrier communication guide into a focused on-screen call workspace", () => {
    expect(sourcePage).toContain('guideFocus:"opening"');
    expect(sourcePage).toContain("function carrierGuideEntries");
    expect(sourcePage).toContain("function activeCarrierGuideEntry");
    expect(sourcePage).toContain("function carrierGuideForm");
    expect(sourcePage).toContain('data-act="guideFocus"');
    expect(sourcePage).toContain('guide-reference');
    expect(sourcePage).toContain('guide-script-card');
    expect(sourcePage).toContain('guide-step-controls');
    expect(sourcePage).toContain('body.guide-mode .split{grid-template-columns:minmax(292px,350px) minmax(0,1fr)');
    expect(sourcePage).toContain('@media(max-width:900px){body.guide-mode .split{grid-template-columns:1fr;gap:16px}');
    expect(sourcePage).toContain('document.body.classList.toggle("guide-mode",F.sel==="carrier_guide")');
    expect(sourcePage).toContain('if(a==="guideFocus"){F.guideFocus=b.dataset.v;save();buildForm();preview()');
    expect(sourcePage).toContain('Copy complete guide');
  });

  it("keeps editable carrier coverage email templates and communication scripts out of PDF print packets", () => {
    expect(sourcePage).toContain('["carrier_email","Carrier Coverage Request Email"]');
    expect(sourcePage).toContain('["carrier_guide","Carrier Communication Guide"]');
    expect(sourcePage).toContain('Carrier Coverage Request Email');
    expect(sourcePage).toContain('Carrier Communication Guide');
    expect(sourcePage).toContain('Copy Email');
    expect(sourcePage).toContain('copyCarrierCoverageEmail');
    expect(sourcePage).toContain('Copy guide');
    expect(sourcePage).toContain('copyCarrierCommunicationGuide');
    expect(sourcePage).toContain('function carrierGuideData');
    expect(sourcePage).toContain('Metrocars is the owner of the vehicle your insured driver was operating.');
    expect(sourcePage).toContain('We’re requesting a review of whether ${tnc}\'s physical-damage coverage responds to this loss.');
    expect(sourcePage).toContain('Can you confirm that you’ve received everything needed to make a coverage determination');
    expect(sourcePage).toContain('We need proof that the vehicle owner is a registered self-insured entity.');
    expect(sourcePage).toContain('We need a signed Direction of Pay or we’ll issue payment to the driver.');
    expect(sourcePage).toContain('We’re denying coverage.');
    expect(sourcePage).toContain('document the carrier response in Snapsheet');
    expect(sourcePage).toContain('Escalate to leadership for review before responding further.');
    expect(sourcePage).toContain('whether your insured’s policy provides comprehensive and/or collision coverage');
    expect(sourcePage).toContain('Handler guide — carrier coverage verification');
    expect(sourcePage).toContain('if(d==="carrier_email")');
    expect(sourcePage).toContain('if(d==="carrier_guide")');
    expect(sourcePage).toContain('Editable email preview · not a PDF packet document');
    expect(sourcePage).toContain('On-screen reference · not a PDF packet document');
    expect(sourcePage).toContain('const PRINTABLE_PDF_IDS=["dec","den","car","can","end","dop","pip_history"]');
    expect(sourcePage).toContain('const NON_PDF_REFERENCE_IDS=["carrier_email","carrier_guide"]');
    expect(sourcePage).toContain('const candidates=packetDocumentIds(all)');
    expect(sourcePage).toContain('const ordered=PRINTABLE_PDF_IDS.filter(id=>candidates.includes(id))');
    expect(sourcePage).toContain('This is an email template. Use Copy Email; it is not a printable PDF.');
    expect(sourcePage).toContain('This is an on-screen communication guide. Use Copy guide; it is not a printable PDF.');
    expect(sourcePage).toContain('Email templates and communication scripts are not included in print packets');
    expect(sourcePage).not.toContain('carrier_email: "');
    expect(sourcePage).not.toContain('carrier_guide: "');
  });
});
