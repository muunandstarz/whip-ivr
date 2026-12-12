import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Explicit, reviewed release operation ONLY. Never imported by app startup.
const dsn = process.env.DATABASE_URL;
if (!dsn) throw new Error("The managed database is required.");
const source = await readFile(new URL("./avow-workspace-privacy-migration.sql", import.meta.url), "utf8");
const statements = source.replace(/--[^\n]*/g, "").split(";").map(value => value.trim()).filter(Boolean);
const expected: Record<string, string[]> = {
  avowprint_workspace_document_privacy: ["document_id", "owner_user_id", "confidential", "revision", "updated_at"],
  avowprint_workspace_privacy_preferences: ["user_id", "confidential_by_default", "revision", "updated_at"],
};
const tables = Object.keys(expected);
if (statements.length !== 2 || statements.some((statement, i) =>
  !statement.startsWith(`CREATE TABLE IF NOT EXISTS ${tables[i]} (`) ||
  !/\) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4$/.test(statement) ||
  /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CASCADE|SELECT|REFERENCES|TRIGGER|REPLACE|RENAME|CREATE\s+(?!TABLE))\b/i.test(statement))) {
  throw new Error("Only the two reviewed additive privacy tables are permitted.");
}
const connection = await mysql.createConnection(dsn);
try {
  for (const statement of statements) await connection.query(statement);
  const schemas: Record<string, unknown> = {};
  for (const table of tables) {
    const [columns] = await connection.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table}`);
    if (columns.map(column => column.Field).join(",") !== expected[table].join(",")) throw new Error(`Unexpected ${table} columns.`);
    const [indexes] = await connection.query<mysql.RowDataPacket[]>(`SHOW INDEX FROM ${table}`);
    const primary = indexes.filter(index => index.Key_name === "PRIMARY");
    if (primary.length !== 1 || Number(primary[0].Non_unique) !== 0 || primary[0].Column_name !== expected[table][0]) throw new Error(`Unexpected primary key on ${table}.`);
    const [create] = await connection.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${table}`);
    const [counts] = await connection.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS rowsCount FROM ${table}`);
    schemas[table] = { columns, indexes, create: create[0], rowsCount: counts[0].rowsCount };
  }
  console.log(JSON.stringify({ operation: "avow-company-privacy-additive-20261212", verifiedAt: new Date().toISOString(), ddlSha256: createHash("sha256").update(source).digest("hex"), schemas, dataWrites: 0, seedsOrBackfill: false }, null, 2));
} finally {
  await connection.end();
}
