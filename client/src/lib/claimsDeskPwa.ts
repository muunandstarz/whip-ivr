import { CLAIMS_DESK_HEAD_ATTRIBUTE, CLAIMS_DESK_ICON, CLAIMS_DESK_INSTALL_META, CLAIMS_DESK_MANIFEST, CLAIMS_DESK_TOUCH_ICON } from "@shared/claimsDeskPwa";

/** Metadata only. No worker, cache, navigation, account or claim reads. */
export function syncClaimsDeskPwaHead(doc: Document, eligible: boolean): void {
  doc.head.querySelectorAll(`[${CLAIMS_DESK_HEAD_ATTRIBUTE}]`).forEach(node => node.remove());
  if (!eligible) return;
  // On a native Claims route there is exactly one installation identity, including
  // after a shared-host company exit or platform-default manifest injection.
  doc.head.querySelectorAll('link[rel~="manifest"], link[rel~="icon"], link[rel~="apple-touch-icon"], link[rel~="apple-touch-icon-precomposed"]').forEach(node => node.remove());
  for (const [name] of CLAIMS_DESK_INSTALL_META) doc.head.querySelectorAll(`meta[name="${name}"]`).forEach(node => node.remove());
  doc.title = "Claims Desk";
  const link = (rel: string, href: string, sizes?: string) => {
    const node = doc.createElement("link"); node.rel = rel; node.href = href;
    node.setAttribute(CLAIMS_DESK_HEAD_ATTRIBUTE, "");
    if (sizes) { node.type = "image/png"; node.setAttribute("sizes", sizes); }
    return node;
  };
  const metas = CLAIMS_DESK_INSTALL_META.map(([name, content]) => {
    const node = doc.createElement("meta"); node.name = name; node.content = content;
    node.setAttribute(CLAIMS_DESK_HEAD_ATTRIBUTE, ""); return node;
  });
  doc.head.append(link("manifest", CLAIMS_DESK_MANIFEST), link("icon", CLAIMS_DESK_ICON, "32x32"), link("apple-touch-icon", CLAIMS_DESK_TOUCH_ICON, "180x180"), ...metas);
}
