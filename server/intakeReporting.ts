import {
  easternBusinessMinutes,
  normalizeClaimsDeskEvidence,
  type ClaimsDeskEvidence,
  type MetricCallback,
} from "./claimsDeskMetrics";
import type { ClaimsDeskRecord } from "../shared/claimsDeskMetrics";

/** Reporting only: captured callbackDueBy/callbackAt and routing are never rewritten. */
export function intakeReportingIndex(evidence: ClaimsDeskEvidence, now: Date) {
  return new Map(
    normalizeClaimsDeskEvidence(evidence, now).records
      .filter(row => row.intakeId !== null)
      .map(row => [row.intakeId!, row] as const)
  );
}

export function intakeReportingFields(
  row: ClaimsDeskRecord | undefined
) {
  return {
    reportingReceivedAt: row?.receivedAt ?? null,
    reportingCallbackDueAt: row?.callbackDueAt ?? null,
    reportingCallbackAt: row?.callbackAt ?? null,
    reportingSlaState: row?.slaState ?? "unavailable" as const,
  };
}

export type CallbackReportingStatus =
  | "first_on_time"
  | "first_late"
  | "subsequent_attempt"
  | "invalid_attempt"
  | "non_telephone"
  | "excluded"
  | "unavailable";

/** Keep every history row; only the first valid telephone attempt determines SLA.
 * Complete evidence (not the filtered/paginated history) determines firstness.
 * Individual attempts are validated by the same canonical normalizer, including
 * disposition rules and rejection of missing, pre-received and future timestamps.
 */
export function callbackHistoryReporting<T extends { id: number; intakeId: number; calledAt: Date | null; disposition: string }>(
  rows: T[],
  evidence: ClaimsDeskEvidence,
  now: Date
) {
  const index = intakeReportingIndex(evidence, now);
  const intakes = new Map(evidence.intakes.map(row => [row.id, row]));
  const attempts = new Map<number, MetricCallback[]>();
  for (const cb of evidence.callbacks) {
    attempts.set(cb.intakeId, [...(attempts.get(cb.intakeId) ?? []), cb]);
  }
  return rows.map(row => {
    const record = index.get(row.intakeId);
    const intake = intakes.get(row.intakeId);
    let minutesToCallback: number | null = null;
    let slaStatus: CallbackReportingStatus = "unavailable";
    let slaReason = "Unavailable — canonical intake evidence not available";
    let isFirstTelephoneAttempt = false;
    if (record && intake) {
      const log: MetricCallback = {
        id: row.id,
        intakeId: row.intakeId,
        calledAt: row.calledAt,
        disposition: row.disposition,
        handlerName: null,
      };
      const validateAttempt = (cb: MetricCallback) => normalizeClaimsDeskEvidence({
        handlers: [], calls: [],
        // Full canonical normalization already chose the linked call receipt.
        intakes: [{ ...intake, createdAt: record.receivedAt, callbackAt: null }],
        callbacks: [cb],
      }, now).records[0]?.callbackAt;
      const attemptAt = validateAttempt(log);
      const unavailableState = record.slaState === "closed_without_callback"
        ? "closed without telephone attempt; excluded"
        : record.slaState === "pending" || record.slaState === "overdue"
          ? record.slaState
          : "does not determine SLA";
      if (!record.callbackRequired) {
        slaStatus = "excluded";
        slaReason = "Unavailable — no telephone callback SLA required";
      } else if (row.disposition === "emailed" || row.disposition === "sent_sms") {
        slaStatus = "non_telephone";
        slaReason = `Unavailable — ${row.disposition === "emailed" ? "email" : "SMS"} is not a telephone attempt · ${unavailableState}`;
      } else if (!attemptAt) {
        slaStatus = "invalid_attempt";
        slaReason = `Unavailable — invalid timestamp or excluded disposition · ${unavailableState}`;
      } else {
        minutesToCallback = easternBusinessMinutes(record.receivedAt, attemptAt);
        // Equal timestamps count only once. The lowest log ID is the stable tie-break.
        const firstId = (attempts.get(row.intakeId) ?? [])
          .filter(cb => cb.calledAt && new Date(cb.calledAt).getTime() === record.callbackAt?.getTime())
          // Validate ties canonically too, so an email at the same instant cannot win.
          .filter(cb => Boolean(validateAttempt(cb)))
          .sort((a, b) => a.id - b.id)[0]?.id;
        isFirstTelephoneAttempt = row.id === firstId;
        if (isFirstTelephoneAttempt && (record.slaState === "on_time" || record.slaState === "late")) {
          slaStatus = record.slaState === "on_time" ? "first_on_time" : "first_late";
          slaReason = `First valid telephone attempt · ${record.slaState === "on_time" ? "Within SLA" : "Over 4h SLA"}`;
        } else {
          slaStatus = "subsequent_attempt";
          slaReason = "Subsequent telephone attempt — does not determine SLA";
        }
      }
    } else if (intake) {
      slaStatus = "excluded";
      slaReason = "Unavailable — duplicate intake excluded by canonical normalization";
    }
    return {
      ...row,
      ...intakeReportingFields(record),
      receivedAt: record?.receivedAt ?? null,
      minutesToCallback,
      isFirstTelephoneAttempt,
      slaStatus,
      slaReason,
    };
  });
}
