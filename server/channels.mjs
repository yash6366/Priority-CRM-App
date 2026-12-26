// Linked Facebook, Instagram and WhatsApp accounts of one business: connecting, reading messages, replying, publishing.
// Each account belongs to exactly one business, so the business of a message follows from the account it reached.
import { z } from "zod";
import { MAIN_WORKSPACE } from "../app/voice-config.mjs";
import { pipelineOf } from "../app/config-studio.mjs";
import { deny } from "./access.mjs";
import { vault } from "./vault.mjs";
import { acknowledge, check, identify, inbox, networks, publish, sendReply } from "./meta.mjs";
import { context } from "./aivoice/calls.mjs";
import { noteEnquiry } from "./leads/intake.mjs";
import { contactedStatement } from "./leads/handover.mjs";
import { jobKey, jobStatement, runJobs } from "./jobs.mjs";
const str = z.string().trim().max(220),
  required = str.min(1),
  id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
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
  as64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
async function hash(s) {
  return as64(await crypto.subtle.digest("SHA-256", bytes.encode(s)))
    .replaceAll("/", "_")
    .replaceAll("+", "-")
    .slice(0, 39);
}
const socialTime = (m) =>
  Number.isFinite(m.created) && m.created > 0 && m.created < Date.now() + 60000;
const unpack = (r) => (r ? { ...JSON.parse(r.data), id: r.id, kind: r.kind, rev: r.rev } : null);

export async function channels({ x, env, db, email, admin, canPublish, gate, studioConfig, now, stmt, one, find, insert, update, audit, home: business }) {
  const place = business === MAIN_WORKSPACE ? {} : { workspace: business };
  // Bound to the business, so a stored credential cannot be used from another one.
  const sealed = (name) => (business === MAIN_WORKSPACE ? name : business + ":" + name);
  if (x.op === "connect") {
    check(admin, "Only the business admin can link accounts.");
    const c = credential.parse(x.data);
    check(
      !c.relay || c.readKey.length >= 32,
      "Provide the WhatsApp receiver’s read key.",
    );
    const channel = await identify(c);
    const cipher = await vault(env, sealed(c.channel), channel);
    const taken = await one("SELECT business_id FROM channels WHERE name=? AND account=? AND business_id<>?", c.channel, channel.account, business);
    check(!taken, "This account is already linked to another business.");
    await db.batch([
      stmt(
        "INSERT INTO channels(name,account,label,secret,verified,business_id) VALUES(?,?,?,?,?,?) ON CONFLICT(business_id,name) DO UPDATE SET account=excluded.account,label=excluded.label,secret=excluded.secret,verified=excluded.verified",
        c.channel,
        channel.account,
        channel.label,
        cipher,
        now,
        business,
      ),
      audit("Linked " + c.channel),
    ]);
    return { ok: true };
  }
  const channel = z.enum(networks).parse(x.channel);
  if (x.op === "disconnect") {
    check(admin, "Only the business admin can link accounts.");
    await db.batch([
      stmt("DELETE FROM channels WHERE name=? AND business_id=?", channel, business),
      audit("Disconnected " + channel),
    ]);
    return { ok: true };
  }
  const row = await one("SELECT * FROM channels WHERE name=? AND business_id=?", channel, business);
  check(row, "Connect " + channel + " first.");
  const c = await vault(env, sealed(channel), row.secret, true);
  check(x.account === c.account, "The account changed. Refresh to continue.");
  if (x.op === "sync") {
    deny(gate.can("inbox", "edit"), "Your access does not include syncing the inbox.");
    const events = (await inbox(c, !!x.comments)).filter(socialTime);
    const queries = [],
      enquiries = [],
      links = new Map();
    for (const e of events.sort((a, b) => a.created - b.created)) {
      const remote = String(e.remote),
        wa = channel === "WhatsApp";
      if (!links.has(remote)) {
        let lead = unpack(
          await one(
            "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.account')=? AND json_extract(data,'$.remote')=? AND json_extract(data,'$.channel')=? AND business_id=?",
            c.account,
            remote,
            channel,
            business,
          ),
        );
        if (!lead && wa) {
          lead = unpack(
            await one(
              "SELECT * FROM records WHERE kind='lead' AND json_extract(data,'$.normalized')=? AND json_extract(data,'$.account') IS NULL AND business_id=? ORDER BY updated DESC LIMIT 1",
              remote,
              business,
            ),
          );
          // The same person who first came by phone or a form: one customer, with the conversation added.
          if (lead) {
            queries.push(update({ ...lead, remote, account: c.account, channel }));
            enquiries.push([lead.id, "repeat", e, remote]);
          }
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
            stage: pipelineOf(studioConfig).first,
            owner: "me",
            value: 0,
            permission: "Unknown",
            ...place,
          };
          queries.push(insert(lead, true));
          enquiries.push([lead.id, "created", e, remote]);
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
            ...place,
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
    const voice = context(env), fresh = [];
    for (const [lead, status, e, remote] of enquiries)
      if (await noteEnquiry(voice.s, { business, lead, source: channel.toLowerCase(), sourceId: c.account, externalId: remote, status, detail: status === "repeat" ? "The customer was already known." : "", at: e.created, now }) && status === "created") fresh.push(lead);
    // The first message of a new customer starts the rules once, also when the same messages are read again.
    if (fresh.length) {
      const jobs = fresh.map((lead) => ({ business, kind: "record_event", key: jobKey("record_event", lead, 1), payload: { trigger: "lead_created", id: lead, rev: 1, by: email }, now }));
      await db.batch(jobs.map((j) => jobStatement(stmt, j)));
      await runJobs(env, { keys: jobs.map((j) => j.key), limit: 100, now });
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
    "INSERT OR IGNORE INTO actions(id,actor,what,at,state,business_id) VALUES(?,?,?,?,?,?)",
    action,
    email,
    (posting ? "Publish to " : "Reply on ") + channel,
    now,
    "pending",
    business,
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
        ...place,
      };
      await db.batch([insert(msg, true), contactedStatement(stmt, item.id, Date.now())]);
    }
    await stmt("UPDATE actions SET state='accepted' WHERE id=?", action).run();
    return { ok: true };
  } catch (error) {
    await stmt("UPDATE actions SET state='check' WHERE id=?", action).run();
    throw error;
  }
}
