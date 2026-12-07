import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const source = readFileSync(resolve(process.cwd(), "client/src/components/PipBillReviewWorkflow.tsx"), "utf8");
const letter = readFileSync(resolve(process.cwd(), "client/src/lib/pipPaymentLetter.ts"), "utf8");
const tables = readFileSync(resolve(process.cwd(), "client/src/lib/pipReviewDocuments.ts"), "utf8");

describe("PIP Bill Review three-document contract", () => {
  it("uses active/preview identity and always builds the three core drafts, with optional extras separately", () => {
    expect(source).toContain("const { impersonating } = useImpersonation()");
    expect(source).toContain("impersonating.name"); expect(source).toContain("effectiveHandler.name");
    expect(source).toContain('const kinds: PdfKind[] = ["payment", "pip-log", "provider-eor"]');
    expect(source).toContain("Download all 3 (ZIP)"); expect(source).toContain("canGenerateExhaustion");
    expect(source).toContain("Additional outputs"); expect(letter).toContain("input.addLetterhead(doc)");
    expect(letter).toContain("Remaining after this review");
  });
  it("uses the private in-memory extraction route and retains feedback and manual review", () => {
    expect(source).toContain('fetch("/api/pip-bill-review/extract", { method: "POST", body })');
    expect(source).toContain("Files are analyzed in memory and are not saved to document storage.");
    expect(source).toContain('role="status"'); expect(source).toContain("reviewPipBills({ state, locality");
  });
  it("keeps blob previews live and moves real layout into reusable complete renderers", () => {
    expect(source).toContain("previewUrls.current.forEach"); expect(source).toContain("<DocgenPdfPreview key={value.url}");
    expect(source).toContain("renderPipEor(input"); expect(source).toContain("renderPipLog(input)");
    expect(tables).toContain("INTERNAL REVIEW"); expect(tables).toContain("not for external distribution");
    expect(letter).toContain("no payment has been issued or transmitted by this workspace");
  });
});
