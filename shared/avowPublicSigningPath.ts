/**
 * Public page routing only, never invitation or document authorization.
 * Pass the raw URL pathname (not Wouter's decoded location, a full URL, query
 * or fragment). Only the canonical page and ONE trailing slash are supported;
 * case changes, encoded characters and descendants remain non-public.
 */
export function isPublicAvowSigningPathname(pathname: string): boolean {
  return pathname === "/avowprint/sign" || pathname === "/avowprint/sign/";
}
