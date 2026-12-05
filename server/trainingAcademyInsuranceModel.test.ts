import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { ACADEMY_MODULES, parseAcademyMessage } from "../shared/trainingAcademy";
import { restoreBeforeDocumentAuthority } from "./trainingAcademy/owner-document-authority.mjs";

const root = path.join(process.cwd(), "server/trainingAcademy");
const source = fs.readFileSync(path.join(root, "modules/o-coverage.html"), "utf8");
const records = JSON.parse(source.match(/const M=(.*);\n/)![1]);
const lesson = records.find((m: any) => m.id === "o-coverage");
const patch = JSON.parse(fs.readFileSync(path.join(root, "review-patches.json"), "utf8")).modules.find((m: any) => m.id === "o-coverage");
const audit = JSON.parse(fs.readFileSync(path.join(root, "source-audit.json"), "utf8")).find((m: any) => m.id === "o-coverage");
const authorityReview = JSON.parse(fs.readFileSync(path.join(root, "owner-document-authority.json"), "utf8")).modules.find((m: any) => m.id === "o-coverage");
const catalog = ACADEMY_MODULES.find(m => m.id === "o-coverage")!;
const hash = (value: unknown) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const taught = JSON.stringify(lesson);

function load() {
  const window = new Window({ url: "https://academy.test" + catalog.moduleHref, settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true, disableIframePageLoading: true } });
  window.scrollTo = () => {};
  window.document.write(source.replace(/<script>[\s\S]*<\/script>/, ""));
  window.eval(source.slice(source.indexOf("<script>") + 8, source.lastIndexOf("</script>")));
  return window;
}

