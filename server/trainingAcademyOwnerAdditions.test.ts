import crypto from 'node:crypto';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import {
 applyOwnerReview, applyOwnerLayout, applyOwnerKeyboard, validateOwnerReviewInventory,
 OWNER_TEAMS_KEYBOARD_ANCHOR, OWNER_TEAMS_KEYBOARD_ADDITION,
} from './trainingAcademy/owner-review.mjs';

const hash = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const group = (afterBlockIndex: number, afterBlock: any, blocks: any[]) => ({ afterBlockIndex, afterBlock, anchorSha256: hash(JSON.stringify(afterBlock)), blocks });
const note = { note: { tone: 'info', title: 'Reviewed directory', text: '<section class="academy-who"><details><summary>Leadership</summary><p>Verified role</p></details></section>' } };
function fixture(id = 'o-teams') {
 const raw = '[ { "id": "unselected", "blocks": [{"p":"keep raw spacing"}] }, ';
 const selected = { id, blocks: [{ p: 'first' }, { h: 'middle' }, { table: { head: ['Work', 'Owner'], rows: [['Claims', 'previous']] } }] };
 const source = '<style>body{color:black}</style>\nconst M=' + raw + JSON.stringify(selected) + '];\nconst SINGLE={"id":"' + id + '"};\n' + OWNER_TEAMS_KEYBOARD_ANCHOR;
 const review = { id, versionPolicy: 'material', baseSourceSha256: hash(source), changes: [], css: 'body.single .academy-who{overflow-wrap:anywhere}', additions: [group(0, selected.blocks[0], [{ p: 'after first' }]), group(2, selected.blocks[2], [note, { p: 'after last' }])] };
 const item = { id, file: id + '.html' };
 const apply = (override: any = review, input = source) => applyOwnerReview(input, item, override);
 return { raw, selected, source, review, item, apply };
}
const records = (source: string) => JSON.parse(source.match(/const M=(.*);\n/)![1]);

