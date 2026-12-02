import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  invokeLLM: vi.fn(),
  listLLMModels: vi.fn(),
}));
vi.mock("./_core/llm", () => mocks);
import {
  MEDICAL_CLAUDE_MODEL,
  reviewPipWithClaude,
} from "./medicalClaudeReview";
const line = {
  id: "synthetic-line-1",
  provider: "Synthetic Care",
  providerType: "medical" as const,
  dos: "2026-11-01",
  pos: "11",
  cpt: "99213",
  modifier: "",
  units: 1,
  billed: 200,
  dxPointer: "1",
};
const input = {
  state: "PA" as const,
  locality: "01",
  pipLimit: 5000,
  pipUsed: 0,
  dateOfLoss: "2026-10-30",
  emcStatus: "yes" as const,
  cobStatus: "none" as const,
  lines: [line],
  injuryDescription: "Synthetic record states neck strain.",
  mechanism: "Synthetic reported rear impact.",
  factsOfLoss: "Synthetic facts only",
  evidence: [
    {
      lineId: line.id,
      source: "synthetic.pdf page 1",
      quote: "99213 charge $200; neck strain documented",
    },
  ],
};
const advice = {
  lines: [
    {
      lineId: line.id,
      rangeStatus: "out_of_range",
      lossRelation: "supported",
      recommendation:
        "Human review of the supplied cap and records is required; do not automatically deny.",
      basis: "The supplied PA reference cap is lower than the source charge.",
      uncertainty: "No independent clinical causation determination.",
      evidence: ["99213 charge $200"],
      missingEvidence: ["Verify clinical records and claim coverage"],
    },
  ],
  summary: "Synthetic advisory result only.",
};
const response = (value: unknown, model = MEDICAL_CLAUDE_MODEL) => ({
  model,
  choices: [
    { message: { content: JSON.stringify(value) }, finish_reason: "stop" },
  ],
});
beforeEach(() => {
  mocks.invokeLLM.mockReset();
  mocks.listLLMModels
    .mockReset()
    .mockResolvedValue({ data: [{ id: MEDICAL_CLAUDE_MODEL }] });
});
describe("Claude medical advice actual mocked provider contract", () => {
  it("explicitly uses catalog-gated Claude with source-based per-line reference calculations, not payment inference", async () => {
    mocks.invokeLLM.mockResolvedValue(response(advice));
    const result = await reviewPipWithClaude(input);
    expect(result.modelId).toBe(MEDICAL_CLAUDE_MODEL);
    expect(result.humanReviewRequired).toBe(true);
    expect(result.lines[0].rangeStatus).toBe("out_of_range");
    const call = mocks.invokeLLM.mock.calls[0][0];
    expect(call).toMatchObject({
      model: MEDICAL_CLAUDE_MODEL,
      maxTokens: 4000,
      thinking: { type: "enabled", budget_tokens: 1024 },
      outputSchema: { name: "medical_pip_claude_advice", strict: true },
    });
    const evidence = JSON.parse(call.messages[1].content);
    expect(evidence.lines[0]).toMatchObject({
      billed: 200,
      scheduleCap: 99.44,
      allowed: 99.44,
      referenceBasis: "75 Pa.C.S. § 1797",
    });
    expect(input.pipUsed).toBe(0);
    expect(call.messages[0].content).toContain("not verified payments");
  });
  it("preserves a source credit for reconciliation without changing the zero payable calculation", async () => {
    const quote = "99213 credit -50";
    mocks.invokeLLM.mockResolvedValue(response({ ...advice, lines: [{ ...advice.lines[0], evidence: [quote] }] }));
    const result = await reviewPipWithClaude({ ...input, lines: [{ ...line, billed: -50 }], evidence: [{ ...input.evidence[0], quote }] });
    const sent = JSON.parse(mocks.invokeLLM.mock.calls[0][0].messages[1].content);
    expect(sent.lines[0]).toMatchObject({ billed: -50, allowed: 0 });
    expect(result.lines[0]).toMatchObject({ rangeStatus: "insufficient_source", lossRelation: "insufficient_source" });
    expect(result.lines[0].missingEvidence.join(" ")).toContain("Credit/reversal");
    expect(input.lines[0].billed).toBe(200);
  });
  it("fails closed when Claude is missing, retired or substitutes a model", async () => {
    mocks.listLLMModels.mockResolvedValueOnce({ data: [] });
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "No substitute model"
    );
    expect(mocks.invokeLLM).not.toHaveBeenCalled();
    mocks.listLLMModels.mockResolvedValueOnce({
      data: [{ id: MEDICAL_CLAUDE_MODEL, description: "Retired" }],
    });
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "No substitute model"
    );
    mocks.invokeLLM.mockResolvedValueOnce(
      response(advice, "synthetic-other-model")
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "requested Claude model"
    );
  });
  it("does not allow range or causation certainty without source or validated benchmark", async () => {
    mocks.invokeLLM.mockResolvedValueOnce(response({...advice, lines:[{...advice.lines[0],evidence:[]}]}));
    mocks.invokeLLM.mockResolvedValue(response(advice));
    const noEvidence = await reviewPipWithClaude({ ...input, evidence: [] });
    expect(noEvidence.lines[0]).toMatchObject({
      rangeStatus: "insufficient_source",
      lossRelation: "insufficient_source",
      evidence: [],
    });
    mocks.invokeLLM.mockResolvedValueOnce(response({...advice,lines:[{...advice.lines[0],evidence:["UNLISTED charge $200"]}]}));
    const unknown = await reviewPipWithClaude({
      ...input,
      lines: [{ ...line, cpt: "UNLISTED" }],
      evidence: [{...input.evidence[0], quote: "UNLISTED charge $200"}],
    });
    expect(unknown.lines[0].rangeStatus).toBe("benchmark_unknown");
    const noMechanism = await reviewPipWithClaude({ ...input, mechanism: "" });
    expect(noMechanism.lines[0].lossRelation).toBe("insufficient_source");
  });
  it("rejects fabricated source evidence, mismatched lines, malformed and truncated content", async () => {
    mocks.invokeLLM.mockResolvedValueOnce(
      response({
        ...advice,
        lines: [{ ...advice.lines[0], evidence: ["Fabricated source quote"] }],
      })
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "unverified evidence quote"
    );
    mocks.invokeLLM.mockResolvedValueOnce(
      response({ ...advice, lines: [{ ...advice.lines[0], lineId: "wrong" }] })
    );
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "did not reconcile"
    );
    mocks.invokeLLM.mockResolvedValueOnce(response({ lines: [] }));
    await expect(reviewPipWithClaude(input)).rejects.toThrow(
      "unusable medical advice"
    );
    mocks.invokeLLM.mockResolvedValueOnce({
      ...response(advice),
      choices: [
        {
          message: { content: JSON.stringify(advice) },
          finish_reason: "length",
        },
      ],
    });
    await expect(reviewPipWithClaude(input)).rejects.toThrow("truncated");
  });
});

