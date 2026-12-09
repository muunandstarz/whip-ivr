import { bigint, index, int, timestamp, unique, varchar, mysqlTable } from "drizzle-orm/mysql-core";

export const avowGoogleIdentities = mysqlTable("avow_google_identities", {
  sub: varchar("sub", { length: 255 }).primaryKey(),
  userId: int("user_id").notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  hd: varchar("hd", { length: 255 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastSignedIn: timestamp("last_signed_in").defaultNow().notNull(),
}, table => ({
  userIdUnique: unique("avow_google_identities_user_id_uq").on(table.userId),
  emailIndex: index("avow_google_identities_email_idx").on(table.email),
}));

export const avowGoogleStates = mysqlTable("avow_google_states", {
  stateHash: varchar("state_hash", { length: 64 }).primaryKey(),
  expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  consumedAt: bigint("consumed_at", { mode: "number" }),
}, table => ({
  expiryIndex: index("avow_google_states_expiry_idx").on(table.expiresAt),
}));

export type AvowGoogleIdentity = typeof avowGoogleIdentities.$inferSelect;
export type AvowGoogleState = typeof avowGoogleStates.$inferSelect;
