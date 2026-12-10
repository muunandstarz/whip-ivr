import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.resetModules(); });
describe("task-local company development Preview", () => {
  it.each(["production", "test", "Development", "", undefined])("never consults a marker in mode %s", async mode => {
    vi.resetModules(); vi.stubEnv("NODE_ENV", mode);
    const marker = vi.spyOn(fs, "existsSync").mockReturnValue(true);
    const { isCompanyAvowDevelopmentPreview } = await import("./avowCompanyPreview");
    expect(isCompanyAvowDevelopmentPreview()).toBe(false);
    expect(marker).not.toHaveBeenCalled();
  });
  it("opts in only marked development, resolving from the repository rather than the working directory", async () => {
    vi.resetModules(); vi.stubEnv("NODE_ENV", "development");
    const marker = vi.spyOn(fs, "existsSync").mockReturnValue(true);
    const { COMPANY_PREVIEW_MARKER, isCompanyAvowDevelopmentPreview } = await import("./avowCompanyPreview");
    expect(isCompanyAvowDevelopmentPreview()).toBe(true);
    expect(marker).toHaveBeenCalledWith(fileURLToPath(new URL(`../../${COMPANY_PREVIEW_MARKER}`, import.meta.url)));
    marker.mockReturnValue(false);
    expect(isCompanyAvowDevelopmentPreview()).toBe(true);
    expect(marker).toHaveBeenCalledTimes(1);
  });
  it("leaves unmarked development tasks unchanged", async () => {
    vi.resetModules(); vi.stubEnv("NODE_ENV", "development");
    vi.spyOn(fs, "existsSync").mockReturnValue(false);
    const { isCompanyAvowDevelopmentPreview } = await import("./avowCompanyPreview");
    expect(isCompanyAvowDevelopmentPreview()).toBe(false);
  });
});
