import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";
import { KLUTCH_DOCUMENT_LABELS, KLUTCH_DOCUMENT_TYPES, KLUTCH_STATES } from "../shared/klutchPolicy";
import { OWNER_TEAMS_KEYBOARD_ADDITION } from "./trainingAcademy/owner-review.mjs";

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
    expect(audit.filter((m: any) => m.versionPolicy === "material")).toHaveLength(33);
    expect(audit.filter((m: any) => m.versionPolicy === "compatible")).toHaveLength(3);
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
    // Keep the historical correction exact; later sourced personnel are not
    // required to repeat it or inferred to be the same identity.
    const historicalTeamsReview = JSON.stringify(patches.modules.find((m: any) => m.id === "o-teams").changes);
    expect(historicalTeamsReview).toContain("D’emily and Daniel Giono");
    expect(historicalTeamsReview).not.toContain("Demily Flores");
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
  it("keeps Teams disclosures semantic and closed without new portraits, network code or learning gates", async () => {
    const source = html("o-teams");
    expect(source.split(OWNER_TEAMS_KEYBOARD_ADDITION)).toHaveLength(2);
    for (const module of ACADEMY_MODULES.filter(m => m.id !== "o-teams")) expect(html(module.id), module.id).not.toContain("academy-owner-who-keyboard-o-teams:");
    expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|<script[^>]+src=/i);
    const window = load("o-teams");
    try {
      const directory = window.document.querySelector("#col .academy-who")!;
      expect(directory).not.toBeNull();
      const disclosures = [...directory.querySelectorAll("details")];
      const outer = disclosures.filter(d => !d.parentElement?.closest("details"));
      expect(outer).toHaveLength(4); // Count top-level groups only; market subgroups may be nested.
      expect(outer.map(d => d.querySelector(":scope > summary")?.textContent?.trim())).toEqual([
        "Leadership & shared services", "Claims: the teams behind the file",
        "Operations: how we work together", "Market CSAs & customer-facing teams",
      ]);
      for (const disclosure of disclosures) {
        expect(disclosure.hasAttribute("open")).toBe(false);
        expect(disclosure.querySelectorAll(":scope > summary")).toHaveLength(1);
        expect(disclosure.querySelector("summary")?.getAttribute("role")).toBeNull();
      }
      expect(directory.querySelectorAll("img,iframe,script,.flip,.qz,.ans-host,.pause,.casefile")).toHaveLength(0);
      expect(window.document.querySelectorAll("#col .beat")).toHaveLength(7);
      expect(window.document.querySelectorAll("#col .flip")).toHaveLength(8);
      expect(window.document.querySelectorAll("#col .qz")).toHaveLength(1);
      expect(lesson("o-teams").blocks.find((b: any) => b.quiz).quiz.items.map((q: any) => q.ans)).toEqual([1]);
    } finally { await window.happyDOM.abort(); }
  });

  it("keeps sourced leadership aliases, cross-business titling and approximate directory size in the Teams guide", async () => {
    const window = load("o-teams");
    try {
      const directory = window.document.querySelector("#col .academy-who")!;
      const outer = [...directory.querySelectorAll("details")].filter(d => !d.parentElement?.closest("details"));
      const leadership = outer[0];
      const rows = [...leadership.querySelectorAll(".academy-who-row")];
      const rowFor = (name: string) => {
        const row = rows.find(r => r.querySelector("strong")?.textContent?.trim() === name);
        expect(row, name).toBeDefined();
        return row!;
      };
      const finance = rowFor("Federico Garcia Lopez (Feddy)");
      expect(finance.querySelector("span")?.textContent).toBe("CFO");
      expect(finance.querySelector("p")?.textContent).toContain("Leads Finance");
      const technology = rowFor("Mauricio Hernandez (Maury)");
      expect(technology.querySelector("span")?.textContent).toBe("Head of Technology");
      expect(technology.querySelector("p")?.textContent).toContain("system/access problems");
      expect(directory.textContent).not.toMatch(/\bMallory\b/);
      const titling = rowFor("Erica Magaro");
      expect(titling.querySelector("span")?.textContent).toBe("Head of Fleet Management / titling");
      for (const phrase of ["claims vehicles", "MetroCars", "Carplex", "other businesses", "title, lien and salvage paperwork", "not only claim-related vehicles"]) expect(titling.querySelector("p")?.textContent, phrase).toContain(phrase);
      const intro = directory.querySelector(".academy-who-intro")?.textContent;
      expect(intro).toContain("Roughly 150 people");
      expect(intro).toContain("149 employee profiles on December 4, 2026");
      expect(intro).toContain("approximate directory-based size, not a payroll headcount");
      expect(intro).not.toMatch(/\bexactly\s+(?:149|150)|\b(?:149|150)\s+(?:unique|distinct)\s+(?:employees|people)|\b(?:149|150)\s+(?:confirmed|verified)\s+(?:employees|people)/i);
      const claimsRows = [...outer[1].querySelectorAll(".academy-who-row")];
      for (const [names, title, responsibility] of [
        ["Natashia · Jovel · Annie · Lorraine", "First Party", "The Whip vehicle"],
        ["Ana · Bennet · Carlito", "Intakes", "Member contact, statement"],
        ["MJ · Daryl", "Processors", "return the claim number"],
      ]) {
        const row = claimsRows.find(r => r.querySelector("strong")?.textContent?.trim() === names);
        expect(row, names).toBeDefined();
        expect(row?.querySelector("span")?.textContent).toBe(title);
        expect(row?.querySelector("p")?.textContent).toContain(responsibility);
      }
      const provenance = directory.querySelector(".academy-who-source")?.textContent;
      expect(provenance).toContain("December 4, 2026");
      expect(provenance).toContain("Group membership is a contact roster, not claim authority or proof of today’s availability");
    } finally { await window.happyDOM.abort(); }
  });

  it("yields summary keys without progress or gate credit, preserves ordinary navigation and first-answer completion", async () => {
    const window = load("o-teams");
    try {
      (window as any).__academyEvents = [];
      window.eval("emit=(type,extra)=>window.__academyEvents.push({type,...extra});setBeat(0,true)");
      const events = (window as any).__academyEvents;
      const summaries = [...window.document.querySelectorAll(".academy-who summary")];
      const directoryBeat = summaries[0].closest(".beat")!;
      const beats = [...window.document.querySelectorAll("#col .beat")];
      // Reach the directory only by satisfying the original flips.
      for (let steps = 0; steps < 20 && window.document.querySelector("#col .beat.cur") !== directoryBeat; steps++) {
        const current = window.document.querySelector("#col .beat.cur")!;
        for (const flip of current.querySelectorAll(".flip:not([data-seen])")) (flip as any).click();
        window.eval("advance()");
      }
      expect(window.document.querySelector("#col .beat.cur")).toBe(directoryBeat);
      for (const summary of summaries) {
        (summary as any).focus();
        const before = JSON.stringify(events);
        for (const key of [" ", "Enter", "ArrowRight", "ArrowLeft", "PageDown", "PageUp"]) {
          const event = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
          summary.dispatchEvent(event);
          expect(event.defaultPrevented, key).toBe(false); // Native activation remains available.
          expect(window.document.querySelector("#col .beat.cur")).toBe(directoryBeat);
          expect(JSON.stringify(events)).toBe(before);
        }
        (summary as any).click();
        expect(JSON.stringify(events)).toBe(before);
      }
      const gatesBefore = [...window.document.querySelectorAll("#col .flip,#col .qz")].map(g => g.getAttribute("data-seen") ?? g.getAttribute("data-done"));
      for (const summary of summaries) (summary as any).click();
      expect([...window.document.querySelectorAll("#col .flip,#col .qz")].map(g => g.getAttribute("data-seen") ?? g.getAttribute("data-done"))).toEqual(gatesBefore);
      (window.document.activeElement as any).blur();
      expect(window.document.activeElement.closest(".academy-who summary")).toBeNull();
      const navigation = new window.KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
      window.dispatchEvent(navigation);
      expect(navigation.defaultPrevented).toBe(true);
      expect(window.document.querySelector("#col .beat.cur")).toBe(beats[beats.indexOf(directoryBeat) + 1]);
      // Clicking an off-beat disclosure cannot unlock the untouched quiz gate.
      const quiz = window.document.querySelector("#col .qz") as any;
      const quizBeat = quiz.closest(".beat");
      for (let steps = 0; steps < 20 && window.document.querySelector("#col .beat.cur") !== quizBeat; steps++) window.eval("advance()");
      expect(window.document.querySelector("#col .beat.cur")).toBe(quizBeat);
      expect(quiz.dataset.done).toBeUndefined();
      const beforeQuiz = JSON.stringify(events);
      for (const summary of summaries) (summary as any).click();
      window.eval("advance()");
      expect(JSON.stringify(events)).toBe(beforeQuiz);
      expect(quiz.dataset.done).toBeUndefined();
      const options = [...quiz.querySelectorAll(".qo")];
      (options[0] as any).click();
      (options[1] as any).click();
      expect(quiz.querySelectorAll(".qo.no")).toHaveLength(1);
      for (let steps = 0; steps < 10 && window.document.querySelector("#col .beat.cur") !== beats.at(-1); steps++) window.eval("advance()");
      expect(events.filter((e: any) => e.type === "progress").map((e: any) => e.slide)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(events.filter((e: any) => e.type === "complete")).toEqual([expect.objectContaining({ correct: 0, total: 1, passed: false })]);
      window.eval("back();advance()");
      expect(events.filter((e: any) => e.type === "complete")).toHaveLength(1);
    } finally { await window.happyDOM.abort(); }
  });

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
