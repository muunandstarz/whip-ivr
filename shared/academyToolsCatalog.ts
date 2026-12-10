import { FNOL_REPORTING_MEDIA } from "./academyToolFnol";
import { CLAIMS_DESK_MEDIA } from "./academyToolClaimsDesk";
import { CLAIMS_PULSE_MEDIA } from "./academyToolClaimsPulse";
import { DRIVEPLUS_MEDIA } from "./academyToolDrivePlus";
import { SLACK_MEDIA } from "./academyToolSlack";
import { SNAPSHEET_EMAIL_MEDIA, SNAPSHEET_FINANCIALS_MEDIA, SNAPSHEET_EXPOSURES_MEDIA, SNAPSHEET_NOTES_MEDIA, SNAPSHEET_QUEUES_DETAILS_MEDIA } from "./academyToolSnapsheet";

export type ToolChapter = { start: number; title: string };
export type ToolTranscriptSection = { title: string; text: string };
export type ToolMedia = {
  videoUrl: string;
  captionsUrl: string;
  transcriptUrl: string;
  duration: number;
  chapters: readonly ToolChapter[];
  transcript: readonly ToolTranscriptSection[];
};
export type ToolModule = {
  id: string;
  title: string;
  order: number;
  /** Change revision whenever approved video, narration or captions change. */
  version: string;
  media: ToolMedia | null;
  unavailableReason: string;
};

/** Central approved-media configuration. Never put media bytes in the repository.
 * Only activate a slot after corrected, approved video + VTT + transcript exist.
 * The superseded 304.467-second DrivePlus recording is intentionally NOT linked.
 * Whip-produced DrivePlus documents are the source of truth.
 */
export const ACADEMY_TOOLS: readonly ToolModule[] = [
  { id: "tools-driveplus", title: "DrivePlus for Claims", order: 1, version: "driveplus-corrected-20261205-v1", media: DRIVEPLUS_MEDIA,
    unavailableReason: "Corrected walkthrough awaiting approved media." },
  { id: "tools-snapsheet-queues-details", title: "Snapsheet: queues and claim details", order: 2, version: "snapsheet-queues-details-20261205-v1", media: SNAPSHEET_QUEUES_DETAILS_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-snapsheet-exposures", title: "Snapsheet: contacts and exposures", order: 3, version: "snapsheet-exposures-20261207-v2", media: SNAPSHEET_EXPOSURES_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-snapsheet-financials", title: "Snapsheet: reserves and payments", order: 4, version: "snapsheet-financials-20261207-v2", media: SNAPSHEET_FINANCIALS_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-snapsheet-notes", title: "Snapsheet: notes", order: 5, version: "snapsheet-notes-20261205-v1", media: SNAPSHEET_NOTES_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-snapsheet-email", title: "Snapsheet: email templates, claim email and Gmail forwarding", order: 6, version: "snapsheet-email-20261205-v1", media: SNAPSHEET_EMAIL_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-slack", title: "Slack walkthrough", order: 7, version: "slack-20261205-v1", media: SLACK_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-claims-desk", title: "Claims Desk walkthrough", order: 8, version: "claims-desk-20261206-v2", media: CLAIMS_DESK_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-claims-pulse", title: "Claims Pulse walkthrough", order: 9, version: "claims-pulse-20261206-v2", media: CLAIMS_PULSE_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
  { id: "tools-fnol-reporting", title: "FNOL reporting: upcoming tool walkthrough", order: 10, version: "fnol-reporting-20261209-v1", media: FNOL_REPORTING_MEDIA,
    unavailableReason: "Walkthrough not yet available." },
];

/** Accept only authenticated module-scoped paths, never public/private object keys. */
export function managedToolAsset(url: string) {
  return /^\/api\/academy-tools\/tools-[a-z0-9-]+\/(video|captions|transcript)$/.test(url);
}
export function toolMediaReady(module: ToolModule): module is ToolModule & { media: ToolMedia } {
  const media = module.media;
  return !!media && managedToolAsset(media.videoUrl) && managedToolAsset(media.captionsUrl) && managedToolAsset(media.transcriptUrl) &&
    media.videoUrl === `/api/academy-tools/${module.id}/video` && media.captionsUrl === `/api/academy-tools/${module.id}/captions` && media.transcriptUrl === `/api/academy-tools/${module.id}/transcript` &&
    Number.isFinite(media.duration) && media.duration > 0 && media.duration <= 3600 &&
    media.chapters.length > 0 && media.chapters[0].start === 0 &&
    media.chapters.every((chapter, index) => !!chapter.title.trim() && Number.isFinite(chapter.start) && chapter.start >= 0 && chapter.start < media.duration &&
      (index === 0 || chapter.start > media.chapters[index - 1].start)) &&
    media.transcript.length > 0 && media.transcript.every(section => !!section.title.trim() && !!section.text.trim());
}
export function getToolModule(id: string) { return ACADEMY_TOOLS.find(module => module.id === id); }
export const TOOL_COVERAGE_REQUIRED = 0.95;
export const TOOL_MAX_SEGMENT_SECONDS = 12;
export type ToolVideoProgress = {
  ranges: [number, number][];
  position: number;
  ended: boolean;
  /** Coverage inherited on an expired-run reopen; server-generated, never input. */
  baselineCoveredSeconds?: number;
};
export function toolCoveredSeconds(ranges: readonly [number, number][]) {
  return ranges.reduce((total, [from, to]) => total + to - from, 0);
}
export function toolStatus(module: { available: boolean; watched: boolean; coveredSeconds: number }) {
  return !module.available ? "Media unavailable" : module.watched ? "Watched" : module.coveredSeconds > 0 ? "In progress" : "Not started";
}
