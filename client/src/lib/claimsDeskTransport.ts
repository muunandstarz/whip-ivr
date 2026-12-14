import { httpBatchLink, httpBatchStreamLink, splitLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "../../../server/routers";
import { isAvowPrintCompanySurface } from "./avowCompanyHost";
import { isPublicAvowSigningPathname } from "@shared/avowPublicSigningPath";

/** Preserve the session, preview and private-signing boundaries for both links. */
export const claimsDeskFetch: typeof fetch = (input, init) => {
  if (isPublicAvowSigningPathname(window.location.pathname)) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete("x-impersonate-handler-id");
    return globalThis.fetch(input, {
      ...(init ?? {}), headers, credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    });
  }
  // Read the current in-memory selection, never an obsolete persisted identity.
  const impersonateId = (window as typeof window & { __whipActiveImpersonation?: string }).__whipActiveImpersonation;
  const headers = new Headers(init?.headers);
  if (isAvowPrintCompanySurface()) headers.delete("x-impersonate-handler-id");
  else if (impersonateId) headers.set("x-impersonate-handler-id", impersonateId);
  return globalThis.fetch(input, { ...(init ?? {}), credentials: "include", headers });
};

export function usesProgressiveQueryResults(type: string, path: string) {
  return type === "query" && !path.startsWith("avowprintSigning.");
}

export function createClaimsDeskLinks(url = "/api/trpc") {
  const options = { url, transformer: superjson, fetch: claimsDeskFetch };
  return [splitLink<AppRouter>({
    // A batched JSON response waits for its slowest query. JSONL retains one
    // authenticated batch but delivers each result as soon as it is available.
    condition: op => usesProgressiveQueryResults(op.type, op.path),
    true: httpBatchStreamLink<AppRouter>(options),
    // Signing and all writes retain their existing response/uncertainty protocol.
    false: httpBatchLink<AppRouter>(options),
  })];
}
