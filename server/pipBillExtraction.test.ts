import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ invokeLLM: vi.fn(), getInfo: vi.fn(), getText: vi.fn(), getScreenshot: vi.fn(), destroy: vi.fn() }));
vi.mock("./_core/llm", () => ({invokeLLM:mocks.invokeLLM}));
vi.mock("pdf-parse", () => ({PDFParse:class {getInfo=mocks.getInfo;getText=mocks.getText;getScreenshot=mocks.getScreenshot;destroy=mocks.destroy;}}));
import { extractPipBillLinesFromUpload, splitMedicalPageText, MEDICAL_MAX_PAGES } from "./pipBillExtraction";
import { medicalEvidenceIsIncomplete, mergeMedicalEvidencePackets, verifyMedicalCitation } from "../shared/medicalEvidence";
const response=(value:unknown,finish_reason="stop")=>({choices:[{message:{content:JSON.stringify(value)},finish_reason}]});
const pageText=(n:number)=>`Patient: Synthetic Person\nOriginal page ${n}: reported rear impact; neck pain; prior history unknown.\n99213 Printed office visit $125`;
const bill={provider:"Synthetic Care",dos:"2026-11-01",pos:"11",cpt:"99213",modifier:"25",description:"Printed office visit",units:1,billed:125,revenueCode:"",patientName:"Synthetic Person",sourceQuote:"99213 Printed office visit $125"};
const input={bytes:Buffer.from("synthetic PDF only"),fileName:"synthetic.pdf",mimeType:"application/pdf",state:"MD"};
beforeEach(()=>{
  for(const fn of Object.values(mocks)) fn.mockReset();
  mocks.getInfo.mockResolvedValue({total:1});mocks.destroy.mockResolvedValue(undefined);
  mocks.getText.mockImplementation(async ({partial}:any)=>({pages:[{num:partial[0],text:pageText(partial[0])}]}));
  mocks.getScreenshot.mockImplementation(async ({partial}:any)=>({pages:[{pageNumber:partial[0],dataUrl:`data:image/png;base64,${Buffer.from(String(partial[0])).toString("base64")}`}]}));
  mocks.invokeLLM.mockImplementation(async (request:any)=>request.outputSchema.name==="medical_page_transcription" ? response({text:pageText(Number(Buffer.from(request.messages[1].content[1].image_url.url.split(",")[1],"base64").toString()) || 1),legibility:"readable",issues:[]}) : response({lines:[bill],patientNames:["Synthetic Person"],issues:[]}));
});
describe("full-demand bounded extraction using synthetic data only",()=>{
  it("reads more than 12 text pages and scans beyond page 8 with original-page provenance",async()=>{
    mocks.getInfo.mockResolvedValue({total:17});
    mocks.getText.mockImplementation(async({partial}:any)=>({pages:[{num:partial[0],text:partial[0]%2?pageText(partial[0]):""}]}));
    const result=await extractPipBillLinesFromUpload(input);
    expect(result.lines).toHaveLength(17);expect(result.demandEvidence.pages).toHaveLength(17);
    expect(mocks.getScreenshot).toHaveBeenCalledTimes(17);expect(mocks.getText).toHaveBeenLastCalledWith({partial:[17]});
    expect(result.lines[16].source).toMatchObject({fileName:"synthetic.pdf",page:17,quote:bill.sourceQuote});
    expect(result.lines[0]).toMatchObject({description:"Printed office visit",billed:125,modifier:"25"});
    expect(verifyMedicalCitation(result.demandEvidence,result.lines[16].source)).toBe(true);
    expect(medicalEvidenceIsIncomplete(result.demandEvidence)).toBe(false);
    expect(result.lines[0]).not.toHaveProperty("allowed");expect(result.lines[0]).not.toHaveProperty("medicareRate");
    expect(mocks.invokeLLM.mock.calls.every(([req])=>req.model==="gpt-5-mini")).toBe(true);
  });
  it("preserves uncoded, revenue-only, credit and unknown-unit rows instead of dropping them",async()=>{
    const text="Patient: Synthetic Person\nTherapy service $90\n0450 ER $200\nCredit -20\nAmount unreadable";
    mocks.getText.mockResolvedValue({pages:[{num:1,text}]});
    mocks.invokeLLM.mockImplementation(async(req:any)=>req.outputSchema.name==="medical_page_transcription"?response({text,legibility:"readable",issues:[]}):response({lines:[{...bill,cpt:"",description:"Therapy service",units:null,billed:90,sourceQuote:"Therapy service $90"},{...bill,cpt:"",revenueCode:"0450",description:"ER",billed:200,sourceQuote:"0450 ER $200"},{...bill,cpt:"",description:"Credit",billed:-20,sourceQuote:"Credit -20"},{...bill,cpt:"",description:"Amount unreadable",billed:null,sourceQuote:"Amount unreadable"}],patientNames:[],issues:[]}));
    const result=await extractPipBillLinesFromUpload(input);
    expect(result.lines).toHaveLength(4);expect(result.lines[0]).toMatchObject({cpt:"",units:null,billed:90});expect(result.lines[1].revenueCode).toBe("0450");expect(result.lines[2].billed).toBe(-20);expect(result.warning).toContain("INCOMPLETE");
  });
  it("inspects mixed text/scanned pages and retains differing text layers without duplicating bills",async()=>{
    mocks.invokeLLM.mockImplementation(async(req:any)=>req.outputSchema.name==="medical_page_transcription"?response({text:pageText(1)+"\nScanned prior injury addendum",legibility:"readable",issues:[]}):response({lines:[bill],patientNames:[],issues:[]}));
    const result=await extractPipBillLinesFromUpload(input);expect(result.demandEvidence.pages[0].text).toContain("Scanned prior injury");expect(result.lines).toHaveLength(1);
  });
  it("rejects fabricated quotes and does not report complete when transcription truncates",async()=>{
    mocks.invokeLLM.mockImplementation(async(req:any)=>req.outputSchema.name==="medical_page_transcription"?response({text:pageText(1),legibility:"readable",issues:[]},"length"):response({lines:[{...bill,sourceQuote:"Fabricated clinical proof"}],patientNames:[],issues:[]}));
    const result=await extractPipBillLinesFromUpload(input);expect(result.lines).toHaveLength(0);expect(result.warning).toContain("INCOMPLETE");expect(result.demandEvidence.pages[0].method).toBe("embedded_only");expect(result.demandEvidence.pages[0].issues.join(" ")).toContain("unverified source quote");
  });
  it("reports unsupported/corrupt/failed pages explicitly and never logs source bytes or raw errors",async()=>{
    const spy=vi.spyOn(console,"warn");
    const unsupported=await extractPipBillLinesFromUpload({...input,fileName:"bad.docx",mimeType:"application/msword"});expect(unsupported.demandEvidence.coverage[0].status).toBe("unsupported");
    mocks.getInfo.mockRejectedValue(new Error("Synthetic PHI must not be logged"));const corrupt=await extractPipBillLinesFromUpload(input);expect(corrupt.demandEvidence.coverage[0].status).toBe("corrupt");expect(corrupt.warning).toContain("INCOMPLETE");expect(spy).not.toHaveBeenCalled();spy.mockRestore();
  });
  it("retains every character in bounded chunks and marks explicit huge packet limits",async()=>{
    const text=Array.from({length:1200},(_,i)=>`Synthetic text row ${i}\n`).join("");const chunks=splitMedicalPageText(text);expect(chunks.join("")).toBe(text);expect(chunks.every(c=>c.length<=12000)).toBe(true);
    mocks.getInfo.mockResolvedValue({total:MEDICAL_MAX_PAGES+1});mocks.getText.mockResolvedValue({pages:[]});mocks.getScreenshot.mockRejectedValue(new Error("synthetic render unavailable"));
    const result=await extractPipBillLinesFromUpload(input);expect(result.demandEvidence.pages).toHaveLength(MEDICAL_MAX_PAGES);expect(result.warning).toContain("1000/1001");expect(medicalEvidenceIsIncomplete(result.demandEvidence)).toBe(true);
  });
  it("detects conflicting patient identities across separate source files",async()=>{
    const first=await extractPipBillLinesFromUpload(input);
    mocks.invokeLLM.mockImplementation(async(req:any)=>req.outputSchema.name==="medical_page_transcription"?response({text:pageText(1).replace("Synthetic Person","Different Patient"),legibility:"readable",issues:[]}):response({lines:[],patientNames:["Different Patient"],issues:[]}));
    const second=await extractPipBillLinesFromUpload({...input,fileName:"other.pdf"});expect(mergeMedicalEvidencePackets([first.demandEvidence,second.demandEvidence]).issues.join(" ")).toContain("Different patient");
  });
});
