import { describe, expect, it } from 'vitest';
import { deriveClaimsDeskSnapshot, type ClaimsDeskEvidence, type MetricCall } from './claimsDeskMetrics';
import { claimsDeskSnapshotInputSchema } from './routers/claimsDesk';
import type { ClaimsDeskScope, ClaimsDeskSnapshotInput } from '../shared/claimsDeskMetrics';
const scope: ClaimsDeskScope = { kind: 'all', handlerId: null, handlerName: null, sourceHandlerIds: [] };
const now = new Date('2026-12-08T23:30:00Z');
const call = (id: number, date: string, status = 'missed', handlerId: number | null = null): MetricCall => ({ id, aircallCallId: String(id), direction: 'inbound', status, startedAt: new Date(date), endedAt: new Date(date), handlerId, agentId: handlerId, agentName: handlerId ? 'Giovanni Cabrera' : null, intakeRecordId: null, hasVoicemail: status === 'voicemail', callerName: 'Synthetic caller', callerPhone: null, callerOrg: null, callerType: 'member', callSummary: null, callSource: 'ring_group' });
const evidence: ClaimsDeskEvidence = { handlers: [{ id: 1, name: 'Giovanni Cabrera', aircallUserId: 1, active: true }], calls: [call(1, '2026-12-05T15:00:00Z'), call(2, '2026-12-07T13:59:00Z'), call(3, '2026-12-07T14:00:00Z', 'voicemail', 1), call(4, '2026-12-07T23:00:00Z'), call(5, '2026-12-08T15:00:00Z', 'answered', 1)], intakes: [], callbacks: [] };
const snapshot = (input: ClaimsDeskSnapshotInput = {}) => deriveClaimsDeskSnapshot(evidence, { period: 'month', month: '2026-12', selection: 'inbound_missed', ...input }, now, scope);
describe('Exact missed-call drilldowns', () => {
  it('reconciles hour, weekday, time-window and outcome groups to one denominator', () => {
    const b = snapshot().missedBreakdown!;
    expect(b.total).toBe(4); expect(b.businessHours).toBe(1);
    for (const groups of [b.byHour, b.byDayOfWeek, b.byTimeWindow, b.byStatus]) expect(groups.reduce((sum, row) => sum + row.missed, 0)).toBe(b.total);
  });
  it('opens the exact records counted by each received hour', () => {
    for (const row of snapshot().missedBreakdown!.byHour) expect(snapshot({ hour: row.hour }).records.total).toBe(row.missed);
  });
  it('opens exact weekday, time window, and outcome memberships', () => {
    const b = snapshot().missedBreakdown!;
    for (const row of b.byDayOfWeek) expect(snapshot({ dayOfWeek: row.dayOfWeek }).records.total).toBe(row.missed);
    for (const row of b.byTimeWindow) expect(snapshot({ timeWindow: row.timeWindow }).records.total).toBe(row.missed);
    for (const row of b.byStatus) expect(snapshot({ callStatus: row.status }).records.total).toBe(row.missed);
  });
  it('uses 9am inclusive, 6pm exclusive Eastern weekday boundaries', () => {
    expect(snapshot({ timeWindow: 'business_hours' }).records.rows.map(r => r.aircallCallId)).toEqual(['3']);
    expect(snapshot({ timeWindow: 'before_hours' }).records.rows.map(r => r.aircallCallId)).toEqual(['2']);
    expect(snapshot({ timeWindow: 'after_hours' }).records.rows.map(r => r.aircallCallId)).toEqual(['4']);
    expect(snapshot({ timeWindow: 'weekend' }).records.rows.map(r => r.aircallCallId)).toEqual(['1']);
  });
  it('retains scope and pagination without turning attribution into handler rates', () => {
    const own = deriveClaimsDeskSnapshot(evidence, { period: 'month', selection: 'inbound_missed' }, now, { kind: 'handler', handlerId: 1, handlerName: 'Giovanni Cabrera', sourceHandlerIds: [1] });
    expect(own.missedBreakdown!.total).toBe(1); expect(own.handlerMetrics[0].inboundUnanswered).toBe(1); expect(own.handlerMetrics[0].answerRate).toBeNull();
    expect(snapshot({ hour: 10, limit: 1, offset: 1 }).records.total).toBe(1); expect(snapshot({ hour: 10, limit: 1, offset: 1 }).records.rows).toHaveLength(0);
  });
  it.each([{ hour: -1 }, { hour: 24 }, { dayOfWeek: 0 }, { dayOfWeek: 8 }, { timeWindow: 'guessed_queue' }, { callStatus: '' }])('rejects invalid filters %o', input => {
    expect(claimsDeskSnapshotInputSchema.safeParse(input).success).toBe(false);
  });
});
