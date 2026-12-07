import { restoreBeforePulseLessonImages, restoreBeforePulseImageAudit } from "./trainingAcademy/owner-pulse-images.mjs";
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ACADEMY_MODULES } from '../shared/trainingAcademy';
import { academySummary, requireAcademyRun } from './trainingAcademy';
import type { TrainingAcademyRun } from '../drizzle/trainingSchema';
import {
 DOCUMENT_AUTHORITY_IDS, applyDocumentAuthority, validateDocumentAuthorityInventory,
 restoreBeforeDocumentAuthority, restoreBeforeDocumentAuthorityHtml,
} from './trainingAcademy/owner-document-authority.mjs';

const root = path.join(process.cwd(), 'server/trainingAcademy');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const hash = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const objectHash = (value: unknown) => hash(JSON.stringify(value));
const layer = JSON.parse(read('owner-document-authority.json'));
const audit = JSON.parse(read('source-audit.json'));
const reviewFor = (id: string) => layer.modules.find((m: any) => m.id === id);
const html = (id: string) => read('modules/' + id + '.html');
const records = (source: string) => JSON.parse(source.match(/const M=(.*);\n/)![1]);
const lesson = (id: string) => records(html(id)).find((m: any) => m.id === id);
const taught = (id: string) => JSON.stringify(lesson(id));

function beforeAudit(row: any) {
  row = restoreBeforePulseImageAudit(row);
 const review = reviewFor(row.id);
 if (!review) return row;
 const { documentAuthorityPreviousVersion, documentAuthorityBaseSourceSha256, documentAuthorityBaseRenderedSha256, documentAuthorityVersionPolicy, documentAuthorityReviewedOn, documentAuthorityChangeCount, ...rest } = row;
 return { ...rest, reviewedSourceSha256: review.baseSourceSha256, renderedSha256: review.baseRenderedSha256, version: review.previousVersion };
}
function fixture() {
 const source = 'const M=[ { "id" : "other", "blocks" : [{"p":"raw unchanged"}] }, {"id":"o-driveplus","blocks":[{"p":"old advice"}]}];\nconst SINGLE={"id":"o-driveplus"};\n';
 const rendered = 'rendered pre-correction';
 const review = { id: 'o-driveplus', versionPolicy: 'material', previousVersion: hash(source), baseSourceSha256: hash(source), baseRenderedSha256: hash(rendered), sourceEvidence: ['owner correction'], changes: [{ path: ['blocks', 0, 'p'], before: 'old advice', after: 'recorded Whip values', reason: 'no member reconfirmation' }] };
 const item = { id: review.id, file: review.id + '.html' };
 const apply = (override: any = review, input = source, rendering = rendered, version = review.previousVersion) => applyDocumentAuthority(input, rendering, version, item, override);
 return { source, rendered, review, item, apply };
}

