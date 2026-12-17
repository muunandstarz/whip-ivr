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
export const SOFTPHONE_RECHECK_TIMEOUT_MS = 2_500;
export const SOFTPHONE_INITIALIZATION_RETRIES = 2;
export const softphoneCallIsLive = (state: string) => ["active", "ringing", "incoming"].includes(state);

/** A read-only check of the existing iframe, never a heartbeat, logout, reload,
 * iframe rebuild, dial replay or availability toggle. Aircall 2.0.5 calls back
 * with (requestSucceeded, loggedIn); success alone is not a connected login. */
export function createSoftphoneRecovery(options: SoftphoneRecoveryOptions) {
  let pending = false;
  let disposed = false;
  let lastCheck = -Infinity;
  let initializationRetries = 0;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    generation += 1;
    clearTimeout(timer);
    pending = false;
    options.onChecking(false);
  };
  const recover = (manual = false) => {
    if (disposed || pending || softphoneCallIsLive(options.getCallState())) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      options.onStatus(false, "Browser is offline. Aircall connection is not confirmed. Recheck when online.");
      return;
    }
    if (!manual && Date.now() - lastCheck < SOFTPHONE_RECHECK_COOLDOWN_MS) return;
    lastCheck = Date.now();
    let phone = options.getPhone();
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
    options.onChecking(true);
    const check = ++generation;
    const finish = (ready: boolean, error: string | null) => {
      if (disposed || check !== generation || !pending) return;
      clearTimeout(timer);
      pending = false;
      options.onChecking(false);
      options.onStatus(ready, error);
    };
    timer = setTimeout(() => finish(false, "Aircall did not answer the connection check. Open the phone and recheck; the existing client was not restarted."), SOFTPHONE_RECHECK_TIMEOUT_MS);
    try {
      phone.isLoggedIn((success, loggedIn) => {
        finish(success === true && loggedIn === true,
          success === true && loggedIn === true ? null : "Aircall login is not confirmed. Open the phone, sign in if needed, and recheck the connection.");
      });
    } catch {
      finish(false, "Aircall connection could not be checked. Use Recheck phone connection; no call was retried.");
    }
  };
  return {
    recover,
    confirmedLogin: () => { cancel(); initializationRetries = 0; },
    offline: () => { cancel(); options.onStatus(false, "Browser is offline. Aircall connection is not confirmed. Recheck when online."); },
    dispose: () => { disposed = true; cancel(); },
  };
}
