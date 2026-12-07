import { restoreBeforePulseLessonImages, restoreBeforePulseImageAudit } from "./trainingAcademy/owner-pulse-images.mjs";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { TrainingAcademyRun } from "../drizzle/trainingSchema";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
import { academySummary, requireAcademyRun } from "./trainingAcademy";
import { applyInstructionLayer, validateInstructionBlock } from "./trainingAcademy/source-guidance.mjs";
import { OWNER_TEAMS_KEYBOARD_ADDITION } from "./trainingAcademy/owner-review.mjs";
import { restoreBeforeDocumentAuthorityHtml } from "./trainingAcademy/owner-document-authority.mjs";

const root = path.join(process.cwd(), "server/trainingAcademy");
const read = (name: string) => fs.readFileSync(path.join(root, name), "utf8");
const hash = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const objectHash = (value: unknown) => hash(JSON.stringify(value));
const baseline = JSON.parse(read("source-guidance-baseline.json"));
const additions = JSON.parse(read("instruction-additions.json"));
const audit = JSON.parse(read("source-audit.json"));
const assets = JSON.parse(read("asset-map.json"));
const patchesText = read("review-patches.json");
const patches = JSON.parse(patchesText);
const ownerReviews = JSON.parse(read("owner-review.json"));
const authorityReviews = JSON.parse(read("owner-document-authority.json"));
const authorityReview = (id: string) => authorityReviews.modules.find((m: any) => m.id === id);
const historicalCatalog = (module: any) => authorityReview(module.id) ? { ...module, version: authorityReview(module.id).previousVersion } : module;
function historicalAudit(row: any) {
  row = restoreBeforePulseImageAudit(row);
  const review = authorityReview(row.id);
  if (!review) return row;
  const { documentAuthorityPreviousVersion, documentAuthorityBaseSourceSha256, documentAuthorityBaseRenderedSha256, documentAuthorityVersionPolicy, documentAuthorityReviewedOn, documentAuthorityChangeCount, ...rest } = row;
  return { ...rest, reviewedSourceSha256: review.baseSourceSha256, renderedSha256: review.baseRenderedSha256, version: review.previousVersion };
}
function selected(id: string, historical = false) {
  const raw = read("modules/" + id + ".html");
  const html = historical ? restoreBeforeDocumentAuthorityHtml(restoreBeforePulseLessonImages(raw, id), authorityReview(id)) : raw;
  const match = html.match(/const M=(.*);\n/)!;
  const records = JSON.parse(match[1]);
  const lesson = records.find((m: any) => m.id === id);
  const declaration = "const M=" + match[1] + ";";
  const ast = ts.createSourceFile(id + ".js", declaration, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const array = (ast.statements[0] as ts.VariableStatement).declarationList.declarations[0].initializer as ts.ArrayLiteralExpression;
  const element = array.elements.find(node => JSON.parse(node.getText(ast)).id === id)!;
  const start = match.index! + element.getStart(ast), end = match.index! + element.getEnd();
  return { html, records, lesson, start, end, masked: html.slice(0, start) + "__SELECTED_LESSON__" + html.slice(end) };
}
// The original baseline is immutable. Reverse only the explicit later owner
// additions, then leaves, to keep original block/quiz/unselected-byte assertions intact.
function beforeOwnerReview(id: string) {
  const current = selected(id, true);
  const review = ownerReviews.modules.find((m: any) => m.id === id);
  if (!review) return current;
  const restored = structuredClone(current.lesson);
  let offset = 0;
  const groups = [...(review.additions ?? [])].sort((a: any, b: any) => a.afterBlockIndex - b.afterBlockIndex).map((group: any) => {
    const start = group.afterBlockIndex + 1 + offset;
    offset += group.blocks.length;
    return { ...group, start };
  });
  for (const group of [...groups].reverse()) {
    expect(restored.blocks.slice(group.start, group.start + group.blocks.length), id).toEqual(group.blocks);
    for (const block of group.blocks) expect(() => validateInstructionBlock(block, id)).not.toThrow();
    restored.blocks.splice(group.start, group.blocks.length);
  }
  for (const change of review.changes) {
    let node = restored;
    for (const key of change.path.slice(0, -1)) node = node[key];
    expect(node[change.path.at(-1)], id + ": " + change.path.join(".")).toBe(change.after);
    node[change.path.at(-1)] = change.before;
  }
  for (const group of groups) {
    expect(objectHash(group.afterBlock), id).toBe(group.anchorSha256);
    expect(restored.blocks[group.afterBlockIndex], id).toEqual(group.afterBlock);
  }
  const layout = `/* academy-owner-layout-${id}: rendering only */\n${review.css}\n`;
  expect(current.html.split(layout)).toHaveLength(2);
  const keyboard = id === "o-teams" && groups.length ? OWNER_TEAMS_KEYBOARD_ADDITION : "";
  if (keyboard) expect(current.html.split(keyboard)).toHaveLength(2);
  else expect(current.html).not.toContain("academy-owner-who-keyboard-o-teams:");
  const stripAdapters = (text: string) => keyboard ? text.replace(layout, "").replace(keyboard, "") : text.replace(layout, "");
  const html = stripAdapters(current.html.slice(0, current.start) + JSON.stringify(restored) + current.html.slice(current.end));
  expect(hash(html), id).toBe(review.baseRenderedSha256);
  return { html, records: current.records.map((m: any) => m.id === id ? restored : m), lesson: restored, masked: stripAdapters(current.masked) };
}
const taught = (id: string) => JSON.stringify(selected(id).lesson);
const instructionText = (id: string) => JSON.stringify(additions.modules.find((m: any) => m.id === id).additions);

// Deliberately put the selected lesson second, and preserve arbitrary spacing in the first record.
function guardFixture() {
  const original = 'original source';
  const reviewed = 'const M=[ { "id": "unselected", "blocks": [{"p":"do not touch"}] }, {"id":"target","blocks":[{"p":"first"},{"h":"second"},{"p":"third"}]}];\nconst SINGLE={"id":"target"};\n';
  const rendered = "base rendered source";
  const group = (afterBlockIndex: number, afterBlock: any, blocks: any[]) => ({ afterBlockIndex, afterBlock, anchorSha256: objectHash(afterBlock), blocks });
  const layer = { id: "target", versionPolicy: "material", sourceSha256: hash(original), baseReviewedSourceSha256: hash(reviewed), renderedSha256: hash(rendered), additions: [group(0, { p: "first" }, [{ p: "insert first" }]), group(2, { p: "third" }, [{ h: "insert last" }, { p: "last detail" }])] };
  const apply = (override: any = layer, raw = original, reviewedSource = reviewed, renderedSource = rendered) => applyInstructionLayer(raw, reviewedSource, renderedSource, { id: "target", file: "target.html" }, override);
  return { layer, apply, original, reviewed, rendered };
}

describe("controlled Academy source-guidance integration", () => {
  it("adds only Teams to the later owner layer and keeps all 35 other modules and metadata at the independent f31e827c checkpoint", () => {
    expect(ownerReviews.schemaVersion).toBe(1);
    expect(ownerReviews.modules.map((m: any) => m.id)).toEqual(["o-welcome", "o-members", "o-teams"]);
    expect(audit.filter((m: any) => m.ownerReviewedOn).map((m: any) => m.id)).toEqual(["o-welcome", "o-members", "o-teams"]);
    expect(objectHash(ownerReviews.modules.slice(0, 2))).toBe("f7ba5c3773db05f9739c685988700dd89a8c8fa0b4641780595a3c6f09ddb378");
    const others = ACADEMY_MODULES.filter(m => m.id !== "o-teams");
    expect(others).toHaveLength(35);
    // Fixed hashes captured from Git f31e827c, not mutable generated files at test time.
    expect(objectHash(others.map(m => [m.id, hash(selected(m.id, true).html)]))).toBe("524efc3d0080f8277a2792d337d6e7432e0a2b1fce4b65ddf1b7275a3ba62588");
    expect(objectHash(others.map(historicalCatalog))).toBe("2a746c084b71043bae10be9758ba0bc4554de531f5d8a4207854c071e3561339");
    expect(objectHash(audit.filter((m: any) => m.id !== "o-teams").map(historicalAudit))).toBe("cf716abecaa90f0e010593c56ae4f6078d6ca9d680b94b7b182da47dac010c7d");
    for (const row of audit.filter((m: any) => m.id !== "o-teams")) {
      expect(row.ownerReviewGroupCount, row.id).toBeUndefined();
      expect(row.ownerReviewBlockCount, row.id).toBeUndefined();
    }
    const review = ownerReviews.modules.find((m: any) => m.id === "o-teams");
    expect(review.baseSourceSha256).toBe("4c3afc6615a89dc2aecb21ddb5ec629a7fa286ad7aa5e79347fdbcf271402e4c");
    expect(review.baseRenderedSha256).toBe("dea8de81cdea1eacbf3e8d8f2e49fc5308ef00f6411659332a1d3e6a3526b324");
    expect(review.previousVersion).toBe("2a9394ebb1046e4b1926447061a1cfcaf5bbab6644c3c0db0974e846d8a60ac6");
    expect(review.additions).toHaveLength(1);
    expect(review.additions[0].afterBlockIndex).toBe(2);
    expect(review.additions[0].anchorSha256).toBe("ed8a5f0149e986674dc3a1664c9077b5a659ba36f8319845b701dfd99055a35b");
    expect(review.additions[0].blocks).toHaveLength(1);
    expect(Object.keys(review.additions[0].blocks[0])).toEqual(["note"]);
    expect(audit.find((m: any) => m.id === "o-teams")).toMatchObject({ ownerReviewGroupCount: 1, ownerReviewBlockCount: 1, ownerReviewPreviousVersion: review.previousVersion, ownerReviewBaseSourceSha256: review.baseSourceSha256, ownerReviewBaseRenderedSha256: review.baseRenderedSha256, ownerReviewChangeCount: review.changes.length });
    const current = ACADEMY_MODULES.find(m => m.id === "o-teams")!;
    expect(current).toMatchObject({ slides: 7, quizTotal: 1 });
    expect(current.version).toBe(audit.find((m: any) => m.id === "o-teams").reviewedSourceSha256);
    expect(current.version).not.toBe(review.previousVersion);
    expect(selected("o-teams").records.filter((m: any) => m.id !== "o-teams")).toHaveLength(47);
  });

  it("keeps exact original review provenance and all 36 explicit dispositions", () => {
    expect(hash(patchesText)).toBe(baseline.reviewPatchesSha256);
    expect(patches.modules).toHaveLength(29);
    expect(patches.modules.reduce((n: number, m: any) => n + m.changes.length, 0)).toBe(104);
    expect(patches.modules.filter((m: any) => m.versionPolicy === "material")).toHaveLength(21);
    expect(baseline.counts).toEqual({ modules: 36, reviewModules: 29, reviewChanges: 104, material: 21, compatible: 15, blocks: 475, quizzes: 60, slides: 329 });
    expect(additions.counts).toEqual({ modules: 28, insertionGroups: 34, blocks: 43 });
    expect(additions.modules).toHaveLength(28);
    expect(additions.modules.reduce((n: number, m: any) => n + m.additions.length, 0)).toBe(34);
    expect(additions.modules.reduce((n: number, m: any) => n + m.additions.reduce((sum: number, g: any) => sum + g.blocks.length, 0), 0)).toBe(43);
    const dispositions = [...additions.modules.map((m: any) => m.id), ...additions.unchangedModuleIds, ...additions.preservedModuleIds];
    expect(new Set(dispositions).size).toBe(36);
    expect(dispositions.slice().sort()).toEqual(ACADEMY_MODULES.map(m => m.id).sort());
    expect(additions.unchangedModuleIds).toEqual(["i-limits", "o-flow", "o-pulse", "o-success", "o-teams", "o-together", "o-welcome"]);
    expect(additions.preservedModuleIds).toEqual(["o-coverage"]);
  });

  it.each(additions.modules.map((m: any) => [m.id, m]))("%s binds its old fingerprints, all original blocks and quizzes to a genuinely new content version", (id: string, layer: any) => {
    const previous = baseline.modules.find((m: any) => m.id === id);
    const current = audit.find((m: any) => m.id === id);
    const catalog = ACADEMY_MODULES.find(m => m.id === id)!;
    const { records, lesson, masked } = beforeOwnerReview(id);
    expect(layer.sourceSha256).toBe(previous.sourceSha256);
    expect(layer.baseReviewedSourceSha256).toBe(previous.reviewedSourceSha256);
    expect(layer.renderedSha256).toBe(previous.renderedSha256);
    expect(layer.previousVersion).toBe(previous.version);
    expect(hash(selected(id).html)).toBe(current.renderedSha256);
    expect(current.baseReviewedSourceSha256).toBe(layer.baseReviewedSourceSha256);
    expect(current.baseRenderedSha256).toBe(layer.renderedSha256);
    expect(current.previousVersion).toBe(previous.version);
    expect(current.versionPolicy).toBe("material");
    expect(current.instructionVersionPolicy).toBe("material");
    expect(catalog.version).toBe(current.reviewedSourceSha256);
    expect(catalog.version).not.toBe(previous.version);
    expect(current.lessonChangeCount).toBe(previous.lessonChangeCount);
    expect(current.instructionGroupCount).toBe(layer.additions.length);
    expect(current.instructionBlockCount).toBe(layer.additions.reduce((n: number, g: any) => n + g.blocks.length, 0));
    expect(catalog.quizTotal).toBe(previous.quizTotal);
    expect(objectHash(lesson.blocks.filter((b: any) => b.quiz))).toBe(previous.quizBlocksSha256);
    expect(objectHash(records.filter((m: any) => m.id !== id))).toBe(previous.unselectedRecordsSha256);
    expect(hash(masked)).toBe(previous.maskedRenderedSha256); // Entire shell + raw unselected bytes unchanged.
    const restored = structuredClone(lesson);
    let offset = 0;
    const groups = [...layer.additions].sort((a: any, b: any) => a.afterBlockIndex - b.afterBlockIndex).map((group: any) => {
      const start = group.afterBlockIndex + 1 + offset;
      offset += group.blocks.length;
      return { ...group, start };
    });
    for (const group of [...groups].reverse()) {
      expect(restored.blocks.slice(group.start, group.start + group.blocks.length)).toEqual(group.blocks);
      for (const block of group.blocks) expect(() => validateInstructionBlock(block, id)).not.toThrow();
      restored.blocks.splice(group.start, group.blocks.length);
    }
    for (const group of groups) {
      expect(objectHash(group.afterBlock)).toBe(group.anchorSha256);
      let hosted = JSON.stringify(group.afterBlock);
      for (const [name, url] of Object.entries(assets)) hosted = hosted.split("img/" + name).join(String(url));
      expect(restored.blocks[group.afterBlockIndex]).toEqual(JSON.parse(hosted));
    }
    expect(restored.blocks).toHaveLength(previous.blockCount);
    expect(objectHash(restored.blocks)).toBe(previous.blocksSha256);
    expect(objectHash(restored)).toBe(previous.selectedLessonSha256); // All original numerics, roles, gates and metadata.
  });

  it("preserves all seven untouched modules and coverage content/version, allowing only its exact mobile wrapping override", () => {
    const coverageWrap = "/* academy-coverage-mobile-wrap: rendering only */\nbody.single .beat{overflow-wrap:anywhere}body.single .secban>div{min-width:0}\n";
    for (const id of [...additions.unchangedModuleIds, ...additions.preservedModuleIds]) {
      const previous = baseline.modules.find((m: any) => m.id === id);
      const { selectedLessonSha256, blocksSha256, blockCount, quizBlocksSha256, unselectedRecordsSha256, maskedRenderedSha256, ...previousAudit } = previous;
      const { html, lesson, records, masked } = beforeOwnerReview(id);
      const normalized = id === "o-coverage" ? html.replace(coverageWrap, "") : html;
      if (id === "o-coverage") expect(html.split(coverageWrap)).toHaveLength(2);
      else expect(html).not.toContain("academy-coverage-mobile-wrap");
      expect(hash(normalized), id).toBe(previous.renderedSha256);
      const currentAudit = historicalAudit(audit.find((m: any) => m.id === id));
      const ownerReview = ownerReviews.modules.find((m: any) => m.id === id);
      if (ownerReview) {
        const { ownerReviewPreviousVersion, ownerReviewBaseSourceSha256, ownerReviewBaseRenderedSha256, ownerReviewVersionPolicy, ownerReviewedOn, ownerReviewChangeCount, ownerReviewGroupCount, ownerReviewBlockCount, ...rest } = currentAudit;
        if (ownerReview.additions?.length) {
          expect(id).toBe("o-teams");
          expect(ownerReviewGroupCount).toBe(ownerReview.additions.length);
          expect(ownerReviewBlockCount).toBe(ownerReview.additions.reduce((n: number, group: any) => n + group.blocks.length, 0));
        } else {
          expect(ownerReviewGroupCount).toBeUndefined();
          expect(ownerReviewBlockCount).toBeUndefined();
        }
        expect({ ...rest, reviewedSourceSha256: ownerReviewBaseSourceSha256, renderedSha256: ownerReviewBaseRenderedSha256, version: ownerReviewPreviousVersion, versionPolicy: "compatible" }).toEqual(previousAudit);
      } else expect(currentAudit, id).toEqual({ ...previousAudit, renderedSha256: hash(html) });
      expect(objectHash(lesson), id).toBe(selectedLessonSha256);
      expect(objectHash(lesson.blocks), id).toBe(blocksSha256);
      expect(objectHash(lesson.blocks.filter((b: any) => b.quiz)), id).toBe(quizBlocksSha256);
      expect(objectHash(records.filter((m: any) => m.id !== id)), id).toBe(unselectedRecordsSha256);
      expect(hash(id === "o-coverage" ? masked.replace(coverageWrap, "") : masked), id).toBe(maskedRenderedSha256);
      expect(ownerReview ? currentAudit.ownerReviewPreviousVersion : historicalCatalog(ACADEMY_MODULES.find(m => m.id === id)!).version, id).toBe(previous.version);
    }
    expect(historicalCatalog(ACADEMY_MODULES.find(m => m.id === "o-coverage")!).version).toBe("1ce1d90139b9550e3bde6c0a5a608167f4e37ee2993ce131f4c90dcf02e5d670");
    expect(audit.filter((m: any) => m.versionPolicy === "material")).toHaveLength(33);
    expect(audit.filter((m: any) => m.versionPolicy === "compatible")).toHaveLength(3);
    expect(ACADEMY_MODULES.reduce((n, m) => n + m.quizTotal, 0)).toBe(60);
    expect(ACADEMY_MODULES.reduce((n, m) => n + m.slides, 0)).toBe(330);
    expect(ACADEMY_MODULES.reduce((n, m) => n + selected(m.id).lesson.blocks.length, 0)).toBe(519);
  });

  it("teaches source priority, exact native Klutch Decode and field/role/date boundaries without changing the form", () => {
    const klutch = instructionText("f-klutch");
    for (const phrase of ["DrivePlus member record first", "ChargeOver is a secondary cross-check", "Rental Docs", "Lookup Docs", "select the adjacent Decode button", "public NHTSA VIN service", "verified year, make and model", "Customer tab or Drivers page", "does not confirm copied VIN accuracy, ownership, member/lease assignment or coverage", "verified original start from the applicable approved source", "executed lease as a consistency check", "does not change the form's original-start/date logic", "Morgan's owner-only sign-off remain unchanged"]) expect(klutch, phrase).toContain(phrase);
    expect(klutch).not.toContain("Its name/control is not established");
    const native = fs.readFileSync(path.join(process.cwd(), "client/public/klutch-policy-documents.html"), "utf8");
    expect(native).toContain('maxlength="17"');
    expect(native).toContain('data-act="decode">Decode</button>');
    expect(native).toContain("https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/");
    expect(instructionText("o-driveplus")).toContain("VIN field in Klutch Policy Documents");
    expect(instructionText("o-driveplus")).toContain("a later re-signed agreement is not automatically retrospective");
    expect(instructionText("p-estimates")).toContain("do not substitute its VIN for the claimant vehicle");
    expect(instructionText("p-flow")).toContain("do not use the Whip member's documents for the claimant car");
    expect(instructionText("i-settle")).toContain("do not substitute the member's DrivePlus mailing address");
    expect(instructionText("o-ivr")).toContain("verified claim contacts and correspondence, not the member's address");
    expect(instructionText("i-docs")).toContain("Do not use the member profile for claimant DOB or occupation");
    expect(instructionText("o-notes")).toContain("two values/records, relevant version/date, what remains unresolved and who owns the next check");
    expect(taught("f-klutch")).toContain("CREATED_NOT_SENT");
  });

  it("keeps the irrelevant demonstration name out of the other 35 selected lessons and non-Teams source guidance", () => {
    for (const module of ACADEMY_MODULES.filter(m => m.id !== "o-teams")) expect(taught(module.id), module.id).not.toMatch(/Mauricio/i);
    for (const layer of additions.modules.filter((m: any) => m.id !== "o-teams")) expect(JSON.stringify(layer.additions), layer.id).not.toMatch(/Mauricio/i);
    for (const id of ["o-systems", "o-driveplus", "i-snapsheet", "f-klutch"]) {
      expect(instructionText(id), id).not.toMatch(/owner-authorized|sanitized|demonstration|walkthrough|exact.*control.*labels|must be shown|trainer must show|Do not assume DrivePlus has a decoder/i);
    }
    // The earlier per-module hash checks preserve all unselected embedded bytes,
    // original blocks/quizzes and immutable source provenance, even if they contain legacy text.
  });

  it("teaches usable source paths and a positive native VIN destination in the four clarified lessons", () => {
    for (const id of ["o-systems", "o-driveplus", "i-snapsheet", "f-klutch"]) {
      const text = instructionText(id);
      for (const phrase of ["Rentals Board", "Active Rentals", "Rental History", "plate", "driver name", "rental ID", "Customer", "Drivers", "Vehicle", "Rental Docs"]) expect(text, `${id}: ${phrase}`).toContain(phrase);
    }
    const systems = instructionText("o-systems");
    for (const phrase of ["In Claims Desk, open Document Generator", "all Document Generator documents are used for claims", "Snapsheet handles claims", "Smartsheet boards are separate tracking tools, not Claims Desk"]) expect(systems, phrase).toContain(phrase);
    const driveplus = instructionText("o-driveplus");
    for (const phrase of ["17-character VIN", "VIN field in Klutch Policy Documents", "adjacent Decode button", "public NHTSA VIN service", "type the verified year, make and model", "Decode proves none of those relationships"]) expect(driveplus, phrase).toContain(phrase);
    const klutch = additions.modules.find((m: any) => m.id === "f-klutch");
    expect(klutch.additions).toHaveLength(1);
    expect(klutch.additions[0].blocks).toHaveLength(4);
    expect(klutch.additions[0].blocks.map((b: any) => Object.keys(b))).toEqual([["h"], ["table"], ["flow"], ["p"]]);
  });

  it("uses recorded Whip addresses without member reconfirmation while keeping coverage review independent", () => {
    const blocks = selected("f-klutch").lesson.blocks;
    const address = blocks[8].table.rows[0][1];
    const resolution = blocks[9].flow.at(-1).d;
    for (const text of [address, resolution]) {
      for (const phrase of ["DrivePlus", "ChargeOver", "Whip produces the documents", "authoritative records", "recorded"]) expect(text, phrase).toContain(phrase);
      expect(text).not.toMatch(/confirm the current mailing address with the member|record the verified source\/date/i);
    }
    expect(resolution).toContain("Never overwrite a historical address with today's value");
    expect(resolution).toContain("through the existing coverage review, independently of the accuracy of Whip-produced records");
    expect(taught("o-driveplus")).toContain("keep historical addresses tied to their original records");
  });

  it("clarifies Lease terminated for ended rentals only, with the verified record date and original cancellation table intact", () => {
    const { lesson } = selected("f-klutch");
    const text = instructionText("f-klutch");
    expect(text).toContain("Select Lease terminated when the member is no longer in the rental, using the verified lease-end/return record date");
    expect(text).toContain("Leave Lease terminated off if the member is still renting");
    expect(text).not.toMatch(/(?:today|accident date|date of loss).{0,60}lease-end\/return/i);
    const cancellation = lesson.blocks.find((b: any) => b.table?.head[0] === "Document").table.rows.find((r: string[]) => r[0] === "Cancellation notice");
    expect(cancellation).toEqual(["Cancellation notice", "Created when the lease is terminated. Select lease terminated and enter the date."]);
  });

  it("keeps historical passing attempts immutable on their prior versions, never relabeling them as new current completions", () => {
    const oldRows: TrainingAcademyRun[] = baseline.modules.map((m: any, i: number) => ({ attemptId: `historical-${i}`, userId: 41, moduleId: m.id, version: m.version, slides: m.slides, quizTotal: m.quizTotal, slide: m.slides, correct: m.quizTotal, total: m.quizTotal, passed: true, startedAt: 100, expiresAt: 1000, completedAt: 200, updatedAt: 200 }));
    const before = JSON.stringify(oldRows);
    const historicalSummary = academySummary(oldRows);
    expect(historicalSummary.completed).toBe(5); // Coverage has a later owner document-authority correction too.
    const revised = [...new Map([...additions.modules, ...ownerReviews.modules, ...authorityReviews.modules].map((m: any) => [m.id, m])).values()];
    for (const layer of revised) {
      expect(historicalSummary.modules.find(m => m.id === layer.id)).toMatchObject({ complete: false, finished: false, correct: null, currentProgress: null });
      const old = oldRows.find(m => m.moduleId === layer.id)!;
      expect(() => requireAcademyRun(old, 41, 300)).toThrow("This module version has changed");
    }
    const newRows = revised.map((layer: any, i: number) => {
      const m = ACADEMY_MODULES.find(m => m.id === layer.id)!;
      return { ...oldRows.find(r => r.moduleId === layer.id)!, attemptId: `current-${i}`, version: m.version, slides: m.slides, slide: m.slides, startedAt: 300, completedAt: 400 };
    });
    expect(academySummary([...oldRows, ...newRows]).completed).toBe(36);
    expect(JSON.stringify(oldRows)).toBe(before);
  });

  it("applies descending original indices to the actual SINGLE record and leaves all other bytes alone", () => {
    const f = guardFixture();
    const result = f.apply();
    const records = JSON.parse(result.match(/const M=(.*);\n/)![1]);
    expect(records[0]).toEqual({ id: "unselected", blocks: [{ p: "do not touch" }] });
    expect(result).toContain('[ { "id": "unselected", "blocks": [{"p":"do not touch"}] }, ');
    expect(records[1].blocks).toEqual([{ p: "first" }, { p: "insert first" }, { h: "second" }, { p: "third" }, { h: "insert last" }, { p: "last detail" }]);
    expect(f.apply()).toBe(result); // Repeatable from stable reviewed source, never cumulative insertions.
  });

  it.each(["sourceSha256", "baseReviewedSourceSha256", "renderedSha256"])("refuses a stale %s before using any index", field => {
    const f = guardFixture();
    expect(() => f.apply({ ...f.layer, [field]: "stale" })).toThrow("fingerprint changed");
  });

  it("refuses stale anchors, wrong SINGLEs, duplicate/out-of-range indices and unsupported review-only block schemas", () => {
    const f = guardFixture();
    const changed = structuredClone(f.layer);
    changed.additions[0].afterBlock = { p: "stale anchor" };
    expect(() => f.apply(changed)).toThrow("anchor changed");
    const wrongSingle = f.reviewed.replace('const SINGLE={"id":"target"}', 'const SINGLE={"id":"unselected"}');
    expect(() => f.apply({ ...f.layer, baseReviewedSourceSha256: hash(wrongSingle) }, f.original, wrongSingle)).toThrow("SINGLE mismatch");
    for (const index of [-1, 0.5, 100]) {
      const bad = structuredClone(f.layer); bad.additions[0].afterBlockIndex = index;
      expect(() => f.apply(bad)).toThrow("invalid or duplicate anchor index");
    }
    expect(() => f.apply({ ...f.layer, additions: [f.layer.additions[0], f.layer.additions[0]] })).toThrow("duplicate anchor");
    for (const block of [{ quiz: { items: [] } }, { note: { html: "unsupported", kind: "info" } }, { flow: [{ title: "unsupported", text: "unsupported", kind: "info" }] }, { table: { head: ["A", "B"], rows: [["short"]] } }]) expect(() => validateInstructionBlock(block, "target")).toThrow();
  });
});
