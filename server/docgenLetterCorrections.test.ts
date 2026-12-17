import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Document Generator letter corrections', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'client/src/pages/DocGenerator.tsx'),
    'utf8'
  );

  it('limits statute-of-limitations content to the approved PD-only Failed Contact notice', () => {
    expect(source).toContain('function addFailedContactPdSolNotice');
    expect(source).toContain('applicable legal filing deadlines, including the statute of limitations');
    expect(source).toContain("addFailedContactPdSolNotice(doc, form.state, form.dateOfLoss)");
  });

  it('uses the dedicated driver field in Coverage Position while retaining the handler as signatory', () => {
    expect(source).toContain('driverName: "",');
    expect(source).toContain('Driver: ${form.driverName || "[Driver Name]"}');
    expect(source).toContain('<Field label="Driver Name" id="tnc-driver" value={form.driverName}');
    expect(source).toContain('${form.adjusterName || "[Adjuster Name]"}');
  });

  it('uses a North American date sentence and renders TNC carrier details only when supplied', () => {
    const tncPipTemplate = source.slice(source.indexOf('tnc_pip:'), source.indexOf('no_pip_state:'));
    expect(source).toContain('function formatNorthAmericanLetterDate');
    expect(tncPipTemplate).toContain('Our investigation confirms that on ${formatNorthAmericanLetterDate(f.dol)}');
    expect(source).toContain('Date of Loss: ${formatNorthAmericanLetterDate(dateOfLoss)}');
    expect(tncPipTemplate).toContain('fields: ["recipient", "claimant", "dol", "tnc", "period", "tnc_carrier", "tnc_claim", "adjuster"]');
    expect(tncPipTemplate).toContain('f.tnc_carrier && `TNC Insurance Carrier: ${f.tnc_carrier}`');
    expect(tncPipTemplate).toContain('f.tnc_claim && `Claim Number: ${f.tnc_claim}`');
    expect(tncPipTemplate).toContain('const carrierReferenceBlock = carrierReference');
    expect(tncPipTemplate).not.toContain('TNC Insurance Carrier: ${f.tnc_carrier || "[TNC Carrier Name]"}');
    expect(tncPipTemplate).not.toContain('Claim Number: ${f.tnc_claim || "[TNC Claim Number]"}');
    expect(source).not.toContain('Claim Number (if known):');
  });

  it('routes only the three standard releases through the source-approved form and renderer', () => {
    expect(source).toContain('<StandardReleaseTab kind="bi" PreviewPanel={PreviewPanel} HandlerSelect={HandlerSelect} />');
    expect(source).toContain('<StandardReleaseTab kind="pd" PreviewPanel={PreviewPanel} HandlerSelect={HandlerSelect} />');
    expect(source).toContain('<StandardReleaseTab kind="limited" PreviewPanel={PreviewPanel} HandlerSelect={HandlerSelect} />');
    const standard = fs.readFileSync(path.resolve(process.cwd(), 'client/src/components/StandardReleaseTab.tsx'), 'utf8');
    expect(standard).toContain('STANDARD_RELEASE_CAPACITY_ERROR');
    expect(standard).toContain('Add witness line');
    expect(standard).toContain('Add attorney line');
    expect(standard).not.toContain('writeReleaseText(');
    expect(standard).not.toContain('Parent/Guardian Signature:');
    expect(source).not.toContain('"Whip Claims Management / Metrocars Leasing Corp",\n  ].join("\\n");');
  });

  it('preserves the separate legacy Total Loss renderer and its claimant-completed signatures', () => {
    expect(source).toContain('doc.setTextColor(0, 0, 0);');
    expect(source).toContain('renderPair(printLabel, "Printed Name:");');
    expect(source).toContain('renderPair("Relationship to Minor:", "Witness Address:");');
    expect(source).toContain('renderPair(labelForSigner, "Witness Signature:");');
    expect(source).not.toContain('renderLine(printLabel, details.signerName);');
    expect(source).toContain('const bodyLineH = 4.05;');
    expect(source).toContain('const paragraphGap = 2.1;');
  });
});
