import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Explicit release operation. Never imported or executed by application startup.
// Only two new Google authentication tables are created; no users or identities
// are seeded, and no existing business, document, or signature row is changed.
const dsn = process.env.DATABASE_URL;
if (!dsn) throw new Error("The managed database is required.");
const ddl = await readFile(new URL("./avow-google-migration.sql", import.meta.url), "utf8");
const statements = ddl.split(";").map(value => value.trim()).filter(Boolean);
const tableNames = ["avow_google_identities", "avow_google_states"];
if (statements.length !== 2 || statements.some((statement, i) => !statement.startsWith(`CREATE TABLE IF NOT EXISTS ${tableNames[i]} (`))) {
  throw new Error("Only the two reviewed additive Google tables are permitted.");
}
const connection = await mysql.createConnection(dsn);
try {
  for (const statement of statements) await connection.query(statement);
  const schemas: Record<string, unknown> = {};
  const expectedColumns: Record<string, string[]> = {
    avow_google_identities: ["sub", "user_id", "email", "hd", "created_at", "last_signed_in"],
    avow_google_states: ["state_hash", "expires_at", "consumed_at"],
  };
  for (const table of tableNames) {
    const [columns] = await connection.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table}`);
    if (columns.map(column => column.Field).join(",") !== expectedColumns[table].join(",")) throw new Error(`Unexpected ${table} columns.`);
    const [indexes] = await connection.query<mysql.RowDataPacket[]>(`SHOW INDEX FROM ${table}`);
    const [create] = await connection.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${table}`);
    const [counts] = await connection.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS rowsCount FROM ${table}`);
    const keys = indexes.map(index => index.Key_name);
    if (!keys.includes("PRIMARY")) throw new Error(`Missing ${table} primary key.`);
    if (table === "avow_google_identities" && !indexes.some(index => index.Key_name === "avow_google_identities_user_id_uq" && index.Column_name === "user_id" && Number(index.Non_unique) === 0)) throw new Error("Missing unique Google user binding.");
    for (const key of table === "avow_google_identities" ? ["sub", "email", "hd"] : ["state_hash"]) {
      if (!String(columns.find(column => column.Field === key)?.Collation).endsWith("_bin")) throw new Error("Google identity/state comparison must be binary.");
    }
    schemas[table] = { columns, indexes, create: create[0], rowsCount: counts[0].rowsCount };
  }
  console.log(JSON.stringify({ operation: "avow-google-additive-20261209", verifiedAt: new Date().toISOString(), ddlSha256: createHash("sha256").update(ddl).digest("hex"), schemas, dataWrites: 0, seedsOrBackfill: false }, null, 2));
} finally {
  await connection.end();
}