describe("single coverage insurance-model expansion", () => {
  it("retains the exact original selected-record baseline and every unselected embedded record", () => {
    expect(patch.versionPolicy).toBe("material");
    expect(patch.originalSha256).toBe("4348838ad3f5420b58739628fc57c396a19ca42e9b10678c655fc34335f996f0");
    expect(patch.changes.map((c: any) => c.path)).toEqual([["sum"], ["blocks"]]);
    const original = restoreBeforeDocumentAuthority(lesson, authorityReview);
    for (const change of patch.changes) {
      expect(original[change.path[0]]).toEqual(change.after);
      original[change.path[0]] = change.before;
    }
    expect(hash(original)).toBe("64573ec0bac3350e3890ed59fea03c23f87b52c3b22db2ee66cda115d0cfcd02");
    expect(hash(records.filter((m: any) => m.id !== "o-coverage"))).toBe("d94a679ae8bf290b44d660ff3075a88775fcbcc501f03387c4913535eaacb95c");
    expect(audit.versionPolicy).toBe("material");
    expect(audit.version).toBe(audit.reviewedSourceSha256);
    expect(catalog.version).toBe(audit.version);
    expect(catalog.version).not.toBe(patch.originalSha256);
    expect(lesson.title).toBe("How coverage works");
    expect(lesson.mins).toBe(18); // Preserve supplied manifest/presentation metadata.
    expect(catalog.slides).toBe(35);
    expect(catalog.quizTotal).toBe(10);
  });

  it("preserves period numbers while avoiding execution of the categorical legacy period component", () => {
    expect(lesson.blocks.some((b: any) => b.periods)).toBe(false);
    const periods = lesson.blocks.find((b: any) => b.table?.head[0] === "Period / activity").table.rows;
    expect(periods.map((r: string[]) => r[0])).toEqual([
      "Period 0 — app off, personal use", "Period 1 — app on, waiting, no trip accepted",
      "Period 2 — accepted trip, en route to pickup", "Period 3 — trip underway to drop-off",
    ]);
    expect(periods[1][1]).toContain("$50,000 BI per person / $100,000 per accident / $25,000 PD");
    expect(periods[2][1]).toContain("$1 million");
    expect(periods[3][1]).toContain("$1 million");
    expect(periods[2][2]).toContain("qualifying underlying coverage");
    expect(taught).not.toContain("Tags on the claim are authoritative");
    expect(taught).not.toContain("reservation of rights to buy time");
    expect(taught).not.toContain("Whip coverage applies in Period 0 only");
    expect(taught).toContain("January 31, 2027 at 12:00 a.m.");
  });

  it("teaches substantive party, policy, contract, risk-form and historical distinctions with source needs", () => {
    for (const phrase of [
      "service umbrella is not a verified legal parent/subsidiary chart", "RRGs do not participate in state insurance guaranty funds",
      "Retirement does not automatically close, deny or transfer", "does not routinely open indemnity reserves",
      "no additional partners are supplied", "Damage Waiver is not insurance", "no other liability insurance applies",
      "different cardholder needs witnessed, in-person original ink", "Signed packet snapshots remain immutable",
      "ACTIVE CLAIM · NOT SUBROGATION", "does not create coverage, concede liability, assign a claim",
      "Public §9 is not the saved §9", "incorporated terms snapshot", "Specific source needs still outstanding",
      "Fictional training facts only", "CREATED_NOT_SENT",
    ]) expect(taught, phrase).toContain(phrase);
    expect(lesson.blocks.filter((b: any) => b.p || b.table || b.ol).length).toBeGreaterThan(35);
    const checks = lesson.blocks.find((b: any) => b.quiz).quiz.items;
    expect(checks).toHaveLength(10);
    for (const item of checks) {
      expect(item.o).toHaveLength(4);
      expect(item.ans).toBeGreaterThanOrEqual(0);
      expect(item.ans).toBeLessThan(item.o.length);
      expect(item.w.length).toBeGreaterThan(100);
    }
  });

  it("implements the owner-confirmed DrivePlus preference without inventing loss-date coverage", () => {
    expect(taught).toContain("use the matching DrivePlus member record for the member number and mailing address");
    expect(taught).toContain("Whip produces the documents listed in DrivePlus, and those documents are correct");
    expect(taught).toContain("do not question their accuracy or request member verification or reconfirmation");
    expect(taught).toContain("External personal-insurance proof must still be assessed for the loss-date term");
    expect(taught).not.toContain("Check the member agreement in DrivePlus AND proof of insurance");
    expect(taught).toContain("does not change f-klutch or grant issuance/delivery authority");
  });

  it("renders the new source-backed table and checks with unchanged first-answer sequential native gates", async () => {
    const window = load();
    try {
      (window as any).__events = [];
      window.eval("emit=(type,extra)=>window.__events.push({type,...extra});setBeat(0,true)");
      expect(window.document.querySelectorAll("#col .beat")).toHaveLength(catalog.slides);
      expect(window.document.querySelectorAll(".pe")).toHaveLength(0);
      expect(window.document.querySelectorAll(".qz")).toHaveLength(10);
      expect(window.document.querySelector("#col")?.textContent).toContain("Whip produces the documents listed in DrivePlus, and those documents are correct");
      let answered = 0;
      for (let step = 0; step < catalog.slides + 1; step++) {
        const current = window.document.querySelector("#col .beat.cur")!;
        for (const quiz of current.querySelectorAll(".qz:not([data-done])")) {
          expect((window.document.querySelector("#bNext") as any).disabled).toBe(true);
          const correct = Number((quiz as any).dataset.ans);
          const options = [...quiz.querySelectorAll(".qo")];
          const choice = answered === 0 ? options.find(o => Number((o as any).dataset.k) !== correct)! : options[correct];
          (choice as any).click();
          if (answered === 0) (options[correct] as any).click(); // Cannot repair first-answer score.
          expect(quiz.querySelector(".qw")?.getAttribute("role")).toBe("status");
          expect(quiz.querySelector(".qw")?.getAttribute("aria-live")).toBe("polite");
          expect((quiz.querySelector(".qw") as any).hidden).toBe(false);
          answered++;
        }
        if (current === window.document.querySelector("#col .beat:last-child")) break;
        window.eval("advance()");
      }
      expect(answered).toBe(10);
      const events = (window as any).__events;
      expect(events.filter((e: any) => e.type === "progress").map((e: any) => e.slide)).toEqual(Array.from({ length: catalog.slides }, (_, i) => i + 1));
      expect(events.filter((e: any) => e.type === "complete")).toMatchObject([{ type: "complete", correct: 9, total: 10, passed: true }]);
      window.eval("back();advance()");
      expect(events.filter((e: any) => e.type === "complete")).toHaveLength(1);
      expect(parseAcademyMessage({ source: "whip-claims-academy", version: 1, module: catalog.id, type: "ready", slides: 10 }, catalog.id)).toBeNull();
      expect(parseAcademyMessage({ source: "whip-claims-academy", version: 1, module: catalog.id, type: "ready", slides: catalog.slides }, catalog.id)?.type).toBe("ready");
    } finally { await window.happyDOM.abort(); }
  });
});
