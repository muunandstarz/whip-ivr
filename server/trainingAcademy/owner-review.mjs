import ts from 'typescript';
import { sourceHash } from './source-guidance.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = (id, reason) => { throw Error('Owner review ' + id + ': ' + reason); };

/** Apply explicitly approved leaf replacements after the historical review/insertion layers. */
export function applyOwnerReview(source, item, review) {
 const id = item.id;
 if (review.id !== id || review.versionPolicy !== 'material') fail(id, 'invalid target');
 if (sourceHash(source) !== review.baseSourceSha256) fail(id, 'base source fingerprint changed');
 const match = source.match(/const M=(.*);\n/);
 const single = source.match(/const SINGLE=(.*);\n/);
 if (!match || !single || JSON.parse(single[1]).id !== id) fail(id, 'SINGLE mismatch');
 const records = JSON.parse(match[1]);
 const selected = records.filter(record => record.id === id);
 if (selected.length !== 1) fail(id, 'expected exactly one selected record');
 const module = selected[0], paths = new Set();
 if (!Array.isArray(review.changes) || !review.changes.length) fail(id, 'empty changes');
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