// Synthetic source only: no content JSON, generated modules, images, assets or network.
describe('guarded optional owner additions', () => {
 it('accepts additions-only reviews, inserts descending original indices and preserves all raw unselected/shell bytes', () => {
  const f = fixture();
  const input = JSON.stringify(f.review);
  const result = f.apply();
  expect(result).toBe(f.source.replace(JSON.stringify(f.selected), JSON.stringify({ ...f.selected, blocks: [f.selected.blocks[0], { p: 'after first' }, f.selected.blocks[1], f.selected.blocks[2], note, { p: 'after last' }] })));
  expect(result).toContain(f.raw);
  expect(records(result)[0]).toEqual(records(f.source)[0]);
  expect(JSON.stringify(f.review)).toBe(input);
  expect(f.apply({ ...f.review, additions: [...f.review.additions].reverse() })).toBe(result);
  expect(f.apply()).toBe(result);
  expect(() => f.apply(f.review, result)).toThrow('fingerprint changed');
 });

 it('validates original anchor hashes before corrections to that same anchor and before insertion', () => {
  const f = fixture();
  const changes = [{ path: ['blocks', 2, 'table', 'rows', 0, 1], before: 'previous', after: 'verified' }];
  const result = f.apply({ ...f.review, changes });
  expect(records(result)[1].blocks[3].table.rows[0][1]).toBe('verified');
  expect(records(result)[1].blocks[4]).toEqual(note);
  const stale = structuredClone(f.review);
  stale.additions[1].afterBlock.table!.rows[0][1] = 'verified';
  stale.additions[1].anchorSha256 = hash(JSON.stringify(stale.additions[1].afterBlock));
  expect(() => f.apply({ ...stale, changes })).toThrow('anchor changed');
 });

 it('preserves the old leaf-only rendering and source path byte-exact', () => {
  const f = fixture('target');
  const { additions: _unused, ...base } = f.review;
  const review = { ...base, changes: [{ path: ['blocks', 0, 'p'], before: 'first', after: 'corrected first' }] };
  const result = f.apply(review);
  expect(result).toBe(f.source.replace('"p":"first"', '"p":"corrected first"'));
  expect(applyOwnerKeyboard(result, 'target', review)).toBe(result);
  const layout = applyOwnerLayout(result, 'target', review);
  expect(layout).toBe(result.replace('</style>', '/* academy-owner-layout-target: rendering only */\n' + review.css + '\n</style>'));
 });

 it('preserves all 47 arbitrary unselected record spans, not just a catalog subset', () => {
  const f = fixture();
  const unselected = Array.from({ length: 47 }, (_, i) => `{ "id" : "raw-${i}", "blocks": [{ "p" : "raw ${i}" }] }`);
  const original = f.source.replace(f.raw + JSON.stringify(f.selected) + ']', '[' + unselected.slice(0, 23).join(',  ') + ', ' + JSON.stringify(f.selected) + ',\t' + unselected.slice(23).join(',  ') + ']');
  const result = f.apply({ ...f.review, baseSourceSha256: hash(original) }, original);
  expect(records(result)).toHaveLength(48);
  expect(records(result).filter((m: any) => m.id !== f.item.id)).toEqual(records(original).filter((m: any) => m.id !== f.item.id));
  for (const raw of unselected) expect(result).toContain(raw);
  const selectedAfter = JSON.stringify(records(result).find((m: any) => m.id === f.item.id));
  expect(result.replace(selectedAfter, '__SELECTED__')).toBe(original.replace(JSON.stringify(f.selected), '__SELECTED__'));
 });

 it.each(['baseSourceSha256', 'id', 'versionPolicy'])('rejects a stale or incorrect %s', field => {
  const f = fixture();
  expect(() => f.apply({ ...f.review, [field]: 'stale' })).toThrow(field === 'baseSourceSha256' ? 'fingerprint changed' : 'invalid target');
 });

 it('requires one matching SINGLE, one declaration and one selected record', () => {
  const f = fixture();
  for (const source of [
   f.source.replace('SINGLE={"id":"o-teams"}', 'SINGLE={"id":"unselected"}'),
   f.source + 'const SINGLE={"id":"o-teams"};\n',
   f.source.replace(/const SINGLE=.*;\n/, ''),
   f.source + 'const M=[];\n',
  ]) expect(() => f.apply({ ...f.review, baseSourceSha256: hash(source) }, source)).toThrow('SINGLE mismatch');
  const duplicate = f.source.replace(f.raw, '[ ' + JSON.stringify(f.selected) + ', ');
  expect(() => f.apply({ ...f.review, baseSourceSha256: hash(duplicate) }, duplicate)).toThrow('exactly one selected record');
 });

 it.each([-1, 0.5, 3, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '0', null])('rejects unsafe/out-of-range original index %s', index => {
  const f = fixture(), bad: any = structuredClone(f.review);
  bad.additions[0].afterBlockIndex = index;
  expect(() => f.apply(bad)).toThrow('invalid or duplicate anchor index');
 });

 it('rejects duplicate indices, changed exact anchors and stale anchor hashes independently', () => {
  const f = fixture();
  expect(() => f.apply({ ...f.review, additions: [f.review.additions[0], f.review.additions[0]] })).toThrow('duplicate anchor');
  const staleAnchor = structuredClone(f.review);
  staleAnchor.additions[0].afterBlock = { p: 'not first' };
  expect(() => f.apply(staleAnchor)).toThrow('anchor changed');
  const staleHash = structuredClone(f.review);
  staleHash.additions[0].anchorSha256 = 'stale';
  expect(() => f.apply(staleHash)).toThrow('anchor changed');
  const reordered = { ...f.selected.blocks[2], table: { rows: [['Claims', 'previous']], head: ['Work', 'Owner'] } };
  expect(() => f.apply({ ...f.review, additions: [group(2, reordered, [note])] })).toThrow('anchor changed');
 });

 it.each([undefined, null, {}, [], [null]])('rejects missing/non-array/empty insertion blocks %s', blocks => {
  const f = fixture();
  expect(() => f.apply({ ...f.review, additions: [{ ...f.review.additions[0], blocks }] })).toThrow();
 });

 it.each([
  {}, { p: '' }, { h: '' }, { quiz: { items: [] } }, { flip: [] }, { pause: { q: 'q', a: 'a' } },
  { note: { tone: 'info', title: 'unsupported', html: 'wrong schema' } },
  { note: { tone: 'info', title: 'empty', text: '' } },
  { table: { head: ['A', 'B'], rows: [['short']] } },
  { flow: [{ title: 'wrong', text: 'wrong' }] }, { p: 'text', h: 'mixed schema' },
 ])('uses the native validator to reject unsupported/empty block %j', block => {
  const f = fixture();
  expect(() => f.apply({ ...f.review, additions: [group(0, f.selected.blocks[0], [block])] })).toThrow();
 });

 it('rejects empty/no-op reviews, non-array additions and changes, repeated leaves and object/array replacement', () => {
  const f = fixture();
  const { additions: _unused, ...leafOnly } = f.review;
  for (const review of [leafOnly, { ...f.review, additions: [] }, { ...f.review, additions: null }, { ...f.review, additions: {} }, { ...f.review, changes: null }]) expect(() => f.apply(review)).toThrow();
  const change = { path: ['blocks', 0, 'p'], before: 'first', after: 'first' };
  expect(() => f.apply({ ...f.review, changes: [change] })).toThrow('actual text correction');
  const real = { ...change, after: 'new' };
  expect(() => f.apply({ ...f.review, changes: [real, real] })).toThrow('duplicate path');
  for (const path of [['blocks'], ['blocks', 0], ['blocks', 2, 'table']]) {
   let before: any = f.selected;
   for (const key of path) before = before[key as any];
   expect(() => f.apply({ ...f.review, changes: [{ path, before, after: 'replacement' }] })).toThrow('actual text correction');
  }
  for (const path of [['__proto__', 'p'], ['constructor', 'p'], ['blocks', -1, 'p']]) expect(() => f.apply({ ...f.review, changes: [{ ...real, path }] })).toThrow('invalid path');
 });

 it('allows exactly the Welcome/Members/Teams inventory, with additions forbidden on the first two', () => {
  const modules = ['o-welcome', 'o-members', 'o-teams'].map(id => ({ id }));
  expect(() => validateOwnerReviewInventory({ schemaVersion: 1, modules })).not.toThrow();
  for (const invalid of [
   { schemaVersion: 2, modules }, { schemaVersion: 1, modules: modules.slice(0, 2) },
   { schemaVersion: 1, modules: [...modules, { id: 'other' }] },
   { schemaVersion: 1, modules: [...modules].reverse() },
   { schemaVersion: 1, modules: [modules[0], modules[1], modules[1]] },
   { schemaVersion: 1, modules: [{ ...modules[0], additions: [] }, ...modules.slice(1)] },
  ]) expect(() => validateOwnerReviewInventory(invalid)).toThrow('Invalid owner-review inventory');
 });
});

