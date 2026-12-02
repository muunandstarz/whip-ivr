import { describe, expect, it } from 'vitest';
import { deriveCallPerformanceDashboard } from './callPerformance';
import type { ClaimsDeskEvidence, MetricCall } from './claimsDeskMetrics';
const now = new Date('2026-12-08T18:00:00Z');
const call = (id: number, status: string, hasVoicemail: boolean): MetricCall => ({ id, aircallCallId: String(id), direction: 'inbound', status, hasVoicemail, startedAt: new Date('2026-12-08T15:00:00Z'), endedAt: new Date('2026-12-08T15:01:00Z'), handlerId: null, agentId: null, agentName: null, intakeRecordId: null, callerName: null, callerPhone: null, callerOrg: null, callerType: null, callSummary: null, callSource: null });
describe('Recorded voicemail evidence reconciliation', () => {
  it('classifies a missed-status call with voicemail evidence as voicemail, not a duplicate miss', () => {
    const evidence: ClaimsDeskEvidence = { handlers: [], intakes: [], callbacks: [], calls: [call(1, 'answered', false), call(2, 'missed', true), call(3, 'missed', false), call(4, 'voicemail', false), call(5, 'abandoned', false)] };
    const result = deriveCallPerformanceDashboard(evidence, 'month', '2026-12', now).totals;
    expect(result).toMatchObject({ inbound: 5, answered: 1, answerRate: 20, voicemail: 2, missed: 1, nonAnsweredInbound: 4 });
    expect(result.nonAnsweredInbound - result.missed - result.voicemail).toBe(1);
  });
  it('keeps an answered call out of the not-answered voicemail category', () => {
    const result = deriveCallPerformanceDashboard({ handlers: [], intakes: [], callbacks: [], calls: [call(1, 'answered', true)] }, 'month', '2026-12', now).totals;
    expect(result).toMatchObject({ inbound: 1, answered: 1, answerRate: 100, voicemail: 0, nonAnsweredInbound: 0 });
  });
});
