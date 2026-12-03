import { describe, expect, it } from 'vitest';
import { companyBusinessDaysAfter, previousCompanyBusinessDate } from '../shared/companyBusinessTime.js';
import { COMPANY_HOLIDAYS_2026 } from '../shared/companyCalendar.js';
import { buildTeamUpdates, type TeamUpdate } from '../shared/teamUpdates.js';

// Expected instants are explicit rather than calculated using the implementation.
describe('company business-time policy', () => {
  it.each([
    ['2026-12-02T19:27:00.123Z', 2, '2026-12-04T19:27:00.123Z'],
    ['2026-12-04T19:27:00.123Z', 2, '2026-12-08T19:27:00.123Z'],
    ['2026-12-05T19:27:00.123Z', 2, '2026-12-08T19:27:00.123Z'],
    ['2026-11-25T19:27:00.123Z', 2, '2026-11-30T19:27:00.123Z'],
    ['2026-12-23T19:27:00.123Z', 2, '2026-12-29T19:27:00.123Z'],
    ['2026-07-01T19:27:00.123Z', 2, '2026-07-06T19:27:00.123Z'],
    ['2026-12-30T19:27:00.123Z', 2, '2027-01-01T19:27:00.123Z'],
    ['2026-03-06T19:27:00.123Z', 2, '2026-03-10T18:27:00.123Z'],
    ['2026-10-30T18:27:00.123Z', 2, '2026-11-03T19:27:00.123Z'],
    ['2026-03-06T05:00:00.001Z', 2, '2026-03-10T04:00:00.001Z'],
  ])('advances %s by %s business days to %s', (start, count, expected) => {
    const original = new Date(start);
    expect(companyBusinessDaysAfter(original, count).toISOString()).toBe(expected);
    expect(original.toISOString()).toBe(start);
  });

  it('reuses only confirmed full holidays, with early closure counted as a business day', () => {
    expect(COMPANY_HOLIDAYS_2026.find(item => item.date === '2026-11-25')?.kind).toBe('early_closure');
    expect(companyBusinessDaysAfter(new Date('2026-11-24T17:00:00Z'), 1).toISOString()).toBe('2026-11-25T17:00:00.000Z');
    expect(companyBusinessDaysAfter(new Date('2026-11-10T17:00:00Z'), 1).toISOString()).toBe('2026-11-11T17:00:00.000Z');
    expect(companyBusinessDaysAfter(new Date('2026-12-31T17:00:00Z'), 1).toISOString()).toBe('2027-01-01T17:00:00.000Z');
  });

  it.each([
    ['2026-12-07', '2026-12-04'],
    ['2026-11-27', '2026-11-25'],
    ['2026-12-28', '2026-12-23'],
    ['2026-07-06', '2026-07-02'],
    ['2026-03-09', '2026-03-06'],
    ['2026-11-02', '2026-10-30'],
    ['2027-01-04', '2027-01-01'],
  ])('returns the preceding business date for %s', (date, expected) => {
    expect(previousCompanyBusinessDate(date)).toBe(expected);
  });

  it('returns a fresh unchanged instant for zero days and rejects invalid counts or dates', () => {
    const start = new Date('2026-12-05T17:00:00Z');
    const result = companyBusinessDaysAfter(start, 0);
    expect(result).toEqual(start); expect(result).not.toBe(start);
    for (const count of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => companyBusinessDaysAfter(start, count)).toThrow(RangeError);
    }
    expect(() => companyBusinessDaysAfter(new Date('invalid'), 2)).toThrow(RangeError);
    for (const date of ['2026-02-30', '2026-2-3', 'invalid']) expect(() => previousCompanyBusinessDate(date)).toThrow(RangeError);
  });

  it.each([
    ['2026-03-06T19:27:00.123Z', '2026-03-10T18:27:00.123Z'],
    ['2026-10-30T18:27:00.123Z', '2026-11-03T19:27:00.123Z'],
    ['2026-12-23T19:27:00.123Z', '2026-12-29T19:27:00.123Z'],
  ])('expires the entire feature feed at the exact business-day boundary from %s', (start, expiry) => {
    const release: TeamUpdate = { id: 'major', title: 'Major', message: 'Published', source: 'release', importance: 'major', publishedAt: Date.parse(start), actionHref: '/training', actionLabel: 'Training' };
    const at = new Date(expiry);
    expect(buildTeamUpdates([release], [], new Date(at.getTime() - 1)).latest?.id).toBe('major');
    expect(buildTeamUpdates([release], [], at).items).toEqual([release]);
    expect(buildTeamUpdates([release], [], new Date(at.getTime() + 1))).toMatchObject({ items: [], latest: null });
  });
});
