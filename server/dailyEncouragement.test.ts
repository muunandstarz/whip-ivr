import { describe, expect, it } from 'vitest';
import { DAILY_ENCOURAGEMENT_MESSAGES, dailyEncouragement } from '../shared/dailyEncouragement.js';
import { dailyMessage } from './announcementsAutomation.js';

describe('original daily encouragement', () => {
  it('keeps the previous day through 05:59:59.999 Eastern and rotates exactly at 06:00', () => {
    const before = dailyEncouragement(new Date('2026-12-04T10:59:59.999Z'));
    expect(before.key).toBe('2026-12-03');
    expect(before.changesAt).toBe(Date.parse('2026-12-04T11:00:00Z'));
    const at = dailyEncouragement(new Date('2026-12-04T11:00:00Z'));
    expect(at.key).toBe('2026-12-04');
    expect(at.changesAt).toBe(Date.parse('2026-12-05T11:00:00Z'));
    expect(at.message).not.toBe(before.message);
    expect(dailyEncouragement(new Date('2026-12-05T04:59:00Z'))).toEqual(at);
    expect(dailyEncouragement(new Date('2026-12-05T10:59:59.999Z'))).toEqual(at);
  });

  it.each([
    ['2026-03-07T11:00:00Z', '2026-03-08T10:00:00Z', '2026-03-07', '2026-03-08', 23],
    ['2026-10-31T10:00:00Z', '2026-11-01T11:00:00Z', '2026-10-31', '2026-11-01', 25],
  ])('has one stable message across DST from %s to %s', (start, end, key, nextKey, hours) => {
    const first = dailyEncouragement(new Date(start));
    expect(first.key).toBe(key);
    expect(first.changesAt).toBe(Date.parse(end));
    expect((first.changesAt - Date.parse(start)) / 3_600_000).toBe(hours);
    for (let time = Date.parse(start); time < first.changesAt; time += 15 * 60_000) {
      expect(dailyEncouragement(new Date(time))).toEqual(first);
    }
    expect(dailyEncouragement(new Date(end)).key).toBe(nextKey);
    expect(dailyEncouragement(new Date(end)).message).not.toBe(first.message);
  });

  it('rotates on weekends and holidays too, deterministically without network or quote attribution', () => {
    const dates = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
    const messages = dates.map(date => {
      const now = new Date(`${date}T17:00:00Z`);
      const result = dailyEncouragement(now);
      expect(result.key).toBe(date);
      expect(result).toEqual(dailyEncouragement(now));
      expect(DAILY_ENCOURAGEMENT_MESSAGES).toContain(result.message);
      expect(dailyMessage(now)).toBe(result.message);
      expect(result.message).not.toMatch(/https?:|—\s*[A-Z]|\b(?:said|quote|according to)\b/i);
      return result.message;
    });
    expect(new Set(messages).size).toBe(dates.length);
  });
});
