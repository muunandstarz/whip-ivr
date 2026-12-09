import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { claimsDeskGroups, referenceResources } from "@shared/claimsDeskNavigation";

const root = resolve(__dirname, "../../../..");
const source = readFileSync(resolve(root, "client/src/pages/kb/MarketsAndPolicy.tsx"), "utf8");
const appSource = readFileSync(resolve(root, "client/src/App.tsx"), "utf8");
const navSource = readFileSync(resolve(root, "client/src/components/WhipLayout.tsx"), "utf8");

describe("Total Recon repair workspace", () => {
  it("retains the direct Total Recon route, discovers it in Reference Hub only, and keeps it out of the sidebar", () => {
    expect(appSource).toContain('<Route path="/kb/total-recon" component={MarketsAndPolicy} />');
    expect(appSource).toContain('const MarketsAndPolicy = lazy(() => import("./pages/kb/MarketsAndPolicy"));');
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const sidebar = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      const resources = referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href);
      expect(sidebar).not.toContain("/kb/total-recon");
      expect(resources).toContain("/kb/total-recon");
    }
    expect(navSource).toContain('<ClaimsDeskSidebar');
    expect(navSource).not.toMatch(/href[:=]\s*["']\/kb\/total-recon/);
  });

  it("opens the direct route on the repair tab and renders the claimant pitch and finder", () => {
    expect(source).toContain('const totalReconEntry = isTotalReconResourceRoute(location)');
    expect(source).toMatch(/totalReconEntry\s*\? "repair"\s*: "directory"/);
    expect(source).toContain('<TotalReconRepairGuide />');
    expect(source).toContain('Find nearest Total Recon shop');
    expect(source).toContain('Scheduling & claim-file safeguards');
  });

  it("includes a flexible claimant follow-up with contact context, location details, timeline, and rental safeguards", () => {
    expect(source).toContain('Total Recon repair follow-up');
    expect(source).toContain('Total Recon location details:');
    expect(source).toContain('Phone: ${nearestShop.phone}');
    expect(source).toContain('within 24–48 hours');
    expect(source).toContain('Claimant needs a rental');
    expect(source).toContain('Confirmed comprehensive and collision coverage on dec page');
    expect(source).toContain('Discussed Total Recon as an option');
    expect(source).toContain('Referred to Total Recon');
    expect(source).toContain('Left voicemail / follow-up');
    expect(source).toMatch(/Location or appointment details to include/);
    expect(source).not.toContain('We have accepted liability for the damage');
  });

  it("uses the shared responsive resource frame inside the existing Whip shell", () => {
    expect(source).toContain('import ResourcePageFrame from "@/components/ResourcePageFrame"');
    expect(source).toContain('<ResourcePageFrame');
    expect(source).toContain('px-3 sm:px-4 lg:px-5 xl:px-6');
    expect(source.match(/<WhipLayout>/g)).toHaveLength(1);
    expect(source).not.toContain('max-w-5xl mx-auto p-6 space-y-6');
  });

  it("lists only Total Recon repair locations and no unsupported repair partners", () => {
    expect(source).not.toContain('Other listed repair partners');
    expect(source).not.toContain('const REPAIR_SHOPS =');
  });
});
