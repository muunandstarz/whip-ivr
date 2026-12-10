import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Explicit release operation only; never imported by application startup.
// Create three new organization tables. Never seed or update any business row.
const dsn = process.env.DATABASE_URL;
if (!dsn) throw new Error("The managed database is required.");
const sources = await Promise.all([
  readFile(new URL("./avow-workspace-folders-migration.sql", import.meta.url), "utf8"),
  readFile(new URL("./avow-workspace-templates-migration.sql", import.meta.url), "utf8"),
]);
const statements = sources.join("\n").replace(/--[^\n]*/g, "").split(";").map(value => value.trim()).filter(Boolean);
const expected: Record<string, string[]> = {
  avowprint_workspace_folders: ["id", "name", "owner_user_id", "revision", "created_at", "updated_at"],
  avowprint_workspace_file_folders: ["document_id", "folder_id", "updated_by_user_id", "created_at", "updated_at"],
  avowprint_workspace_templates: ["id", "name", "title", "body", "owner_user_id", "revision", "created_at", "updated_at"],
};
const tables = Object.keys(expected);
if (statements.length !== tables.length || statements.some((statement, i) => !statement.startsWith(`CREATE TABLE IF NOT EXISTS ${tables[i]} (`) || /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CASCADE)\b/i.test(statement))) {
  throw new Error("Only the three reviewed additive organization tables are permitted.");
}
const connection = await mysql.createConnection(dsn);
try {
  for (const statement of statements) await connection.query(statement);
  const schemas: Record<string, unknown> = {};
  for (const table of tables) {
    const [columns] = await connection.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table}`);
    if (columns.map(column => column.Field).join(",") !== expected[table].join(",")) throw new Error(`Unexpected ${table} columns.`);
    const [indexes] = await connection.query<mysql.RowDataPacket[]>(`SHOW INDEX FROM ${table}`);
    const [create] = await connection.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${table}`);
    const [counts] = await connection.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS rowsCount FROM ${table}`);
    if (!indexes.some(index => index.Key_name === "PRIMARY" && Number(index.Non_unique) === 0)) throw new Error(`Missing unique primary key on ${table}.`);
    const index = table === "avowprint_workspace_folders" ? "avow_workspace_folders_name_idx" : table === "avowprint_workspace_file_folders" ? "avow_workspace_file_folders_folder_idx" : "avow_workspace_templates_name_idx";
    if (!indexes.some(row => row.Key_name === index)) throw new Error(`Missing organization index on ${table}.`);
    schemas[table] = { columns, indexes, create: create[0], rowsCount: counts[0].rowsCount };
  }
  console.log(JSON.stringify({ operation: "avow-company-organization-additive-20261209", verifiedAt: new Date().toISOString(), ddlSha256: createHash("sha256").update(sources.join("\n")).digest("hex"), schemas, dataWrites: 0, seedsOrBackfill: false }, null, 2));
} finally {
  await connection.end();
}
