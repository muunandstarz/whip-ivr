import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";

// Explicit deployment operation, never imported or executed by application
// startup. No existing document, signature, user, handler or source is changed.
const marker = "avow-workspace-cutover-20261209";
const dsn = process.env.DATABASE_URL;
const owner = process.env.OWNER_OPEN_ID;
if (!dsn || !owner) throw new Error("Managed database and owner identity are required.");
const connection = await mysql.createConnection(dsn);
try {
  const ddl = await readFile(new URL("./avow-workspace-migration.sql", import.meta.url), "utf8");
  const statements = ddl.split(";").map(s => s.trim()).filter(Boolean);
  if (statements.length !== 4 || statements.some(s => !/^CREATE TABLE IF NOT EXISTS avowprint_workspace_/i.test(s))) throw new Error("Only the four additive workspace tables are permitted.");
  for (const statement of statements) { await connection.query(statement); console.log("Workspace table verified."); }
  await connection.beginTransaction();
  try {
    const [markers] = await connection.execute<mysql.RowDataPacket[]>("SELECT id FROM avowprint_workspace_events WHERE id = ? FOR UPDATE", [marker]);
    if (!markers.length) {
      const [owners] = await connection.execute<mysql.RowDataPacket[]>("SELECT id FROM users WHERE openId = ? LIMIT 1", [owner]);
      if (owners.length !== 1) throw new Error("The existing project owner must be uniquely identified before admission cutover.");
      const now = Date.now();
      await connection.execute("INSERT INTO avowprint_workspace_members (user_id, claims_access, workspace_role, active, profile_name, title, revision, created_at, updated_at) SELECT id, TRUE, IF(openId = ?, 'admin', 'none'), TRUE, LEFT(COALESCE(name, ''),128), '', 1, ?, ? FROM users ON DUPLICATE KEY UPDATE claims_access = TRUE", [owner, now, now]);
      await connection.execute("INSERT INTO avowprint_workspace_events (id, actor_user_id, target_id, action, description, created_at) VALUES (?, ?, ?, 'claims_cutover', 'Existing Claims admission captured once; owner granted company workspace administration. No historical files reclassified.', ?)", [marker, owners[0].id, "application-access", now]);
      console.log("Existing Claims admission captured atomically; owner-only workspace administration initialized.");
    } else console.log("Prior cutover retained. New identities were not added to Claims access.");
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  const [counts] = await connection.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS admissionRows, SUM(claims_access) AS claimsUsers, SUM(workspace_role <> 'none' AND active = TRUE) AS workspaceUsers FROM avowprint_workspace_members");
  const [scopeCounts] = await connection.query<mysql.RowDataPacket[]>("SELECT COUNT(*) AS workspaceFiles FROM avowprint_workspace_documents");
  console.log(JSON.stringify({ migration: marker, access: counts[0], companyFiles: scopeCounts[0] }));
} finally { await connection.end(); }
