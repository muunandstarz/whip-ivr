import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { appRouter } from '../routers.js';
import type { TrpcContext } from '../_core/context.js';
import { companyBusinessDaysAfter } from '../../shared/companyBusinessTime.js';
import { TEAM_RELEASE_NOTES } from '../../shared/teamReleaseNotes.js';
import { buildTeamUpdates } from '../../shared/teamUpdates.js';

let conn: mysql.Connection;
let userId: number;
let announcementId: number;
let weeklyAnnouncementId: number;
let previewHandlerId: number;
let previewUserId: number;

function context(role: 'admin' | 'user', handlerProfileId: number | null = null): TrpcContext {
  return {
    req: { protocol: 'https', headers: {} } as TrpcContext['req'],
    res: {} as TrpcContext['res'],
    user: {
      id: userId,
      openId: 'announcement-test-open-id',
      name: 'Announcement Test User',
      email: 'announcement-test@example.com',
      loginMethod: 'manus',
      role,
      handlerProfileId,
      createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(),
    },
  };
}

beforeAll(async () => {
  conn = await mysql.createConnection(process.env.DATABASE_URL!);
  await conn.execute("DELETE FROM users WHERE openId='announcement-test-open-id'");
  const [result] = await conn.execute<any>(
    "INSERT INTO users (openId, name, email, loginMethod, role, createdAt, updatedAt, lastSignedIn) VALUES (?, ?, ?, 'manus', 'user', NOW(), NOW(), NOW())",
    ['announcement-test-open-id', 'Announcement Test User', 'announcement-test@example.com'],
  );
  userId = result.insertId;
  const [previewHandler] = await conn.execute<any>(
    "INSERT INTO handlers (name, email, role, active, createdAt) VALUES (?, ?, 'Claim Handler', 1, NOW())",
    ['Announcement Preview Handler', 'announcement-preview@example.com'],
  );
  previewHandlerId = previewHandler.insertId;
  const [previewUser] = await conn.execute<any>(
    "INSERT INTO users (openId, name, email, loginMethod, role, createdAt, updatedAt, lastSignedIn) VALUES (?, ?, ?, 'manus', 'user', NOW(), NOW(), NOW())",
    ['announcement-preview-open-id', 'Announcement Preview Handler', 'announcement-preview@example.com'],
  );
  previewUserId = previewUser.insertId;
  await conn.execute(
    'INSERT INTO user_birthday_preferences (user_id, birth_month, birth_day, is_opted_in, created_at, updated_at) VALUES (?, 9, 22, 1, NOW(), NOW())',
    [previewUserId],
  );
});

afterAll(async () => {
  if (announcementId) await conn.execute('DELETE FROM dashboard_announcements WHERE id=?', [announcementId]);
  if (weeklyAnnouncementId) await conn.execute('DELETE FROM dashboard_announcements WHERE id=?', [weeklyAnnouncementId]);
  if (userId) await conn.execute('DELETE FROM user_birthday_preferences WHERE user_id=?', [userId]);
  if (previewUserId) await conn.execute('DELETE FROM user_birthday_preferences WHERE user_id=?', [previewUserId]);
  await conn.execute("DELETE FROM users WHERE openId='announcement-test-open-id'");
  await conn.execute("DELETE FROM users WHERE openId='announcement-preview-open-id'");
  if (previewHandlerId) await conn.execute('DELETE FROM handlers WHERE id=?', [previewHandlerId]);
  await conn.end();
});

