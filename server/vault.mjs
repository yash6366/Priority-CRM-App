import { check } from "./meta.mjs";
const bytes = new TextEncoder(),
  as64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))),
  from64 = (s) => Uint8Array.from(atob(s), (v) => v.charCodeAt(0));
/** AES-GCM encryption for stored credentials. `channel` is bound to the ciphertext, so a secret cannot be moved to another record. */
export async function vault(env, channel, value, read = false) {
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
