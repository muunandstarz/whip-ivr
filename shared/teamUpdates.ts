import { companyBusinessDaysAfter } from './companyBusinessTime.js';

export interface TeamUpdate {
  id: string;
  title: string;
  message: string;
  actionLabel: string | null;
  actionHref: string | null;
  /** Publication time in Unix milliseconds, not the last edit time. */
  publishedAt: number;
  source: 'release' | 'announcement';
  /** Catalog presentation hint only; major releases have the same expiry. */
  importance?: 'routine' | 'major';
}

/** Structural subset of DashboardAnnouncement; no database/runtime dependency. */
export interface TeamUpdateAnnouncement {
  id: number | string;
  title: string;
  message: string;
  kind: string;
  isActive: boolean;
  actionLabel?: string | null;
  actionHref?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  createdAt: Date;
}

const UNSAFE_URL_CHARACTERS = /[\\\u0000-\u001f\u007f-\u009f]/;

/**
 * Only root-relative, same-app destinations are eligible for dashboard actions.
 * Keep valid query strings and hashes intact, but reject browser-normalized and
 * encoded variants of protocol-relative URLs, backslashes, and control bytes.
 */
export function safeDashboardUpdateHref(value: unknown): string | null {
  if (typeof value !== 'string' || UNSAFE_URL_CHARACTERS.test(value)) return null;
  const href = value.trim();
  if (!href.startsWith('/') || href.startsWith('//')) return null;

  try {
    const decoded = decodeURIComponent(href);
    if (UNSAFE_URL_CHARACTERS.test(decoded) || decoded.startsWith('//')) return null;
    const base = 'https://dashboard.invalid';
    const parsed = new URL(href, base);
    const decodedUrl = new URL(decoded, base);
    if (parsed.origin !== base || decodedUrl.origin !== base
      || parsed.pathname.startsWith('//') || decodedUrl.pathname.startsWith('//')) return null;
    return href;
  } catch {
    return null;
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Inclusive publication/expiry boundaries, calculated from original publication time. */
export function isTeamUpdatePublicationCurrent(publishedAt: number, now: Date): boolean {
  const nowMs = now.getTime();
  return Number.isFinite(publishedAt) && Number.isFinite(nowMs) && publishedAt <= nowMs
    && nowMs <= companyBusinessDaysAfter(new Date(publishedAt), 2).getTime();
}

/**
 * Every feature disappears entirely after two company business days, including
 * major catalog releases. An explicit archive removes it sooner. There is
 * no hidden recap. Stable IDs/tie-breakers ignore database ordering.
 * Stored endsAt may reflect the superseded 48-hour policy, so it is not used
 * to shorten or extend a feature's calculated two-business-day lifetime.
 */
export function buildTeamUpdates(
  releases: readonly TeamUpdate[],
  announcements: readonly TeamUpdateAnnouncement[],
  now: Date,
): { items: TeamUpdate[]; latest: TeamUpdate | null; retentionPolicy: 'twoBusinessDays'; windowBusinessDays: 2 } {
  const candidates: TeamUpdate[] = [];

  for (const release of releases) {
    if (!isTeamUpdatePublicationCurrent(release.publishedAt, now)) continue;
    const actionHref = safeDashboardUpdateHref(release.actionHref);
    candidates.push({
      ...release,
      actionHref,
      actionLabel: actionHref ? release.actionLabel?.trim() || null : null,
    });
  }

  for (const announcement of announcements) {
    if (!announcement.isActive || announcement.kind !== 'feature') continue;
    const publishedAt = (announcement.startsAt ?? announcement.createdAt).getTime();
    if (!isTeamUpdatePublicationCurrent(publishedAt, now)) continue;
    const actionHref = safeDashboardUpdateHref(announcement.actionHref);
    candidates.push({
      id: `announcement:${announcement.id}`,
      title: announcement.title,
      message: announcement.message,
      actionLabel: actionHref ? announcement.actionLabel?.trim() || null : null,
      actionHref,
      publishedAt,
      source: 'announcement',
    });
  }

  candidates.sort((left, right) => right.publishedAt - left.publishedAt
    || compareText(left.id, right.id)
    || compareText(left.source, right.source)
    || compareText(left.title, right.title)
    || compareText(left.message, right.message)
    || compareText(left.actionHref ?? '', right.actionHref ?? '')
    || compareText(left.actionLabel ?? '', right.actionLabel ?? '')
    || compareText(left.importance ?? '', right.importance ?? ''));

  const seenIds = new Set<string>();
  const items: TeamUpdate[] = [];
  let latest: TeamUpdate | null = null;
  for (const candidate of candidates) {
    if (seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    items.push(candidate);
    if (!latest) latest = candidate;
  }
  return { items, latest, retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 };
}
