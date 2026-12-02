import { describe, expect, it } from 'vitest';
import { canonicalClaimsDeskName, deriveClaimsDeskSnapshot, type ClaimsDeskEvidence, type MetricCall } from './claimsDeskMetrics';
import { deriveCallPerformanceDashboard } from './callPerformance';
const now = new Date('2026-12-08T18:00:00Z');
const call = (id: number, agentName: string): MetricCall => ({ id, aircallCallId: String(id), direction: 'inbound', status: 'answered', startedAt: new Date('2026-12-08T15:00:00Z'), endedAt: new Date('2026-12-08T15:01:00Z'), handlerId: null, agentId: null, agentName, intakeRecordId: null, hasVoicemail: false, callerName: null, callerPhone: null, callerOrg: null, callerType: null, callSummary: null, callSource: null });
const evidence: ClaimsDeskEvidence = { handlers: [{ id: 1, name: 'Mary Joy Badua', aircallUserId: null, active: true }, { id: 2, name: 'Carlito Legarde Jr', aircallUserId: null, active: true }], calls: [call(1, 'MJ Badua'), call(2, 'Mary Joy Badua'), call(3, 'Carlito Legarde')], intakes: [], callbacks: [] };
const scope = { kind: 'all' as const, handlerId: null, handlerName: null, sourceHandlerIds: [] };
describe('Established configured roster aliases', () => {
  it('keeps canonical handler counts and retained performance attribution identical', () => {
    const snapshot = deriveClaimsDeskSnapshot(evidence, { period: 'month', selection: 'answered' }, now, scope);
    const board = deriveCallPerformanceDashboard(evidence, 'month', '2026-12', now);
    expect(snapshot.handlerMetrics.find(h => h.handlerId === 1)?.inboundAnswered).toBe(2);
    expect(snapshot.handlerMetrics.find(h => h.handlerId === 2)?.inboundAnswered).toBe(1);
    expect(board.agents.find(h => h.agent === 'MJ Badua')?.answered).toBe(2);
    expect(board.agents.find(h => h.agent === 'Carlito Legarde')?.answered).toBe(1);
    for (const row of snapshot.handlerMetrics) {
      const handlerScope = { kind: 'handler' as const, handlerId: row.handlerId, handlerName: row.handlerName, sourceHandlerIds: [row.handlerId] };
      expect(deriveClaimsDeskSnapshot(evidence, { period: 'month', ...row.answeredSelection }, now, handlerScope).records.total).toBe(row.inboundAnswered);
      expect(row.answerRate).toBeNull();
    }
  });
  it('does not merge near names or the unconfirmed Flores identities', () => {
    expect(canonicalClaimsDeskName('Mary Badua')).toBe('Mary Badua');
    expect(canonicalClaimsDeskName('Carlito Legarde Senior')).toBe('Carlito Legarde Senior');
    expect(canonicalClaimsDeskName("D'emily Flores")).toBe("D'emily Flores");
    expect(canonicalClaimsDeskName('Demily Flores')).toBe('Demily Flores');
  });
});
