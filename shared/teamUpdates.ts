export interface TeamUpdate {
  id: string;
  title: string;
  message: string;
  actionLabel: string | null;
  actionHref: string | null;
  /** Publication time in Unix milliseconds, not the last edit time. */
  publishedAt: number;
  source: 'release' | 'announcement';
  /** Only code-owned catalog releases can opt into the longer major window. */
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

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 7;
const MAJOR_WINDOW_DAYS = 30;
const HEADLINE_MS = 48 * 60 * 60 * 1000;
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

type UpdateCandidate = { item: TeamUpdate; headlineEligible: boolean };

/**
 * A rolling week of routine updates, or 30 days for explicit major catalog
 * releases. Expiry only affects the fresh 48-hour headline; archiving removes a
 * manual update entirely. Stable IDs/tie-breakers ignore database ordering.
 */
export function buildTeamUpdates(
  releases: readonly TeamUpdate[],
  announcements: readonly TeamUpdateAnnouncement[],
  now: Date,
): { items: TeamUpdate[]; latest: TeamUpdate | null; windowDays: 7; majorWindowDays: 30 } {
  const nowMs = now.getTime();
  const headlineStart = nowMs - HEADLINE_MS;
  const candidates: UpdateCandidate[] = [];
  const isPublishedInWindow = (publishedAt: number, days = WINDOW_DAYS) => Number.isFinite(publishedAt)
    && publishedAt >= nowMs - days * DAY_MS && publishedAt <= nowMs;

  for (const release of releases) {
    if (!isPublishedInWindow(release.publishedAt, release.importance === 'major' ? MAJOR_WINDOW_DAYS : WINDOW_DAYS)) continue;
    const actionHref = safeDashboardUpdateHref(release.actionHref);
    candidates.push({
      item: {
        ...release,
        actionHref,
        actionLabel: actionHref ? release.actionLabel?.trim() || null : null,
      },
      headlineEligible: release.publishedAt >= headlineStart,
    });
  }

  for (const announcement of announcements) {
    if (!announcement.isActive || announcement.kind !== 'feature') continue;
    const publishedAt = (announcement.startsAt ?? announcement.createdAt).getTime();
    if (!isPublishedInWindow(publishedAt)) continue;
    const actionHref = safeDashboardUpdateHref(announcement.actionHref);
    candidates.push({
      item: {
        id: `announcement:${announcement.id}`,
        title: announcement.title,
        message: announcement.message,
        actionLabel: actionHref ? announcement.actionLabel?.trim() || null : null,
        actionHref,
        publishedAt,
        source: 'announcement',
      },
      headlineEligible: publishedAt >= headlineStart
        && (!announcement.endsAt || announcement.endsAt.getTime() >= nowMs),
    });
  }

  candidates.sort((left, right) => right.item.publishedAt - left.item.publishedAt
    || compareText(left.item.id, right.item.id)
    || compareText(left.item.source, right.item.source)
    || compareText(left.item.title, right.item.title)
    || compareText(left.item.message, right.item.message)
    || compareText(left.item.actionHref ?? '', right.item.actionHref ?? '')
    || compareText(left.item.actionLabel ?? '', right.item.actionLabel ?? '')
    || compareText(left.item.importance ?? '', right.item.importance ?? '')
    // Identical duplicate rows must not resurrect an expired headline.
    || Number(left.headlineEligible) - Number(right.headlineEligible));

  const seenIds = new Set<string>();
  const items: TeamUpdate[] = [];
  let latest: TeamUpdate | null = null;
  for (const candidate of candidates) {
    if (seenIds.has(candidate.item.id)) continue;
    seenIds.add(candidate.item.id);
    items.push(candidate.item);
    if (!latest && candidate.headlineEligible) latest = candidate.item;
  }
  return { items, latest, windowDays: WINDOW_DAYS, majorWindowDays: MAJOR_WINDOW_DAYS };
}
