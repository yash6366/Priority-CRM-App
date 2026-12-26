// The complete copy of the CRM, for getting it back after a loss. Unlike the owner's download it holds everything that is
// needed to start again, including sign-in and connection data in the form the database keeps it. So the file is always encrypted.
//
// Format: "PCRMBK1\n", 16 bytes salt, 12 bytes nonce, encrypted gzip of one JSON line per row, 16 bytes tag.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { PassThrough } from "node:stream";

const MAGIC = Buffer.from("PCRMBK1\n"), PAGE = 500;
// Signed-in browsers and counters are worth nothing on another day, nor are the codes older versions kept in "passes".
const SKIP = new Set(["migrations", "sessions", "passes", "rate_limits", "voice_workers"]);
const name = (x) => '"' + x.replaceAll('"', '""') + '"';
const keyOf = (password, salt) => {
  if (String(password).length < 12) throw Error("Set BACKUP_PASSWORD to at least 12 characters. Without it the file cannot be opened again, so keep it somewhere else than the backup.");
  return scryptSync(password, salt, 32, { N: 32768, r: 8, maxmem: 64 * 1024 * 1024 });
};

/** Tables in an order in which every row's parent comes first, with their columns and keys. */
async function shape(q) {
  const cols = await q("SELECT c.table_name,c.column_name,c.udt_name FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema=c.table_schema AND t.table_name=c.table_name WHERE c.table_schema='public' AND t.table_type='BASE TABLE' ORDER BY c.table_name,c.ordinal_position");
  const keys = await q("SELECT r.relname AS t,a.attname AS c FROM pg_index i JOIN pg_class r ON r.oid=i.indrelid JOIN pg_namespace n ON n.oid=r.relnamespace JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum=ANY(i.indkey) WHERE i.indisprimary AND n.nspname='public' ORDER BY r.relname,array_position(i.indkey::int2[],a.attnum)");
  const links = await q("SELECT DISTINCT r.relname AS child,p.relname AS parent FROM pg_constraint k JOIN pg_class r ON r.oid=k.conrelid JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace n ON n.oid=r.relnamespace WHERE k.contype='f' AND n.nspname='public' AND r.oid<>p.oid");
  const left = new Set(cols.map((c) => c.table_name).filter((t) => !SKIP.has(t))), order = [];
  while (left.size) {
    const free = [...left].filter((t) => !links.some((l) => l.child === t && left.has(l.parent)));
    if (!free.length) throw Error("The tables refer to each other in a circle: " + [...left].join(", "));
    for (const t of free) { order.push(t); left.delete(t); }
  }
  return order.map((t) => ({ name: t, columns: cols.filter((c) => c.table_name === t).map((c) => ({ name: c.column_name, type: c.udt_name })), key: keys.filter((k) => k.t === t).map((k) => k.c) }));
}
const reader = (storage) => async (sql, ...a) => (await storage.DB.prepare(sql).bind(...a).all()).results;
const versions = async (q) => (await q("SELECT file FROM migrations ORDER BY file")).map((r) => r.file);

