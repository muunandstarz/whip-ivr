import { describe, expect, it } from 'vitest';
import { claimsDeskHandlerNames, deriveClaimsDeskSnapshot, normalizeClaimsDeskEvidence, resolveClaimsDeskScope, type ClaimsDeskEvidence, type MetricCall, type MetricIntake } from './claimsDeskMetrics';
import { claimsDeskSnapshotInputSchema } from './routers/claimsDesk';
const now = new Date('2026-12-08T18:00:00Z');
const handlers = [
  { id: 1, name: 'Mary Joy Badua', aircallUserId: null, active: true },
  { id: 2, name: 'Carlito Legarde Jr', aircallUserId: null, active: true },
  { id: 3, name: 'Demily Flores', aircallUserId: 30, active: true },
  { id: 4, name: "D'emily", aircallUserId: 30, active: true },
];
const all = { kind: 'all' as const, handlerId: null, handlerName: null, sourceHandlerIds: [] };
const call = (id: number, agentName: string, hoursAgo = 10): MetricCall => ({ id, aircallCallId: String(id), direction: 'inbound', status: 'answered', startedAt: new Date(now.getTime() - hoursAgo * 3600000), handlerId: null, agentId: null, agentName, intakeRecordId: null, hasVoicemail: false, callerName: null, callerPhone: null, callerOrg: null, callerType: null, callSummary: null, callSource: null });
const intake = (id: number, hoursAgo: number, overrides: Partial<MetricIntake> = {}): MetricIntake => ({ id, aircallCallId: String(id), createdAt: new Date(now.getTime() - hoursAgo * 3600000), handlerId: 1, handlerName: 'Mary Joy Badua', status: 'open', source: 'voicemail', routingMethod: 'manual', labels: '[]', callbackAt: null, hasLocalNote: false, callerName: null, callerPhone: null, callerOrg: null, callerType: null, message: null, ...overrides });
const evidence = (extra: Partial<ClaimsDeskEvidence> = {}): ClaimsDeskEvidence => ({ handlers, calls: [], intakes: [], callbacks: [], ...extra });
describe('Actual source-shape regressions', () => {
  it('SQL collection admits the exact MJ and Jr aliases used by retained calls', () => {
    expect(claimsDeskHandlerNames([handlers[0]])).toEqual(['Mary Joy Badua', 'MJ Badua']);
    expect(claimsDeskHandlerNames([handlers[1]])).toEqual(['Carlito Legarde Jr', 'Carlito Legarde']);
    const e = evidence({ calls: [call(1, 'MJ Badua'), call(2, 'Carlito Legarde')] });
    for (const handler of handlers.slice(0, 2)) {
      const scope = resolveClaimsDeskScope({ role: 'user', handlerProfileId: handler.id }, undefined, undefined, handlers);
      const sqlNames = claimsDeskHandlerNames([handler]);
      const scoped = { ...e, calls: e.calls.filter(c => sqlNames.includes(c.agentName!)) };
      expect(deriveClaimsDeskSnapshot(scoped, { selection: 'answered' }, now, scope).records.total).toBe(1);
    }
    expect(claimsDeskHandlerNames([handlers[2]])).not.toContain("D'emily");
  });
  it('current exact assignment beats the stale ID left by the existing reassignment UI', () => {
    const e = evidence({ intakes: [intake(1, 30, { handlerId: 1, handlerName: 'Carlito Legarde' })] });
    const old = resolveClaimsDeskScope({ role: 'user', handlerProfileId: 1 }, undefined, undefined, handlers);
    const current = resolveClaimsDeskScope({ role: 'user', handlerProfileId: 2 }, undefined, undefined, handlers);
    expect(deriveClaimsDeskSnapshot(e, { selection: 'intake_to_return' }, now, old).records.total).toBe(0);
    const result = deriveClaimsDeskSnapshot(e, { selection: 'intake_to_return' }, now, current);
    expect(result.records.total).toBe(1);
    expect(result.records.rows[0].handlerName).toBe('Carlito Legarde Jr');
    expect(result.intakeToReturn).toBe(1);
    expect(() => resolveClaimsDeskScope({ role: 'user', handlerProfileId: 1 }, undefined, 2, handlers)).toThrow(/allowed scope/);
    expect(() => resolveClaimsDeskScope({ role: 'admin' }, '1', 2, handlers)).toThrow(/allowed scope/);
  });
  it('unrecognized near-names fall back to the explicit ID; shared agents never merge identities', () => {
    const rows = normalizeClaimsDeskEvidence(evidence({ intakes: [intake(1, 10, { handlerName: 'Mary Badua' })], calls: [{ ...call(2, ''), agentId: 30 }] }), now).records;
    expect(rows.find(r => r.intakeId === 1)?.handlerId).toBe(1);
    expect(rows.find(r => r.callHistoryId === 2)?.handlerId).toBeNull();
  });
});
describe('Elapsed receipt cohort is independent of business-hour SLA', () => {
  const e = evidence({ intakes: [intake(1, 1), intake(2, 10), intake(3, 30), intake(4, 49), intake(5, 2000)] });
  it('recent banner/card/table and each callback chart selection use the same actual rows', () => {
    const filter = { receivedWithinHours: 48, selection: 'overdue' as const, limit: 100 };
    const s = deriveClaimsDeskSnapshot(e, filter, now, all);
    expect(s.intakeToReturn).toBe(3);
    expect(s.cards.voicemails.count).toBe(3);
    expect(s.cards.overdue.count).toBe(s.today.overdueCallbacks);
    expect(s.records.total).toBe(s.cards.overdue.count);
    expect(s.records.rows.every(r => now.getTime() - r.receivedAt.getTime() <= 48 * 3600000)).toBe(true);
    for (const week of s.callbackWeeks) expect(deriveClaimsDeskSnapshot(e, { ...filter, ...week.selection }, now, all).records.total).toBe(week.total);
    expect(deriveClaimsDeskSnapshot(e, { selection: 'intake_to_return' }, now, all).records.total).toBe(5);
  });
  it('supports exact half-open age buckets and deterministic order without dropping older data', () => {
    const s = deriveClaimsDeskSnapshot(e, { selection: 'intake_to_return', receivedWithinHours: 48, receivedAgeBucket: '24_48h' }, now, all);
    expect(s.records.rows.map(r => r.intakeId)).toEqual([3]);
    expect(s.intakeToReturn).toBe(1);
    expect(deriveClaimsDeskSnapshot(e, { selection: 'intake_to_return', sort: 'newest', limit: 100 }, now, all).records.rows.map(r => r.intakeId)).toEqual([1, 2, 3, 4, 5]);
    expect(claimsDeskSnapshotInputSchema.safeParse({ receivedWithinHours: -1 }).success).toBe(false);
    expect(claimsDeskSnapshotInputSchema.safeParse({ receivedAgeBucket: 'lunch' }).success).toBe(false);
  });
});
