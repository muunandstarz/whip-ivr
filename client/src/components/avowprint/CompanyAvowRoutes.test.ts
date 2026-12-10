import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
const workspace = readFileSync(
  new URL("../../pages/AvowWorkspace.tsx", import.meta.url),
  "utf8"
);
describe("company route and provider isolation", () => {
  it("keeps the public signer branch first and company routes ahead of the legacy dynamic route", () => {
    expect(app.indexOf('if (location === "/avowprint/sign")')).toBeLessThan(
      app.indexOf('if (location === "/avowprint/join"')
    );
    expect(app.indexOf('<Route path="/avowprint/workspace/:id"')).toBeLessThan(
      app.indexOf('<Route path="/avowprint/:id"')
    );
    expect(app.indexOf('<Route path="/avowprint/join"')).toBeLessThan(
      app.indexOf('<Route path="/avowprint/:id"')
    );
  });
  it("never mounts Claims and softphone providers in the isolated company branch", () => {
    const isolated = app.slice(
      app.indexOf('if (location === "/avowprint/join"'),
      app.indexOf("<CompanyApplicationAccess>")
    );
    expect(isolated).not.toContain("<ImpersonationProvider>");
    expect(isolated).not.toContain("<SoftphoneProvider>");
    expect(isolated).not.toContain("<AppInner />");
    expect(isolated).not.toContain("PolicyLookupTooltip");
    expect(app.indexOf("<CompanyApplicationAccess>")).toBeLessThan(
      app.indexOf("<ImpersonationProvider>")
    );
  });
  it("uses native global role rather than workspace administration for seal controls", () => {
    expect(workspace).toContain('nativeAdmin={access.nativeAdmin}');
    expect(workspace).not.toContain('nativeAdmin={access.role === "admin"}');
    expect(workspace).not.toContain("localStorage");
    expect(workspace).not.toContain("console.log");
  });
  it("gates sender readiness to a verified strict administrator members area", () => {
    expect(workspace.replace(/\s+/g, " ")).toContain("enabled: area === \"members\" && me.isFetchedAfterMount && me.data?.authorized === true && (me.data.owner || me.data.role === \"admin\")");
  });
});
