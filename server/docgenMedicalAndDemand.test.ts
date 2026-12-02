import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { claimsDeskGroups, referenceResources } from "../shared/claimsDeskNavigation";

const root = resolve(process.cwd());
const clientSource = readFileSync(resolve(root, "client/src/pages/DocGenerator.tsx"), "utf8");
const routerSource = readFileSync(resolve(root, "server/routers/docgen.ts"), "utf8");
const appSource = readFileSync(resolve(root, "client/src/App.tsx"), "utf8");
const layoutSource = readFileSync(resolve(root, "client/src/components/WhipLayout.tsx"), "utf8");
const medicalSource = readFileSync(resolve(root, "client/src/components/MedicalDemandReviewWorkflow.tsx"), "utf8");
const pipSource = readFileSync(resolve(root, "client/src/components/PipBillReviewWorkflow.tsx"), "utf8");
const adviceSource = readFileSync(resolve(root, "client/src/components/PipMedicalAdvicePanel.tsx"), "utf8");
const medicalTabSource = clientSource.slice(clientSource.indexOf("function MedicalBillReviewTab()"), clientSource.indexOf("const KLUTCH_STATE_RULES"));

describe("Medical Bill Review and total-loss subrogation demand", () => {
  it("keeps medical uploads ephemeral while retaining signed document uploads for other document tools", () => {
    expect(medicalTabSource).toContain('<MedicalDemandReviewWorkflow addLetterhead={addWhipLetterhead} addFooter={addLetterFooter} />');
    expect(medicalSource).toContain("<PipBillReviewWorkflow advisoryOnly");
    expect(pipSource).toContain('fetch("/api/pip-bill-review/extract", { method: "POST", body })');
    expect(pipSource).toContain('body.append("mode", advisoryOnly ? "BI" : "PIP")');
    expect(pipSource).toContain('files.forEach((file) => body.append("files", file))');
    expect(pipSource).toContain("Files are analyzed in memory and are not saved to document storage.");
    for (const source of [medicalTabSource, medicalSource, pipSource]) {
      expect(source).not.toContain("/api/upload/document");
      expect(source).not.toContain("analyzeMedicalDemand");
    }
    expect(clientSource).toContain('fetch("/api/upload/document", { method: "POST", body: fd })');
    expect(clientSource).toContain("payload.signedUrl || payload.url");
    expect(clientSource).not.toContain('fetch("/api/upload", { method: "POST", body: fd })');
  });

  it("defensively parses structured medical and PIP output", () => {
    expect(routerSource).toContain('const parsed = parseJsonObject(raw ?? "{}");');
    expect(routerSource).toContain('name: "medical_demand_analysis"');
    expect(routerSource).toContain('name: "pip_document_parse"');
  });

  it("retains explicit source-grounded Claude review in the shared medical workflow", () => {
    expect(pipSource).toContain("<PipMedicalAdvicePanel");
    expect(pipSource).toContain('mode={advisoryOnly ? "BI" : "PIP"}');
    expect(pipSource).toContain("demandEvidence={demandEvidence}");
    expect(adviceSource).toContain("trpc.docgen.reviewPipWithClaude.useMutation()");
    expect(adviceSource).toContain("Request Claude medical advice");
    expect(adviceSource).toContain("onClick={run}");
    expect(adviceSource).toContain("await mutation.mutateAsync(request)");
    expect(adviceSource).toContain("Evidence remains local until you explicitly request Claude advice.");
    expect(routerSource).toContain("reviewPipWithClaude: protectedProcedure");
    expect(routerSource).toContain('.input(medicalDemandReviewInputSchema)');
    expect(routerSource).toContain('input.mode === "BI" ? reviewBiWithClaude(input) : reviewPipWithClaude({');
  });

  it("provides the editable formatted medical response PDF and preserves separate PIP exhaustion output", () => {
    expect(medicalSource).toContain("Editable response letter draft");
    expect(medicalSource).toContain("Preview PDF");
    expect(medicalSource).toContain("Download PDF");
    expect(medicalSource).toContain("addLetterhead?.(doc)");
    expect(medicalSource).toContain("addFooter?.(doc)");
    expect(medicalSource).toContain("doc.addPage()");
    expect(medicalSource).toMatch(/doc\.save\(["']Whip_MedicalResponse[^"']*\.pdf["']\)/);
    expect(medicalSource).toContain('title="Medical response letter PDF preview"');
    expect(medicalSource).toContain("URL.revokeObjectURL");
    expect(medicalSource).toContain("onEvidenceInvalidated=");
    expect(clientSource).toContain("<MedicalBillReviewTab />");
    expect(clientSource).toContain("payment letters and exhaustion notices");
    expect(pipSource).toContain("renderPipPaymentLetter(input, kind === \"exhaustion\")");
    expect(pipSource).toContain("result.pipRemaining <= 0.01");
    expect(pipSource).toContain("PIP exhaustion letter");
    expect(pipSource).toContain("Do not alter payment facts to enable an exhaustion notice.");
  });

  it("restores Medical/PIP in Reference Hub without adding sidebar shortcuts or deleting routes", () => {
    expect(appSource).toContain('<Route path="/medical-bill-review" component={MedicalBillReviewRoute} />');
    expect(appSource).toContain('<Route path="/pip-bill-review" component={MedicalBillReviewRoute} />');
    expect(appSource).toContain('return <DocGenerator initialTab="pip-bill-review" />;');
    expect(clientSource).toContain('case "pip-bill-review": return <MedicalReviewWorkspace />;');
    expect(clientSource).toContain('<PipBillReviewWorkflow addLetterhead={addPipLetterhead} addFooter={addPipLetterFooter} />');
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const sidebarDestinations = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      const resourceDestinations = referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href);
      expect(sidebarDestinations).not.toContain("/medical-bill-review");
      expect(sidebarDestinations).not.toContain("/pip-bill-review");
      expect(resourceDestinations).toContain("/medical-bill-review");
    }
    expect(layoutSource).toContain('<ClaimsDeskSidebar');
    expect(layoutSource).not.toMatch(/href[:=]\s*["']\/(medical-bill-review|pip-bill-review)/);
  });

  it("includes ACV, storage, admin fee, sales tax, and salvage in total-loss subrogation demands", () => {
    expect(clientSource).toContain('adminFee: "",');
    expect(clientSource).toContain('salesTax: "",');
    expect(clientSource).toContain('salvageDeducted: "",');
    expect(clientSource).toContain('Sales Tax ($)');
    expect(clientSource).toContain('Admin Fee ($)');
    expect(clientSource).toContain('Salvage (Deducted) ($)');
    expect(clientSource).toContain('return (v + t + s + admin + tax + d + l - salvage).toFixed(2);');
  });

  it("keeps a full VIN on its own Total Loss settlement PDF claim-detail line", () => {
    expect(clientSource).toContain('fieldLine("VIN", form.vin);');
  });

  it("keeps updated correspondence printer-neutral outside the colored logo", () => {
    expect(clientSource).toContain('doc.setDrawColor(150, 150, 150); doc.setLineWidth(0.5);');
    expect(clientSource).toContain('doc.setDrawColor(150, 150, 150); doc.line(lm, y, rm, y); nl(4);');
  });

  it("retargets standalone LOU to the active-claim cover letter while preserving the separate Subro mini calculator", () => {
    expect(clientSource).toContain('const LOU_DEMAND_HANDOFF_KEY = "lou_demand_handoff";');
    const standalone = clientSource.slice(clientSource.indexOf("function LOUCalculatorTab("), clientSource.indexOf("// ─── Tab: Medical Bill Review"));
    expect(standalone).toContain("createInsuranceDirectPdf({");
    expect(standalone).toContain("attachLouSchedule: hasLou, louRecord");
    expect(standalone).not.toContain("onPushToDemand");
    expect(standalone).not.toContain('onNavigate("subro-demand")');
    expect(standalone).not.toContain('sessionStorage.setItem(LOU_DEMAND_HANDOFF_KEY');
    expect(clientSource).toContain('louHandoff={louDemandHandoff}');
    expect(clientSource).toContain('onLouHandoffConsumed={handleLouHandoffConsumed}');
    expect(clientSource).toContain('aria-label="LOU calculator for this demand"');
    expect(clientSource).toContain('const applyLouCalculation = () => {');
    expect(clientSource).toContain('lou: louCalculatedTotal.toFixed(2)');
  });

  it("uses the market utilization service and appends the full LOU support schedule to Subro packets", () => {
    expect(clientSource).toContain('trpc.lou.getMarketPricing.useQuery');
    expect(clientSource).toContain('trpc.lou.getUtilRows.useQuery');
    expect(clientSource).toContain('const louUtilizationRows: LouUtilizationRow[]');
    expect(clientSource).toContain('function appendLouSupportingSchedule');
    expect(clientSource).toContain('if (louSupportingSchedule) appendLouSupportingSchedule(doc, louSupportingSchedule);');
    expect(clientSource).toContain('Include full LOU support schedule in this settlement packet.');
  });

  it("uses a compact Subro Demand letter without an enclosure block", () => {
    const subroPdfSource = clientSource.slice(clientSource.indexOf("const buildSubroDoc"));
    expect(clientSource).toContain('const startContinuationPage = () => {');
    expect(clientSource).toContain('Subrogation Demand — Whip Claim No. ${form.ourClaim || "[Our Claim #]"} (continued)');
    expect(subroPdfSource).toContain('const lm = 18, rm = W - 18, tw = W - 36;');
    expect(subroPdfSource).toContain('const compactFont = 8.8;');
    expect(subroPdfSource).toContain('const compactLeading = 4.25;');
    expect(subroPdfSource).toContain('const paymentAndSignatureHeight = 6 + demandLines.length * compactLeading');
    expect(clientSource).toContain('if (y + paymentAndSignatureHeight > doc.internal.pageSize.getHeight() - 25) startContinuationPage();');
    expect(subroPdfSource).toContain('Enclosures remain as selected attachments in the packet; they are not');
    expect(subroPdfSource).not.toContain('doc.text("ENCLOSURES", lm, y);');
    expect(subroPdfSource).not.toContain('doc.text("PAYMENT INSTRUCTIONS", lm, y);');
    expect(subroPdfSource).toContain('Please make payment payable to Whip Claims Management');
    expect(subroPdfSource).toContain('nl(9);');
  });

  it("auto-fills the Subro Demand extension from the selected IVR handler while keeping it editable and printable", () => {
    const subroSource = clientSource.slice(clientSource.indexOf("function SubroDemandTab"), clientSource.indexOf("// ─── Tab: Carrier Rebuttal"));
    expect(subroSource).toContain('const [handlerExtension, setHandlerExtension] = useState("");');
    expect(subroSource).toContain('const handlerContactLine = `Phone: (855) 906-5949${handlerExtension.trim() ? ` ext. ${handlerExtension.trim()}` : ""}  |  claims@drivewhip.com`;');
    expect(subroSource).toContain('onHandlerChange={(handler) => setHandlerExtension(handler.extension ?? "")}');
    expect(subroSource).toContain('automatically fills the extension from the IVR directory');
    expect(clientSource).toContain('import { getHandlerExtension } from "@shared/handlerExtensions";');
    expect(clientSource).toContain('extension: handler.extension ?? getHandlerExtension(handler.name)');
    expect(clientSource).toContain('PRIORITY_HANDLERS.map((name) => ({ name, extension: getHandlerExtension(name) }))');
    expect(subroSource).toContain('label="Handler Phone Extension"');
    expect(subroSource).toContain('id="sd-handler-extension"');
    expect(subroSource).toContain('value={handlerExtension} onChange={setHandlerExtension}');
    expect(subroSource).toContain('${handlerContactLine}`;');
    expect(subroSource).toContain('doc.text(handlerContactLine, lm, y);');
  });

  it("prints one editable claim-specific reply-to instruction in the demand body while keeping the general inbox in the signature contact", () => {
    const subroSource = clientSource.slice(clientSource.indexOf("function SubroDemandTab"), clientSource.indexOf("// ─── Tab: Carrier Rebuttal"));
    expect(subroSource).toContain('const [claimEmail, setClaimEmail] = useState("");');
    expect(subroSource).toContain('const claimEmailAddress = claimEmail.trim();');
    expect(subroSource).toContain('const claimEmailInstruction = claimEmailAddress');
    expect(subroSource).toContain('|  claims@drivewhip.com`');
    expect(subroSource).toContain('title="Claim-Specific Reply-To Email"');
    expect(subroSource).toContain('id="sd-claim-email"');
    expect(subroSource).toContain('Claim email address');
    expect(subroSource).toContain('It prints as a clear correspondence instruction in the demand body');
    expect(subroSource).toContain('does not send, forward, queue, or add anything to Mailroom');
    expect(subroSource).toContain('For claim-specific correspondence about this demand, please email ${claimEmailAddress}.');
    expect(subroSource).toContain('doc.text(handlerContactLine, lm, y);');
    expect(subroSource).not.toContain('trpc.docgen.getClaimCorrespondence.useQuery');
    expect(subroSource).not.toContain('trpc.docgen.createClaimCorrespondence.useMutation');
    expect(subroSource).not.toContain('forwardMailToClaim');
  });

  it("puts repair-estimate reading before all Subro Demand form fields", () => {
    const uploadMarker = 'aria-label="Repair estimate upload and prefill"';
    const claimInfoMarker = '<Panel title="Claim Information" tag="REQUIRED">';
    expect(clientSource.match(new RegExp(uploadMarker, "g"))).toHaveLength(1);
    expect(clientSource.indexOf(uploadMarker)).toBeLessThan(clientSource.indexOf(claimInfoMarker));
    expect(clientSource).toContain('1. Start with the repair estimate');
    expect(clientSource).toContain('Read & pre-fill');
  });

  it("uses third-party carrier details and an estimate-first LOU repair context", () => {
    const subroSource = clientSource.slice(clientSource.indexOf("function SubroDemandTab"));
    expect(clientSource).toContain('const THIRD_PARTY_CARRIERS = [');
    expect(clientSource).toContain('const THIRD_PARTY_CARRIER_ROUTING');
    expect(clientSource).toContain('Allstate Insurance Company\\nPO Box 660636\\nDallas, TX 75266');
    expect(clientSource).toContain('The General Claims Department\\nPO Box 8001\\nStevens Point, WI 54481-9820');
    expect(clientSource).toContain('American Family Insurance Claims Services, Inc.\\n6000 American Parkway\\nMadison, WI 53783-0001');
    expect(clientSource).toContain('Preferred delivery:');
    expect(subroSource).toContain('<ThirdPartyCarrierSelect value={form.carrier} onChange={set("carrier")} onAddressChange={set("carrierAddress")} />');
    expect(subroSource).toContain('Their Adjuster Name');
    expect(subroSource).toContain('Whip Snapsheet Claim #');
    expect(subroSource).toContain('XXX-1234-123456-123456');
    expect(subroSource.indexOf('VIN — decode first')).toBeLessThan(subroSource.indexOf('Vehicle (Year / Make / Model / Trim)'));
    expect(subroSource).toContain('carrierAddress: parsed.carrierAddress || p.carrierAddress');
    expect(subroSource).toContain('setLouRepairStart((current) => parsed.repairStart || current);');
    expect(subroSource).toContain('setLouRepairEnd((current) => parsed.repairEnd || current);');
    expect(subroSource).toContain('setLouRoNumber((current) => parsed.roNumber || current);');
    expect(subroSource).toContain('const [louRepairFacility, setLouRepairFacility] = useState("Total Recon");');
    expect(subroSource.indexOf('Market / Location')).toBeLessThan(subroSource.indexOf('Repair Start'));
    expect(subroSource.indexOf('Vehicle Class / Rate Basis')).toBeLessThan(subroSource.indexOf('Repair Start'));
  });
});
