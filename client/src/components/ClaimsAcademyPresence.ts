/** Ephemeral pilot pacing signal only. No telemetry or persistence; not attention proof. */
export function academyPilotPresence(frame: HTMLIFrameElement, host: Window = window) {
  const target = frame.contentWindow;
  let dead = false;
  const send = (type: "presence" | "shutdown", active?: boolean) => {
    target?.postMessage({
      source: "whip-claims-academy-host", version: 1, module: "f-klutch", type,
      ...(type === "presence" ? { active } : {}),
    }, "*"); // The scripts-only iframe has an opaque origin; exact Window is captured.
  };
  const update = () => {
    if (dead) return;
    const r = frame.getBoundingClientRect();
    const visibleHeight = Math.max(0, Math.min(r.bottom, host.innerHeight) - Math.max(r.top, 0));
    const visibleWidth = Math.max(0, Math.min(r.right, host.innerWidth) - Math.max(r.left, 0));
    send("presence", host.document.visibilityState !== "hidden" && host.document.hasFocus()
      && frame.isConnected && visibleHeight >= Math.min(160, r.height * 0.2)
      && visibleWidth >= Math.min(160, r.width * 0.2) && r.width > 0 && r.height > 0);
  };
  // Top-level blur also fires when focus enters an iframe. Wait until focus has
  // settled, then use the parent's document.hasFocus(), not iframe blur alone.
  let deferred: ReturnType<typeof setTimeout> | undefined;
  const focusChanged = () => { clearTimeout(deferred); deferred = setTimeout(update, 0); };
  host.addEventListener("focus", focusChanged);
  host.addEventListener("blur", focusChanged);
  host.addEventListener("scroll", update, true);
  host.addEventListener("resize", update);
  host.document.addEventListener("visibilitychange", update);
  frame.addEventListener("load", update);
  const timer = setInterval(update, 500);
  update();
  return () => {
    if (dead) return;
    send("shutdown");
    dead = true;
    clearInterval(timer);
    clearTimeout(deferred);
    host.removeEventListener("focus", focusChanged);
    host.removeEventListener("blur", focusChanged);
    host.removeEventListener("scroll", update, true);
    host.removeEventListener("resize", update);
    host.document.removeEventListener("visibilitychange", update);
    frame.removeEventListener("load", update);
  };
}