import { reviewBiWithClaude, reviewMedicalClinicalEvidence } from "./medicalClaudeReview";
import type { MedicalEvidencePacket } from "../shared/medicalEvidence";
function packetOf(count=1): MedicalEvidencePacket {
  return {version:1,packetId:"synthetic-packet",pages:Array.from({length:count},(_,i)=>({fileId:"synthetic-file",fileName:"synthetic.pdf",page:i+1,text:`Page ${i+1}. Patient reports neck pain after rear impact. Prior lumbar strain noted. 99213 charge $200`,method:"visual",status:"read",issues:[]})),coverage:[{fileId:"synthetic-file",fileName:"synthetic.pdf",totalPages:count,status:"processed",issues:[]}],identities:[],issues:[],humanReviewRequired:true};
}
const citation=(page=1,quote="99213 charge $200")=>({fileId:"synthetic-file",fileName:"synthetic.pdf",page,quote});
function clinicalResponse(request:any) {
  const source=JSON.parse(request.messages[1].content).source;
  return response({facts:[{id:"fact",date:"2026-11-01",category:"injury",assertion:"alleged",priorStatus:"current",description:"Patient reports neck pain; causation unverified",citations:[{...source,quote:"Patient reports neck pain after rear impact."}]}],missingEvidence:[]});
}
function mockEvidenceReview() {
  mocks.invokeLLM.mockImplementation(async(req:any)=>req.outputSchema.name==="medical_clinical_chronology"?clinicalResponse(req):response({...advice,lines:JSON.parse(req.messages[1].content).lines.map((l:any)=>({...advice.lines[0],lineId:l.id}))}));
}
describe("full-demand Claude clinical evidence and distinct BI advisory mode",()=>{
  it("reviews every page beyond twelve, retains allegations, and reports prior history unknown instead of no prior injury",async()=>{
    mockEvidenceReview();const result=await reviewMedicalClinicalEvidence(packetOf(19));
    expect(result.pagesReviewed).toHaveLength(19);expect(result.chronology).toHaveLength(19);expect(result.chronology[18].citations[0].page).toBe(19);
    expect(result.chronology[0].assertion).toBe("alleged");expect(result.priorInjuryStatus).toBe("unknown");expect(result.causationStatus).toBe("clinician_handler_review_required");
    expect(result.missingEvidence.join(" ")).toContain("does not establish no prior injuries");expect(mocks.invokeLLM.mock.calls.every(([req])=>req.model===MEDICAL_CLAUDE_MODEL)).toBe(true);
  });
  it("retains documented prior injury and reported aggravation as distinct chronology entries",async()=>{
    const packet=packetOf();packet.pages[0].text+=" Documented lumbar strain in 2020. Patient alleges aggravation.";
    mocks.invokeLLM.mockResolvedValue(response({facts:[{id:"prior",date:"2020-01-01",category:"prior_injury",assertion:"documented",priorStatus:"prior",description:"Prior lumbar strain",citations:[citation(1,"Documented lumbar strain in 2020.")]},{id:"agg",date:"",category:"aggravation",assertion:"alleged",priorStatus:"aggravation_reported",description:"Reported aggravation only",citations:[citation(1,"Patient alleges aggravation.")]}],missingEvidence:[]}));
    const result=await reviewMedicalClinicalEvidence(packet);expect(result.priorInjuryStatus).toBe("documented_in_sources");expect(result.chronology.find(f=>f.category==="aggravation")?.assertion).toBe("alleged");
  });
  it("rejects invented quotes, wrong original page and changed file identity",async()=>{
    for(const bad of [citation(1,"Invented injury"),citation(2,"Patient reports neck pain after rear impact."),{...citation(1,"Patient reports neck pain after rear impact."),fileName:"invented.pdf"}]) {
      mocks.invokeLLM.mockResolvedValueOnce(response({facts:[{id:"bad",date:"",category:"injury",assertion:"documented",priorStatus:"unknown",description:"bad",citations:[bad]}],missingEvidence:[]}));
      await expect(reviewMedicalClinicalEvidence(packetOf())).rejects.toThrow("unverified evidence quote or page");
    }
  });
  it("rejects mismatched extracted bill citation before making any provider call",async()=>{
    await expect(reviewPipWithClaude({...input,demandEvidence:packetOf(),evidence:[{...input.evidence[0],citation:citation(9)}]})).rejects.toThrow("does not match");expect(mocks.invokeLLM).not.toHaveBeenCalled();
  });
  it("blocks documentary causation support when pages or patient identity are unresolved",async()=>{
    mockEvidenceReview();const packet=packetOf();packet.coverage[0].status="incomplete";
    const result=await reviewPipWithClaude({...input,demandEvidence:packet,evidence:[{...input.evidence[0],quote:"99213 charge $200",citation:citation()}]});expect(result.sourceIncomplete).toBe(true);expect(result.lines[0].lossRelation).toBe("insufficient_source");
    packet.coverage[0].status="processed";packet.pages[0].text+=" Patient One Patient Two";packet.identities=[{name:"Patient One",citation:citation(1,"Patient One")},{name:"Patient Two",citation:citation(1,"Patient Two")}];
    const conflict=await reviewPipWithClaude({...input,demandEvidence:packet,evidence:[{...input.evidence[0],quote:"99213 charge $200",citation:citation()}]});expect(conflict.lines[0].lossRelation).toBe("insufficient_source");expect(conflict.clinical?.missingEvidence.join(" ")).toContain("Different patient");
  });
  it("BI sends no PIP caps, allowed amounts or benefit limits, rejects numeric range without licensed pricing",async()=>{
    mockEvidenceReview();const result=await reviewBiWithClaude({...input,state:"CA",demandEvidence:packetOf(),evidence:[{...input.evidence[0],quote:"99213 charge $200",citation:citation()}]});expect(result.mode).toBe("BI");expect(result.lines[0].rangeStatus).toBe("benchmark_unknown");
    const req=mocks.invokeLLM.mock.calls.find(([req])=>req.outputSchema.name==="medical_pip_claude_advice")![0];const sent=JSON.parse(req.messages[1].content);expect(sent.state).toBe("CA");expect(sent).not.toHaveProperty("coverage");expect(sent.lines[0]).not.toHaveProperty("allowed");expect(sent.lines[0]).not.toHaveProperty("scheduleCap");expect(result).not.toHaveProperty("biSettlementLow");expect(req.messages[0].content).toContain("Never provide settlement valuation/range");
  });
  it("supports clinical-only BI with zero bills and keeps missing prior history explicit",async()=>{
    mockEvidenceReview();const result=await reviewBiWithClaude({...input,lines:[],evidence:[],demandEvidence:packetOf()});expect(result.lines).toEqual([]);expect(result.clinical?.chronology).toHaveLength(1);expect(result.summary).toContain("Clinical source chronology only");
  });
  it("batches over 100 bill lines without truncating or returning partial advice",async()=>{
    mockEvidenceReview();const lines=Array.from({length:127},(_,i)=>({...line,id:`large-${i}`}));
    const result=await reviewBiWithClaude({...input,lines,evidence:lines.map(l=>({...input.evidence[0],lineId:l.id}))});expect(result.lines).toHaveLength(127);expect(mocks.invokeLLM).toHaveBeenCalledTimes(22);expect(mocks.invokeLLM.mock.calls.every(([req])=>JSON.parse(req.messages[1].content).lines.length<=6)).toBe(true);
  });
  it("fails explicitly before bill/causal advice when full chronology exceeds context limit",async()=>{
    const packet=packetOf();const long="Synthetic finding ".repeat(3200);packet.pages[0].text=long;
    mocks.invokeLLM.mockImplementation(async(req:any)=>response({facts:[{id:"large",date:"",category:"history",assertion:"documented",priorStatus:"unknown",description:long,citations:[citation(1,"Synthetic finding")]}],missingEvidence:[]}));
    await expect(reviewBiWithClaude({...input,demandEvidence:packet,evidence:[]})).rejects.toThrow("Full clinical chronology exceeds");expect(mocks.invokeLLM.mock.calls.every(([req])=>req.outputSchema.name==="medical_clinical_chronology")).toBe(true);
  });
});
