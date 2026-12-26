import {
  randomBytes,
  randomUUID,
  createHash,
  randomInt,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { businessId, businessProfile, tones } from "../app/workflows.mjs";
import { check, Problem } from "./meta.mjs";
import { isBusinessAdmin } from "../app/config-studio.mjs";
const secret = () => randomBytes(32).toString("base64url");
/** How long a password from an admin works before the account locks. */
export const TEMPORARY_HOURS = 24;
// Without letters and digits that look alike, because people read it out and type it.
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const temporary = () => [0, 1, 2].map(() => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
const locked = (row) => row.temporary_until !== null && row.temporary_until !== undefined && Number(row.temporary_until) <= Date.now();
const digest = (raw) => createHash("sha256").update(raw).digest("hex");
const derive = promisify(scrypt);
const work = (pass, salt) =>
  derive(pass, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 });
const email = (x) => z.string().trim().max(220).email().parse(x).toLowerCase();
const passPhrase = (x) => {
  check(
    typeof x === "string" &&
      x.length <= 160 &&
      x.trim().length >= 10,
    "Choose a password of 10–160 characters.",
  );
  return x;
};
const invalid = "Email or password is incorrect.";
const hash = async (pass) => {
  const salt = secret();
  return {
    salt,
    hash: (await work(passPhrase(pass), salt)).toString("base64"),
  };
};
async function verify(row, password) {
  check(typeof password === "string" && password.length <= 160, invalid);
  const key = await work(password, row?.salt || "disabled-login");
  check(row && timingSafeEqual(key, Buffer.from(row.hash, "base64")), invalid);
}
export function accounts(
  { db, transaction },
  starter = { business: "", workflows: [] },
) {
  const one = (sql, ...a) => db.prepare(sql).bind(...a).first();
  const run = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const host = async () => one("SELECT * FROM access WHERE slot='owner'");
  const user = async (id) => one("SELECT * FROM accounts WHERE id=?", id);
  /** Enabled memberships. The sign-in e-mail connects them to one account. */
  const member = async (id) =>
    one(
      "SELECT lower(json_extract(data,'$.email')) email,business_id,json_extract(data,'$.role') role FROM records WHERE kind='member' AND id=? AND json_extract(data,'$.enabled')=1",
      id,
    );
  const works = async (mail) =>
    one("SELECT 1 AS x FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1 LIMIT 1", mail);
  /** The account a membership signs in with: the one that has its e-mail, else a new one named after the membership. */
  const accountFor = async (id, mail) => {
    const known = await one("SELECT id FROM accounts WHERE email=?", mail);
    if (known) return known.id;
    const old = await user(id);
    // The membership changed its e-mail. Its old account is only taken along when nobody else signs in with it.
    return !old || !(await works(old.email)) ? id : "acct_" + randomUUID();
  };
  const audit = (who, what) =>
    run(
      "INSERT INTO actions(id,actor,what,at,state) VALUES(?,?,?,?,'saved')",
      randomUUID(),
      who,
      what,
      Date.now(),
    );
  /** Ends every sign-in of a locked account and tells the admins who can unlock it, once for each lock. */
  const lock = async (row) => {
    await run("DELETE FROM sessions WHERE who=?", row.id);
    const homes = (await db.prepare("SELECT id,business_id,json_extract(data,'$.name') name,json_extract(data,'$.role') role FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1").bind(row.email).all()).results;
    for (const m of homes) {
      const team = isBusinessAdmin(m.role) ? [] : (await db.prepare("SELECT id,json_extract(data,'$.role') role FROM records WHERE kind='member' AND business_id=? AND json_extract(data,'$.enabled')=1").bind(m.business_id).all()).results.filter((p) => isBusinessAdmin(p.role));
      for (const to of team.length ? team.map((p) => p.id) : ["me"]) {
        const id = `notif_locked_${m.id}_${row.temporary_until}_${to}`.slice(0, 100), now = Date.now();
        await run("INSERT INTO records(id,kind,data,updated) VALUES(?,'notification',?,?) ON CONFLICT DO NOTHING", id, JSON.stringify({ id, kind: "notification", recipient: to, title: "Account locked", body: `${m.name} did not set an own password within ${TEMPORARY_HOURS} hours. Unlock the account in Team.`, linkKind: "", linkId: "", read: false, created: now, workspace: m.business_id }), now);
      }
    }
  };
  /** Gives an account a temporary password. It replaces the old one and ends every sign-in, and it unlocks. */
  const giveTemporary = async (id, mail) => {
    const password = temporary(), h = await hash(password), until = Date.now() + TEMPORARY_HOURS * 3600000;
    await transaction(async () => {
      check(!(await one("SELECT id FROM accounts WHERE email=? AND id<>?", mail, id)), "This email belongs to another account.");
      await run("INSERT INTO accounts(id,email,hash,salt,updated,temporary_until) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,hash=excluded.hash,salt=excluded.salt,updated=excluded.updated,temporary_until=excluded.temporary_until", id, mail, h.hash, h.salt, Date.now(), until);
      await run("DELETE FROM sessions WHERE who=?", id);
    });
    return { password, until };
  };
  const principal = async (token = "") => {
    const row = await one(
      "SELECT a.email, a.id, a.temporary_until FROM sessions s INNER JOIN accounts a ON a.id=s.who WHERE s.digest=? AND s.expires>?",
      digest(token),
      Date.now(),
    );
    if (!row) return null;
    if (locked(row)) {
      await lock(row);
      return null;
    }
    const owner = (await host())?.identity === row.id;
    return owner || (await works(row.email))
      ? { email: row.email, userId: row.id, owner, temporaryUntil: row.temporary_until ? Number(row.temporary_until) : null }
      : null;
  };
  const session = async (id) => {
    const token = secret();
    await run("DELETE FROM sessions WHERE expires<=?", Date.now());
    await run(
      "INSERT INTO sessions VALUES(?,?,?)",
      digest(token),
      id,
      Date.now() + 12 * 3600000,
    );
    return { ok: true, token };
  };
  /** From the server console only: the way back in for the Super Admin. */
  const recover = async () => {
    const h = await host();
    check(h, "Run first-time setup.");
    await audit("Server console", "Gave the owner a temporary password");
    return giveTemporary(h.identity, h.email);
  };
  /** The businesses whose people this person manages. Null means all of them. */
  const manages = async (a) =>
    a.owner ? null : (await db.prepare("SELECT business_id,json_extract(data,'$.role') role FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1").bind(a.email).all()).results.filter((m) => isBusinessAdmin(m.role)).map((m) => m.business_id);
  const execute = async (x, token) => {
    const a = await principal(token);
    if (x.action === "status")
      return {
        ready: !!(await host()),
        user: a,
        business: (await host()) ? "" : starter.business,
        workflowCount: (await host()) ? 0 : starter.workflows.length,
      };
    if (x.action === "logout") {
      await run("DELETE FROM sessions WHERE digest=?", digest(token));
      return { ok: true, token: null };
    }
    if (x.action === "setup") {
      check(!(await host()), "This business has already been set up.");
      const mail = email(x.email);
      let profile;
      try {
        profile = businessProfile({
          name: x.name,
          owner: x.owner,
          services: x.services,
          accent: tones[0],
        });
      } catch (e) {
        throw new Problem(e.message);
      }
      const h = await hash(x.password);
      return transaction(async () => {
        check(
          !(await host()),
          "Setup already completed.",
        );
        const id = "owner_" + randomUUID(),
          now = Date.now();
        await run(
          "INSERT INTO accounts(id,email,hash,salt,updated) VALUES(?,?,?,?,?)",
          id,
          mail,
          h.hash,
          h.salt,
          now,
        );
        await run("INSERT INTO access VALUES('owner',?,?)", id, mail);
        await run(
          "INSERT INTO records(id,kind,data,updated) VALUES(?,'profile',?,?)",
          businessId,
          JSON.stringify({ created: now, config: profile }),
          now,
        );
        for (const [i, config] of starter.workflows.entries()) {
          await run(
            "INSERT INTO records(id,kind,data,updated) VALUES(?,'workflow',?,?)",
            randomUUID(),
            JSON.stringify({ config, created: now - i }),
            now,
          );
        }
        await audit(mail, "Initialised private workspace");
        return session(id);
      });
    }
    if (x.action === "login") {
      const row = await one("SELECT * FROM accounts WHERE email=?", email(x.email));
      try {
        await verify(row, x.password);
      } catch (e) {
        if (row) await audit(row.email, "Sign-in refused: wrong password");
        throw e;
      }
      check((await user(row.id))?.hash === row.hash, invalid);
      check(
        (await host())?.identity === row.id || (await works(row.email)),
        invalid,
      );
      if (locked(row)) {
        await lock(row);
        await audit(row.email, "Sign-in refused: account locked");
        throw new Problem(`This account is locked, because no own password was set within ${TEMPORARY_HOURS} hours. Ask ${(await host())?.identity === row.id ? "for a new temporary password on the server" : "your admin to unlock it"}.`, "account_locked");
      }
      await audit(row.email, "Signed in");
      return session(row.id);
    }
    check(a, "Sign in again.");
    // How the people this admin manages can sign in. No password is part of it.
    if (x.action === "team") {
      const where = await manages(a);
      check(where === null || where.length, "Only an admin can see this.");
      const rows = (await db.prepare("SELECT m.id,m.business_id,a.id AS account,a.temporary_until FROM records m LEFT JOIN accounts a ON a.email=lower(m.data::jsonb->>'email') WHERE m.kind='member' AND m.data::jsonb->'enabled'='true'::jsonb").all()).results;
      return { people: Object.fromEntries(rows.filter((r) => !where || where.includes(r.business_id)).map((r) => [r.id, { state: !r.account ? "none" : locked(r) ? "locked" : r.temporary_until ? "temporary" : "own", until: r.temporary_until ? Number(r.temporary_until) : null }])) };
    }
    // First sign-in, forgotten password and unlocking are the same: a new temporary password.
    if (x.action === "temporary") {
      check(typeof x.id === "string", "Choose a person.");
      const target = await member(x.id), where = await manages(a);
      check(target && (where === null || (!isBusinessAdmin(target.role) && where.includes(target.business_id))), "Only the admin of this person can do this.");
      check(target.email, "Enter the email of this person first.");
      const who = await accountFor(x.id, target.email);
      // For somebody who also works elsewhere a new password would open the other business too.
      check(a.owner || !(await user(who)) || !(await one("SELECT 1 AS x FROM records WHERE kind='member' AND business_id<>? AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1 LIMIT 1", target.business_id, target.email)), "This person also works in another business. Only the Super Admin can give a new password.");
      const given = await giveTemporary(who, target.email);
      await audit(a.email, "Gave a temporary password to " + target.email);
      return given;
    }
    if (x.action === "password") {
      const row = await user(a.userId);
      await verify(row, x.current);
      check(x.password !== x.current, "Choose a password that is different from the current one.");
      const h = await hash(x.password);
      return transaction(async () => {
        check(
          (await principal(token)) && (await user(row.id))?.hash === row.hash,
          "Sign in again.",
        );
        await run(
          "UPDATE accounts SET hash=?,salt=?,updated=?,temporary_until=NULL WHERE id=?",
          h.hash,
          h.salt,
          Date.now(),
          row.id,
        );
        await run("DELETE FROM sessions WHERE who=?", row.id);
        await audit(a.email, "Changed password and revoked earlier sessions");
        return session(row.id);
      });
    }
    throw new Problem("Unknown account action.");
  };
  return { execute, principal, recover, host };
}