describe('dashboard announcements', () => {
  it('creates and returns an active admin-authored feature announcement', async () => {
    const admin = appRouter.createCaller(context('admin'));
    const saved = await admin.announcements.save({
      title: 'Test Claims Workspace',
      message: 'A verified announcement used only by automated tests.',
      kind: 'feature',
      actionLabel: 'Open workspace',
      actionHref: '/claims-workspace',
      isActive: true,
    });
    announcementId = saved.id;
    const user = appRouter.createCaller(context('user'));
    const dashboard = await user.announcements.getDashboardMessage();
    expect(dashboard.announcement).toMatchObject({ id: announcementId, kind: 'feature', actionHref: '/claims-workspace' });
    expect(new Date(dashboard.announcement!.endsAt!)).toEqual(companyBusinessDaysAfter(new Date(dashboard.announcement!.startsAt!), 2));
    expect(dashboard.fallback.message).toBeTruthy();
  });

  it('removes a feature entirely after two business days rather than retaining a weekly recap', async () => {
    const admin = appRouter.createCaller(context('admin'));
    const saved = await admin.announcements.save({
      title: 'Expired feature test',
      message: 'Not retained in a hidden weekly recap.',
      kind: 'feature',
      isActive: true,
      startsAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    });
    weeklyAnnouncementId = saved.id;
    const dashboard = await appRouter.createCaller(context('user')).announcements.getDashboardMessage();
    expect(dashboard.weeklyUpdates.some(item => item.id === weeklyAnnouncementId)).toBe(false);
    expect(dashboard.activeAnnouncements.some(item => item.id === weeklyAnnouncementId)).toBe(false);
    expect(dashboard.teamUpdates.items.some(item => item.id === `announcement:${weeklyAnnouncementId}`)).toBe(false);
  });

  it('stores only an opt-in month and day for birthday recognition', async () => {
    const user = appRouter.createCaller(context('user'));
    await user.announcements.setBirthdayPreference({ isOptedIn: true, birthMonth: 8, birthDay: 27 });
    expect((await user.announcements.getBirthdayPreference()).preference).toMatchObject({ isOptedIn: true, birthMonth: 8, birthDay: 27 });
    await user.announcements.setBirthdayPreference({ isOptedIn: false });
    expect((await user.announcements.getBirthdayPreference()).preference).toMatchObject({ isOptedIn: false, birthMonth: null, birthDay: null });
  });

  it('uses the impersonated handler for banner greeting and birthday-preview state without granting admin controls', async () => {
    const adminPreview = appRouter.createCaller(context('admin', previewHandlerId));
    const dashboard = await adminPreview.announcements.getDashboardMessage({ previewHandlerId });
    const preference = await adminPreview.announcements.getBirthdayPreference({ previewHandlerId });
    expect(dashboard.viewer).toMatchObject({ name: 'Announcement Preview Handler', isHandlerPreview: true, isBirthday: expect.any(Boolean) });
    expect(preference.viewer).toEqual({ name: 'Announcement Preview Handler', isHandlerPreview: true });
    expect(preference.preference).toMatchObject({ isOptedIn: true, birthMonth: 9, birthDay: 22 });
  });

  it('shares safe catalog releases but excludes ordinary 20-day announcements for all viewers', async () => {
    await conn.execute('UPDATE dashboard_announcements SET starts_at=?, ends_at=? WHERE id=?', [
      new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
      new Date(Date.now() - 18 * 24 * 60 * 60 * 1000), weeklyAnnouncementId,
    ]);
    const admin = await appRouter.createCaller(context('admin')).announcements.getDashboardMessage();
    const handler = await appRouter.createCaller(context('user')).announcements.getDashboardMessage();
    const preview = await appRouter.createCaller(context('admin', previewHandlerId)).announcements.getDashboardMessage({ previewHandlerId });
    expect(handler.teamUpdates).toEqual(admin.teamUpdates);
    expect(preview.teamUpdates).toEqual(admin.teamUpdates);
    expect(handler.teamUpdates.retentionPolicy).toBe('twoBusinessDays');
    expect(handler.teamUpdates.windowBusinessDays).toBe(2);
    expect(handler.teamUpdates.items.filter(item => item.source === 'release')).toEqual(buildTeamUpdates(TEAM_RELEASE_NOTES, [], new Date()).items);
    expect(handler.teamUpdates.items.some(item => item.id === `announcement:${weeklyAnnouncementId}`)).toBe(false);
    expect(handler.weeklyUpdates.some(item => item.id === weeklyAnnouncementId)).toBe(false);
    expect(handler.teamUpdates.latest?.id).not.toBe(`announcement:${weeklyAnnouncementId}`);
    for (const item of handler.teamUpdates.items) {
      expect(Object.keys(item).sort()).toEqual(['actionHref', 'actionLabel', 'id', 'message', 'publishedAt', 'source', 'title', ...(item.importance ? ['importance'] : [])].sort());
    }
  });

  it('removes an explicitly archived manual update from all feature surfaces', async () => {
    await appRouter.createCaller(context('admin')).announcements.archive({ id: weeklyAnnouncementId });
    const dashboard = await appRouter.createCaller(context('user')).announcements.getDashboardMessage();
    expect(dashboard.teamUpdates.items.some(item => item.id === `announcement:${weeklyAnnouncementId}`)).toBe(false);
  });

  it('rejects unsafe announcement links at the API boundary without writing a record', async () => {
    const admin = appRouter.createCaller(context('admin'));
    const before = await admin.announcements.list();
    for (const actionHref of ['https://outside.invalid', '//outside.invalid', 'javascript:alert(1)', '/%5Coutside.invalid']) {
      await expect(admin.announcements.save({ title: 'Unsafe link regression', message: 'Never published', kind: 'feature', actionHref })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect((await admin.announcements.list()).map(item => item.id)).toEqual(before.map(item => item.id));
  });

  it('denies publishing, listing and archiving to handlers and active administrator previews', async () => {
    const previewContext = context('admin', previewHandlerId);
    previewContext.req.headers['x-impersonate-handler-id'] = String(previewHandlerId);
    for (const ctx of [context('user'), previewContext]) {
      const viewer = appRouter.createCaller(ctx);
      await expect(viewer.announcements.list()).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(viewer.announcements.save({ title: 'Forbidden regression', message: 'Never published', kind: 'feature' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(viewer.announcements.archive({ id: announcementId })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    const anonymous = context('user'); anonymous.user = null;
    await expect(appRouter.createCaller(anonymous).announcements.getDashboardMessage()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
