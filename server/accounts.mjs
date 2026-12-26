import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { businessId, businessProfile, tones } from "../app/workflows.mjs";
import { check, Problem } from "./meta.mjs";
import { isBusinessAdmin } from "../app/config-studio.mjs";
const secret = () => randomBytes(32).toString("base64url");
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
  const principal = async (token = "") => {
    const row = await one(
      "SELECT a.email, a.id FROM sessions s INNER JOIN accounts a ON a.id=s.who WHERE s.digest=? AND s.expires>?",
      digest(token),
      Date.now(),
    );
    if (!row) return null;
    const owner = (await host())?.identity === row.id;
    return owner || (await works(row.email))
      ? { email: row.email, userId: row.id, owner }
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
  const invite = async (id, mail, code = secret()) => {
    await run(
      "INSERT INTO passes VALUES(?,?,?,?) ON CONFLICT(who) DO UPDATE SET digest=excluded.digest,email=excluded.email,expires=excluded.expires",
      id,
      digest(code),
      mail,
      Date.now() + 30 * 60000,
    );
    return code;
  };
  const recover = async () => {
    const h = await host();
    check(h, "Run first-time setup.");
    await audit("Server console", "Generated owner recovery code");
    return invite(h.identity, h.email);
  };
  const getCode = async (code) => {
    check(
      typeof code === "string" && code.length < 100,
      "Enter the one-time code.",
    );
    const row = await one(
      "SELECT * FROM passes WHERE digest=? AND expires>?",
      digest(code.trim()),
      Date.now(),
    );
    check(row, "Code expired or already used. Request a fresh code.");
    return row;
  };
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
          "INSERT INTO accounts VALUES(?,?,?,?,?)",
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
      await audit(row.email, "Signed in");
      return session(row.id);
    }
    if (x.action === "activate") {
      const mail = email(x.email);
      const before = await getCode(x.code);
      check(
        before.who !== "setup" && before.email === mail,
        "Check the email and activation code.",
      );
      const h = await hash(x.password);
      return transaction(async () => {
        const { who } = await getCode(x.code);
        check(
          (await host())?.identity === who
            ? (await host())?.email === mail
            : await works(mail),
          "This account is disabled.",
        );
        await run("DELETE FROM sessions WHERE who=?", who);
        check(!(await one("SELECT id FROM accounts WHERE email=? AND id<>?", mail, who)), "Check the email and activation code.");
        await run(
          "INSERT INTO accounts VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,hash=excluded.hash,salt=excluded.salt,updated=excluded.updated",
          who,
          mail,
          h.hash,
          h.salt,
          Date.now(),
        );
        await run("DELETE FROM passes WHERE who=?", who);
        await audit(mail, "Activated account and revoked earlier sessions");
        return session(who);
      });
    }
    check(a, "Sign in again.");
    if (x.action === "issue") {
      check(
        typeof x.id === "string",
        "Only the business owner can invite a teammate.",
      );
      const target = await member(x.id);
      const manages = a.owner || (target && !isBusinessAdmin(target.role) && isBusinessAdmin((await one("SELECT json_extract(data,'$.role') role FROM records WHERE kind='member' AND business_id=? AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1", target.business_id, a.email))?.role));
      check(manages, "Only the business owner can invite a teammate.");
      check(target?.email, "Enable the employee and enter their email first.");
      const who = await accountFor(x.id, target.email);
      // A code sets a new password. For somebody who also works elsewhere that would open the other business too.
      check(a.owner || !(await user(who)) || !(await one("SELECT 1 AS x FROM records WHERE kind='member' AND business_id<>? AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1 LIMIT 1", target.business_id, target.email)), "This person already signs in to another business. They can use the same password here. Only the Super Admin can reset it.");
      await audit(a.email, "Created sign-in code for " + target.email);
      return { code: await invite(who, target.email) };
    }
    if (x.action === "password") {
      const row = await user(a.userId);
      await verify(row, x.current);
      const h = await hash(x.password);
      return transaction(async () => {
        check(
          (await principal(token)) && (await user(row.id))?.hash === row.hash,
          "Sign in again.",
        );
        await run(
          "UPDATE accounts SET hash=?,salt=?,updated=? WHERE id=?",
          h.hash,
          h.salt,
          Date.now(),
          row.id,
        );
        await run("DELETE FROM sessions WHERE who=?", row.id);
        await run("DELETE FROM passes WHERE who=?", row.id);
        await audit(a.email, "Changed password and revoked earlier sessions");
        return session(row.id);
      });
    }
    throw new Problem("Unknown account action.");
  };
  return { execute, principal, recover, host };
}
