import { describe, expect, it } from "vitest";
import { companyGoogleError, getCompanyGoogleLoginUrl } from "./avowGoogle";

describe("company Google authentication URLs", () => {
  it("uses the fixed canonical URL and safe 43-character base64url join token", () => {
    const token = "a-b_" + "c".repeat(39);
    expect(getCompanyGoogleLoginUrl(token)).toBe(
      `https://whipclaimsivr.com/api/avowprint/google/start?joinToken=${token}`
    );
    expect(getCompanyGoogleLoginUrl("a".repeat(42))).toBe(
      "https://whipclaimsivr.com/api/avowprint/google/start"
    );
    expect(getCompanyGoogleLoginUrl("https://evil.test/?x=1")).toBe(
      "https://whipclaimsivr.com/api/avowprint/google/start"
    );
  });

  it("maps only known errors and never reflects raw query text", () => {
    expect(companyGoogleError("?googleError=denied")).toContain("cancelled");
    expect(companyGoogleError("?googleError=link_required")).toContain("existing AvowPrint account");
    expect(companyGoogleError("?googleError=%3Cscript%3Ealert(1)%3C%2Fscript%3E")).toBeNull();
  });
});
