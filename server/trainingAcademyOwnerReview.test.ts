import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ACADEMY_MODULES } from '../shared/trainingAcademy';
import { academySummary, requireAcademyRun } from './trainingAcademy';
import type { TrainingAcademyRun } from '../drizzle/trainingSchema';
import { applyOwnerReview, applyOwnerLayout } from './trainingAcademy/owner-review.mjs';

const root = path.join(process.cwd(), 'server/trainingAcademy');
const read = (name: string) => fs.readFileSync(path.join(root, name), 'utf8');
const hash = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const reviews = JSON.parse(read('owner-review.json'));
const audit = JSON.parse(read('source-audit.json'));
const html = (id: string) => read('modules/' + id + '.html');
const selected = (id: string) => JSON.parse(html(id).match(/const M=(.*);\n/)![1]).find((m: any) => m.id === id);
const welcome = selected('o-welcome'), members = selected('o-members'), teams = selected('o-teams');

function fixture() {
  const source = 'const M=[ { "id": "other", "blocks": [{"p":"unchanged"}] }, {"id":"target","blocks":[{"p":"old text"}]}];\nconst SINGLE={"id":"target"};\n';
  const item = { id: 'target', file: 'target.html' };
  const review = { id: 'target', versionPolicy: 'material', baseSourceSha256: hash(source), changes: [{ path: ['blocks', 0, 'p'], before: 'old text', after: 'new text' }], css: 'body.single .team{gap:32px}' };
  return { source, item, review };
}

