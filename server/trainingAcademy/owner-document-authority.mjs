import { applyOwnerReview } from './owner-review.mjs';
import { sourceHash } from './source-guidance.mjs';
import ts from 'typescript';

export const DOCUMENT_AUTHORITY_IDS = ['o-members', 'o-coverage', 'o-systems', 'o-driveplus', 'o-notes', 'i-coverage', 'i-snapsheet', 'f-klutch'];
const fail = reason => { throw Error('Owner document authority: ' + reason); };
const exactKeys = (value, allowed) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));
const index = key => Number.isSafeInteger(key) && key >= 0;
const learnerTextPath = path => Array.isArray(path) && path[0] === 'blocks' && index(path[1]) && (
 (path.length === 3 && path[2] === 'p') ||
 (path.length === 4 && path[2] === 'note' && ['title', 'text'].includes(path[3])) ||
 (path.length === 6 && path[2] === 'table' && path[3] === 'rows' && index(path[4]) && index(path[5])) ||
 (path.length === 5 && path[2] === 'flow' && index(path[3]) && ['t', 'd'].includes(path[4]))
);

function validateReview(review) {
 if (!exactKeys(review, ['id', 'versionPolicy', 'previousVersion', 'baseSourceSha256', 'baseRenderedSha256', 'sourceEvidence', 'changes']) || review.versionPolicy !== 'material' || ![review.previousVersion, review.baseSourceSha256, review.baseRenderedSha256].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) || !Array.isArray(review.sourceEvidence) || !review.sourceEvidence.length || !review.sourceEvidence.every(value => typeof value === 'string' && value.length) || !Array.isArray(review.changes) || !review.changes.length) fail('invalid text-only review ' + review.id);
 for (const change of review.changes) {
  if (!exactKeys(change, ['path', 'before', 'after', 'reason']) || !learnerTextPath(change.path) || typeof change.reason !== 'string' || !change.reason.length) fail('unsupported learner text path ' + review.id);
 }
}

/** A fixed, text-only follow-up; historical review/insertion/owner manifests stay immutable. */
export function validateDocumentAuthorityInventory(layer) {
 if (!exactKeys(layer, ['schemaVersion', 'reviewedOn', 'source', 'modules']) || layer.schemaVersion !== 1 || layer.reviewedOn !== '2026-12-04' || !Array.isArray(layer.modules) || layer.modules.map(m => m.id).join(',') !== DOCUMENT_AUTHORITY_IDS.join(',')) fail('invalid inventory');
 for (const review of layer.modules) validateReview(review);
}

/** Validate pre-follow-up source/version/rendering, then change only exact approved string leaves. */
export function applyDocumentAuthority(source, rendered, previousVersion, item, review) {
 if (!DOCUMENT_AUTHORITY_IDS.includes(item.id) || review.id !== item.id) fail('invalid target');
 validateReview(review);
 if (review.previousVersion !== previousVersion) fail('previous version changed ' + item.id);
 if (review.baseRenderedSha256 !== sourceHash(rendered)) fail('base rendered fingerprint changed ' + item.id);
 return applyOwnerReview(source, item, review);
}

/** Exact reversal for historical baseline assertions, not an alternative generation path. */
export function restoreBeforeDocumentAuthority(lesson, review) {
 const restored = structuredClone(lesson);
 if (!review) return restored;
 if (restored.id !== review.id) fail('reverse target mismatch');
 for (const change of [...review.changes].reverse()) {
  let node = restored;
  for (const key of change.path.slice(0, -1)) {
   if (!node || !Object.hasOwn(node, key)) fail('reverse missing path');
   node = node[key];
  }
  const key = change.path.at(-1);
  if (!node || !Object.hasOwn(node, key) || node[key] !== change.after) fail('reverse target changed ' + review.id);
  node[key] = change.before;
 }
 return restored;
}

/** Rebuild only the selected span and prove the exact pre-correction rendered hash. */
export function restoreBeforeDocumentAuthorityHtml(html, review) {
 if (!review) return html;
 const match = html.match(/const M=(.*);\n/);
 if (!match) fail('reverse missing declaration');
 const declaration = 'const M=' + match[1] + ';';
 const ast = ts.createSourceFile(review.id + '.html', declaration, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
 const array = ast.statements[0].declarationList.declarations[0].initializer;
 const elements = array.elements.filter(node => JSON.parse(node.getText(ast)).id === review.id);
 if (elements.length !== 1) fail('reverse selected count');
 const element = elements[0];
 const lesson = restoreBeforeDocumentAuthority(JSON.parse(element.getText(ast)), review);
 const restored = declaration.slice(0, element.getStart(ast)) + JSON.stringify(lesson) + declaration.slice(element.getEnd());
 const result = html.replace(match[0], () => restored + '\n');
 if (sourceHash(result) !== review.baseRenderedSha256) fail('reverse rendered fingerprint changed ' + review.id);
 return result;
}
