import { useEffect, useMemo, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/_core/hooks/useAuth';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { trpc } from '@/lib/trpc';
import type { ClaimsDeskScope } from '@shared/claimsDeskMetrics';

const listeners = new WeakMap<QueryClient, { users: number; unsubscribe: () => void }>();
function watchCallbackMutations(client: QueryClient) {
  let listener = listeners.get(client);
  if (!listener) {
    listener = { users: 0, unsubscribe: client.getMutationCache().subscribe(event => {
      if (event.type !== 'updated' || event.action.type !== 'success') return;
      const key = event.mutation.options.mutationKey;
      const path = Array.isArray(key?.[0]) ? key[0].join('.') : '';
      if (!['callbacks.log', 'intake.reassign', 'intake.update', 'intake.create', 'handlerActions.calledBack'].includes(path)) return;
      void client.invalidateQueries({ queryKey: [['claimsDesk', 'callbackQueue']] });
      void client.invalidateQueries({ queryKey: [['claimsDesk', 'focus']] });
      void client.invalidateQueries({ queryKey: [['claimsDesk', 'snapshot']] });
      void client.invalidateQueries({ queryKey: [['claimsDesk', 'intakeToReturnCount']] });
      void client.invalidateQueries({ queryKey: [['intake', 'cohortCounts']] });
    }) };
    listeners.set(client, listener);
  }
  listener.users++;
  return () => {
    if (--listener.users === 0) { listener.unsubscribe(); listeners.delete(client); }
  };
}

export function callbackScopeMatches(scope: ClaimsDeskScope | undefined, handlerId: number | null | undefined, nativeAdmin: boolean, signedIn: boolean) {
  if (!signedIn || !scope) return false;
  return nativeAdmin ? scope.kind === 'all' : !!handlerId && scope.kind === 'handler' && scope.sourceHandlerIds.includes(handlerId);
}

/** Shared query identity lets Home and navigation observe one read-only feed.
 * Refetch on each successful local callback/assignment mutation and hourly
 * while visible; never claim a provider push or invent missing rows. */
export function useCallbackPriority() {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const nativeAdmin = user?.role === 'admin' && !isImpersonating;
  const ownHandler = isImpersonating ? impersonating?.id : user?.handlerProfileId;
  const previewValid = isImpersonating === Boolean(impersonating);
  const missingProfile = !!user && (!previewValid || (!nativeAdmin && !ownHandler));
  const input = useMemo(() => ({ previewHandlerId: isImpersonating ? impersonating?.id ?? null : null }), [isImpersonating, impersonating?.id]);
  const query = trpc.claimsDesk.callbackQueue.useQuery(input, {
    enabled: !!user && !missingProfile,
    retry: false, staleTime: 3_600_000, refetchInterval: 3_600_000,
    refetchIntervalInBackground: false, refetchOnWindowFocus: true, refetchOnMount: 'always',
  });
  const viewerKey = `${user?.id ?? 'signed-out'}:${user?.role ?? ''}:${isImpersonating ? 'preview' : 'native'}:${nativeAdmin ? 'all' : ownHandler ?? 'unlinked'}`;
  const lastViewer = useRef(viewerKey);
  useEffect(() => {
    if (lastViewer.current === viewerKey) return;
    lastViewer.current = viewerKey;
    if (user && !missingProfile) void query.refetch();
  }, [viewerKey, missingProfile]);
  const client = useQueryClient();
  useEffect(() => watchCallbackMutations(client), [client]);
  const data = !query.error && !missingProfile && previewValid && callbackScopeMatches(query.data?.scope, ownHandler, nativeAdmin, !!user) ? query.data : undefined;
  return { data, loading: !!user && !missingProfile && !query.error && !data, refreshing: query.isFetching, error: !!query.error, missingProfile, preview: isImpersonating, viewerKey, refetch: query.refetch };
}