describe('December 4 owner-reviewed orientation lessons', () => {
  it('targets exactly three lessons without modifying the original review or insertion inventory', () => {
    expect(reviews.schemaVersion).toBe(1);
    expect(reviews.reviewedOn).toBe('2026-12-04');
    expect(reviews.modules.map((m: any) => m.id)).toEqual(['o-welcome', 'o-members', 'o-teams']);
    expect(audit.filter((m: any) => m.ownerReviewedOn).map((m: any) => m.id)).toEqual(['o-welcome', 'o-members', 'o-teams']);
    expect(JSON.parse(read('review-patches.json')).modules).toHaveLength(29);
    expect(JSON.parse(read('instruction-additions.json')).modules).toHaveLength(28);
    for (const review of reviews.modules) {
      const current = audit.find((m: any) => m.id === review.id);
      const catalog = ACADEMY_MODULES.find(m => m.id === review.id)!;
      expect(current.ownerReviewBaseSourceSha256).toBe(review.baseSourceSha256);
      expect(current.ownerReviewBaseRenderedSha256).toBe(review.baseRenderedSha256);
      expect(current.ownerReviewPreviousVersion).toBe(review.previousVersion);
      expect(current.ownerReviewChangeCount).toBe(review.changes.length);
      expect(current.ownerReviewVersionPolicy).toBe('material');
      expect(current.renderedSha256).toBe(hash(html(review.id)));
      expect(catalog.version).toBe(current.reviewedSourceSha256);
      expect(catalog.version).not.toBe(review.previousVersion);
    }
    expect(ACADEMY_MODULES.find(m => m.id === 'o-welcome')).toMatchObject({ slides: 7, quizTotal: 1 });
    expect(ACADEMY_MODULES.find(m => m.id === 'o-members')).toMatchObject({ slides: 12, quizTotal: 2 });
  });

  it('records Teams as a material owner entry against its unchanged source and prior-version baseline', () => {
    const review = reviews.modules.find((m: any) => m.id === 'o-teams');
    expect(review).toMatchObject({
      id: 'o-teams', versionPolicy: 'material',
      previousVersion: '2a9394ebb1046e4b1926447061a1cfcaf5bbab6644c3c0db0974e846d8a60ac6',
      baseSourceSha256: '4c3afc6615a89dc2aecb21ddb5ec629a7fa286ad7aa5e79347fdbcf271402e4c',
      baseRenderedSha256: 'dea8de81cdea1eacbf3e8d8f2e49fc5308ef00f6411659332a1d3e6a3526b324',
    });
    expect(review.additions).toHaveLength(1);
    const addition = review.additions[0];
    expect(addition.afterBlockIndex).toBe(2);
    expect(addition.anchorSha256).toBe(hash(JSON.stringify(addition.afterBlock)));
    expect(addition.blocks).toHaveLength(1);
    expect(addition.blocks[0].note.title).toBe('Who’s who across Whip');
    const guide = teams.blocks.filter((b: any) => b.note?.title === 'Who’s who across Whip');
    expect(guide).toHaveLength(1);
    expect(guide[0]).toEqual(addition.blocks[0]);
    for (const keys of [
      ['blocks', 0, 'flip', 7, 'w'], ['blocks', 2, 'table', 'rows', 3, 1], ['blocks', 2, 'table', 'rows', 5, 1],
      ['blocks', 3, 'pause', 'q'], ['blocks', 3, 'pause', 'a'],
      ['blocks', 5, 'quiz', 'items', 0, 'q'], ['blocks', 5, 'quiz', 'items', 0, 'w'],
      ...[0, 1, 2, 3].map(i => ['blocks', 5, 'quiz', 'items', 0, 'o', i]),
    ]) expect(review.changes.some((change: any) => JSON.stringify(change.path) === JSON.stringify(keys)), JSON.stringify(keys)).toBe(true);
    expect(ACADEMY_MODULES.find(m => m.id === 'o-teams')).toMatchObject({ slides: 7, quizTotal: 1 });
  });

  it('lists the owner-confirmed First Party, Intakes and processors directly in Inside Claims', () => {
    const inside = teams.blocks.findIndex((b: any) => b.h === 'Inside Claims');
    expect(inside).toBeGreaterThanOrEqual(0);
    const rows = teams.blocks[inside + 1].table.rows;
    expect(rows).toHaveLength(6);
    const firstParty = rows.find((row: string[]) => /^First Party/.test(row[0]));
    expect(firstParty[0]).toContain('Whip vehicle');
    for (const name of ['Natashia Edulan', 'Jovel Villa', 'Annie Ortiz', 'Lorraine Tria', 'D’emily', 'Daniel Giono']) expect(firstParty[1], name).toContain(name);
    expect(firstParty[1]).toContain('supervises');
    expect(firstParty[1]).toContain('first-party total loss');
    const intake = rows.find((row: string[]) => /^Intakes and processors/.test(row[0]));
    for (const name of ['Ana Padilla', 'Bennet Carlos', 'Carlito Legarde Jr.', 'Mary Joy (MJ) Badua', 'Daryl Ochate']) expect(intake[1], name).toContain(name);
    expect(intake[1]).toContain('Intakes gather the member statement; processors file the claim');
    const claimsCard = teams.blocks.find((b: any) => b.flip).flip.find((card: any) => card.t === 'Claims');
    for (const name of ['Natashia', 'Jovel', 'Annie', 'Lorraine', 'Ana', 'Bennet', 'Carlito', 'MJ', 'Daryl']) expect(claimsCard.w, name).toContain(name);
    expect(rows[0][1]).toBe('Jasmine Lane Acosta');
    expect(rows[1][1]).toContain('assigned injury exposure handler');
    expect(rows[4]).toEqual(['Outbound subrogation', 'Tim Chan or Daniel Giono, whoever holds the exposure']);
  });

  it('replaces the unrelated bodily-injury call with a taught team handoff and one native index-1 quiz', () => {
    const pauseIndex = teams.blocks.findIndex((b: any) => b.pause);
    const quizIndex = teams.blocks.findIndex((b: any) => b.quiz);
    const pause = teams.blocks[pauseIndex].pause;
    const items = teams.blocks[quizIndex].quiz.items;
    expect(pauseIndex).toBeLessThan(quizIndex);
    for (const phrase of ['member statement', 'claim number', 'title paperwork']) expect(pause.q, phrase).toContain(phrase);
    for (const phrase of [
      'Intakes own member contact and the statement', 'MJ or Daryl', 'processors', 'file the claim',
      'First Party works the Whip vehicle exposure', 'Erica’s titling team', 'MetroCars', 'Carplex',
      'other businesses, not just claims', 'full claim number, VIN', 'next owner',
    ]) expect(pause.a, phrase).toContain(phrase);
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item.q).toBe('Which option correctly matches the teams to their work?');
    expect(item.o).toHaveLength(4);
    expect(item.ans).toBe(1);
    for (const phrase of ['Intakes gather the member statement', 'processors file the claim', 'First Party works the Whip vehicle', 'Erica’s team handles titling']) expect(item.o[item.ans], phrase).toContain(phrase);
    for (const phrase of ['Intakes own member contact and the statement', 'processors file and share the claim number', 'First Party owns the Whip vehicle exposure', 'Erica’s team handles title paperwork across the businesses', 'next team']) expect(item.w, phrase).toContain(phrase);
    expect(JSON.stringify({ pause, items })).not.toMatch(/bodily injury claim that is not yours|route it to the injury handler|discuss settlement ranges|never discuss a litigated file/i);
    expect(teams.blocks.filter((b: any) => b.pause)).toHaveLength(1);
    expect(teams.blocks.filter((b: any) => b.quiz)).toHaveLength(1);
  });

  it('uses dated Slack market and customer-team contact groups without inventing individual remote or verification ownership', () => {
    const guide = teams.blocks.find((b: any) => b.note?.title === 'Who’s who across Whip').note.text;
    for (const phrase of ['@rv-team', '@gbteam', '@chiteam', '@atlteam', '@remoteopsteam', '@helpdeskteam', '@salesteam', '@applicationsteam', '@gmteam', '@tech']) expect(guide, phrase).toContain(phrase);
    for (const name of ['James Forna', 'Todd Thoman', 'Yameliz Lopez', 'Ian West', 'Jazzmine Peterson', 'Marshall Weeks', 'Patricia Monyei', 'Lisa Carter', 'Patrice Hayes', 'Shadelle Walker', 'Cali Williams']) expect(guide, name).toContain(name);
    for (const name of ['April Ann Cayetano', 'Edelyn Papa', 'Jie', 'Julius Ceasar Cano', 'Karl Davidson Capati', 'Luis Aziel', 'Marlon Abelida Lowaton', 'Michaela Joy', 'Voohadyk Benitez']) expect(guide, name).toContain(name);
    for (const name of ['Demian', 'Irving Flores', 'Juan Carlos Gonzalez', 'Judith', 'Louie', 'Rio', 'Jackie', 'Even David Golez', 'Rhea Abad']) expect(guide, name).toContain(name);
    for (const market of ['Miami', 'Orlando', 'Richmond', 'Boston', 'Philadelphia']) expect(guide, market).toContain(market);
    expect(guide).toContain('does not identify one exclusive CSA for each');
    expect(guide).toContain('A separate verification user group was not found');
    expect(guide).toContain('confirm the current verification reviewer'.replace('confirm', 'Confirm'));
    expect(guide).toContain('Those two are not being counted as CSAs');
    expect(guide).not.toMatch(/Tanasia Hall|Samantha Stone|Sabina Stone|Mallory/);
  });

  it('dates the approximate current count without changing historical market bars or leadership identities', () => {
    expect(welcome.blocks[0].p).toContain('As of December 2026, leadership estimates just over 3,000 rentals');
    expect(welcome.blocks[0].p).toContain('historical 2025 snapshot');
    expect(html('o-welcome')).toContain('rentals in 2025');
    expect(welcome.blocks.find((b: any) => b.team).team.map((m: any) => [m.n, m.i])).toEqual([
      ['Jasmine Lane Acosta', 'lead-jasmine.jpg'], ['Jae’lin Lewis', 'lead-jaelin.jpg'], ['Chris Romero', 'lead-chris.jpg'], ['Gregory Bauder', 'lead-gregory.jpg'],
    ]);
  });

  it('describes the broader fleet without the obsolete Tesla/Toyota-only claim', () => {
    expect(welcome.blocks[0].p).toContain('Our fleet includes Teslas, Toyotas and other recently added vehicle types.');
    expect(welcome.blocks[0].p).not.toMatch(/nothing else|only Teslas|Tesla.*Toyota.*only|late-model Teslas and Toyotas/i);
    expect(html('o-welcome')).toContain('body.single .team{grid-template-columns:repeat(2,minmax(0,1fr));gap:32px;max-width:520px');
    expect(html('o-welcome')).toContain('body.single .tm img{display:block;width:160px;height:160px;max-width:100%;aspect-ratio:1;object-fit:cover;margin:14px auto 0;border-radius:16px}');
    expect(html('o-welcome')).toContain('grid-template-columns:minmax(0,1fr);gap:24px;max-width:244px');
  });

  it('introduces member payments and separates insurance from the vehicle Protection Plan', () => {
    const payment = members.blocks[3].split.html;
    for (const phrase of ['member’s rental payments', 'weekly, up front', 'automatically at the start', 'refundable deposit of $200 to $400', 'Insurance is included', 'Protection Plan', 'separate benefits']) expect(payment, phrase).toContain(phrase);
    expect(payment).not.toContain('We call it the Protection Plan');
    // Owner explicitly confirmed the refundable up-front deposit on December 4;
    // do not relabel it as an insurance deductible or invent policy terms.
    expect(payment).not.toContain('deductible');
    expect(members.blocks[1].fleet.map((m: any) => m.p)).toEqual(['$350', '$375', '$425', '$450', '$399', '$449 used']);
    expect(members.blocks[5].split.html).toContain('Maintenance is included');
    expect(members.blocks[7].split.html).toContain('Tickets, tolls, windshield damage');
  });

  it('scopes Maryland self-insurance, rental-duration permissive use and the non-employee distinction', () => {
    const answer = members.blocks.find((b: any) => b.pause).pause.a;
    for (const phrase of ['MetroCars Leasing Corp. owns the fleet', 'state self-insurance in Maryland', 'permissive use during their rental', 'not employees', 'regardless of who was at fault', 'not the insurance policy']) expect(answer, phrase).toContain(phrase);
    expect(answer).not.toContain('Listen for carrier assumptions');
    const items = members.blocks.find((b: any) => b.quiz).quiz.items;
    expect(items.map((q: any) => q.ans)).toEqual([2, 1]);
    expect(items[0].q).toContain('Maryland state self-insurance');
    expect(items[0].o[2]).toBe('MetroCars Leasing Corp.');
    expect(items[0].w).toContain('permissive use during their rental');
  });

  it('explains fee-on-new-damage and elected forgiveness regardless of fault, twice yearly in good standing', () => {
    const fee = members.blocks.find((b: any) => b.flip).flip.find((f: any) => f.t === 'Damage fees');
    expect(fee.d).toContain('returned with new damage, regardless of fault');
    expect(fee.d).toContain('$500');
    expect(fee.d).toContain('$1,000');
    const forgiveness = members.blocks.find((b: any) => b.note?.title === 'Damage fee forgiveness').note.text;
    for (const phrase of ['$15 a week', 'elected in the rental agreement', 'regardless of fault', 'up to two times per year', 'only while the member is in good standing']) expect(forgiveness, phrase).toContain(phrase);
    expect(forgiveness).not.toContain('once every 6 months');
    expect(members.blocks.find((b: any) => b.note?.title === "Find the member's actual fee and election").note.text).toContain('applicable executed agreement in DrivePlus');
    const item = members.blocks.find((b: any) => b.quiz).quiz.items[1];
    expect(item.o[item.ans]).toContain('regardless of fault');
    expect(item.w).toContain('good standing');
  });

  it('balances six-card grids and spaces four leadership cards without touching native gates or reader controls', () => {
    const w = html('o-welcome'), m = html('o-members');
    expect(w).toContain('body.single .team{grid-template-columns:repeat(2,minmax(0,1fr));gap:32px');
    expect(m).toContain('body.single .fleet,body.single .flips{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}');
    expect(m).toContain('@media(max-width:760px)');
    expect(m).toContain('@media(max-width:520px)');
    expect(members.blocks.find((b: any) => b.flip).flip).toHaveLength(6);
    for (const source of [w, m]) {
      expect(source).toContain('body.single .secban{flex-direction:column;align-items:flex-start;gap:12px;padding:20px}');
      expect(source).toContain('body.single .secban>div{min-width:0;overflow-wrap:anywhere}');
      expect(source).toContain('.flip:not([data-seen]),.qz:not([data-done])');
      expect(source).toContain('completionSent');
      expect(source).not.toContain('academy-reader');
      expect(source).not.toContain('speechSynthesis');
    }
  });

  it('retains older attempts as immutable history rather than claiming current-version completion', () => {
    const previous: TrainingAcademyRun[] = reviews.modules.map((review: any, i: number) => {
      const module = ACADEMY_MODULES.find(m => m.id === review.id)!;
      return { attemptId: 'old-' + i, userId: 41, moduleId: module.id, version: review.previousVersion, slides: module.slides, quizTotal: module.quizTotal, slide: module.slides, correct: module.quizTotal, total: module.quizTotal, passed: true, startedAt: 100, expiresAt: 1000, completedAt: 200, updatedAt: 200 };
    });
    const before = JSON.stringify(previous);
    for (const row of previous) expect(() => requireAcademyRun(row, 41, 300)).toThrow('This module version has changed');
    for (const row of academySummary(previous).modules.filter(m => reviews.modules.some((r: any) => r.id === m.id))) expect(row.complete).toBe(false);
    expect(JSON.stringify(previous)).toBe(before);
  });
});

