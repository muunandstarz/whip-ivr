import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
import { KLUTCH_DOCUMENT_LABELS, KLUTCH_DOCUMENT_TYPES, KLUTCH_STATES } from "../shared/klutchPolicy";

const root = path.join(process.cwd(), "server/trainingAcademy");
const audit = JSON.parse(fs.readFileSync(path.join(root, "source-audit.json"), "utf8"));
const patches = JSON.parse(fs.readFileSync(path.join(root, "review-patches.json"), "utf8"));
const instructions = JSON.parse(fs.readFileSync(path.join(root, "instruction-additions.json"), "utf8"));
function html(id: string) { return fs.readFileSync(path.join(root, "modules", id + ".html"), "utf8"); }
function lesson(id: string) {
  return JSON.parse(html(id).match(/const M=(.*);\n/)![1]).find((m: { id: string }) => m.id === id);
}
function json(id: string) { return JSON.stringify(lesson(id)); }
function load(id: string) {
  const source = html(id);
  const module = ACADEMY_MODULES.find(m => m.id === id)!;
  const window = new Window({ url: "https://academy.test" + module.moduleHref, settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
  window.scrollTo = () => {};
  window.document.write(source.replace(/<script>[\s\S]*<\/script>/, ""));
  window.eval(source.slice(source.indexOf("<script>") + 8, source.lastIndexOf("</script>")));
  return window;
}

describe("2026-12-03 learner review source integrity", () => {
  it("binds every rendered file and learning version to the explicit audit without invalidating compatible completions", () => {
    expect(audit).toHaveLength(36);
    expect(patches.modules).toHaveLength(29);
    expect(patches.modules.filter((m: any) => m.versionPolicy === "material")).toHaveLength(21);
    expect(patches.modules.reduce((n: number, m: any) => n + m.changes.length, 0)).toBe(104);
    expect(instructions.modules).toHaveLength(28);
    expect(audit.filter((m: any) => m.versionPolicy === "material")).toHaveLength(32);
    expect(audit.filter((m: any) => m.versionPolicy === "compatible")).toHaveLength(4);
    for (const module of ACADEMY_MODULES) {
      const row = audit.find((r: any) => r.id === module.id);
      expect(crypto.createHash("sha256").update(html(module.id)).digest("hex"), module.id).toBe(row.renderedSha256);
      expect(row.slides, module.id).toBe(module.slides);
      expect(row.quizTotal, module.id).toBe(module.quizTotal);
      expect(row.version, module.id).toBe(module.version);
      expect(module.version, module.id).toBe(row.versionPolicy === "material" ? row.reviewedSourceSha256 : row.sourceSha256);
      expect(lesson(module.id).title).toBe(module.title);
    }
  });
  it("keeps all standalone previous/next/index destinations on canonical app routes", () => {
    for (const module of ACADEMY_MODULES) {
      const single = JSON.parse(html(module.id).match(/const SINGLE=(.*);\n/)![1]);
      expect(single.hub).toBe("/training");
      for (const neighbor of [single.prev, single.next].filter(Boolean)) {
        expect(ACADEMY_MODULES.some(m => m.moduleHref === neighbor[1]), module.id).toBe(true);
        expect(neighbor[1]).not.toMatch(/\.html$/);
      }
    }
  });
  it("keeps the nine-jurisdiction training scope and numeric limits unchanged", () => {
    expect(lesson("i-states").title).toBe("Coverage and limits in our nine states");
    expect(lesson("p-limits").title).toBe("Property damage coverage and limits in our nine states");
    const injury = lesson("i-states").blocks.find((b: any) => b.table?.head[0] === "State").table.rows;
    expect(injury.map((r: any) => r.slice(0, 3))).toEqual([
      ["MD", "30 / 60", "15"], ["GA", "25 / 50", "25"], ["FL", "10 / 20", "10"],
      ["IL", "25 / 50", "20"], ["VA", "50 / 100", "25"], ["PA", "15 / 30", "5"],
      ["NJ", "35 / 70", "25"], ["MA", "20 / 40", "5"], ["TX", "30 / 60", "25"],
    ]);
    expect(json("i-states")).toContain("not confirmation");
    expect(json("p-limits")).toContain("not confirmed Whip policy limits");
  });
  it("uses the actual six-type Klutch catalog and creation-versus-delivery semantics", () => {
    expect(KLUTCH_DOCUMENT_TYPES).toHaveLength(6);
    const rows = lesson("f-klutch").blocks.find((b: any) => b.table).table.rows;
    expect(rows).toHaveLength(6);
    expect(rows.some((r: any) => r[0] === KLUTCH_DOCUMENT_LABELS.direction_of_pay)).toBe(true);
    expect(rows.some((r: any) => r[0] === "PIP endorsement")).toBe(false);
    expect(json("f-klutch")).toContain("CREATED_NOT_SENT");
    expect(json("f-klutch")).toContain(KLUTCH_STATES.join(", ").replace(", MA, TX", ", MA and TX"));
    expect(json("f-klutch")).not.toContain("PIP is always the state minimum");
    expect(json("o-tnc")).toContain("without a manager-approval or carrier-evidence requirement for those actions");
  });
  it("corrects concrete QA and evidence defects without assigning an ambiguous identity", () => {
    expect(json("o-teams")).toContain("D’emily and Daniel Giono");
    expect(json("o-teams")).not.toContain("Demily Flores");
    expect(json("o-roles")).toContain("team touchpoints listed");
    expect(json("o-roles")).not.toContain("Dianel");
    expect(json("o-places")).toContain("Total Recon — Laurel");
    expect(json("o-notes")).toContain("Document every call");
    expect(json("i-role")).toContain("not a prerequisite");
    expect(json("i-investigate")).not.toContain("driver dies in the vehicle");
    expect(json("i-investigate")).toContain("not an automatic at-fault finding");
    expect(json("i-limits")).toContain("permission to record");
    expect(json("i-settle")).toContain("executed release");
    for (const id of ["o-slack", "i-slack"]) {
      expect(json(id)).toContain("does not by itself prove a recorded statement");
      expect(json(id)).not.toContain("authoritative completion message");
    }
  });
});

describe("reviewed native learner runtime", () => {
  it("traverses every native gate, emits complete only once on final-slide revisits, and keeps first-answer scores", async () => {
    for (const module of ACADEMY_MODULES) {
      const window = load(module.id);
      try {
        (window as any).__academyEvents = [];
        window.eval("emit=(type,extra)=>window.__academyEvents.push({type,...extra});setBeat(0,true)");
        const total = module.quizTotal;
        let wrongPicked = false;
        for (let steps = 0; steps < 250; steps++) {
          const current = window.document.querySelector("#col .beat.cur")!;
          for (const flip of current.querySelectorAll(".flip:not([data-seen])")) (flip as any).click();
          for (const quiz of current.querySelectorAll(".qz:not([data-done])")) {
            const correct = Number((quiz as any).dataset.ans);
            const options = [...quiz.querySelectorAll(".qo")];
            // Each run intentionally misses one answer; a later click must not repair its score.
            const choice = !wrongPicked ? options.find(b => Number((b as any).dataset.k) !== correct)! : options[correct];
            (choice as any).click();
            if (!wrongPicked) {
              wrongPicked = true;
              (options[correct] as any).click();
              expect(quiz.querySelectorAll(".qo.no"), module.id).toHaveLength(1);
            }
          }
          if (current === window.document.querySelector("#col .beat:last-child")) break;
          window.eval("advance()");
        }
        const events = (window as any).__academyEvents;
        const completion = events.filter((e: any) => e.type === "complete");
        expect(completion, module.id).toHaveLength(1);
        expect(completion[0], module.id).toMatchObject({ total, correct: total - 1 });
        expect(events.filter((e: any) => e.type === "progress").map((e: any) => e.slide)).toEqual(Array.from({ length: module.slides }, (_, i) => i + 1));
        window.eval("back();advance()");
        expect(events.filter((e: any) => e.type === "complete"), module.id).toHaveLength(1);
        expect(window.document.querySelector(".qw")?.getAttribute("role")).toBe("status");
        expect(window.document.querySelector(".qs")?.getAttribute("aria-live")).toBe("polite");
        expect(window.document.querySelector(".qw")?.textContent).toContain("Incorrect. Correct answer:");
        expect(window.document.querySelector(".qs")?.textContent).toContain("This attempt records your first answer");
      } finally { await window.happyDOM.abort(); }
    }
  }, 30000);
  it("opens and closes the screenshot dialog by keyboard and restores focus without touching the bridge", async () => {
    const window = load("o-snapsheet");
    try {
      const trigger = window.document.querySelector(".zoom") as any;
      expect(trigger.getAttribute("role")).toBe("button");
      expect(trigger.tabIndex).toBe(0);
      trigger.focus();
      trigger.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      const dialog = window.document.querySelector("#lb") as any;
      const close = window.document.querySelector("#lbClose") as any;
      expect(dialog.hidden).toBe(false);
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(window.document.activeElement).toBe(close);
      close.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      expect(window.document.activeElement).toBe(close);
      close.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(dialog.hidden).toBe(true);
      expect(window.document.activeElement).toBe(trigger);
    } finally { await window.happyDOM.abort(); }
  });
});
