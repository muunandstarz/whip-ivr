import { describe, expect, it } from 'vitest';
import { teamMvpWinners, viewerTeamMvp, type TeamMvpAnnouncement } from '../shared/teamMvp';

const now = new Date('2026-12-02T12:00:00.000Z');

function announcement(
  overrides: Partial<TeamMvpAnnouncement> = {},
): TeamMvpAnnouncement {
  return {
    id: 1,
    category: 'mvp',
    message: 'First Party: Alice Example',
    isActive: true,
    startsAt: new Date('2026-12-01T00:00:00.000Z'),
    endsAt: new Date('2026-12-08T00:00:00.000Z'),
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('teamMvpWinners', () => {
  it('parses winner-specific headers, names only, trailing periods, Unicode names, and canonical team ordering', () => {
    const item = announcement({
      message: [
        'Subro team: Zoë O’Connor.',
        'First Party: José Núñez',
        'Liability team: 李小龙.',
      ].join('\n'),
    });

    expect(teamMvpWinners(item, now)).toEqual([
      {
        announcementId: 1,
        team: 'First Party',
        name: 'José Núñez',
        sourceName: 'José Núñez',
      },
      {
        announcementId: 1,
        team: 'Liability',
        name: '李小龙',
        sourceName: '李小龙',
      },
      {
        announcementId: 1,
        team: 'Subro',
        name: 'Zoë O’Connor',
        sourceName: 'Zoë O’Connor',
      },
    ]);
  });

  it('does not turn score or other non-name content into a recognition', () => {
    const item = announcement({
      message: 'First Party: Alice Example — 98 points\nLiability: 2 cases',
    });

    expect(teamMvpWinners(item, now)).toEqual([]);
  });

  it('fails closed when the same team is listed more than once', () => {
    const item = announcement({
      message: 'First Party: Alice Example\nFirst Party team: Bob Example',
    });

    expect(teamMvpWinners(item, now)).toEqual([]);
  });

  it.each([
    ['future', { startsAt: new Date('2026-12-03T00:00:00.000Z') }],
    ['expired', { endsAt: new Date('2026-12-01T23:59:59.000Z') }],
    ['inactive archive', { isActive: false }],
    ['non-MVP archive', { category: 'archive' as TeamMvpAnnouncement['category'] }],
  ])('returns no badge for an invalid active category/window: %s', (_label, overrides) => {
    expect(teamMvpWinners(announcement(overrides), now)).toEqual([]);
  });

  it('uses the created-at window when dates are absent and rejects an invalid explicit now', () => {
    const item = announcement({
      startsAt: null,
      endsAt: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    });

    expect(teamMvpWinners(item, now)).toHaveLength(1);
    expect(teamMvpWinners(item, new Date('not-a-date'))).toEqual([]);
  });
});

describe('viewerTeamMvp', () => {
  it('matches a complete normalized canonical name, not a first-name or fuzzy match', () => {
    const items = [announcement({ message: 'First Party: Alice Example' })];

    expect(viewerTeamMvp(items, '  alice   example  ', now)).toMatchObject({
      announcementId: 1,
      team: 'First Party',
      name: 'Alice Example',
    });
    expect(viewerTeamMvp(items, 'Alice', now)).toBeNull();
    expect(viewerTeamMvp(items, 'Alicia Example', now)).toBeNull();
    expect(viewerTeamMvp(items, null, now)).toBeNull();
    expect(viewerTeamMvp([], 'Alice Example', now)).toBeNull();
  });

  it('preserves source Daniel Giono while applying only the requested ID 8700005 display correction', () => {
    const corrected = announcement({
      id: 8700005,
      message: 'Subro: Daniel Giono.',
    });
    const anotherId = announcement({
      id: 8700006,
      message: 'Subro: Daniel Giono.',
    });

    expect(teamMvpWinners(corrected, now)).toEqual([
      {
        announcementId: 8700005,
        team: 'Subro',
        name: 'Daniel Giano',
        sourceName: 'Daniel Giono',
      },
    ]);
    expect(viewerTeamMvp([corrected], 'Daniel Giano', now)?.sourceName).toBe('Daniel Giono');
    expect(viewerTeamMvp([corrected], 'Daniel Giono', now)?.name).toBe('Daniel Giano');
    expect(teamMvpWinners(anotherId, now)[0]).toMatchObject({
      announcementId: 8700006,
      name: 'Daniel Giono',
      sourceName: 'Daniel Giono',
    });
  });

  it('accepts the confirmed Giovanni/Geovanni exact alias but no arbitrary spelling aliases', () => {
    const item = announcement({
      message: 'Liability: Giovanni Cabrera',
    });

    expect(viewerTeamMvp([item], 'Giovanni Cabrera', now)).not.toBeNull();
    expect(viewerTeamMvp([item], 'Geovanni Cabrera', now)).not.toBeNull();
    expect(viewerTeamMvp([item], 'Giovany Cabrera', now)).toBeNull();
    expect(viewerTeamMvp([item], 'Giovanni Cabreira', now)).toBeNull();
  });

  it('fails closed when the same normalized name has multiple active awards', () => {
    const first = announcement({ id: 10, message: 'First Party: Taylor Morgan' });
    const second = announcement({ id: 11, message: 'Subro: Taylor Morgan' });

    expect(viewerTeamMvp([first, second], 'Taylor Morgan', now)).toBeNull();
  });

  it('does not match names from future, expired, inactive, or non-MVP announcements', () => {
    const items = [
      announcement({ id: 20, message: 'First Party: Taylor Morgan', startsAt: new Date('2026-12-03T00:00:00.000Z') }),
      announcement({ id: 21, message: 'Liability: Taylor Morgan', endsAt: new Date('2026-12-01T23:59:59.000Z') }),
      announcement({ id: 22, message: 'Subro: Taylor Morgan', isActive: false }),
      announcement({ id: 23, message: 'First Party: Taylor Morgan', category: 'daily' }),
    ];

    expect(viewerTeamMvp(items, 'Taylor Morgan', now)).toBeNull();
  });
});


describe('current recognition one-off Tuesday cutoff', () => {
  const cutoff = new Date('2026-12-08T20:00:00.000Z');
  const current = (changes: Partial<TeamMvpAnnouncement> = {}) => announcement({ id: 8700005, startsAt: new Date('2026-12-02T22:37:21Z'), createdAt: new Date('2026-12-02T22:37:21Z'), endsAt: new Date('2026-12-09T22:37:21Z'), ...changes });
  it('closes the known batch exactly at December 8 at 3pm New York, without source mutation', () => {
    expect(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: false }).format(cutoff)).toBe('15:00');
    const award = current(); const before = JSON.stringify(award);
    expect(teamMvpWinners(award, new Date(cutoff.getTime() - 1))).toHaveLength(1);
    for (const offset of [0, 1, 86_400_000]) {
      const at = new Date(cutoff.getTime() + offset);
      expect(teamMvpWinners(award, at)).toEqual([]);
      expect(viewerTeamMvp([award], 'Alice Example', at)).toBeNull();
    }
    expect(JSON.stringify(award)).toBe(before);
  });
  it('never extends an earlier stored expiry and honors the createdAt fallback', () => {
    const earlier = new Date('2026-12-08T19:00:00Z');
    expect(teamMvpWinners(current({ endsAt: earlier }), new Date(earlier.getTime() - 1))).toHaveLength(1);
    expect(teamMvpWinners(current({ endsAt: earlier }), earlier)).toEqual([]);
    expect(teamMvpWinners(current({ startsAt: null }), cutoff)).toEqual([]);
    expect(teamMvpWinners(current({ endsAt: new Date('invalid') }), new Date(cutoff.getTime() - 1))).toEqual([]);
  });
  it('does not apply this one-off cutoff to other IDs or future recognition starts', () => {
    const after = new Date('2026-12-08T20:00:00.001Z');
    expect(teamMvpWinners(current({ id: 8700006 }), after)).toHaveLength(1);
    expect(teamMvpWinners(current({ startsAt: new Date('2026-12-09T15:00:00Z'), endsAt: new Date('2026-12-16T15:00:00Z') }), new Date('2026-12-10T15:00:00Z'))).toHaveLength(1);
    expect(teamMvpWinners(current(), new Date('2026-12-02T22:37:20Z'))).toEqual([]);
    expect(viewerTeamMvp([current()], 'Alice', new Date(cutoff.getTime() - 1))).toBeNull();
    expect(teamMvpWinners(current({ isActive: false }), new Date(cutoff.getTime() - 1))).toEqual([]);
  });
});