describe('guarded additive owner-review source layer', () => {
  it('updates only SINGLE text, preserving raw unselected bytes and original shell', () => {
    const f = fixture();
    const result = applyOwnerReview(f.source, f.item, f.review);
    expect(result).toBe(f.source.replace('"old text"', '"new text"'));
    expect(applyOwnerReview(f.source, f.item, f.review)).toBe(result);
    expect(() => applyOwnerReview(result, f.item, f.review)).toThrow('fingerprint changed');
  });
  it('refuses stale fingerprints, changed targets, missing/unsafe/duplicate paths and wrong SINGLE', () => {
    const f = fixture();
    expect(() => applyOwnerReview(f.source, f.item, { ...f.review, baseSourceSha256: 'stale' })).toThrow('fingerprint changed');
    expect(() => applyOwnerReview(f.source, f.item, { ...f.review, changes: [{ ...f.review.changes[0], before: 'not the old text' }] })).toThrow('target changed');
    for (const keys of [['blocks', 9, 'p'], ['__proto__', 'p'], ['constructor', 'p'], ['blocks', -1, 'p']]) expect(() => applyOwnerReview(f.source, f.item, { ...f.review, changes: [{ ...f.review.changes[0], path: keys }] })).toThrow();
    expect(() => applyOwnerReview(f.source, f.item, { ...f.review, changes: [f.review.changes[0], f.review.changes[0]] })).toThrow('duplicate path');
    const wrong = f.source.replace('SINGLE={"id":"target"}', 'SINGLE={"id":"other"}');
    expect(() => applyOwnerReview(wrong, f.item, { ...f.review, baseSourceSha256: hash(wrong) })).toThrow('SINGLE mismatch');
  });
  it('applies exactly one local layout and rejects external resources, HTML escape or repeated patches', () => {
    const f = fixture(), base = '<style>body{margin:0}</style>';
    const result = applyOwnerLayout(base, 'target', f.review);
    expect(result).toContain(f.review.css);
    expect(applyOwnerLayout(base, 'other', f.review)).toBe(base);
    expect(() => applyOwnerLayout(result, 'target', f.review)).toThrow('unexpected style target');
    for (const css of ['</style><script>x</script>', '@import "https://outside.invalid";', 'body{background:url(https://outside.invalid)}']) expect(() => applyOwnerLayout(base, 'target', { ...f.review, css })).toThrow('invalid local layout');
  });
});
