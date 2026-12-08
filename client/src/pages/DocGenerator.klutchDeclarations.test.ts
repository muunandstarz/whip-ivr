import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { claimsDeskGroups, referenceResources } from "@shared/claimsDeskNavigation";

const source = readFileSync(new URL("./DocGenerator.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const hub = readFileSync(new URL("./ReferenceHub.tsx", import.meta.url), "utf8");
const documentNavigation = readFileSync(new URL("../components/DocumentWorkspaceNavigation.tsx", import.meta.url), "utf8");
const sidebar = readFileSync(new URL("../components/ClaimsDeskSidebar.tsx", import.meta.url), "utf8");
const approvedTemplate = readFileSync(new URL("../../public/klutch-policy-declarations.html", import.meta.url), "utf8");
const coiSource = source.slice(source.indexOf('export function UnifiedCOITab'), source.indexOf('function KlutchDecPageTab'));

describe("Klutch declarations navigation", () => {
  it("groups Klutch policy documents under Document Generator and redirects legacy links to the retained route", () => {
    expect(source).not.toContain('{ id: "dec-page-whip", label: "Klutch — Dec Page"');
    expect(source).not.toContain('{ id: "klutch-policy-declarations", label: "Klutch — Policy Declarations (Approved)"');
    expect(source).not.toContain('{ id: "klutch-policy-documents", label: "Klutch Policy Documents"');
    expect(source).not.toContain('case "klutch-policy-documents": return <iframe');
    expect(source).toContain('navigate("/kb/klutch-policy-documents")');
    expect(source).toContain('"klutch-policy-declarations"');
    expect(source).toContain('return "klutch-policy-documents"');
    expect(app).toContain('<Route path="/kb/klutch-policy-documents" component={KlutchPolicyDocuments} />');
    expect(app).toContain('<Route path="/reference-hub" component={ResourceIndex} />');
    expect(hub).toContain('referenceResources({');
    expect(hub).toContain('href={match?.href ?? item.href}');
    expect(hub).toContain('aria-label="Document workspace location"');
    expect(hub).toContain('href="/doc-generator"');
    expect(hub).not.toContain('href="/kb/klutch-policy-documents"');
    expect(source.match(/<DocumentWorkspaceNavigation \/>/g)).toHaveLength(2);
    expect(documentNavigation).toContain('aria-label="Policy documents and certificates"');
    expect(documentNavigation).toContain('href="/kb/klutch-policy-documents"');
    expect(documentNavigation).toContain('Klutch Policy Documents');
    expect(sidebar).toContain('const documents = item.href === "/doc-generator";');
    expect(sidebar).toContain('{documents &&');
    expect(sidebar).toMatch(/<DocumentWorkspaceNavigation\s+sidebar\s+onNavigate=\{onNavigate\}\s*\/>/);
    for (const [admin, isImpersonating] of [[true, false], [true, true], [false, false]]) {
      const paths = claimsDeskGroups(admin, isImpersonating).flatMap(group => group.items).map(item => item.href);
      expect(paths).toContain("/doc-generator");
      expect(paths).not.toContain("/kb/klutch-policy-documents");
      expect(referenceResources({ authenticated: true, admin, isImpersonating }).map(item => item.href))
        .not.toContain("/kb/klutch-policy-documents");
    }
  });

  it("uses one COI date control and one Declarations issue/subscription date for the rental-expiration calculator", () => {
    expect(source).toContain('label="Date Issued / Subscription Start Date" id="coi-issue-start-date"');
    expect(source).toContain('label="Date Issued / Subscription Start Date" id="dp-eff"');
    expect(source).toContain('startDateStr: form.subscriptionStartDate');
    expect(source).toContain('startDateStr: form.effectiveDate');
    expect(source).not.toContain('certDate: new Date().toISOString().slice(0, 10)');
    expect(coiSource.includes('coiText(fmtDate(form.subscriptionStartDate), 9, "bold", "right")'), 'COI issue date must use the entered subscription date').toBe(true);
    expect(coiSource.includes('new Date().toLocaleDateString("en-US")'), 'COI must not substitute today for an unentered issue date').toBe(false);
  });

  it("identifies Klutch with NAIC 17966 in the COI and approved Declarations insurer fields", () => {
    expect(coiSource.includes('coiText("Klutch Risk Retention Group · NAIC 17966")'), 'Klutch COI insurer A retains the approved name and NAIC').toBe(true);
    expect(coiSource.includes('coiText("INSURER A: Maryland MVA / Self-Insured", 7.5)'), 'Original MetroCars COI retains its self-insured issuer identity').toBe(true);
    expect(source).toContain('doc.text(doc.splitTextToSize("Klutch Risk Retention Group · NAIC 17966", sideW - 6), sideX + 3, syi);');
  });

  it("uses the Nashville mailing address and no Bobby signature in Klutch COI and Dec Page PDFs", () => {
    expect(source).toContain("424 Church Street, Suite 800");
    expect(source).toContain("Nashville, Tennessee 37219");
    expect(source).not.toContain("CEO_SIG_B64");
    expect(source).not.toContain("Bobby Taheri");
    expect(source).not.toContain('doc.text("P.O. Box 10622, Rockville, MD 20849", rm, y + 11');
    expect(source).not.toContain('doc.text("(855) 906-5949  |  claims@drivewhip.com", rm, y + 16');
    expect(approvedTemplate).toContain("424 Church Street, Suite 800");
    expect(approvedTemplate).toContain("Nashville, Tennessee 37219");
    expect(approvedTemplate).not.toContain("Bobby Taheri");
    expect(approvedTemplate).not.toContain("(855) 906-5949");
  });
});