describe('bounded December 4 Whip-produced DrivePlus record authority', () => {
 it('has exactly eight fixed material targets and twelve learner text leaves; immutable historical contracts stay exact', () => {
  expect(() => validateDocumentAuthorityInventory(layer)).not.toThrow();
  expect(layer.modules.map((m: any) => m.id)).toEqual(DOCUMENT_AUTHORITY_IDS);
  expect(layer.modules.map((m: any) => m.changes.length)).toEqual([1, 1, 1, 3, 1, 1, 1, 3]);
  expect(audit.filter((m: any) => m.documentAuthorityReviewedOn).map((m: any) => m.id)).toEqual(DOCUMENT_AUTHORITY_IDS);
  for (const [file, expected] of Object.entries({
   'README.source.md': '4a8ac75251c4e26d2203bdfcef6b37c10265aeb12af8c21f002b338d95f87afc',
   'manifest.source.json': '59abe894d77130a7d72a6c2a2f2354afcd7055ada6b2148c99f5100ff7ed2242',
   'asset-map.json': '0d0e484274fa45ddf7e86c5ed9740b1bdfe8ce3f2c4229614d04939a9fbeb4fa',
   'review-patches.json': 'a56d533938627cdfd0de22abf2912d4ed40c4ac3cef03843f7dbbc9650240797',
   'instruction-additions.json': 'c66e868e0f73c4b1e4b5f91eb0d78013485f72a7909ee01083293270b8bac928',
   'owner-review.json': '5311e0f733011198fc97aad98917e485bcd9c92461c2941c5e3fec7cad1b16ef',
   'source-guidance-baseline.json': '6ac0770d74dbd49b4e962ef5bec9f762c5fafe93cdaae037a5acd3b2d703f66e',
  })) expect(hash(read(file)), file).toBe(expected);
 });

 it('reverses only approved leaves to the independent aeb89053 aggregate hashes for all 36 HTML/catalog/audit rows', () => {
  expect(ACADEMY_MODULES).toHaveLength(36);
  const priorCatalog = ACADEMY_MODULES.map(m => reviewFor(m.id) ? { ...m, version: reviewFor(m.id).previousVersion } : m);
  expect(objectHash(priorCatalog)).toBe('a5e9e307a64c70b91c653485feb3a62d5d120595ba765bff7f9cedfc74f5d284');
  expect(objectHash(audit.map(beforeAudit))).toBe('70846dd58eb57aa78e865f8514c71e5a58f21c63ad52de6adfdb03c4e2dd0073');
  expect(objectHash(ACADEMY_MODULES.map(m => [m.id, hash(restoreBeforeDocumentAuthorityHtml(restoreBeforePulseLessonImages(html(m.id), m.id), reviewFor(m.id)))]))).toBe('a23aafe099db66702da3f3fbce11d62346b23fbb1c552cd2d76b0e6f990be38a');
  expect(ACADEMY_MODULES.reduce((sum, m) => sum + m.slides, 0)).toBe(330);
  expect(ACADEMY_MODULES.reduce((sum, m) => sum + m.quizTotal, 0)).toBe(60);
 });

 it.each(DOCUMENT_AUTHORITY_IDS)('%s changes only exact approved text, retaining all other blocks, quizzes, metadata, unselected records and shell bytes', (id: string) => {
  const review = reviewFor(id), current = html(id), prior = restoreBeforeDocumentAuthorityHtml(current, review);
  const currentLesson = lesson(id), priorLesson = restoreBeforeDocumentAuthority(currentLesson, review);
  expect(current.replace(JSON.stringify(currentLesson), '__SELECTED__')).toBe(prior.replace(JSON.stringify(priorLesson), '__SELECTED__'));
  expect(currentLesson.blocks.length).toBe(priorLesson.blocks.length);
  expect(currentLesson.blocks.filter((b: any) => b.quiz)).toEqual(priorLesson.blocks.filter((b: any) => b.quiz));
  expect(records(current).filter((m: any) => m.id !== id)).toEqual(records(prior).filter((m: any) => m.id !== id));
  const row = audit.find((m: any) => m.id === id), catalog = ACADEMY_MODULES.find(m => m.id === id)!;
  expect(row).toMatchObject({ documentAuthorityPreviousVersion: review.previousVersion, documentAuthorityBaseSourceSha256: review.baseSourceSha256, documentAuthorityBaseRenderedSha256: review.baseRenderedSha256, documentAuthorityVersionPolicy: 'material', documentAuthorityReviewedOn: '2026-12-04', documentAuthorityChangeCount: review.changes.length });
  expect(row.renderedSha256).toBe(hash(current));
  expect(row.version).toBe(row.reviewedSourceSha256);
  expect(catalog.version).toBe(row.version);
  expect(catalog.version).not.toBe(review.previousVersion);
  expect(taught(id)).toContain('Whip produces the documents listed in DrivePlus, and those documents are correct');
  expect(taught(id)).toContain('Use the recorded information directly. You do not need to ask the member to confirm it.');
 });

 it('contains no old member-address/document reconfirmation advice in any current selected lesson', () => {
  for (const m of ACADEMY_MODULES) expect(taught(m.id), m.id).not.toMatch(/confirm the current mailing address with the member|record the verified source\/date|Check the member agreement in DrivePlus AND proof of insurance|For a source conflict, write the two values\/records|route a missing or conflicting agreement, VIN or coverage record/i);
  const drive = taught('o-driveplus'), klutch = taught('f-klutch');
  for (const phrase of ['Customer tab or Drivers page', 'Rental History', '17-character VIN', 'a later re-signed agreement is not automatically retrospective', 'keep historical addresses tied to their original records']) expect(drive, phrase).toContain(phrase);
  for (const phrase of ['full VIN', 'correct rental', 'recorded dates and elections to the date of loss', 'Never overwrite a historical address', 'verified original start from the applicable approved source', 'Lease terminated', "Morgan's owner-only sign-off", 'CREATED_NOT_SENT']) expect(klutch, phrase).toContain(phrase);
 });

 it('preserves coverage/legal qualifications and external medical, claimant, payment, lien and carrier-source rules', () => {
  const coverage = taught('o-coverage');
  for (const phrase of ['External personal-insurance proof must still be assessed for the loss-date term', 'Apply the relevant policy, endorsements and legal rules separately', 'does not change f-klutch or grant issuance/delivery authority', 'non-waivable legal obligations', 'Finishing a checklist does not itself authorize a denial']) expect(coverage, phrase).toContain(phrase);
  expect(taught('i-investigate')).toContain("The claimant's actual medical records, itemized bills, EOB/payment evidence and lien-source confirmation");
  expect(taught('i-investigate')).toContain('Claims evidence review is not a diagnosis or clinical confirmation of injury');
  expect(taught('i-settle')).toContain('Never use a number from the message that sent the instructions');
  expect(taught('i-docs')).toContain('Medical records, itemized bills, EOB/payment records and independent lien-source confirmation');
  expect(taught('p-estimates')).toContain('do not substitute its VIN for the claimant vehicle');
  expect(taught('o-tnc')).toContain('a member insurance card is not a TNC response');
  expect(taught('o-members')).toContain('up to two times per year, and only while the member is in good standing');
 });

 it('requires current-version attempts for only the affected old versions without mutating prior scores/history', () => {
  const rows: TrainingAcademyRun[] = ACADEMY_MODULES.map((m, i) => ({ attemptId: 'pre-authority-' + i, userId: 41, moduleId: m.id, version: reviewFor(m.id)?.previousVersion ?? m.version, slides: m.slides, quizTotal: m.quizTotal, slide: m.slides, correct: m.quizTotal, total: m.quizTotal, passed: true, startedAt: 100, expiresAt: 1000, completedAt: 200, updatedAt: 200 }));
  const before = JSON.stringify(rows);
  expect(academySummary(rows).completed).toBe(28);
  for (const row of rows) {
   if (reviewFor(row.moduleId)) expect(() => requireAcademyRun(row, 41, 300)).toThrow('This module version has changed');
   else expect(() => requireAcademyRun(row, 41, 300)).not.toThrow();
  }
  expect(JSON.stringify(rows)).toBe(before);
 });
});

