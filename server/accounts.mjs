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
const secret = () => randomBytes(32).toString("base64url");
const digest = (raw) => createHash("sha256").update(raw).digest("hex");
const derive = promisify(scrypt);
const work = (pass, salt) =>
  derive(pass, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 });
const email = (x) => z.string().trim().max(220).email().parse(x).toLowerCase();
const passPhrase = (x) => {
  check(
    typeof x === "string" &&
      x.length >= 6 &&
      x.length <= 160 &&
      x.trim().length >= 6,
    "Choose a password of 6–160 characters.",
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
  const member = async (id) =>
    one(
      "SELECT lower(json_extract(data,'$.email')) email FROM records WHERE kind='member' AND id=? AND json_extract(data,'$.enabled')=1",
      id,
    );
  const audit = (who, what) =>
    run(
      "INSERT INTO actions VALUES(?,?,?,?,'saved')",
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
    return owner || (await member(row.id))?.email === row.email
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
      await verify(row, x.password);
      check((await user(row.id))?.hash === row.hash, invalid);
      check(
        (await host())?.identity === row.id || (await member(row.id))?.email === row.email,
        invalid,
      );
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
            : (await member(who))?.email === mail,
          "This account is disabled.",
        );
        await run("DELETE FROM sessions WHERE who=?", who);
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
        a.owner && typeof x.id === "string",
        "Only the business owner can invite a teammate.",
      );
      const target = await member(x.id);
      check(target?.email, "Enable the employee and enter their email first.");
      await audit(a.email, "Created sign-in code for " + target.email);
      return { code: await invite(x.id, target.email) };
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
