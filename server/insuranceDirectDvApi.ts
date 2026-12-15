import type { Express } from "express";
import multer from "multer";
import { sdk } from "./_core/sdk";
import { analyzeInsuranceDirectDvUpload } from "./insuranceDirectDvAnalysis";
import { createInsuranceDirectDvReview } from "./db";
import { DV_REPORT_MAX_BYTES, DV_REPORT_ANALYSIS_TIMEOUT_MS, DV_REPORT_REVIEW_TIMEOUT_MS, DV_REPORT_TIMEOUT_MESSAGE, dvReportToDollarFacts } from "../shared/insuranceDirectDv";
import { withinDvDeadline } from "./insuranceDirectDvDeadline";

async function bounded<T>(operation: () => Promise<T>, milliseconds: number): Promise<T> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort("timeout"), milliseconds);
  try { return await withinDvDeadline(operation, control.signal); }
  finally { clearTimeout(timer); }
}

/** DV source PDFs/images are never passed to /api/upload/document or object storage. */
export function registerInsuranceDirectDvApi(app: Express): void {
  const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: DV_REPORT_MAX_BYTES, files: 1 } });
  app.post("/api/insurance-direct/dv-report/analyze", async (req, res) => {
    let user;
    try { user = await bounded(() => sdk.authenticateRequest(req).catch(() => null), 10_000); }
    catch { res.status(503).json({ error: "The sign-in check took too long. Your form is unchanged; retry reading after checking your sign-in." }); return; }
    if (!user) { res.status(401).json({ error: "Sign in to read a DV report." }); return; }
    memoryUpload.single("file")(req, res, async (uploadError) => {
      const control = new AbortController();
      const cancel = () => { if (!res.writableEnded) control.abort("cancelled"); };
      req.once?.("aborted", cancel); res.once?.("close", cancel);
      let timer: ReturnType<typeof setTimeout> | undefined;
      let phase: "analysis" | "review" = "analysis";
      try {
        if (uploadError) { res.status(400).json({ error: "Upload one PDF, PNG, JPG, or WEBP report, up to 50 MB." }); return; }
        if (!req.file) { res.status(400).json({ error: "Choose a DV report to read." }); return; }
        if (req.aborted || res.destroyed) { control.abort("cancelled"); return; }
        // A second transport bound protects this route even if a future analyzer fails to settle.
        timer = setTimeout(() => control.abort("timeout"), DV_REPORT_ANALYSIS_TIMEOUT_MS + 3_000);
        const result = await withinDvDeadline(() => analyzeInsuranceDirectDvUpload({ bytes: req.file!.buffer, fileName: req.file!.originalname, mimeType: req.file!.mimetype, signal: control.signal, isolatePdf: true }), control.signal);
        clearTimeout(timer); timer = undefined;
        const report = result.report ? dvReportToDollarFacts(result.report) : undefined;
        const claimNumber = (result.report?.ourClaimNumber || (result.report?.claimNumberRole === "our" ? result.report.claimNumber : String(req.body?.claimNumber || "")))
          .replace(/[\u0000-\u001f]/g, "").trim().slice(0, 96);
        // Release the source BEFORE waiting on the normalized-only review insert.
        req.file.buffer.fill(0);
        if (control.signal.aborted || res.destroyed) return;
        phase = "review";
        if (result.failure) console.warn("[InsuranceDirectDV] Automatic reading failed", JSON.stringify(result.failure));
        // Await exactly one bounded save. An uncertain insert is never automatically retried
        // or represented as a confirmed review ID; no source bytes enter this operation.
        const reviewId = await bounded(() => createInsuranceDirectDvReview({
          claimNumber, modelId: result.modelId, status: result.report ? "parsed" : "failed",
          reviewOutput: { report: report || null, currency: "USD", amountUnit: "dollars", warnings: result.warnings, error: result.error || "", ...(result.failure ? { failure: result.failure } : {}), handlerVerificationRequired: true },
          createdByUserId: user.id, createdByName: user.name,
        }), DV_REPORT_REVIEW_TIMEOUT_MS);
        if (control.signal.aborted || res.destroyed) return;
        res.status(result.report ? 200 : result.failure?.reason === "timeout" ? 504 : 422).json({ ...result, report, currency: "USD", amountUnit: "dollars", reviewId });
      } catch (error) {
        if (control.signal.aborted && control.signal.reason === "cancelled" || res.destroyed) return;
        if (phase === "review") res.status(503).json({ error: "The review save could not be confirmed. Your report is still attached and your entries are unchanged. Retry reading; no review was reported as saved.", failure: { stage: "review" } });
        else if (control.signal.aborted) res.status(504).json({ error: DV_REPORT_TIMEOUT_MESSAGE, failure: { stage: "analysis", reason: "timeout" } });
        else res.status(500).json({ error: "The DV report could not be read. Your form remains unchanged; retry with the attached completed report." });
      } finally {
        if (timer) clearTimeout(timer);
        req.removeListener?.("aborted", cancel); res.removeListener?.("close", cancel);
        req.file?.buffer.fill(0);
      }
    });
  });
}
