import { readdir, readFile } from "node:fs/promises";
import pg from "pg";
import { databaseSchema, selectSchema } from "../lib/database-config.mjs";

export async function migrate(client) {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(731159)");
    const schema = databaseSchema();
    if (schema === "maximus") await client.query("CREATE SCHEMA IF NOT EXISTS maximus");
    await selectSchema(client);
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const dir = new URL("../migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
      if ((await client.query("SELECT 1 FROM schema_migrations WHERE version=$1", [file])).rowCount) continue;
      await client.query(await readFile(new URL(file, dir), "utf8"));
      await client.query("INSERT INTO schema_migrations(version) VALUES($1)", [file]);
      console.log("Migração aplicada", file);
    }
    if (schema === "maximus") {
      await client.query("REVOKE ALL ON SCHEMA maximus FROM PUBLIC");
      await client.query("GRANT USAGE ON SCHEMA maximus TO maximus_app");
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
if (process.argv[1]?.endsWith("/migrate.mjs")) {
  if (!process.env.DATABASE_URL) throw Error("Defina DATABASE_URL.");
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try { await migrate(c); } finally { await c.end(); }
}
