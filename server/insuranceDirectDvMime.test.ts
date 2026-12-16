import { describe, expect, it } from "vitest";
import { dvReportMimeType } from "../shared/insuranceDirectDv";

describe("DV report metadata routing, not content admission", () => {
  it.each(["", "application/octet-stream", "application/x-pdf", "APPLICATION/X-PDF; charset=binary"])("routes a PDF filename with browser type %j for server byte validation", type => {
    expect(dvReportMimeType("completed-appraisal.PDF", type)).toBe("application/pdf");
  });
  it.each(["application/pdf", "APPLICATION/PDF; charset=binary", "image/png", "image/jpeg", "image/webp"])("retains the supported explicit type %s", type => {
    expect(dvReportMimeType("source", type)).toBe(type.toLowerCase().split(";")[0]);
  });
  it.each(["text/plain", "text/html", "application/javascript", "application/msword", "image/gif"])("does not override explicit unsupported type %s using a .pdf filename", type => {
    expect(dvReportMimeType("appraisal.pdf", type)).toBe("");
  });
  it.each(["", "application/octet-stream", "application/x-pdf"])("requires a PDF filename before normalizing generic/alias type %j", type => {
    for (const name of ["appraisal", "appraisal.jpg", "appraisal.pdf.png", "appraisal.pdf.exe"]) expect(dvReportMimeType(name, type)).toBe("");
  });
});
