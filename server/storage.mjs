import { Pool } from "pg";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const schema = fileURLToPath(new URL("../drizzle/", import.meta.url));
const context = new AsyncLocalStorage();

/** Split migrations without breaking semicolons in quoted SQL, comments or dollar-quoted functions. */
export function splitSqlStatements(source) {
  const statements=[];let start=0,i=0,quote="",dollar="",lineComment=false,blockDepth=0;
  while(i<source.length){
    const c=source[i],n=source[i+1];
    if(lineComment){if(c==="\n")lineComment=false;i++;continue;}
    if(blockDepth){if(c==="/"&&n==="*"){blockDepth++;i+=2;continue;}if(c==="*"&&n==="/"){blockDepth--;i+=2;continue;}i++;continue;}
    if(dollar){if(source.startsWith(dollar,i)){i+=dollar.length;dollar="";}else i++;continue;}
    if(quote){
      if(quote==="'"&&c==="\\"){i+=Math.min(2,source.length-i);continue;}
      if(c===quote){if(n===quote){i+=2;continue;}quote="";}
      i++;continue;
    }
    if(c==="-"&&n==="-"){lineComment=true;i+=2;continue;}
    if(c==="/"&&n==="*"){blockDepth=1;i+=2;continue;}
    if(c==="'"||c==='"'){quote=c;i++;continue;}
    if(c==="$"){
      const match=source.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if(match){dollar=match[0];i+=dollar.length;continue;}
    }
    if(c===";"){const statement=source.slice(start,i).trim();if(statement)statements.push(statement);start=i+1;}
    i++;
  }
  const tail=source.slice(start).trim();if(tail)statements.push(tail);
  if(quote||dollar||blockDepth)throw new Error("Unterminated SQL quote or comment in migration.");
  return statements;
}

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
  migrations = schema, // Another folder only when testing an upgrade.
  upgrade = true, // false leaves the tables as they are; a list of files applies only those (backup and restore).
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
  const s3Values = [
    process.env.AWS_ACCESS_KEY_ID,
    process.env.AWS_SECRET_ACCESS_KEY,
    process.env.AWS_ENDPOINT_URL_S3,
    process.env.AWS_REGION,
  ];
  const s3Configured = s3Values.every(Boolean);
  const s3 = s3Configured
    ? new S3Client({
        region: process.env.AWS_REGION,
        endpoint: process.env.AWS_ENDPOINT_URL_S3,
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      })
    : null;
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
  if (upgrade) await query("CREATE TABLE IF NOT EXISTS migrations (file text PRIMARY KEY)");
  for (const file of upgrade ? (await readdir(migrations)).filter((name) => /^\d+.*\.sql$/.test(name) && (upgrade === true || upgrade.includes(name))).sort() : []) {
    if ((await db.prepare("SELECT 1 FROM migrations WHERE file=?").bind(file).first())) continue;
    await transaction(async () => {
      // Vercel may start several function instances against a fresh database.
      // Serialize schema changes and recheck after acquiring the transaction lock.
      await query("SELECT pg_advisory_xact_lock(1347568468, 1)");
      if ((await db.prepare("SELECT 1 FROM migrations WHERE file=?").bind(file).first())) return;
    const statements = splitSqlStatements(await readFile(join(migrations, file), "utf8"));
      for (const statement of statements) await query(statement);
      await query("INSERT INTO migrations VALUES(?)", [file]);
    });
  }
  const postgresBucket = {
    async put(name, bytes) {
      await query(
        "INSERT INTO media VALUES(?,?) ON CONFLICT(name) DO UPDATE SET bytes=excluded.bytes",
        [name, Buffer.from(bytes)],
      );
    },
    async get(name) {
      const item = (await query("SELECT bytes FROM media WHERE name=?", [name])).rows[0];
      return item
        ? {
            body: item.bytes,
            arrayBuffer: async () =>
              item.bytes.buffer.slice(
                item.bytes.byteOffset,
                item.bytes.byteOffset + item.bytes.byteLength,
              ),
          }
        : null;
    },
    async delete(name) {
      await query("DELETE FROM media WHERE name=?", [name]);
    },
  };
  const BUCKET = s3
    ? {
        async put(name, bytes, options = {}) {
          await s3.send(
            new PutObjectCommand({
              Bucket: "uploads",
              Key: name,
              Body: Buffer.from(bytes),
              ContentType: options.httpMetadata?.contentType,
            }),
          );
        },
        async get(name) {
          try {
            const result = await s3.send(
              new GetObjectCommand({ Bucket: "uploads", Key: name }),
            );
            if (!result.Body) return null;
            const bytes = Buffer.from(await result.Body.transformToByteArray());
            return {
              body: bytes,
              arrayBuffer: async () =>
                bytes.buffer.slice(
                  bytes.byteOffset,
                  bytes.byteOffset + bytes.byteLength,
                ),
            };
          } catch (error) {
            if (
              error.name !== "NoSuchKey" &&
              error.name !== "NotFound" &&
              error.$metadata?.httpStatusCode !== 404
            )
              throw error;
            return postgresBucket.get(name);
          }
        },
        async delete(name) {
          await s3.send(
            new DeleteObjectCommand({ Bucket: "uploads", Key: name }),
          );
          await postgresBucket.delete(name);
        },
      }
    : postgresBucket;
  const consumeRateLimit = async (source, maximum, windowMs, now = Date.now()) => {
    const bucket = createHash("sha256").update(String(source)).digest("hex");
    const result = await query(
      `INSERT INTO rate_limits(bucket,window_start,count,updated) VALUES($1,$2,1,$2)
       ON CONFLICT(bucket) DO UPDATE SET
         window_start=CASE WHEN rate_limits.window_start+$3<=$2 THEN $2 ELSE rate_limits.window_start END,
         count=CASE WHEN rate_limits.window_start+$3<=$2 THEN 1 ELSE rate_limits.count+1 END,
         updated=$2
       RETURNING count`,
      [bucket, now, windowMs],
    );
    if (result.rows[0]?.count === 1)
      await query("DELETE FROM rate_limits WHERE updated < $1", [now - 86400000]);
    return Number(result.rows[0]?.count || maximum + 1) <= maximum;
  };
  return {
    db,
    DB: db,
    BUCKET,
    transaction,
    CHANNEL_KEY: channelKey,
    consumeRateLimit,
    close: async () => {
      s3?.destroy();
      await pool.end();
    },
  };
}
