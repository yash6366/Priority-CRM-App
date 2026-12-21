import { Pool } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const schema = fileURLToPath(new URL("../drizzle/", import.meta.url));
const context = new AsyncLocalStorage();

function postgres(sql, values = []) {
  let i = 0;
  let query = sql.replace(/\?/g, () => `$${++i}`)
    .replace(/json_extract\(data,'\$\.([a-zA-Z0-9_]+)'\)/g, "(data::jsonb ->> '$1')")
    .replaceAll("INSERT OR IGNORE INTO", "INSERT INTO")
    .replaceAll("(data::jsonb ->> 'enabled')=1", "(data::jsonb -> 'enabled')='true'::jsonb")
    .replaceAll("coalesce((data::jsonb ->> 'comment'),0)=0", "coalesce((data::jsonb -> 'comment'),'false'::jsonb)='false'::jsonb");
  if (/^\s*INSERT\b/i.test(sql) && /INSERT OR IGNORE/i.test(sql))
    query += " ON CONFLICT DO NOTHING";
  return { text: query, values };
}

export async function openStorage({
  direct = false,
  max = Number(process.env.PG_POOL_MAX || 8),
  poolOverride, // Optional injected pool for offline database tests.
} = {}) {
  const connectionString = direct
    ? process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL
    : process.env.DATABASE_URL;
  if (!connectionString && !poolOverride)
    throw Error("Set DATABASE_URL to the Neon pooled Postgres connection string.");
  const channelKey = process.env.CHANNEL_KEY || "";
  const pool = poolOverride ?? new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl: connectionString.includes("localhost") ? undefined : { rejectUnauthorized: true },
  });
  const query = (sql, values = []) =>
    (context.getStore() || pool).query(postgres(sql, values));
  const db = {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return (await query(sql, args)).rows[0] || null; },
        async all() { return { results: (await query(sql, args)).rows }; },
        async run() { const result = await query(sql, args); return { meta: { changes: result.rowCount || 0 } }; },
      };
    },
    async batch(rows) {
      return transaction(async () => {
        const results = [];
        for (const row of rows) results.push(await row.run());
        return results;
      });
    },
  };
  const transaction = async (fn) => {
    if (context.getStore()) return fn();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await context.run(client, fn);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };
  await query("CREATE TABLE IF NOT EXISTS migrations (file text PRIMARY KEY)");
  for (const file of (await readdir(schema)).filter((name) => /^\d+.*\.sql$/.test(name)).sort()) {
    if ((await db.prepare("SELECT 1 FROM migrations WHERE file=?").bind(file).first())) continue;
    await transaction(async () => {
      // Vercel may start several function instances against a fresh database.
      // Serialize schema changes and recheck after acquiring the transaction lock.
      await query("SELECT pg_advisory_xact_lock(1347568468, 1)");
      if ((await db.prepare("SELECT 1 FROM migrations WHERE file=?").bind(file).first())) return;
      const statements = (await readFile(join(schema, file), "utf8")).split(";").map((s) => s.trim()).filter(Boolean);
      for (const statement of statements) await query(statement);
      await query("INSERT INTO migrations VALUES(?)", [file]);
    });
  }
  const BUCKET = {
    async put(name, bytes) { await query("INSERT INTO media VALUES(?,?) ON CONFLICT(name) DO UPDATE SET bytes=excluded.bytes", [name, Buffer.from(bytes)]); },
    async get(name) { const item = (await query("SELECT bytes FROM media WHERE name=?", [name])).rows[0]; return item ? { body: item.bytes, arrayBuffer: async () => item.bytes.buffer.slice(item.bytes.byteOffset, item.bytes.byteOffset + item.bytes.byteLength) } : null; },
    async delete(name) { await query("DELETE FROM media WHERE name=?", [name]); },
  };
  return { db, DB: db, BUCKET, transaction, CHANNEL_KEY: channelKey, close: () => pool.end() };
}
