import type { DashboardAnnouncement } from '../drizzle/schema';

export type TeamMvpAnnouncement = Pick<DashboardAnnouncement, 'id' | 'category' | 'message' | 'isActive' | 'startsAt' | 'endsAt' | 'createdAt'>;
export type TeamMvpWinner = {
  announcementId: number;
  team: 'First Party' | 'Liability' | 'Subro';
  name: string;
  /** Exact source identity, kept separate from owner-requested display spelling. */
  sourceName: string;
};
const teams = ['First Party', 'Liability', 'Subro'] as const;
const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
const winnerLine = new RegExp(String.raw`^(First Party|Liability|Subro)(?: team)?\s*:\s*([\p{L}\p{M}][\p{L}\p{M}\s.'’\-]{1,79}?)\.?$`, 'iu');

/** Owner's one-off close for the current award, not a policy for future awards.
 * December 8, 2026 at 15:00 America/New_York is 20:00 UTC (EST).
 * Historical storage remains unchanged; later starts/new award IDs are untouched.
 */
const currentRecognitionCutoff = Date.parse('2026-12-08T20:00:00.000Z');
export function teamMvpEffectiveEnd(item: TeamMvpAnnouncement): number {
  const start = new Date(item.startsAt ?? item.createdAt).getTime();
  const sourceEnd = item.endsAt ? new Date(item.endsAt).getTime() : start + 7 * 24 * 60 * 60 * 1000;
  return item.id === 8700005 && start < currentRecognitionCutoff
    ? Math.min(sourceEnd, currentRecognitionCutoff)
    : sourceEnd;
}

export function isTeamMvpCurrent(item: TeamMvpAnnouncement, now: Date = new Date()): boolean {
  const start = new Date(item.startsAt ?? item.createdAt).getTime();
  const end = teamMvpEffectiveEnd(item);
  return item.category === 'mvp' && item.isActive && Number.isFinite(now.getTime())
    && Number.isFinite(start) && Number.isFinite(end) && start <= now.getTime() && now.getTime() < end;
}

/** Presentation only: no awards are generated from scores, and no source data is changed. */
export function teamMvpWinners(item: TeamMvpAnnouncement, now: Date = new Date()): TeamMvpWinner[] {
  if (!isTeamMvpCurrent(item, now)) return [];
  const winners: TeamMvpWinner[] = [];
  for (const line of item.message.split(/\r?\n/)) {
    const match = line.trim().match(winnerLine);
    if (!match) continue;
    const team = teams.find(value => value.toLowerCase() === match[1].toLowerCase())!;
    // Ambiguous team entries must not create a personal recognition badge.
    if (winners.some(winner => winner.team === team)) return [];
    const sourceName = match[2].trim().replace(/\s+/g, ' ');
    // Latest owner wording corrects the DISPLAY of this one existing award.
    // The stored Daniel Giono profile/message and historical QA remain untouched.
    const name = item.id === 8700005 && team === 'Subro' && sourceName === 'Daniel Giono' ? 'Daniel Giano' : sourceName;
    winners.push({ announcementId: item.id, team, sourceName, name });
  }
  return teams.flatMap(team => winners.filter(winner => winner.team === team));
}

export function viewerTeamMvp(items: readonly TeamMvpAnnouncement[], viewerName: string | null | undefined, now: Date = new Date()): TeamMvpWinner | null {
  if (!viewerName?.trim()) return null;
  const identity = normalizeName(viewerName);
  const matches = items.flatMap(item => teamMvpWinners(item, now)).filter(winner => {
    const names = [winner.sourceName, winner.name];
    // Previously confirmed reporting alias, not a fuzzy or first-name match.
    if (winner.sourceName === 'Giovanni Cabrera') names.push('Geovanni Cabrera');
    return names.some(name => normalizeName(name) === identity);
  });
  return matches.length === 1 ? matches[0] : null;
}
