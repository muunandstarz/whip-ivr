import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import {
  AVOW_TYPED_SIGNATURE_CLASS_NAME,
  AVOW_TYPED_SIGNATURE_FONT_FAMILY,
  AVOW_TYPED_SIGNATURE_FONT_URL,
} from "./avowTypedSignature";

describe("local typed signature face", () => {
  it("exposes the shared local family and scoped class without remote fonts", () => {
    expect(AVOW_TYPED_SIGNATURE_FONT_FAMILY).toBe('"Avow Allura", cursive');
    expect(AVOW_TYPED_SIGNATURE_CLASS_NAME).toBe("avow-typed-signature");
    expect(AVOW_TYPED_SIGNATURE_FONT_URL).toBe(
      "/fonts/allura/Allura-Regular.ttf"
    );
    const css = readFileSync(
      new URL("./avowTypedSignature.css", import.meta.url),
      "utf8"
    );
    expect(css).toContain("@font-face");
    expect(css).toContain('font-family: "Avow Allura"');
    expect(css).toContain(AVOW_TYPED_SIGNATURE_FONT_URL);
    expect(css).toContain("font-synthesis: none");
    expect(css.replace(/\s+/g, " ")).toContain('"kern" 0, "liga" 0, "clig" 0, "calt" 0');
    expect(css).not.toMatch(/https?:|@import|local\(/);
  });
  it("bundles an unmodified legible script face with its complete embedding license", () => {
    const bytes = readFileSync(
      new URL(
        "../../../public/fonts/allura/Allura-Regular.ttf",
        import.meta.url
      )
    );
    const face = fontkit.create(bytes);
    expect(face.postscriptName).toBe("Allura-Regular");
    expect(face.characterSet.length).toBeGreaterThan(500);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      "9c142b2e515832c0dfc4ff8b8ea18f40314943bf937b72e2b23c4661bac14cc6"
    );
    const license = readFileSync(
      new URL("../../../public/fonts/allura/OFL.txt", import.meta.url),
      "utf8"
    );
    expect(license).toContain("Copyright 2010 The Allura Project Authors");
    expect(license).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(license).toContain("embed, modify");
    expect(license).toContain("DISCLAIMER");
    expect(license.length).toBeGreaterThan(4400);
  });
});
