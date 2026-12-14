import { describe, expect, it } from "vitest";
import { isPublicAvowSigningPathname } from "@shared/avowPublicSigningPath";

export const invalidSigningPaths = [
  "/avowprint/sign/child", "/avowprint/sign/child/", "/avowprint/sign-extra",
  "/avowprint/signature", "/avowprint/sign//", "//avowprint/sign",
  "/avowprint//sign", "/Avowprint/sign", "/avowprint/Sign", "/AVOWPRINT/SIGN/",
  "/avowprint/%73ign", "/%61vowprint/sign", "/avowprint/sign%2f",
  "/avowprint%2fsign", "/avowprint/sign/%2e%2e", "/avowprint/sign\\child",
];

describe("raw public signer pathname policy", () => {
  it.each(["/avowprint/sign", "/avowprint/sign/"])("supports only the intentional page %s", pathname => {
    expect(isPublicAvowSigningPathname(pathname)).toBe(true);
  });
  it.each([...invalidSigningPaths, "", "/", "/avowprint", "/avowprint/workspace",
    "/avowprint/sign?token=private", "/avowprint/sign#token=private", "https://avowprint.drivewhip.com/avowprint/sign"])("does not decode, normalize or broadly admit %s", pathname => {
    expect(isPublicAvowSigningPathname(pathname)).toBe(false);
  });
});
