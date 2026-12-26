/** Meta Graph adapter. Facebook Login for Business + a Page linked to Instagram.
 * Graph calls are made only from the server. Never put access tokens in links.
 */
export const VERSION = "v27.0";
export const networks = ["WhatsApp", "Instagram", "Facebook"];
export class Problem extends Error {
  safe = true;
  /** Set where the app has to react to a problem and not only show it. */
  constructor(message, code = "") {
    super(message);
    this.code = code;
  }
}
export function check(ok, reason, code) {
  if (!ok) throw new Problem(reason, code);
}
const digits = (v) => /^\d{5,32}$/.test(v);
export const phone = (v) =>
  String(v || "")
    .replace(/\D/g, "")
    .replace(/^(\d{10})$/, "91$1");
export function publicImage(url) {
  let img;
  try {
    img = new URL(url);
  } catch {}
  check(
    img &&
      img.protocol === "https:" &&
      !img.username &&
      !img.password &&
      img.hostname.includes("."),
    "Use a public HTTPS image link.",
  );
  return img.href;
}
export async function graph(token, path, query = {}, payload) {
  const u = new URL("https://graph.facebook.com/" + VERSION + "/" + path);
  for (const [key, val] of Object.entries(query)) u.searchParams.set(key, val);
  const res = await fetch(u.href, {
    method: payload ? "POST" : "GET",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(16000),
  });
  const reply = await res.json();
  if (!res.ok || reply.error) {
    const code = Number(reply.error?.code);
    throw new Problem(
      code === 190
        ? "Meta access expired. Reconnect the account."
        : code === 10 || code === 200
          ? "Meta denied this action. Check asset permissions and app review."
          : "Meta declined this request (" +
            (code || res.status) +
            "). Check your account, permissions, message window or media.",
    );
  }
  return reply;
}
export async function identify(c) {
  check(
    networks.includes(c.channel) && digits(c.asset),
    "Check your Meta asset ID.",
  );
  if (c.channel === "WhatsApp") {
    const r = await graph(c.token, c.asset, {
      fields: "id,display_phone_number,verified_name",
    });
    check(
      r.id === c.asset && r.display_phone_number,
      "Check the WhatsApp Phone Number ID.",
    );
    return {
      ...c,
      label: [r.verified_name, r.display_phone_number]
        .filter(Boolean)
        .join(" · "),
      account: r.id,
    };
  }
  const page = await graph(c.token, "me", {
    fields:
      c.channel === "Instagram"
        ? "id,name,instagram_business_account{id,username}"
        : "id,name",
  });
  check(
    page.id === c.asset,
    "Use a Page access token for this exact Facebook Page ID.",
  );
  if (c.channel === "Facebook")
    return { ...c, label: page.name, account: page.id };
  const ig = page.instagram_business_account;
  check(
    ig?.id,
    "Connect an Instagram professional account to this Facebook Page first.",
  );
  return { ...c, account: ig.id, label: "@" + (ig.username || ig.id) };
}
export async function sendReply(c, lead, request, lastInbound, comment) {
  const { body, template, language, parameters = [] } = request;
  const wa = c.channel === "WhatsApp";
  check(
    !lead.archived && lead.permission !== "Opted out",
    "This contact is archived or has opted out.",
  );
  check(
    !lead.account || c.account === lead.account,
    "This conversation belongs to a different account.",
  );
  check(body?.trim() || template, "Add text before sending.");
  let result;
  if (comment) {
    check(
      !wa && /^[\w.-]+$/.test(comment) && body?.trim() && !template,
      "Choose a social comment and type your public reply.",
    );
    result = await graph(
      c.token,
      comment + (c.channel === "Instagram" ? "/replies" : "/comments"),
      {},
      { message: body },
    );
  } else {
    if (!template)
      check(
        !!lastInbound &&
          lastInbound <= Date.now() &&
          Date.now() - lastInbound < 86400000,
        "No recent synced message. WhatsApp requires an approved template outside 24 hours. Other DMs need a new inbound message.",
      );
    if (wa) {
      const to = lead.remote || phone(lead.phone);
      check(
        /^\d{8,15}$/.test(to),
        "Add a valid WhatsApp number including its country code.",
      );
      let message = { type: "text", text: { body } };
      if (template) {
        check(
          lead.permission === "Opted in",
          "Record the customer’s opt-in before using an approved template.",
        );
        check(
          /^[a-z0-9_]{1,512}$/.test(template) &&
            /^[a-z]{2,3}(_[A-Z]{2})?$/.test(language),
          "Check the approved template name and locale.",
        );
        message = {
          type: "template",
          template: {
            name: template,
            language: { code: language },
            components: parameters.length
              ? [
                  {
                    type: "body",
                    parameters: parameters.map((text) => ({
                      type: "text",
                      text,
                    })),
                  },
                ]
              : [],
          },
        };
      }
      result = await graph(
        c.token,
        c.account + "/messages",
        {},
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          ...message,
        },
      );
    } else {
      check(
        !template && digits(lead.remote),
        "Sync this social conversation first.",
      );
      result = await graph(
        c.token,
        c.asset + "/messages",
        {},
        {
          recipient: { id: lead.remote },
          message: { text: body },
          ...(c.channel === "Facebook" ? { messaging_type: "RESPONSE" } : {}),
        },
      );
    }
  }
  const id = result?.messages?.[0]?.id || result?.message_id || result?.id;
  check(id, "No message ID returned. Check Meta before trying again.");
  return id;
}
export async function publish(c, post) {
  check(
    c.channel === post.channel && ["Facebook", "Instagram"].includes(c.channel),
    "Choose the Page or Instagram account to publish to.",
  );
  check(post.body.trim(), "Add a caption.");
  const image = post.image ? publicImage(post.image) : null;
  if (c.channel === "Facebook") {
    const r = await graph(
      c.token,
      c.account + (image ? "/photos" : "/feed"),
      {},
      image
        ? { url: image, caption: post.body, published: true }
        : { message: post.body },
    );
    check(r.post_id || r.id, "Check the Page to confirm publication.");
    return r.post_id || r.id;
  }
  check(image, "Instagram requires a public JPEG URL.");
  const container = await graph(
    c.token,
    c.account + "/media",
    {},
    { image_url: image, caption: post.body },
  );
  check(container.id, "Instagram could not prepare this image.");
  for (let n = 0; n < 5; n++) {
    const s = await graph(c.token, container.id, { fields: "status_code" });
    if (s.status_code === "FINISHED") {
      const result = await graph(
        c.token,
        c.account + "/media_publish",
        {},
        { creation_id: container.id },
      );
      check(result.id, "Check Instagram to confirm publication.");
      return result.id;
    }
    check(
      s.status_code === "IN_PROGRESS",
      "Instagram could not process the image. Check format and public access.",
    );
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Problem(
    "Instagram is still processing this image. No publish request was made. Try again later.",
  );
}
export function socialMessages(c, conversations) {
  const out = [];
  const own = (id) => id === c.asset || id === c.account;
  for (const thread of conversations.data || []) {
    const person = thread.participants?.data?.find((p) => !own(p.id));
    for (const m of thread.messages?.data || []) {
      const outgoing = own(m.from?.id);
      const p = outgoing ? person : m.from;
      if (!p?.id || own(p.id) || !m.id) continue;
      out.push({
        remote: p.id,
        name: p.username || p.name || person?.name || c.channel + " contact",
        mid: m.id,
        created: Date.parse(m.created_time),
        body: m.message || "[Media · open in " + c.channel + "]",
        dir: outgoing ? "out" : "in",
      });
    }
  }
  return out;
}
export async function inbox(c, comments = false) {
  if (c.channel === "WhatsApp") {
    check(
      c.relay && c.readKey,
      "Set up the WhatsApp receiver in Channels to sync incoming messages.",
    );
    const relay = await fetch(c.relay + "/inbox/" + c.account, {
      headers: { Authorization: "Bearer " + c.readKey },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    check(
      relay.ok,
      "WhatsApp receiver unavailable. Check the receiver address and key.",
    );
    const { events } = await relay.json();
    check(
      Array.isArray(events) && events.length <= 100,
      "Invalid WhatsApp receiver response.",
    );
    return events
      .filter((e) => digits(e.remote) && e.mid && Number.isFinite(e.created))
      .map((e) => ({
        remote: e.remote,
        name: String(e.name || e.remote),
        mid: String(e.mid),
        body: String(e.body || "[Media]"),
        created: e.created,
        dir: "in",
      }));
  }
  const ig = c.channel === "Instagram";
  if (comments) {
    const posts = await graph(
      c.token,
      c.account + (ig ? "/media" : "/published_posts"),
      {
        fields: ig
          ? "id,comments.limit(15){id,text,timestamp,from,username}"
          : "id,comments.limit(15){id,message,created_time,from}",
        limit: 8,
      },
    );
    const out = [];
    for (const post of posts.data || [])
      for (const m of post.comments?.data || []) {
        if (!m.from?.id || m.from.id === c.account || m.from.id === c.asset)
          continue;
        out.push({
          remote: m.from.id,
          name: m.username || m.from.name || m.from.username || "Visitor",
          mid: m.id,
          created: Date.parse(m.created_time || m.timestamp),
          body: m.text || m.message || "[Media comment]",
          dir: "in",
          comment: true,
          post: post.id,
        });
      }
    return out;
  }
  const conversations = await graph(c.token, c.asset + "/conversations", {
    platform: ig ? "instagram" : "messenger",
    limit: 20,
    fields: "id,participants,messages.limit(12){id,from,created_time,message}",
  });
  return socialMessages(c, conversations);
}
export async function acknowledge(c, events) {
  if (!events.length || c.channel !== "WhatsApp") return;
  const r = await fetch(c.relay + "/inbox/" + c.account, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + c.readKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ids: events.map((e) => e.mid) }),
    signal: AbortSignal.timeout(10000),
  });
  check(
    r.ok,
    "Saved, but receiver acknowledgement failed. Sync again to clear the queue.",
  );
}
