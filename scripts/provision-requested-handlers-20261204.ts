import 'dotenv/config';
import { eq, inArray, sql } from 'drizzle-orm';
import { handlers, preAuthorizations, users } from '../drizzle/schema';
import { getDb } from '../server/db';
import { userManagementRouter } from '../server/routers/userManagement';

const requested = [
  { name: 'Monique Scott', email: 'monique.scott@drivewhip.com', handlerRole: 'PD/Appraisal', extension: '043', aircallUserId: 2149108 },
  { name: 'Tanasia Hall', email: 'tanasia.hall@drivewhip.com', handlerRole: 'Injury (PIP, UMBI, BI)', extension: '053', aircallUserId: 2149109 },
] as const;
const db = await getDb();
if (!db) throw new Error('Project database unavailable');
const [owner] = await db.select().from(users).where(eq(users.email, 'jasminea@drivewhip.com')).limit(2);
if (!owner || owner.role !== 'admin' || owner.handlerProfileId !== null) throw new Error('Verified native owner account required');
const emails = requested.map(row => row.email);
const version = await db.execute(sql`SELECT VERSION() AS engineVersion`);
const before = {
  accounts: await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails)),
  profiles: await db.select().from(handlers).where(inArray(handlers.email, emails)),
  pending: await db.select().from(preAuthorizations).where(inArray(preAuthorizations.email, emails)),
};
console.log(JSON.stringify({ engine: version[0], mode: process.argv.includes('--apply') ? 'authorized-apply' : 'read-only', before }, null, 2));
if (process.argv.includes('--apply')) {
  const caller = userManagementRouter.createCaller({ user: owner, req: { headers: {}, protocol: 'http' } as any, res: {} as any });
  for (const row of requested) {
    const result = await caller.create({ name: row.name, email: row.email, role: 'user', createHandler: true, handlerRole: row.handlerRole, extension: row.extension });
    console.log(JSON.stringify({ provisioned: result }));
    await db.transaction(async tx => {
      const matches = await tx.select().from(handlers).where(eq(handlers.id, result.handlerProfileId!)).for('update');
      const handler = matches[0];
      if (matches.length !== 1 || handler.name !== row.name || handler.email !== row.email || handler.role !== row.handlerRole || handler.extension !== row.extension || !handler.active || (handler.aircallUserId !== null && handler.aircallUserId !== row.aircallUserId)) throw new Error('Exact profile verification failed; no Aircall identity update');
      const other = await tx.select({ id: handlers.id }).from(handlers).where(eq(handlers.aircallUserId, row.aircallUserId));
      if (other.some(h => h.id !== handler.id)) throw new Error('Verified Aircall identity already linked to another profile');
      await tx.update(handlers).set({ aircallUserId: row.aircallUserId }).where(eq(handlers.id, handler.id));
    });
  }
  const after = {
    accounts: await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails)),
    profiles: await db.select().from(handlers).where(inArray(handlers.email, emails)),
    pending: await db.select().from(preAuthorizations).where(inArray(preAuthorizations.email, emails)),
  };
  for (const row of requested) {
    const found = after.profiles.filter(h => h.email === row.email);
    const pending = after.pending.filter(p => p.email === row.email);
    if (found.length !== 1 || pending.length !== 1 || pending[0].handlerProfileId !== found[0].id || pending[0].role !== 'user' || pending[0].name !== row.name || found[0].aircallUserId !== row.aircallUserId || found[0].extension !== row.extension) throw new Error('Final exact verification failed');
  }
  if (after.accounts.length !== 0) throw new Error('Unexpected authenticated accounts; no fake identities allowed');
  console.log(JSON.stringify({ verified: after }, null, 2));
}
process.exit(0);
