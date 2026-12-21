import { businessId } from "../app/workflows.mjs";
import { studio } from "./studio.mjs";
import { voice } from "./voice.mjs";
import { accessSchema, describe, load as accessFor, moduleOf, deny } from "./access.mjs";
import { z } from "zod";
import {
  networks,
  check,
  Problem,
  identify,
  phone,
  sendReply,
  publish,
  inbox,
  acknowledge,
} from "./meta.mjs";
const str = z.string().trim().max(220),
  required = str.min(1),
  id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  time = z.number().int().min(1).max(9000000000000);
const body = z.string().trim().min(1).max(5000);
const schemas = {
  lead: z.object({
    name: required,
    company: str.default(""),
    phone: str.default(""),
    email: z.union([z.literal(""), str.email()]).default(""),
    city: str.default(""),
    service: required,
    channel: z.enum([...networks, "Other"]),
    stage: z.enum(["New", "Contacted", "Qualified", "Proposal", "Won", "Lost"]),
    value: z.number().min(0).max(1000000000),
    owner: str,
    permission: z.enum(["Unknown", "Opted in", "Opted out"]),
    archived: z.boolean().default(false),
    tags: str.default(""),
    readAt: time.optional(),
  }),
  task: z.object({
    title: required,
    due: time,
    done: z.boolean(),
    lead: str,
    owner: str,
  }),
  call: z.object({
    lead: id,
    outcome: required,
    note: z.string().trim().max(2500),
    minutes: z.number().min(0).max(1440),
    direction: z.enum(["Incoming", "Outgoing"]),
  }),
  note: z.object({ lead: id, body }),
  member: z.object({
    name: required,
    email: z.union([z.literal(""), str.email()]),
    role: z.enum(["Sales", "Manager", "Social media"]),
    enabled: z.boolean(),
    access: accessSchema.optional(),
  }),
  snippet: z.object({ title: required, body }),
  post: z.object({
    body: body.max(2200),
    channel: z.enum(["Instagram", "Facebook"]),
    image: z
      .string()
      .trim()
      .max(2048)
      .regex(/^(https:\/\/.+)?$/),
    due: time.nullable(),
  }),
};
const credential = z.object({
  channel: z.enum(networks),
  asset: required,
  token: z.string().trim().min(15).max(4096),
  relay: z
    .string()
    .regex(/^(https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev)?$/)
    .default(""),
  readKey: z.string().max(500).default(""),
});
const message = z.object({
  body: z.string().trim().max(2000),
  language: str.optional(),
  template: str.optional(),
  parameters: z.array(str).max(12).optional(),
});
const bytes = new TextEncoder(),
  as64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))),
  from64 = (s) => Uint8Array.from(atob(s), (v) => v.charCodeAt(0));
