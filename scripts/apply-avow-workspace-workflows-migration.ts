import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// Explicit release operation only, never imported from application startup.
// This operation creates ONE reviewed additive recipe table and no business rows.
const dsn = process.env.DATABASE_URL;
if (!dsn) throw new Error("The managed database is required.");
const source = await readFile(new URL("./avow-workspace-workflows-migration.sql", import.meta.url), "utf8");
const statements = source.replace(/--[^\n]*/g, "").split(";").map(value => value.trim()).filter(Boolean);
const table = "avowprint_workspace_workflows";
const expected = ["id", "name", "title", "body", "steps", "roles", "routing", "owner_user_id", "revision", "created_at", "updated_at"];
if (statements.length !== 1 || !statements[0].startsWith(`CREATE TABLE IF NOT EXISTS ${table} (`) || /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CASCADE|REFERENCES)\b/i.test(statements[0])) throw new Error("Only the reviewed additive workflow table is permitted.");
const connection = await mysql.createConnection(dsn);
try {
  const [before] = await connection.query<mysql.RowDataPacket[]>("SHOW TABLES LIKE ?", [table]);
  await connection.query(statements[0]);
  const [columns] = await connection.query<mysql.RowDataPacket[]>(`SHOW FULL COLUMNS FROM ${table}`);
  if (columns.map(column => column.Field).join(",") !== expected.join(",")) throw new Error("Unexpected workflow columns.");
  const [indexes] = await connection.query<mysql.RowDataPacket[]>(`SHOW INDEX FROM ${table}`);
  const [create] = await connection.query<mysql.RowDataPacket[]>(`SHOW CREATE TABLE ${table}`);
  const [counts] = await connection.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS rowsCount FROM ${table}`);
  const primary = indexes.filter(index => index.Key_name === "PRIMARY");
  const named = indexes.filter(index => index.Key_name === "avow_workspace_workflows_name_idx").sort((a, b) => Number(a.Seq_in_index) - Number(b.Seq_in_index));
  if (primary.length !== 1 || Number(primary[0].Non_unique) !== 0 || primary[0].Column_name !== "id" || named.map(index => index.Column_name).join(",") !== "name,id") throw new Error("Unexpected workflow indexes.");
  if (columns.some(column => column.Null !== "NO") || !columns.some(column => column.Field === "body" && column.Type.toLowerCase() === "mediumtext") || columns.filter(column => ["steps", "roles"].includes(column.Field)).some(column => column.Type.toLowerCase() !== "json") || !columns.some(column => column.Field === "revision" && String(column.Default) === "1")) throw new Error("Unexpected workflow storage types or defaults.");
  console.log(JSON.stringify({ operation: "avow-company-workflows-additive-20261209", verifiedAt: new Date().toISOString(), ddlSha256: createHash("sha256").update(source).digest("hex"), alreadyExisted: before.length > 0, table, columns, indexes, create: create[0], rowsCount: counts[0].rowsCount, dataWrites: 0, seedsOrBackfill: false }, null, 2));
} finally { await connection.end(); }
