import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const docker = readFileSync("Dockerfile", "utf8");
const python = process.env.ESTIMATE_HEADER_PYTHON || "python3";
const env = { ...process.env, DATABASE_URL: "", DRIZZLE_DATABASE_URL: "", TEST_DATABASE_URL: "", MYSQL_URL: "", TIDB_DATABASE_URL: "", DB_URL: "" };

describe("Header Swap dedicated native runtime", () => {
  it("pins an isolated upstream binding and selects it only through the existing Header override", () => {
    expect(docker).toContain("python3 -m venv /opt/estimate-header-python");
    expect(docker).toContain("/opt/estimate-header-python/bin/python -m pip install --no-cache-dir PyMuPDF==1.26.7");
    expect(docker).toContain("ENV ESTIMATE_HEADER_PYTHON=/opt/estimate-header-python/bin/python");
    expect(docker).not.toMatch(/ENV\s+(?:PATH|PYTHONPATH|PYTHONHOME)=/);
    expect(docker).toContain("python3-fitz python3-venv");
  });

  it("checks the actual native annotation/redaction operation at image build time", () => {
    expect(docker).toContain('assert fitz.VersionBind == "1.26.7"');
    expect(docker).toContain("page.add_redact_annot(fitz.Rect(0, 0, 10, 10), fill=(1, 1, 1), cross_out=False)");
    expect(docker).toContain("page.apply_redactions(images=1, graphics=1)");
    const code = "import fitz; d=fitz.open(); p=d.new_page(); p.insert_text((50,50),'REMOVE'); p.add_redact_annot(fitz.Rect(40,30,150,60),fill=(1,1,1),cross_out=False); p.apply_redactions(images=1,graphics=1); assert 'REMOVE' not in p.get_text(); print('native-redaction-ok')";
    expect(execFileSync(python, ["-c", code], { env, encoding: "utf8", timeout: 15_000 })).toBe("native-redaction-ok\n");
  });
});
