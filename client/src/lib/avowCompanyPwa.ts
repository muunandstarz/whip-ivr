import { AVOW_COMPANY_FAVICON } from "@shared/avowCompanyBrand";
import { AVOW_COMPANY_HEAD_BACKUP, AVOW_COMPANY_HEAD_SELECTOR, AVOW_COMPANY_INSTALL_META, AVOW_COMPANY_TITLE, AVOW_COMPANY_TOUCH_ICON } from "@shared/avowCompanyPwa";

/** Head metadata only: no service worker, offline cache, data access or login work. */
export function applyCompanyAvowPwaHead(doc: Document, manifestHref: string): () => void {
  const current = Array.from(doc.head.querySelectorAll(AVOW_COMPANY_HEAD_SELECTOR));
  // A shared-host company route can be the initial server response. Its inert
  // backup preserves the platform's Claims manifest/title for later SPA exits.
  const backup = doc.getElementById(AVOW_COMPANY_HEAD_BACKUP) as HTMLTemplateElement | null;
  const previous = backup ? Array.from(backup.content.children) : current;
  // On the canonical Claims host the initial company link prevents platform
  // injection entirely. Restore that same existing default endpoint on SPA exit;
  // previews/aliases must not receive a platform manifest they do not serve.
  if (backup && doc.location?.hostname === "whipclaimsivr.com" && !previous.some(node => node.matches('link[rel~="manifest"]'))) {
    const claimsManifest = doc.createElement("link");
    claimsManifest.rel = "manifest"; claimsManifest.href = "/__manus/pwa/manifest.webmanifest";
    previous.push(claimsManifest);
  }
  current.forEach(node => node.remove());
  backup?.remove();

  const title = doc.createElement("title");
  title.textContent = AVOW_COMPANY_TITLE;
  const favicon = doc.createElement("link");
  favicon.rel = "icon"; favicon.type = "image/png";
  favicon.setAttribute("sizes", "256x256"); favicon.href = AVOW_COMPANY_FAVICON;
  const manifest = doc.createElement("link");
  manifest.rel = "manifest"; manifest.href = manifestHref;
  const touch = doc.createElement("link");
  touch.rel = "apple-touch-icon"; touch.setAttribute("sizes", "180x180"); touch.href = AVOW_COMPANY_TOUCH_ICON;
  const metas = AVOW_COMPANY_INSTALL_META.map(([name, content]) => {
    const meta = doc.createElement("meta"); meta.name = name; meta.content = content; return meta;
  });
  const added = [title, favicon, manifest, touch, ...metas];
  doc.head.append(...added);
  return () => {
    added.forEach(node => node.remove());
    doc.head.append(...previous);
  };
}
