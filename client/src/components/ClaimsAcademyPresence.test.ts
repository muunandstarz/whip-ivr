// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { academyPilotPresence } from "./ClaimsAcademyPresence";
let cleanup: (() => void) | undefined;
let frame: HTMLIFrameElement;
let focused = true;
let rect = { left: 0, top: 0, right: 800, bottom: 780, width: 800, height: 780 };
let post: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  focused = true;
  rect = { left: 0, top: 0, right: 800, bottom: 780, width: 800, height: 780 };
  post = vi.fn();
  frame = document.createElement("iframe");
  document.body.append(frame);
  vi.spyOn(frame, "contentWindow", "get").mockReturnValue({ postMessage: post } as any);
  vi.spyOn(frame, "getBoundingClientRect").mockImplementation(() => rect as DOMRect);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});
afterEach(() => { cleanup?.(); cleanup = undefined; frame.remove(); vi.restoreAllMocks(); vi.useRealTimers(); });
const latest = () => post.mock.calls.at(-1)![0];
describe("Klutch pilot ephemeral host presence", () => {
  it("does not treat entering the iframe as away, but pauses for top window blur and explicitly reports return", () => {
    cleanup = academyPilotPresence(frame);
    expect(latest()).toMatchObject({ active: true, module: "f-klutch" });
    window.dispatchEvent(new Event("blur")); vi.runOnlyPendingTimers();
    expect(latest().active).toBe(true);
    focused = false; window.dispatchEvent(new Event("blur")); vi.advanceTimersByTime(1);
    expect(latest().active).toBe(false);
    focused = true; window.dispatchEvent(new Event("focus")); vi.advanceTimersByTime(1);
    expect(latest().active).toBe(true); // runtime still requires explicit user resume
  });
  it("reports offscreen and hidden as inactive and stops heartbeats and pending callbacks on cleanup", () => {
    cleanup = academyPilotPresence(frame);
    rect = { ...rect, top: 2000, bottom: 2780 };
    window.dispatchEvent(new Event("scroll")); expect(latest().active).toBe(false);
    rect = { ...rect, top: 0, bottom: 780 };
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange")); expect(latest().active).toBe(false);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    window.dispatchEvent(new Event("resize")); expect(latest().active).toBe(true);
    window.dispatchEvent(new Event("blur"));
    cleanup(); expect(latest()).toEqual({ source: "whip-claims-academy-host", version: 1, module: "f-klutch", type: "shutdown" });
    const count = post.mock.calls.length;
    vi.advanceTimersByTime(10000); window.dispatchEvent(new Event("resize"));
    expect(post).toHaveBeenCalledTimes(count);
  });
});
