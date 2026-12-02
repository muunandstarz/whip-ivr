import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source=readFileSync("client/src/pages/DocGenerator.tsx","utf8");
const medical=readFileSync("client/src/components/MedicalDemandReviewWorkflow.tsx","utf8");
const workflow=readFileSync("client/src/components/PipBillReviewWorkflow.tsx","utf8");
const panel=readFileSync("client/src/components/PipMedicalAdvicePanel.tsx","utf8");
describe("Medical Demand migration to full-source Claude-only advisory backend",()=>{
  it("mounts the shared ephemeral workflow instead of legacy signed URLs and unsupported settlement prompt",()=>{
    const medicalTab=source.slice(source.indexOf("function MedicalBillReviewTab()"),source.indexOf("const KLUTCH_STATE_RULES"));
    expect(medicalTab).toContain("<MedicalDemandReviewWorkflow addLetterhead={addWhipLetterhead}");expect(medicalTab).not.toContain("analyzeMedicalDemand");expect(medicalTab).not.toContain("/api/upload/document");
    expect(medical).toContain("advisoryOnly");expect(workflow).toContain('fetch("/api/pip-bill-review/extract"');expect(workflow).not.toContain("/api/upload/document");
  });
  it("passes explicit distinct BI mode, arbitrary bounded jurisdiction and complete packet evidence",()=>{
    expect(workflow).toContain('body.append("mode", advisoryOnly ? "BI" : "PIP")');expect(workflow).toContain('id="bi-jurisdiction" maxLength={60}');expect(panel).toContain('mode === "BI"');expect(panel).toContain("demandEvidence");expect(workflow).toContain("!advisoryOnly && <PipCorrespondenceEditor");
    expect(panel).toContain("no benefit caps, PIP schedules, settlement valuations");expect(workflow).not.toContain("first 12 pages");
  });
});
