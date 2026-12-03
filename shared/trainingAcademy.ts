import { ACADEMY_MODULES } from "./trainingAcademyCatalog";

export { ACADEMY_MODULES };
export const ACADEMY_PROTOCOL_SOURCE = "whip-claims-academy" as const;
export const ACADEMY_PROTOCOL_VERSION = 1 as const;
export const ACADEMY_RUN_TTL_MS = 24 * 60 * 60 * 1000;
export type AcademyModule = (typeof ACADEMY_MODULES)[number];
export type AcademyModuleId = AcademyModule["id"];
export function getAcademyModule(id: string): AcademyModule | undefined {
  return ACADEMY_MODULES.find(module => module.id === id);
}

type MessageBase = {
  source: typeof ACADEMY_PROTOCOL_SOURCE;
  version: typeof ACADEMY_PROTOCOL_VERSION;
  module: AcademyModuleId;
  title?: string;
};
export type AcademyMessage = MessageBase & (
  | { type: "ready"; slides: number }
  | { type: "progress"; slide: number; of: number }
  | { type: "complete"; correct: number; total: number; passed: boolean; completedAt: string }
  | { type: "navigate"; target: "next" | "prev" | "index" }
);
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Client timestamps and `passed` are protocol data only, never persistence authority. */
export function parseAcademyMessage(data: unknown, expectedModuleId: string): AcademyMessage | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = data as Record<string, unknown>;
  const module = getAcademyModule(expectedModuleId);
  if (!module || value.source !== ACADEMY_PROTOCOL_SOURCE || value.version !== ACADEMY_PROTOCOL_VERSION ||
      value.module !== expectedModuleId || (value.title !== undefined && typeof value.title !== "string")) return null;
  const eventFields: Record<string, readonly string[]> = {
    ready: ["slides"], progress: ["slide", "of"],
    complete: ["correct", "total", "passed", "completedAt"], navigate: ["target"],
  };
  const fields = typeof value.type === "string" && Object.prototype.hasOwnProperty.call(eventFields, value.type)
    ? eventFields[value.type] : undefined;
  if (!fields || Object.keys(value).some(key => !["source", "version", "module", "title", "type", ...fields].includes(key))) return null;
  switch (value.type) {
    case "ready":
      if (value.slides !== module.slides) return null;
      break;
    case "progress":
      if (value.of !== module.slides || !integer(value.slide) || value.slide < 1 || value.slide > module.slides) return null;
      break;
    case "complete":
      if (!integer(value.correct) || value.total !== module.quizTotal || value.correct > module.quizTotal ||
          typeof value.passed !== "boolean" || typeof value.completedAt !== "string" ||
          !Number.isFinite(Date.parse(value.completedAt))) return null;
      break;
    case "navigate":
      if (typeof value.target !== "string" || !["next", "prev", "index"].includes(value.target)) return null;
      break;
    default: return null;
  }
  return value as AcademyMessage;
}

export type AcademyMessageEvent = { origin: string; source: unknown; data: unknown };
/** Same-origin alone is insufficient: another same-origin iframe is not this run. */
export function readAcademyMessageEvent(
  event: AcademyMessageEvent,
  iframeWindow: unknown,
  ownOrigin: string,
  expectedModuleId: string,
): AcademyMessage | null {
  if (!iframeWindow || !ownOrigin || ownOrigin === "null" || event.origin !== ownOrigin || event.source !== iframeWindow) return null;
  return parseAcademyMessage(event.data, expectedModuleId);
}
export function isAcademyMessageEvent(
  event: AcademyMessageEvent,
  iframeWindow: unknown,
  ownOrigin: string,
  expectedModuleId: string,
): boolean {
  return readAcademyMessageEvent(event, iframeWindow, ownOrigin, expectedModuleId) !== null;
}

/** Used ONLY with sandbox="allow-scripts" (no allow-same-origin). Its opaque
 * origin is exactly "null"; the live iframe WindowProxy and module metadata
 * remain mandatory. The caller must bind this window to its active server run.
 * Never use this validator for an unsandboxed iframe.
 */
export function readSandboxedAcademyMessageEvent(
  event: AcademyMessageEvent,
  iframeWindow: unknown,
  expectedModuleId: string,
): AcademyMessage | null {
  if (!iframeWindow || event.origin !== "null" || event.source !== iframeWindow) return null;
  return parseAcademyMessage(event.data, expectedModuleId);
}
