import { afterEach, describe, expect, it, vi } from "vitest";
import { assertAvowSameOrigin } from "./avowprintApi";
import { assertAvowNativeOrigin } from "./avowprintSigningService";

const company = "https://avowprint.drivewhip.com";
const old = "https://whipclaimsivr.com";
const upload = (origin: string) => ({ protocol: "http", headers: { origin, host: "internal-service:3000", "sec-fetch-site": "same-origin" } });
afterEach(() => vi.unstubAllEnvs());
function defaults() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", undefined);
  vi.stubEnv("PUBLIC_APP_URL", undefined);
}

describe("approved company AvowPrint origin", () => {
  it.each([company, old])("retains %s in upload and native mutation default policy", origin => {
    defaults();
    expect(() => assertAvowSameOrigin(upload(origin))).not.toThrow();
    expect(() => assertAvowNativeOrigin(upload(origin).headers)).not.toThrow();
  });
  it.each([
    "http://avowprint.drivewhip.com", "https://avowprint.drivewhip.com.",
    "https://avowprint.drivewhip.com.attacker.invalid", "https://www.avowprint.drivewhip.com",
    "https://avowprint.drivewhip.com:8443", "https://avowprint.drivewhip.com/",
    "https://AVOWPRINT.drivewhip.com", "https://avowprint-drivewhip.com",
    "https://avowprint.drivewhip.com@attacker.invalid", "https://avowprint.drivewhip.page",
  ])("rejects unapproved origin %s", origin => {
    defaults();
    expect(() => assertAvowSameOrigin(upload(origin))).toThrow();
    expect(() => assertAvowNativeOrigin(upload(origin).headers)).toThrow();
  });
  it("never merges the new hostname into explicit origin overrides", () => {
    defaults(); vi.stubEnv("AVOWPRINT_PUBLIC_ORIGIN", old);
    expect(() => assertAvowSameOrigin(upload(old))).not.toThrow();
    expect(() => assertAvowNativeOrigin(upload(old).headers)).not.toThrow();
    expect(() => assertAvowSameOrigin(upload(company))).toThrow();
    expect(() => assertAvowNativeOrigin(upload(company).headers)).toThrow();
  });
  it("rejects cross-site company requests despite an approved origin", () => {
    defaults();
    const req = upload(company); req.headers["sec-fetch-site"] = "cross-site";
    expect(() => assertAvowSameOrigin(req)).toThrow();
    expect(() => assertAvowNativeOrigin(req.headers)).toThrow();
  });
});
