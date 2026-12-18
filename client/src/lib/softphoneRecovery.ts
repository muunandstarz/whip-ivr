export type RecoverablePhone = {
  isLoggedIn: (callback: (success: boolean, loggedIn?: unknown) => void) => void;
};
export type SoftphoneRecoveryOptions = {
  getPhone: () => RecoverablePhone | null;
  getCallState: () => string;
  initialize: () => void;
  onChecking: (checking: boolean) => void;
  onStatus: (ready: boolean, error: string | null) => void;
};
export const SOFTPHONE_RECHECK_COOLDOWN_MS = 2_000;
// The installed SDK's send timeout is 2 seconds. This is a fallback only if it
// fails to invoke its callback, not a shorter competing request timeout.
export const SOFTPHONE_RECHECK_TIMEOUT_MS = 2_500;
export const SOFTPHONE_INITIALIZATION_RETRIES = 2;
export const softphoneCallIsLive = (state: string) => ["active", "ringing", "incoming"].includes(state);

function loginCheckError(success: boolean, data: unknown): string | null {
  if (success === true && data === true) return null;
  if (success === true && data === false) {
    return "Aircall phone reports that you are signed out. Open the phone, sign in, and recheck the connection.";
  }
  const code = data && typeof data === "object" && "code" in data ? data.code : undefined;
  if (success === false && code === "not_ready") {
    return "Aircall phone has not completed its sign-in handshake. Open the phone and finish signing in, then recheck. Login is not confirmed.";
  }
  if (success === false && code === "no_answer") {
    return "Aircall phone did not answer the connection check. This does not confirm a sign-out. Open the phone and recheck; the existing client was not restarted.";
  }
  if (success === true || code === "invalid_response") {
    return "Aircall returned an unrecognized login status. Login is not confirmed; open the phone and recheck the connection.";
  }
  return "Aircall connection could not be checked. Login is not confirmed; open the phone and recheck. No call was retried.";
}

/** Read-only checks of the existing iframe, never a heartbeat, logout, reload,
 * iframe rebuild, dial replay or availability toggle. Installed Aircall 2.0.5
 * forwards (requestSucceeded, responseData), despite the README's one-argument
 * example. Only an explicit true responseData confirms the phone login. */
export function createSoftphoneRecovery(options: SoftphoneRecoveryOptions) {
  let pending = false;
  // Retiring application results does not retire the SDK's one callback slot.
  // Keep that slot occupied until the SDK callback actually completes.
  let requestOutstanding = false;
  let requestIsFollowup = false;
  let queuedWorkspaceLoaded = false;
  let disposed = false;
  let lastCheck = -Infinity;
  let initializationRetries = 0;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    generation += 1;
    clearTimeout(timer);
    pending = false;
    queuedWorkspaceLoaded = false;
    options.onChecking(false);
  };
  const recover = (manual = false, followup = false) => {
    if (disposed || requestOutstanding || softphoneCallIsLive(options.getCallState())) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      options.onStatus(false, "Browser is offline. Aircall connection is not confirmed. Recheck when online.");
      return;
    }
    if (!manual && Date.now() - lastCheck < SOFTPHONE_RECHECK_COOLDOWN_MS) return;
    lastCheck = Date.now();
    const phone = options.getPhone();
    if (!phone) {
      if (initializationRetries >= SOFTPHONE_INITIALIZATION_RETRIES) {
        options.onStatus(false, "Aircall initialization retry limit reached. Keep this tab open to preserve unsaved work; retry in a new tab only after calls have ended.");
        return;
      }
      initializationRetries += 1;
      options.initialize();
      // Initialization has its own real onLogin callback. Never infer readiness
      // from constructing an SDK or issue checks before its first handshake.
      return;
    }
    pending = true;
    requestOutstanding = true;
    requestIsFollowup = followup;
    options.onChecking(true);
    const check = ++generation;
    let completed = false;
    const finish = (ready: boolean, error: string | null) => {
      if (disposed || check !== generation || !pending) return;
      clearTimeout(timer);
      pending = false;
      options.onChecking(false);
      options.onStatus(ready, error);
    };
    const completeRequest = (ready: boolean, error: string | null) => {
      if (completed) return;
      completed = true;
      requestOutstanding = false;
      const confirmedCurrentLogin = check === generation && pending && ready;
      finish(ready, error);
      const followupQueued = queuedWorkspaceLoaded;
      queuedWorkspaceLoaded = false;
      // The SDK removes its response listener before invoking this callback.
      // Consume at most one queued handshake, even if this next check receives
      // more loaded messages. Re-evaluate offline/live-call/disposal guards.
      if (followupQueued && !disposed && !confirmedCurrentLogin) recover(true, true);
    };
    timer = setTimeout(() => finish(false, "Aircall did not answer the connection check. Open the phone and recheck; the existing client was not restarted."), SOFTPHONE_RECHECK_TIMEOUT_MS);
    try {
      phone.isLoggedIn((success, loggedIn) => {
        const error = loginCheckError(success, loggedIn);
        completeRequest(error === null, error);
      });
    } catch {
      completeRequest(false, "Aircall connection could not be checked. Use Recheck phone connection; no call was retried.");
    }
  };
  return {
    recover: (manual = false) => recover(manual),
    workspaceLoaded: () => {
      if (disposed || softphoneCallIsLive(options.getCallState())) return;
      if (requestOutstanding) {
        if (!requestIsFollowup) queuedWorkspaceLoaded = true;
        return;
      }
      recover(true);
    },
    confirmedLogin: () => { cancel(); initializationRetries = 0; },
    signedOut: () => {
      cancel();
      options.onStatus(false, "Aircall phone reported sign-out. Open the phone and sign in again. Any current call and unsaved work have not been reset by Claims Desk.");
    },
    offline: () => { cancel(); options.onStatus(false, "Browser is offline. Aircall connection is not confirmed. Recheck when online."); },
    dispose: () => { disposed = true; cancel(); },
  };
}
