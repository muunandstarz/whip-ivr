/** Verified project storage origin; never allow arbitrary or wildcard media hosts. */
export const ACADEMY_IMAGE_CDN_ORIGIN = "https://d36hbw14aib5lz.cloudfront.net";

/** Protected endpoint response policy. Keep this exact policy on direct responses. */
export const ACADEMY_CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "sandbox allow-scripts",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  `img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN}`,
  "connect-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Only this already catalog-selected native lesson may carry verified inline PNGs. */
export function academyModuleContentSecurityPolicy(selectedModuleId?: string): string {
  return selectedModuleId === "o-pulse"
    ? ACADEMY_CONTENT_SECURITY_POLICY.replace(`img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN}`, `img-src 'self' ${ACADEMY_IMAGE_CDN_ORIGIN} data:`)
    : ACADEMY_CONTENT_SECURITY_POLICY;
}

/** Accept an exact serialized HTTP(S) origin, never a URL/path or CSP expression. */
export function academyAppOrigin(appOrigin: string): string {
  const url = new URL(appOrigin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.origin !== appOrigin ||
    !/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/i.test(url.hostname) ||
    /[\s"'<>;&\\]/.test(appOrigin)
  )
    throw new Error("Invalid academy application origin");
  return url.origin;
}

const attribute = (value: string) =>
  value.replace(
    /[&<>"']/g,
    character =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!
  );

/** Only authenticated, catalog-allowlisted lesson HTML belongs here. The iframe
 * MUST also have sandbox="allow-scripts" (and no allow-same-origin). A meta CSP
 * cannot enforce sandbox/frame-ancestors; those stay on the protected endpoint.
 * srcDoc inherits the app's base URL, so original root-relative assets stay intact.
 */
export function academyEmbeddedDocument(
  html: string,
  appOrigin: string,
  selectedModuleId?: string
): string {
  const origin = academyAppOrigin(appOrigin);
  // Refuse malformed documents rather than putting policy after an early resource.
  const head =
    /^(?:\uFEFF)?\s*(?:<!doctype\s+html[^>]*>\s*)?<html(?:\s[^<>]*)?>\s*<head(?:\s[^<>]*)?>/i.exec(
      html
    );
  if (!head) throw new Error("Invalid academy HTML document");
  // The optional catalog-selected ID is not sufficient on its own: a mismatched
  // document must never inherit Pulse's image-only delivery permission.
  const selected = html.match(/\bconst SINGLE=(\{[^\r\n]*?\});/g);
  let pulseImages = false;
  if (selectedModuleId === "o-pulse" && selected?.length === 1) {
    try {
      pulseImages = JSON.parse(selected[0].slice("const SINGLE=".length, -1)).id === "o-pulse" &&
        html.includes("source:'whip-claims-academy'") &&
        html.includes("emit('ready',{slides:beatsEl().length})");
    } catch { /* Malformed or spoofed identity retains the default deny policy. */ }
  }
  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    `img-src ${origin} ${ACADEMY_IMAGE_CDN_ORIGIN}${pulseImages ? " data:" : ""}`,
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "worker-src 'none'",
  ].join("; ");
  const metadata = `<meta http-equiv="Content-Security-Policy" content="${attribute(policy)}"><meta name="referrer" content="no-referrer"><meta name="whip-academy-host-origin" content="${attribute(origin)}">`;
  return html.slice(0, head[0].length) + metadata + html.slice(head[0].length);
}
