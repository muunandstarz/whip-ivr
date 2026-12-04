import ts from 'typescript';
import { sourceHash, validateInstructionBlock } from './source-guidance.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = (id, reason) => { throw Error('Owner review ' + id + ': ' + reason); };

/** The original two owner entries remain leaf-only; only Teams may add blocks. */
export function validateOwnerReviewInventory(reviews) {
 if (reviews?.schemaVersion !== 1 || !Array.isArray(reviews.modules) || reviews.modules.length !== 3 || reviews.modules.map(m => m.id).join(',') !== 'o-welcome,o-members,o-teams' || reviews.modules.slice(0, 2).some(m => m.additions !== undefined)) throw Error('Invalid owner-review inventory');
}

/** Apply approved leaves and optional native additions after the immutable historical layers. */
export function applyOwnerReview(source, item, review) {
 const id = item.id;
 if (review.id !== id || review.versionPolicy !== 'material') fail(id, 'invalid target');
 if (sourceHash(source) !== review.baseSourceSha256) fail(id, 'base source fingerprint changed');
 const matches = [...source.matchAll(/const M=(.*);\n/g)];
 const singles = [...source.matchAll(/const SINGLE=(.*);\n/g)];
 if (matches.length !== 1 || singles.length !== 1 || JSON.parse(singles[0][1]).id !== id) fail(id, 'SINGLE mismatch');
 const match = matches[0];
 const records = JSON.parse(match[1]);
 const selected = records.filter(record => record.id === id);
 if (selected.length !== 1) fail(id, 'expected exactly one selected record');
 const module = selected[0], paths = new Set();
 const originalBlocks = structuredClone(module.blocks);
 const additions = review.additions === undefined ? [] : review.additions;
 if (!Array.isArray(additions)) fail(id, 'invalid additions');
 if (review.additions !== undefined && !additions.length) fail(id, 'empty additions');
 if (!Array.isArray(review.changes) || (!review.changes.length && !additions.length)) fail(id, 'empty changes');
 const indices = new Set();
 // All anchors are pre-owner: validate before either leaf corrections or insertion.
 for (const group of additions) {
  const index = group?.afterBlockIndex;
  if (!Array.isArray(originalBlocks) || !Number.isSafeInteger(index) || index < 0 || index >= originalBlocks.length || indices.has(index)) fail(id, 'invalid or duplicate anchor index');
  indices.add(index);
  if (!same(originalBlocks[index], group.afterBlock) || sourceHash(JSON.stringify(originalBlocks[index])) !== group.anchorSha256) fail(id, 'anchor changed at block ' + index);
  if (!Array.isArray(group.blocks) || !group.blocks.length) fail(id, 'empty insertion group');
  for (const block of group.blocks) validateInstructionBlock(block, id);
 }
 for (const change of review.changes) {
  if (!Array.isArray(change.path) || !change.path.length || change.path.some(key => !((typeof key === 'string' && !['__proto__', 'prototype', 'constructor'].includes(key)) || (Number.isSafeInteger(key) && key >= 0)))) fail(id, 'invalid path');
  const signature = JSON.stringify(change.path);
  if (paths.has(signature)) fail(id, 'duplicate path');
  paths.add(signature);
  let node = module;
  for (const key of change.path.slice(0, -1)) {
   if (!node || !Object.hasOwn(node, key)) fail(id, 'missing path');
   node = node[key];
  }
  const key = change.path.at(-1);
  if (!node || !Object.hasOwn(node, key) || !same(node[key], change.before)) fail(id, 'target changed ' + change.path.join('.'));
  if (typeof change.before !== 'string' || typeof change.after !== 'string' || !change.after.length || change.before === change.after) fail(id, 'expected an actual text correction');
  node[key] = change.after;
 }
 for (const group of [...additions].sort((a, b) => b.afterBlockIndex - a.afterBlockIndex)) module.blocks.splice(group.afterBlockIndex + 1, 0, ...structuredClone(group.blocks));
 const declaration = 'const M=' + match[1] + ';';
 const ast = ts.createSourceFile(item.file, declaration, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
 const array = ast.statements[0].declarationList.declarations[0].initializer;
 const element = array.elements.find(node => JSON.parse(node.getText(ast)).id === id);
 if (!element) fail(id, 'missing source record');
 const updated = declaration.slice(0, element.getStart(ast)) + JSON.stringify(module) + declaration.slice(element.getEnd());
 return source.replace(match[0], () => updated + '\n');
}

/** Selected-lesson-only layout; all original image references and native behavior stay intact. */
export function applyOwnerLayout(html, id, review) {
 if (!review || review.id !== id) return html;
 const marker = '/* academy-owner-layout-' + id + ': rendering only */\n';
 if (typeof review.css !== 'string' || !review.css.length || /<|@import|url\s*\(/i.test(review.css)) fail(id, 'invalid local layout');
 if (html.includes(marker) || html.split('</style>').length !== 2) fail(id, 'unexpected style target');
 return html.replace('</style>', marker + review.css + '\n</style>');
}

export const OWNER_TEAMS_KEYBOARD_ANCHOR = '  if(/INPUT|TEXTAREA/.test(document.activeElement.tagName))return;\n';
export const OWNER_TEAMS_KEYBOARD_ADDITION = '  /* academy-owner-who-keyboard-o-teams: rendering only */\n  if(document.activeElement.closest(\'.academy-who summary\'))return;\n';

/** Fixed rendering-only code, applied only after base-rendered validation and owner layout. */
export function applyOwnerKeyboard(html, id, review) {
 if (id !== 'o-teams' || review?.id !== id || !Array.isArray(review.additions) || !review.additions.length) return html;
 if (html.includes('academy-owner-who-keyboard-o-teams:') || html.split(OWNER_TEAMS_KEYBOARD_ANCHOR).length !== 2) fail(id, 'unexpected keyboard target');
 return html.replace(OWNER_TEAMS_KEYBOARD_ANCHOR, () => OWNER_TEAMS_KEYBOARD_ANCHOR + OWNER_TEAMS_KEYBOARD_ADDITION);
}