describe('fixed Teams native keyboard adaptation', () => {
 it('adds the exact fixed guard once and strips exact CSS/keyboard adapters to the identical pre-owner bytes', () => {
  const f = fixture();
  const layout = applyOwnerLayout(f.source, f.item.id, f.review);
  const result = applyOwnerKeyboard(layout, f.item.id, f.review);
  expect(result).toBe(layout.replace(OWNER_TEAMS_KEYBOARD_ANCHOR, OWNER_TEAMS_KEYBOARD_ANCHOR + OWNER_TEAMS_KEYBOARD_ADDITION));
  const exactCSS = '/* academy-owner-layout-o-teams: rendering only */\n' + f.review.css + '\n';
  expect(hash(result.replace(exactCSS, '').replace(OWNER_TEAMS_KEYBOARD_ADDITION, ''))).toBe(f.review.baseSourceSha256);
  expect(() => applyOwnerKeyboard(result, f.item.id, f.review)).toThrow('unexpected keyboard target');
  expect(OWNER_TEAMS_KEYBOARD_ADDITION).not.toContain('preventDefault');
 });

 it('does nothing for other lessons, mismatched targets, absent reviews or Teams without new additions', () => {
  const f = fixture();
  for (const [id, review] of [
   ['o-welcome', { ...f.review, id: 'o-welcome' }], ['o-members', { ...f.review, id: 'o-members' }],
   ['other', { ...f.review, id: 'other' }], ['o-teams', undefined], ['o-teams', { ...f.review, id: 'other' }],
   ['o-teams', { ...f.review, additions: undefined }], ['o-teams', { ...f.review, additions: [] }],
  ] as const) expect(applyOwnerKeyboard(f.source, id, review)).toBe(f.source);
 });

 it('refuses missing/duplicated/changed exact anchors and a preexisting marker', () => {
  const f = fixture();
  for (const html of [
   f.source.replace(OWNER_TEAMS_KEYBOARD_ANCHOR, ''), f.source + OWNER_TEAMS_KEYBOARD_ANCHOR,
   f.source.replace(OWNER_TEAMS_KEYBOARD_ANCHOR, OWNER_TEAMS_KEYBOARD_ANCHOR.trim() + '\n'),
   f.source + '/* academy-owner-who-keyboard-o-teams: rendering only */',
  ]) expect(() => applyOwnerKeyboard(html, f.item.id, f.review)).toThrow('unexpected keyboard target');
 });

 it('never consumes configurable JavaScript from review JSON', () => {
  const f = fixture();
  const bad = { ...f.review, javascript: 'throw Error("arbitrary code")', keyboard: 'throw Error("custom keyboard")' };
  expect(applyOwnerKeyboard(f.source, f.item.id, bad)).toBe(applyOwnerKeyboard(f.source, f.item.id, f.review));
  expect(f.apply(bad)).toBe(f.apply());
 });

 it('isolates native summary focus without intercepting other summaries, normal navigation or input guards', async () => {
  const f = fixture();
  const window = new Window({ url: 'https://academy.test/', settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
  try {
   window.document.body.innerHTML = '<section class="academy-who"><details><summary>Leadership</summary><p>Role</p></details></section><details><summary id="other">Other</summary></details><input><textarea><button id="ordinary">Continue</button>';
   (window as any).__events = [];
   const native = "addEventListener('keydown',e=>{\n" + OWNER_TEAMS_KEYBOARD_ANCHOR + "  if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown'){e.preventDefault();window.__events.push('advance')}\n  else if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();window.__events.push('back')}\n});\n";
   window.eval(applyOwnerKeyboard(native, f.item.id, f.review));
   const send = (target: any, key: string) => {
    target.focus();
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
   };
   const summary = window.document.querySelector('.academy-who summary')!;
   for (const key of [' ', 'Enter', 'ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp']) expect(send(summary, key).defaultPrevented).toBe(false);
   expect((window as any).__events).toEqual([]);
   // Native disclosure behavior is not simulated by custom key/click handlers.
   expect(summary.getAttribute('role')).toBeNull();
   expect(summary.getAttribute('onkeydown')).toBeNull();
   for (const selector of ['input', 'textarea']) expect(send(window.document.querySelector(selector), ' ').defaultPrevented).toBe(false);
   expect((window as any).__events).toEqual([]);
   expect(send(window.document.querySelector('#other'), ' ').defaultPrevented).toBe(true);
   expect(send(window.document.querySelector('#ordinary'), 'ArrowRight').defaultPrevented).toBe(true);
   expect(send(window.document.querySelector('#ordinary'), 'ArrowLeft').defaultPrevented).toBe(true);
   expect((window as any).__events).toEqual(['advance', 'advance', 'back']);
  } finally { await window.happyDOM.abort(); }
 });
});