describe('owner document authority fail-closed text guard', () => {
 it('is deterministic, preserves raw unselected bytes and cannot apply cumulatively', () => {
  const f = fixture(), output = f.apply();
  expect(output).toBe(f.source.replace('old advice', 'recorded Whip values'));
  expect(f.apply()).toBe(output);
  expect(() => f.apply(f.review, output)).toThrow('fingerprint changed');
 });
 it('rejects stale source, rendered and previous-version fingerprints before changing text', () => {
  const f = fixture();
  expect(() => f.apply({ ...f.review, baseSourceSha256: 'f'.repeat(64) })).toThrow('fingerprint changed');
  expect(() => f.apply(f.review, f.source, 'stale')).toThrow('base rendered fingerprint changed');
  expect(() => f.apply(f.review, f.source, f.rendered, 'stale')).toThrow('previous version changed');
 });
 it('rejects wrong SINGLE, stale leaves, duplicate paths, unsafe paths and non-text replacement', () => {
  const f = fixture(), change = f.review.changes[0];
  expect(() => f.apply({ ...f.review, changes: [{ ...change, before: 'stale' }] })).toThrow('target changed');
  expect(() => f.apply({ ...f.review, changes: [change, change] })).toThrow('duplicate path');
  for (const path of [['__proto__', 'p'], ['blocks', 0, 'quiz', 'items', 0, 'q'], ['blocks', 0, 'note', 'tone'], ['blocks', 0, 'p', 'constructor'], ['blocks', -1, 'p'], ['blocks']]) expect(() => f.apply({ ...f.review, changes: [{ ...change, path }] })).toThrow('unsupported learner text path');
  for (const after of ['', {}, [], change.before]) expect(() => f.apply({ ...f.review, changes: [{ ...change, after }] })).toThrow('actual text correction');
  const wrong = f.source.replace('SINGLE={"id":"o-driveplus"}', 'SINGLE={"id":"other"}');
  expect(() => f.apply({ ...f.review, baseSourceSha256: hash(wrong) }, wrong)).toThrow('SINGLE mismatch');
 });
 it('rejects wider inventories and all additions/CSS/JavaScript/configurable behavior', () => {
  const f = fixture();
  for (const key of ['additions', 'css', 'javascript', 'keyboard']) expect(() => f.apply({ ...f.review, [key]: 'not content' })).toThrow('invalid text-only review');
  for (const modules of [layer.modules.slice(1), [...layer.modules].reverse(), [...layer.modules, layer.modules[0]]]) expect(() => validateDocumentAuthorityInventory({ ...layer, modules })).toThrow('invalid inventory');
  expect(() => f.apply({ ...f.review, versionPolicy: 'compatible' })).toThrow('invalid text-only review');
 });
 it('refuses historical reversal if a leaf or unrelated rendered byte drifted', () => {
  const review = reviewFor('o-driveplus');
  expect(() => restoreBeforeDocumentAuthorityHtml(html('o-driveplus') + 'drift', review)).toThrow('reverse rendered fingerprint changed');
  const changed = structuredClone(lesson('o-driveplus'));
  changed.blocks[5].p = 'changed';
  expect(() => restoreBeforeDocumentAuthority(changed, review)).toThrow('reverse target changed');
 });
});
