import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { trpc } from "@/lib/trpc";

type Access = {
  path: string;
  nonce: string;
  viewerId: number;
  expiresAt: number;
  absoluteExpiresAt: number;
};
const usable = (grant: Access | undefined, viewerId: number) =>
  !!grant &&
  grant.viewerId === viewerId &&
  /^\/api\/academy-presenter\/[A-Za-z0-9_-]{43}\/index\.html$/.test(
    grant.path
  ) &&
  !!grant.nonce &&
  grant.expiresAt > Date.now() &&
  grant.expiresAt <= grant.absoluteExpiresAt;

export function useAcademyPresenter({ renewWhileMounted = false } = {}) {
  const { user, loading, error } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const origin = window.location.origin;
  const viewerId = user?.id ?? 0;
  const identity = JSON.stringify([
    viewerId,
    user?.openId,
    user?.role,
    isImpersonating,
    impersonating?.id,
    origin,
  ]);
  const eligible =
    !!user &&
    user.role === "admin" &&
    !loading &&
    !error &&
    !isImpersonating &&
    !impersonating;
  const scope = eligible ? identity : null;
  const current = useRef(scope);
  current.current = scope;
  const [attempt, setAttempt] = useState(0);
  // Cache isolation only, never authorization: a pending old-scope query must
  // not be deduplicated into a fresh request after preview exit or explicit retry.
  const requestId = useMemo(
    () => crypto.randomUUID(),
    [identity, eligible, attempt]
  );
  const query = trpc.academyPresenter.access.useQuery(
    { origin, viewerId, requestId },
    {
      // Only the explicit, scope-checked request below may issue/adopt a grant.
      // Catalog observers and focus/reconnect must not rotate a live presenter.
      enabled: false,
      retry: false,
      staleTime: 0,
      gcTime: 0,
      refetchOnMount: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }
  );
  const renewal = trpc.academyPresenter.renew.useMutation({ retry: false });
  const requests = useRef({
    refetch: query.refetch,
    renew: renewal.mutateAsync,
  });
  requests.current = { refetch: query.refetch, renew: renewal.mutateAsync };
  const [verified, setVerified] = useState<{
    identity: string;
    grant: Access;
  } | null>(null);
  const [pending, setPending] = useState(false);
  // Also invalidate in-flight callbacks synchronously on explicit retry.
  const generation = useRef(0);
  useEffect(() => {
    let active = true;
    const run = ++generation.current;
    setVerified(null);
    setPending(eligible);
    if (eligible)
      void requests.current
        .refetch()
        .then(result => {
          if (
            !active ||
            generation.current !== run ||
            current.current !== identity
          )
            return;
          if (!result.error && usable(result.data, viewerId))
            setVerified({ identity, grant: result.data! });
          setPending(false);
        })
        .catch(() => {
          if (active && generation.current === run) setPending(false);
        });
    return () => {
      active = false;
    };
  }, [identity, eligible, attempt, viewerId]);

  useEffect(() => {
    if (query.error) {
      ++generation.current;
      setVerified(null);
      setPending(false);
    }
  }, [query.error]);
  const access =
    eligible &&
    !query.error &&
    verified?.identity === identity &&
    usable(verified.grant, viewerId)
      ? verified.grant
      : null;
  useEffect(() => {
    if (!access) return;
    let active = true;
    const run = generation.current;
    const live = () =>
      active && generation.current === run && current.current === identity;
    const deny = () => {
      if (!live()) return;
      // A late successful response can never revive this expired/denied scope.
      active = false;
      setVerified(null);
    };
    const expiry = setTimeout(deny, Math.max(0, access.expiresAt - Date.now()));
    const timer =
      renewWhileMounted && access.expiresAt < access.absoluteExpiresAt
        ? setTimeout(
            () => {
              if (!live() || !usable(access, viewerId)) {
                deny();
                return;
              }
              void requests.current
                .renew({
                  origin,
                  viewerId,
                  capability: access.path.split("/")[3],
                })
                .then(next => {
                  if (!live()) return;
                  if (
                    !usable(access, viewerId) ||
                    !usable(next, viewerId) ||
                    next.path !== access.path ||
                    next.nonce !== access.nonce ||
                    next.absoluteExpiresAt !== access.absoluteExpiresAt ||
                    next.expiresAt <= access.expiresAt
                  ) {
                    deny();
                    return;
                  }
                  setVerified({ identity, grant: next });
                })
                .catch(deny);
            },
            Math.max(0, access.expiresAt - Date.now() - 60_000)
          )
        : undefined;
    return () => {
      active = false;
      clearTimeout(expiry);
      clearTimeout(timer);
    };
  }, [access, identity, origin, viewerId, renewWhileMounted]);

  return {
    access,
    identity,
    pending: eligible && pending,
    retry: async () => {
      if (!eligible) return;
      ++generation.current;
      setVerified(null);
      setAttempt(value => value + 1);
    },
  };
}
