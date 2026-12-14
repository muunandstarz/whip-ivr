// Code-only downloads for the existing high-use Claims routes. Importing a page
// does not mount it, run its hooks, or request private data. Application admission
// and every server-side permission check remain independent of this preload.
// Keep import targets identical to App.tsx so Vite reuses the real route chunks.
export function preloadClaimsDeskRoute(location: string): Promise<unknown> | undefined {
  const path = location.split("?")[0];
  if (path === "/" || path === "/my-dashboard") {
    return import("@/pages/ClaimsDeskHome");
  }
  if (path === "/avowprint" || /^\/avowprint\/[^/]+$/.test(path) && !["/avowprint/sign", "/avowprint/join", "/avowprint/workspace"].includes(path)) {
    return import("@/pages/AvowPrint");
  }
  if (["/doc-generator", "/medical-bill-review", "/pip-bill-review"].includes(path)) {
    return import("@/pages/DocGenerator");
  }
  if (["/intake", "/handler-queue", "/callback-log"].includes(path)) {
    return import("@/pages/IntakeWorkspace");
  }
  if (path === "/claims-workspace") {
    return import("@/pages/ClaimsWorkspace");
  }
  if (path === "/reference-hub" || path === "/reference-hub/") {
    return import("@/pages/ReferenceHub");
  }
  return undefined;
}