/** Writes everything to an encrypted file. Rows are read in one consistent view of the database. */
export async function backup(storage, file, password) {
  const salt = randomBytes(16), nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", keyOf(password, salt), nonce), part = file + ".part";
  if (await stat(file).catch(() => null)) throw Error("This file already exists. Choose another name.");
  let rows = 0, tables = 0, outside = 0;
  try {
    const out = createWriteStream(part, { mode: 0o600 }), lines = new PassThrough();
    out.write(Buffer.concat([MAGIC, salt, nonce]));
    const written = pipeline(lines, createGzip(), cipher, out);
    written.catch(() => {}); // Reported below.
    const put = async (x) => { if (!lines.write(JSON.stringify(x) + "\n")) await Promise.race([once(lines, "drain"), written]); };
    await storage.transaction(async () => {
      const q = reader(storage);
      await q("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const list = await shape(q);
      await put({ format: 1, at: Date.now(), migrations: await versions(q) });
      for (const t of list) {
        if (!t.key.length) throw Error("Table " + t.name + " has no key.");
        const pick = t.columns.map((c) => (c.type === "bytea" ? `encode(${name(c.name)},'base64')` : name(c.name) + "::text") + " AS " + name(c.name)).join(","), by = t.key.map(name).join(",");
        await put({ table: t.name, columns: t.columns.map((c) => c.name) });
        // Paged by key: a second page neither skips nor repeats a row. Media are large, so they come one by one.
        const type = (k) => t.columns.find((c) => c.name === k).type, size = t.columns.some((c) => c.type === "bytea") ? 1 : PAGE;
        for (let last = null, count = 0; ; ) {
          const page = await q(`SELECT ${pick} FROM ${name(t.name)} ${last ? `WHERE (${by}) > (${t.key.map((k) => `?::text::${name(type(k))}`).join(",")})` : ""} ORDER BY ${by} LIMIT ${size}`, ...(last || []));
          for (const r of page) await put(t.columns.map((c) => r[c.name]));
          count += page.length;
          if (page.length < size) { await put({ end: t.name, rows: count }); rows += count; tables++; break; }
          last = t.key.map((k) => page.at(-1)[k]);
        }
      }
      const has = (t) => list.some((x) => x.name === t);
      outside = !has("voice_recordings") ? 0 : (await q("SELECT count(*)::int AS n FROM voice_recordings r WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.name=r.object_key)"))[0].n
        + (await q("SELECT count(*)::int AS n FROM call_reviews r WHERE r.data::jsonb->'audio'->>'key' IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media m WHERE m.name=r.data::jsonb->'audio'->>'key')"))[0].n;
      await put({ done: true, rows, tables, outside });
    });
    lines.end();
    await written;
    const end = await open(part, "a");
    try { await end.write(cipher.getAuthTag()); await end.sync(); } finally { await end.close(); }
    await rename(part, file);
  } catch (e) {
    await rm(part, { force: true }).catch(() => {});
    throw e;
  }
  return { rows, tables, outside };
}

const wrong = () => Error("The backup could not be opened. The password is wrong, or the file is damaged. Nothing was changed.");
/** One line after the other. The whole file is checked before the first line is trusted. */
async function* linesOf(file, password) {
  const { size } = await stat(file), start = MAGIC.length + 28;
  if (size < start + 16) throw wrong();
  const h = await open(file), head = Buffer.alloc(start), tag = Buffer.alloc(16);
  try { await h.read(head, 0, start, 0); await h.read(tag, 0, 16, size - 16); } finally { await h.close(); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw Error("This is not a complete backup of Priority CRM.");
  const key = keyOf(password, head.subarray(8, 24));
  const opened = () => createDecipheriv("aes-256-gcm", key, head.subarray(24)).setAuthTag(tag), source = () => createReadStream(file, { start, end: size - 17 });
  await pipeline(source(), opened(), async (parts) => { for await (const _ of parts); }).catch(() => { throw wrong(); });
  const plain = new PassThrough(), read = pipeline(source(), opened(), createGunzip(), plain);
  read.catch(() => {});
  for await (const line of createInterface({ input: plain, crlfDelay: Infinity })) if (line) yield JSON.parse(line);
  await read;
}
/** The database version a backup was made with, for opening the target with exactly that one. */
export async function backupVersion(file, password) {
  for await (const head of linesOf(file, password)) return head.migrations;
}
/** Fills an empty CRM from a backup: everything or nothing. Refuses a database that already holds data. */
export async function restore(storage, file, password) {
  const lines = linesOf(file, password), head = (await lines.next()).value;
  if (head?.format !== 1) throw Error("This backup was made by a newer version.");
  const q = reader(storage), here = await versions(q);
  if (here.join() !== head.migrations.join()) throw Error("This backup belongs to another version of Priority CRM (" + head.migrations.at(-1) + ", here " + here.at(-1) + "). Restore it with that version, then update.");
  return storage.transaction(async () => {
    const list = await shape(q);
    for (const t of ["records", "accounts", "voice_calls"].filter((t) => list.some((x) => x.name === t))) if ((await q(`SELECT 1 AS x FROM ${name(t)} LIMIT 1`)).length) throw Error("This database already holds data. Restore only into a new, empty one.");
    // Not every version has every table that is left out.
    const skipped = (await q("SELECT table_name AS t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")).map((r) => r.t).filter((t) => SKIP.has(t) && t !== "migrations");
    await q("TRUNCATE " + [...list.map((t) => t.name), ...skipped].map(name).join(","));
    // The rows already contain what the triggers once added.
    for (const t of list) await q(`ALTER TABLE ${name(t.name)} DISABLE TRIGGER USER`);
    let t = null, count = 0, rows = 0, finished = null, batch = [];
    const flush = async () => {
      if (!batch.length) return;
      const row = "(" + t.columns.map((c) => (c.type === "bytea" ? "decode(?::text,'base64')" : `?::text::${name(c.type)}`)).join(",") + ")";
      await q(`INSERT INTO ${name(t.name)}(${t.columns.map((c) => name(c.name)).join(",")}) VALUES ${batch.map(() => row).join(",")}`, ...batch.flat());
      batch = [];
    };
    for await (const x of lines) {
      if (Array.isArray(x)) { batch.push(x); count++; if (batch.length * t.columns.length > 5000 || t.columns.some((c) => c.type === "bytea")) await flush(); }
      else if (x.table) {
        const known = list.find((l) => l.name === x.table);
        if (!known || known.columns.length !== x.columns.length || x.columns.some((c) => !known.columns.some((k) => k.name === c))) throw Error("Table " + x.table + " looks different here. Nothing was changed.");
        t = { ...known, columns: x.columns.map((c) => known.columns.find((k) => k.name === c)) };
        count = 0;
      } else if (x.end) {
        await flush();
        const [{ n }] = await q(`SELECT count(*)::int AS n FROM ${name(t.name)}`);
        if (n !== x.rows || count !== x.rows) throw Error("Table " + t.name + " is incomplete. Nothing was changed.");
        rows += n;
      } else if (x.done) finished = x;
    }
    if (!finished || finished.rows !== rows) throw Error("The backup ends too early. Nothing was changed.");
    for (const { name: table } of list) await q(`ALTER TABLE ${name(table)} ENABLE TRIGGER USER`);
    // Numbers handed out next must follow the restored ones.
    for (const c of await q("SELECT table_name AS t,column_name AS c FROM information_schema.columns WHERE table_schema='public' AND column_default LIKE 'nextval(%'"))
      await q(`SELECT setval(pg_get_serial_sequence('${name(c.t)}','${c.c}'),coalesce((SELECT max(${name(c.c)}) FROM ${name(c.t)}),0)+1,false)`);
    return { rows, tables: finished.tables, outside: finished.outside };
  });
}
