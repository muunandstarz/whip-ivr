import crypto from 'node:crypto';
import ts from 'typescript';

export const sourceHash = text => crypto.createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = (id, reason) => { throw Error('Source guidance ' + id + ': ' + reason); };
const text = value => typeof value === 'string' && value.length > 0;
const keys = (value, allowed) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => allowed.includes(key));

export function validateInstructionBlock(block, id) {
 if (!keys(block, ['p', 'h', 'table', 'flow', 'note']) || Object.keys(block).length !== 1) fail(id, 'unsupported native block');
 if (block.p !== undefined || block.h !== undefined) {
  if (!text(block.p ?? block.h)) fail(id, 'invalid paragraph/heading');
 } else if (block.table !== undefined) {
  const table = block.table;
  if (!keys(table, ['head', 'rows']) || !Array.isArray(table.head) || !table.head.length || !table.head.every(text) || !Array.isArray(table.rows) || !table.rows.length || !table.rows.every(row => Array.isArray(row) && row.length === table.head.length && row.every(text))) fail(id, 'invalid native table');
 } else if (block.flow !== undefined) {
  if (!Array.isArray(block.flow) || !block.flow.length || !block.flow.every(node => keys(node, ['t', 'd', 'k']) && text(node.t) && text(node.d) && (node.k === undefined || text(node.k)))) fail(id, 'invalid native flow');
 } else {
  const note = block.note;
  if (!keys(note, ['tone', 'title', 'text']) || !['info', 'warn', 'good'].includes(note.tone) || !text(note.title) || !text(note.text)) fail(id, 'invalid native note');
 }
}

/** Guards use reproducible pre-insertion source/rendering, never mutable output files. */
export function applyInstructionLayer(original, reviewed, rendered, item, layer) {
 const id = item.id;
 if (layer.id !== id || layer.versionPolicy !== 'material') fail(id, 'invalid material target');
 for (const [name, expected, actual] of [
  ['original', layer.sourceSha256, sourceHash(original)],
  ['base reviewed source', layer.baseReviewedSourceSha256, sourceHash(reviewed)],
  ['base rendered', layer.renderedSha256, sourceHash(rendered)],
 ]) if (expected !== actual) fail(id, name + ' fingerprint changed');
 const match = reviewed.match(/const M=(.*);\n/);
 const single = reviewed.match(/const SINGLE=(.*);\n/);
 if (!match || !single || JSON.parse(single[1]).id !== id) fail(id, 'SINGLE mismatch');
 const records = JSON.parse(match[1]);
 const selected = records.filter(record => record.id === id);
 if (selected.length !== 1) fail(id, 'expected exactly one selected record');
 const module = selected[0];
 const originalBlocks = structuredClone(module.blocks);
 const indices = new Set();
 if (!Array.isArray(layer.additions) || !layer.additions.length) fail(id, 'empty additions');
 // Validate every original anchor before any splice. Descending order preserves original indices.
 for (const group of layer.additions) {
  const index = group.afterBlockIndex;
  if (!Number.isSafeInteger(index) || index < 0 || index >= originalBlocks.length || indices.has(index)) fail(id, 'invalid or duplicate anchor index');
  indices.add(index);
  if (!same(originalBlocks[index], group.afterBlock) || sourceHash(JSON.stringify(originalBlocks[index])) !== group.anchorSha256) fail(id, 'anchor changed at block ' + index);
  if (!Array.isArray(group.blocks) || !group.blocks.length) fail(id, 'empty insertion group');
  for (const block of group.blocks) validateInstructionBlock(block, id);
 }
 for (const group of [...layer.additions].sort((a, b) => b.afterBlockIndex - a.afterBlockIndex)) module.blocks.splice(group.afterBlockIndex + 1, 0, ...structuredClone(group.blocks));
 // Preserve the exact bytes of every unselected record and the entire original shell.
 const declaration = 'const M=' + match[1] + ';';
 const ast = ts.createSourceFile(item.file, declaration, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
 const array = ast.statements[0].declarationList.declarations[0].initializer;
 const element = array.elements.find(node => JSON.parse(node.getText(ast)).id === id);
 if (!element) fail(id, 'missing source record');
 const updated = declaration.slice(0, element.getStart(ast)) + JSON.stringify(module) + declaration.slice(element.getEnd());
 return reviewed.replace(match[0], () => updated + '\n');
}
