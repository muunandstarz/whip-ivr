import { isPresenterModule, PRESENTER_MODULE_IDS } from "./academyPresenter";
export type PresenterEvent = {
  source: "whip-claims-academy";
  version: 1;
  mode: "presenter";
  nonce: string;
  type: "ready" | "module" | "present";
  module: string | null;
  modules?: number;
  on?: boolean;
};
export function readPresenterEvent(
  event: Pick<MessageEvent, "source" | "origin" | "data">,
  frame: MessageEventSource | null,
  nonce: string
): PresenterEvent | null {
  if (!frame || event.source !== frame || event.origin !== "null") return null;
  const d = event.data;
  if (
    !d ||
    typeof d !== "object" ||
    Array.isArray(d) ||
    d.source !== "whip-claims-academy" ||
    d.mode !== "presenter" ||
    d.version !== 1 ||
    d.nonce !== nonce
  )
    return null;
  if (d.module !== null && !isPresenterModule(d.module)) return null;
  const keys = [
    "source",
    "version",
    "mode",
    "nonce",
    "type",
    "module",
    ...(d.type === "ready" ? ["modules"] : d.type === "present" ? ["on"] : []),
  ];
  if (Object.keys(d).some(k => !keys.includes(k))) return null;
  if (d.type === "ready" && d.modules === PRESENTER_MODULE_IDS.length) return d;
  if (d.type === "module") return d;
  if (
    d.type === "present" &&
    typeof d.on === "boolean" &&
    isPresenterModule(d.module)
  )
    return d;
  return null;
}
export function presenterCommand(
  nonce: string,
  type: "home" | "exit-present" | "open",
  module?: string,
  present = false
) {
  if (type === "open") {
    if (!isPresenterModule(module)) throw new Error("Unknown presenter module");
    return { source: "whip-claims-desk", nonce, type, module, present };
  }
  return { source: "whip-claims-desk", nonce, type };
}