async function vault(env, channel, value, read = false) {
  check(
    env.CHANNEL_KEY && Buffer.from(env.CHANNEL_KEY, "base64").length === 32,
    "Set CHANNEL_KEY to a base64 encoded 32-byte secret before connecting accounts.",
  );
  const key = await crypto.subtle.importKey(
    "raw",
    from64(env.CHANNEL_KEY),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const iv = read
    ? from64(value.split(".")[0])
    : crypto.getRandomValues(new Uint8Array(12));
  const cfg = { name: "AES-GCM", iv, additionalData: bytes.encode(channel) };
  if (read)
    return JSON.parse(
      new TextDecoder().decode(
        await crypto.subtle.decrypt(cfg, key, from64(value.split(".")[1])),
      ),
    );
  return (
    as64(iv) +
    "." +
    as64(
      await crypto.subtle.encrypt(
        cfg,
        key,
        bytes.encode(JSON.stringify(value)),
      ),
    )
  );
}
const unpack = (r) =>
  r ? { ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev } : null;
async function hash(s) {
  return as64(await crypto.subtle.digest("SHA-256", bytes.encode(s)))
    .replaceAll("/", "_")
    .replaceAll("+", "-")
    .slice(0, 39);
}
const socialTime = (m) =>
  Number.isFinite(m.created) && m.created > 0 && m.created < Date.now() + 60000;
export async function handle(env, user, x) {
  const db = env.DB,
    now = Date.now(),
    stmt = (q, ...a) => (a.length ? db.prepare(q).bind(...a) : db.prepare(q));
  const one = (q, ...a) => stmt(q, ...a).first(),
    all = async (q, ...a) => (await stmt(q, ...a).all()).results;
  const find = async (k) =>
    unpack(await one("SELECT * FROM records WHERE id=?", id.parse(k)));
  const insert = (r, ignore = false) =>
    stmt(
      "INSERT " +
        (ignore ? "OR IGNORE " : "") +
        "INTO records(id,kind,data,updated) VALUES(?,?,?,?)",
      r.id,
      r.kind,
      JSON.stringify(r),
      now,
    );
  const update = (r) =>
    stmt(
      "UPDATE records SET data=?,rev=rev+1,updated=? WHERE id=? AND rev=?",
      JSON.stringify(r),
      now,
      r.id,
      r.rev,
    );
  const email = user.email.toLowerCase();
  if (x.op === "start" && email === env.CRM_OWNER_EMAIL)
    await stmt(
      "INSERT OR IGNORE INTO access VALUES('owner',?,?)",
      user.userId,
      email,
    ).run();
  const host = await one("SELECT * FROM access WHERE slot='owner'");
  check(host, "Open the workspace as the owner first.");
  const owner = host.identity === user.userId;
  const member = owner
    ? null
    : unpack(
        await one(
          "SELECT * FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND json_extract(data,'$.enabled')=1",
          email,
        ),
      );
  check(
    owner || member,
    "The owner must grant your account access to Priority CRM.",
  );
  const canPublish =
    owner || ["Manager", "Social media"].includes(member?.role);
  // Record scope and module permissions; enforced for every read and write below.
  const gate = await accessFor({ all, owner, member, userId: user.userId });
  if (x.op === "access")
    return { memberId: gate.access.memberId, access: describe(gate.access) };
  const audit = (what, state = "saved", k = crypto.randomUUID()) =>
    stmt("INSERT INTO actions VALUES(?,?,?,?,?)", k, email, what, now, state);
  if (x.op === "studio")
    return studio({ x, db, owner, find, insert, update, audit, now, gate });
  const ownerName = async () => {
    const p = await find(businessId);
    return p?.kind === "profile" ? p.config.owner : "Owner";
  };
  if (x.op === "voice")
    return voice({
      x,
      user,
      env,
      owner,
      email,
      now,
      stmt,
      one,
      all,
      find,
      update,
      insert,
      audit,
      vault,
      ownerName,
    });
  if (x.op === "start" || x.op === "load") {
    const rows = await all(
      owner
        ? "SELECT * FROM records WHERE id>? ORDER BY id LIMIT 401"
        : "SELECT * FROM records WHERE kind<>'blueprint' AND id>? ORDER BY id LIMIT 401",
      x.after ? id.parse(x.after) : "",
    );
    const more = rows.length > 400;
    const channels = await all(
      "SELECT name,account,label,verified FROM channels",
    );
    return {
      records: rows.slice(0, 400).map(unpack).filter(gate.visible),
      next: more ? rows[399].id : null,
      channels,
      user: {
        owner,
        email,
        canPublish,
        aiAvailable: !!(
          (env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN) ||
          env.OPENAI_API_KEY
        ),
        aiGateway: !!(
          env.NEON_AI_GATEWAY_BASE_URL && env.NEON_AI_GATEWAY_TOKEN
        ),
        aiTranscribeAvailable: !!env.OPENAI_API_KEY,
        localAI: !!env.LOCAL_AI,
        name: owner ? await ownerName() : member.name,
        role: owner ? "Owner" : member.role,
        memberId: gate.access.memberId,
        access: describe(gate.access),
      },
      actions: owner
        ? await all(
            "SELECT actor,what,at,state FROM actions ORDER BY at DESC LIMIT 40",
          )
        : [],
    };
  }
  if (x.op === "export") {
    check(x.kind === "leads", "Choose what to export.");
    deny(gate.can("leads", "export"), "Your access does not include exporting leads.");
    const rows = (await all("SELECT * FROM records WHERE kind='lead' ORDER BY id LIMIT 20000"))
      .map(unpack)
      .filter(gate.visible);
    await audit("Exported " + rows.length + " leads").run();
    return { records: rows };
  }
  const validOwner = async (o) =>
    o === "me" || (await find(o))?.kind === "member";
  if (x.op === "save" || x.op === "batch") {
    const rows = x.op === "save" ? [x.data] : x.rows;
    check(
      Array.isArray(rows) && rows.length > 0 && rows.length <= 200,
      "Import 1–200 contacts per batch.",
    );
    const changes = [],
      saved = [];
    const seen = new Set();
    if (x.op === "batch") {
      for (const r of await all(
        "SELECT json_extract(data,'$.phone') AS p FROM records WHERE kind='lead'",
      ))
        if (r.p) seen.add(phone(r.p));
    }
    for (const r of rows) {
      const kind = r.kind;
      check(
        r.id !== businessId && r.id !== "setup" && r.id !== host.identity,
        "Reserved id.",
      );
      check(
        Object.hasOwn(schemas, kind) &&
          (x.op !== "batch" || (kind === "lead" && !r.rev)),
        "Unsupported record.",
      );
      check(kind !== "member" || owner, "Only the owner can edit the team.");
      const old = x.op === "batch" ? null : await find(r.id);
      const module = moduleOf(kind);
      if (module) {
        deny(gate.can(module, old ? "edit" : "create"));
        if (old) deny(gate.inScope(old), "This record is outside your access.");
      }
      check(
        !old ? !r.rev : old.kind === kind && old.rev === r.rev,
        "This record changed. Refresh before editing.",
      );
      check(!old?.published, "Published posts are read-only.");
      const data = schemas[kind].parse(r);
      if (kind === "note") {
        data.author = old?.author || user.userId;
        data.authorName = old?.authorName || (owner ? await ownerName() : member.name);
      }
      if (["lead", "task"].includes(kind) && data.owner !== old?.owner)
        check(await validOwner(data.owner), "Choose a team member to assign.");
      if (kind === "lead" && !!data.archived !== !!old?.archived)
        deny(gate.can("leads", "delete"), "Your access does not allow archiving leads.");
      if (kind === "call") {
        check(!old, "Log a new call instead of replacing an existing call.");
        data.loggedBy = user.userId;
        data.agent = owner ? await ownerName() : member.name;
      }
      if (kind === "member") {
        check(
          !data.enabled || data.email,
          "Enter a team email to grant access.",
        );
        check(
          !data.email || data.email.toLowerCase() !== host.email,
          "The owner already has access.",
        );
        if (data.email)
          check(
            !(await one(
              "SELECT id FROM records WHERE kind='member' AND lower(json_extract(data,'$.email'))=? AND id<>?",
              data.email.toLowerCase(),
              r.id,
            )),
            "That team email is already listed.",
          );
      }
      if (kind === "lead") {
        if (data.phone)
          check(
            /^[0-9 +().-]{7,30}$/.test(data.phone) &&
              /^\d{8,15}$/.test(phone(data.phone)),
            "Enter a valid phone number.",
          );
        if (data.phone && x.op === "batch") {
          if (seen.has(phone(data.phone))) continue;
          seen.add(phone(data.phone));
        }
        if (data.phone && x.op === "save")
          check(
            !(await one(
              "SELECT id FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND id<>?",
              phone(data.phone),
              r.id,
            )),
            "This number is already in Leads. Search for it before adding another.",
          );
        data.normalized = phone(data.phone);
        if (old?.remote)
          check(
            old.channel === data.channel &&
              (old.channel !== "WhatsApp" ||
                data.normalized === old.normalized),
            "Synced accounts and WhatsApp numbers cannot be reassigned.",
          );
        if (data.stage === "Won") data.wonAt = old?.wonAt || now;
        else data.wonAt = null;
      }
      if (data.lead)
        check(
          (await find(data.lead))?.kind === "lead",
          "Choose an existing lead.",
        );
      if (module && ["note", "call"].includes(kind))
        deny(gate.leadInScope(data.lead), "This customer is outside your access.");
      const row = {
        ...old,
        ...data,
        id: id.parse(r.id),
        kind,
        created:
          old?.created ||
          (kind === "lead" && r.created
            ? Math.min(now, time.parse(r.created))
            : now),
      };
      // New records must land inside the creator's scope; reassigning an existing record is an edit.
      if (module && !old) deny(gate.inScope({ ...row, loggedBy: user.userId, author: user.userId }), "Assign new records to yourself or your team.");
      changes.push(old ? update(row) : insert(row));
      if (kind === "member" && old &&
          (!data.enabled || data.email.toLowerCase() !== String(old.email || "").toLowerCase())) {
        const account = await one("SELECT id FROM accounts WHERE lower(email)=?", String(old.email || "").toLowerCase());
        if (account) changes.push(stmt("DELETE FROM sessions WHERE who=?", account.id));
      }
      saved.push({ ...row, rev: (old?.rev || 0) + 1 });
    }
    changes.push(
      audit(
        x.op === "batch"
          ? "Imported " + saved.length + " leads"
          : (rows[0].rev ? "Updated " : "Created ") + rows[0].kind,
      ),
    );
    const results = await db.batch(changes);
    check(
      results.every((r) => r.meta.changes),
      "The record changed. Refresh and retry.",
    );
    return { saved };
  }
  if (x.op === "remove") {
    const row = await find(x.id);
    check(
      row &&
        row.rev === x.rev &&
        ["snippet", "post", "task", "member"].includes(row.kind) &&
        !row.published,
      "Cannot remove this record. Refresh to check its status.",
    );
    check(row.kind !== "member" || owner, "Owner access required.");
    if (row.kind !== "member") {
      deny(gate.can(moduleOf(row.kind), "delete"));
      deny(gate.inScope(row), "This record is outside your access.");
    }
    if (row.kind === "member")
      check(
        !(await one(
          "SELECT id FROM records WHERE json_extract(data,'$.owner')=?",
          row.id,
        )),
        "Reassign this person’s leads, tasks and workflow records first.",
      );
    await db.batch([
      stmt("DELETE FROM records WHERE id=? AND rev=?", row.id, row.rev),
      audit("Removed " + row.kind),
    ]);
    return { ok: true };
  }
  if (x.op === "connect") {
    check(owner, "Owner access required.");
    const c = credential.parse(x.data);
    check(
      !c.relay || c.readKey.length >= 32,
      "Provide the WhatsApp receiver’s read key.",
    );
    const channel = await identify(c);
    const cipher = await vault(env, c.channel, channel);
    await db.batch([
      stmt(
        "INSERT INTO channels VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET account=excluded.account,label=excluded.label,secret=excluded.secret,verified=excluded.verified",
        c.channel,
        channel.account,
        channel.label,
        cipher,
        now,
      ),
      audit("Linked " + c.channel),
    ]);
    return { ok: true };
  }
  const channel = z.enum(networks).parse(x.channel);
  if (x.op === "disconnect") {
    check(owner, "Owner access required.");
    await db.batch([
      stmt("DELETE FROM channels WHERE name=?", channel),
      audit("Disconnected " + channel),
    ]);
    return { ok: true };
  }
  const row = await one("SELECT * FROM channels WHERE name=?", channel);
  check(row, "Connect " + channel + " first.");
  const c = await vault(env, channel, row.secret, true);
  check(x.account === c.account, "The account changed. Refresh to continue.");
  if (x.op === "sync") {
    deny(gate.can("inbox", "edit"), "Your access does not include syncing the inbox.");
    const events = (await inbox(c, !!x.comments)).filter(socialTime);
    const queries = [],
      links = new Map();
    for (const e of events.sort((a, b) => a.created - b.created)) {
      const remote = String(e.remote),
        wa = channel === "WhatsApp";
      if (!links.has(remote)) {
        let lead = unpack(
          await one(
            "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.account')=? AND json_extract(data,'$.remote')=? AND json_extract(data,'$.channel')=?",
            c.account,
            remote,
            channel,
          ),
        );
        if (!lead && wa) {
          lead = unpack(
            await one(
              "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND json_extract(data,'$.channel')='WhatsApp' AND json_extract(data,'$.account') IS NULL",
              remote,
            ),
          );
          if (lead)
            queries.push(update({ ...lead, remote, account: c.account }));
        }
        if (!lead) {
          lead = {
            id: "l_" + (await hash(channel + c.account + ":" + remote)),
            kind: "lead",
            remote,
            account: c.account,
            channel,
            phone: wa ? "+" + remote : "",
            normalized: wa ? remote : "",
            name: e.name.slice(0, 150),
            created: e.created,
            company: "",
            city: "",
            email: "",
            service: "General enquiry",
            stage: "New",
            owner: "me",
            value: 0,
            permission: "Unknown",
          };
          queries.push(insert(lead, true));
        }
        links.set(remote, lead.id);
      }
      queries.push(
        insert(
          {
            id: "m_" + (await hash(channel + c.account + ":" + e.mid)),
            kind: "msg",
            lead: links.get(remote),
            body: e.body.slice(0, 6000),
            dir: e.dir,
            mid: e.mid,
            comment: e.comment,
            post: e.post,
            created: e.created,
          },
          true,
        ),
      );
    }
    let added = 0;
    for (let n = 0; n < queries.length; n += 60) {
      const result = await db.batch(queries.slice(n, n + 60));
      added += result.reduce((s, r) => s + r.meta.changes, 0);
    }
    await acknowledge(c, events);
    await audit(
      "Synced " + channel + " " + (x.comments ? "comments" : "messages"),
    ).run();
    return { added };
  }
  check(["send", "publish"].includes(x.op), "Unknown operation.");
  const item = await find(x.id);
  check(item && item.channel === channel, "Open the correct channel first.");
  deny(gate.visible(item), "This record is outside your access.");
  deny(x.op === "publish" ? gate.can("social", "edit") : gate.can("inbox", "create"));
  const posting = x.op === "publish";
  const action = posting
    ? "post_" + item.id + "_" + item.rev
    : "send_" + id.parse(x.nonce);
  if (posting)
    check(
      canPublish &&
        item.kind === "post" &&
        !item.published &&
        item.rev === x.rev,
      "Post changed or insufficient permission. Refresh before publishing.",
    );
  else
    check(
      item.kind === "lead" && item.rev === x.rev,
      "The lead changed. Refresh before replying.",
    );
  const reserved = await stmt(
    "INSERT OR IGNORE INTO actions VALUES(?,?,?,?,?)",
    action,
    email,
    (posting ? "Publish to " : "Reply on ") + channel,
    now,
    "pending",
  ).run();
  check(
    reserved.meta.changes,
    "Request already handled or pending. Check the account before retrying.",
  );
  try {
    if (posting) {
      const postId = await publish(c, item);
      const result = await update({
        ...item,
        published: Date.now(),
        postId,
      }).run();
      check(
        result.meta.changes,
        "Published, but the draft changed. Check Meta before publishing again.",
      );
    } else {
      const m = message.parse(x.data);
      const thread = await one(
        "SELECT MAX(json_extract(data,'$.created')) AS t FROM records WHERE kind='msg' AND json_extract(data,'$.lead')=? AND json_extract(data,'$.dir')='in' AND coalesce(json_extract(data,'$.comment'),0)=0",
        item.id,
      );
      const comment = x.comment ? await find(x.comment) : null;
      if (x.comment)
        check(
          comment?.lead === item.id && comment.comment && comment.dir === "in",
          "Invalid comment.",
        );
      const mid = await sendReply(c, item, m, thread?.t, comment?.mid);
      const msg = {
        id: "m_" + (await hash(channel + c.account + ":" + mid)),
        kind: "msg",
        lead: item.id,
        dir: "out",
        mid,
        body: m.template
          ? "Template · " +
            m.template +
            (m.parameters?.length ? " — " + m.parameters.join(" · ") : "")
          : m.body,
        created: Date.now(),
        comment: Boolean(comment),
        replyTo: comment?.id,
      };
      await insert(msg, true).run();
    }
    await stmt("UPDATE actions SET state='accepted' WHERE id=?", action).run();
    return { ok: true };
  } catch (error) {
    await stmt("UPDATE actions SET state='check' WHERE id=?", action).run();
    throw error;
  }
}
