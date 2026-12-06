import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ACADEMY_TOOLS, toolMediaReady } from "../shared/academyToolsCatalog";
import { ACADEMY_MODULES } from "../shared/trainingAcademy";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const desk = ACADEMY_TOOLS.find(module => module.id === "tools-claims-desk")!;
const pulse = ACADEMY_TOOLS.find(module => module.id === "tools-claims-pulse")!;

describe("final Claims Desk and Claims Pulse narration scope", () => {
  it("limits Call Performance to the owner's exact eleven-word sentence", () => {
    expect(desk.version).toBe("claims-desk-20261206-v2");
    expect(toolMediaReady(desk)).toBe(true);
    expect(desk.media!.transcript).toHaveLength(6);
    const section = desk.media!.transcript[2];
    expect(section.title).toBe("Find the Aircall metrics breakdown");
    expect(section.text).toBe("Call performance provides a further breakdown of Aircall metrics and data");
    expect(section.text.split(/\s+/)).toHaveLength(11);
  });

  it("describes what Reference Hub provides with the Ask and Claude aside removed from chapter 04", () => {
    const section = desk.media!.transcript[3];
    expect(section.title).toBe("Find calculators and claims references");
    for (const phrase of [
      "Reference Hub brings together calculators, legal references, and practical claims resources",
      "pro rata, loss of use, diminished value, subrogation, and total loss",
      "liability guide, traffic laws, negligence rules, and denied claim escalation",
      "Use search to find a resource by name or by information indexed within it",
      "Open the full resource to read its guidance and use its tools",
    ]) expect(section.text).toContain(phrase);
    expect(`${section.title} ${section.text}`).not.toMatch(/\bAsk\b|\bClaude\b|No answer has been generated/i);
  });

  it.each([
    { index: 0, title: "Start at Home and read your priorities", hash: "03e6a66675746d0e8127cc66f17355b509341b841be9fb9186d1227af0cdc33e" },
    { index: 1, title: "Find the intake and read its callback context", hash: "b2f10b0fefa4adee28b61d029da3673079691747382e1ab1325be191790f1373" },
    { index: 4, title: "Choose the right document workspace", hash: "350421a765a6269c0cef4ec14036e56dc584798c09d3a4fe5639f2659c925348" },
    { index: 5, title: "Use Lessons and Tools as separate learning collections", hash: "50be904c5d560c88219061bdf2030bdabb61e68a96eedf6851514e709326ee89" },
  ])("preserves unchanged Desk section $index ($title) byte exactly", ({ index, title, hash }) => {
    expect(desk.media!.transcript[index].title).toBe(title);
    expect(sha256(desk.media!.transcript[index].text)).toBe(hash);
  });

  it("activates six Pulse chapters with current seven-day draft, three-day reserve and twenty-one-plus-day stale standards", () => {
    expect(pulse.version).toBe("claims-pulse-20261206-v1");
    expect(toolMediaReady(pulse)).toBe(true);
    expect(pulse.media!.chapters).toHaveLength(6);
    expect(pulse.media!.transcript).toHaveLength(6);
    expect(pulse.media!.transcript.map(section => section.title)).toEqual(pulse.media!.chapters.map(chapter => chapter.title));
    const reserves = pulse.media!.transcript[2].text;
    for (const phrase of [
      "Drafts over seven days and open no reserve after three days are separate work lists",
      "within seven days of notification when we have enough information, coverage is clear, and liability is confirmed",
      "If a required decision or document is missing, identify the blocker and document the next action",
      "Do not open an exposure just to clear a flag",
      "Once open, set its reserve within three days based on the information known",
      "Never enter an unsupported amount to improve a score",
    ]) expect(reserves).toContain(phrase);
    const stale = pulse.media!.transcript[3].text;
    for (const phrase of [
      "no touch in twenty-one plus days",
      "Do not wait until thirty days to start investigating",
      "Somebody else's activity does not count toward that handler's touch",
      "A note added only to reset the counter is not improvement",
    ]) expect(stale).toContain(phrase);
  });

  it("preserves Pulse snapshot, refresh and beta caveats instead of treating ratings as current final judgments", () => {
    const scope = pulse.media!.transcript[0].text;
    for (const phrase of [
      "Full period comparisons exclude the period still in progress",
      "Pulse updates Tuesdays and Thursdays at six PM Eastern",
      "planned cadence, not proof that every source refreshed successfully",
      "Different sections can have different snapshots",
      "Work completed afterward may still appear outstanding",
    ]) expect(scope).toContain(phrase);
    const reserves = pulse.media!.transcript[2].text;
    for (const phrase of [
      "reserve extract is older than the main dashboard",
      "A flagged reserve may already be fixed",
      "a zero in the thirty-day review column does not prove every reserve was reviewed",
    ]) expect(reserves).toContain(phrase);
    const quality = pulse.media!.transcript[4].text;
    for (const phrase of [
      "beta report card section",
      "older week than the main dashboard",
      "Beta ratings and cutoffs can change",
      "Some labels here still show older draft and reserve thresholds",
      "They do not replace the current seven-day draft and three-day reserve standards",
      "rather than treating a color as a final judgment",
    ]) expect(quality).toContain(phrase);
  });

  it("keeps actual claims work in Snapsheet and CSV review in Sheets, never implying Pulse changes claim records", () => {
    expect(pulse.media!.transcript[1].text).toContain("Use the full claim number and exposure type to find the right file in Snapsheet");
    expect(pulse.media!.transcript[2].text).toContain("All reserve creation, reserve updates, and actual claims work happen in Snapsheet");
    const reports = pulse.media!.transcript[5].text;
    for (const phrase of [
      "The preview shows the first fifteen rows",
      "The download includes the full selected result",
      "Google Sheets, not Google Docs",
      "Keep full claim identifiers intact",
      "store claim data only in approved company locations",
      "The export is a snapshot, not a live task list",
      "after the next successful refresh",
    ]) expect(reports).toContain(phrase);
    expect(reports).toContain("Work the current file in Snapsheet, then compare the same scope");
    expect(pulse.media!.transcript[3].text).toContain("then check the current Snapsheet file");
  });

  it("keeps all nine Tools separate from the original thirty-six lessons", () => {
    expect(ACADEMY_MODULES).toHaveLength(36);
    expect(ACADEMY_TOOLS).toHaveLength(9);
    expect(ACADEMY_TOOLS.filter(toolMediaReady)).toHaveLength(9);
    expect(ACADEMY_TOOLS.filter(module => !toolMediaReady(module))).toEqual([]);
    const lessonIds = new Set(ACADEMY_MODULES.map(module => module.id));
    expect(ACADEMY_TOOLS.every(module => !lessonIds.has(module.id))).toBe(true);
    const training = desk.media!.transcript[5].text;
    for (const phrase of [
      "Lessons contains the original thirty-six modules in four tracks",
      "Tools is a separate collection",
      "Saved viewing plus the end of the video and your acknowledgement",
      "Skipping ahead does not earn viewing credit",
      "The lesson knowledge check results are separate",
    ]) expect(training).toContain(phrase);
    for (const module of [desk, pulse]) expect(JSON.stringify(module.media)).not.toMatch(/private\/|Signature=|X-Amz-|https?:\/\//);
  });
});
