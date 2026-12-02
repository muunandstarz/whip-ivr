import { describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
const mocks=vi.hoisted(()=>({invokeLLM:vi.fn()}));
vi.mock("./_core/llm",()=>mocks);
import {extractPipBillLinesFromUpload} from "./pipBillExtraction";
const response=(value:unknown)=>({choices:[{message:{content:JSON.stringify(value)},finish_reason:"stop"}]});
describe("real PDF parser and memory renderer with synthetic originals only",()=>{
  it("renders all 15 original pages, including scan-only tail page, with no disk or external model calls",async()=>{
    const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);
    for(let page=1;page<=14;page++) { const p=pdf.addPage([250,200]);p.drawText(`Synthetic page ${page}`,{x:20,y:150,size:12,font}); }
    // Small synthetic image page ensures non-text page still goes through visual transcription.
    const png=await pdf.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=","base64"));
    pdf.addPage([250,200]).drawImage(png,{x:20,y:20,width:150,height:150});
    let pages=0;mocks.invokeLLM.mockImplementation(async(req:any)=>{
      if(req.outputSchema.name==="medical_page_transcription") {pages++;expect(req.messages[1].content[1].image_url.url).toMatch(/^data:image/);return response({text:pages<15?`Synthetic page ${pages}`:"Synthetic scan-only page, no bill",legibility:"readable",issues:[]});}
      return response({lines:[],patientNames:[],issues:[]});
    });
    const result=await extractPipBillLinesFromUpload({bytes:Buffer.from(await pdf.save()),fileName:"synthetic-15-page.pdf",mimeType:"application/pdf",state:"MD"});
    expect(pages).toBe(15);expect(result.demandEvidence.pages).toHaveLength(15);expect(result.demandEvidence.pages[14]).toMatchObject({page:15,method:"visual",status:"read"});expect(result.demandEvidence.coverage[0].totalPages).toBe(15);expect(result.demandEvidence.pages[0].text).toContain("Synthetic page 1");
  },30000);
});
