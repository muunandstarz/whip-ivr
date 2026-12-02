import { describe, expect, it } from "vitest";
import { medicalEvidencePacketSchema, medicalEvidenceIsIncomplete, verifyMedicalCitation, medicalEvidenceCoverageLabel, type MedicalEvidencePacket } from "../shared/medicalEvidence";
const packet=():MedicalEvidencePacket=>({version:1,packetId:"synthetic",pages:[{fileId:"file-1",fileName:"synthetic.pdf",page:1,text:"Synthetic record neck strain. Quote on original page.",method:"visual",status:"read",issues:[]}],coverage:[{fileId:"file-1",fileName:"synthetic.pdf",totalPages:1,status:"processed",issues:[]}],identities:[],issues:[],humanReviewRequired:true});
describe("medical evidence packet safety and coverage",()=>{
  it("verifies actual original source/page quote and rejects all fabricated citation components",()=>{
    const source={fileId:"file-1",fileName:"synthetic.pdf",page:1,quote:"neck strain."};expect(verifyMedicalCitation(packet(),source)).toBe(true);
    for(const bad of [{...source,fileId:"other"},{...source,fileName:"other.pdf"},{...source,page:12},{...source,quote:"made up clinical proof"},{...source,quote:" "}]) expect(verifyMedicalCitation(packet(),bad)).toBe(false);
  });
  it("does not report complete for missing pages, unknown page count, unsupported or unreadable content",()=>{
    const value=packet();expect(medicalEvidenceIsIncomplete(value)).toBe(false);value.coverage[0].totalPages=2;expect(medicalEvidenceIsIncomplete(value)).toBe(true);expect(medicalEvidenceCoverageLabel(value)).toContain("INCOMPLETE");value.coverage[0].totalPages=null;expect(medicalEvidenceIsIncomplete(value)).toBe(true);
    value.coverage[0].totalPages=1;value.pages[0].status="partial";expect(medicalEvidenceIsIncomplete(value)).toBe(true);
  });
  it("rejects source/page identity collisions and oversized evidence at schema boundary",()=>{
    const duplicate=packet();duplicate.pages.push({...duplicate.pages[0]});expect(()=>medicalEvidencePacketSchema.parse(duplicate)).toThrow("Duplicate original page");
    const large=packet();large.pages[0].text="x".repeat(250001);expect(()=>medicalEvidencePacketSchema.parse(large)).toThrow();
    const wrong=packet();wrong.pages[0].fileName="wrong.pdf";expect(()=>medicalEvidencePacketSchema.parse(wrong)).toThrow("does not match declared");
  });
  it("rejects fabricated patient identity evidence rather than allowing it to inform conflict checks",()=>{
    const value=packet();value.identities=[{name:"Invented Person",citation:{fileId:"file-1",fileName:"synthetic.pdf",page:1,quote:"Invented Person"}}];expect(()=>medicalEvidencePacketSchema.parse(value)).toThrow("Patient identity citation");
  });
});
