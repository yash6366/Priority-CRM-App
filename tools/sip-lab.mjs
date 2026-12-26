// Starts and stops the telephone lab: two Asterisk exchanges in Docker that call each other over real SIP.
//   node tools/sip-lab.mjs up | down
// Everything, including invented passwords and a certificate for the made-up name crm.lab, is kept in .dev-data/sip-lab.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const dir = join(root, ".dev-data", "sip-lab");
export const ports = { crm: Number(process.env.LAB_CRM_PORT || 14443), customer: Number(process.env.LAB_CUSTOMER_PORT || 14480), ari: Number(process.env.LAB_ARI_PORT || 18088) };
export const origin = "https://crm.lab:" + ports.crm;
/** Endings of numbers that behave specially. Every other number rings twice and is answered by the customer program. */
export const NUMBERS = { busy: "90", silent: "91", unknown: "92" };

const openssl = () => ["openssl", "C:/Program Files/Git/usr/bin/openssl.exe", "C:/Program Files/Git/mingw64/bin/openssl.exe"].find((p) => { try { execFileSync(p, ["version"], { stdio: "ignore" }); return true; } catch { return false; } });
const docker = (...args) => execFileSync("docker", args, { env: { ...process.env, LAB_DIR: dir.replaceAll("\\", "/"), LAB_ARI_PORT: String(ports.ari) }, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", timeout: 90000 });
const compose = (...args) => docker("compose", "-f", join(root, "ops/asterisk/lab/compose.yaml"), ...args);
export const asterisk = (which, command) => compose("exec", "-T", which, "asterisk", "-rx", command);

const COMMON = {
  "asterisk.conf": "[directories]\nastetcdir => /etc/asterisk\n[options]\nverbose = 1\n",
  "modules.conf": "[modules]\nautoload = yes\nnoload = chan_iax2.so\nnoload = chan_unistim.so\nnoload = chan_skinny.so\nnoload = chan_ooh323.so\nnoload = pbx_dundi.so\nnoload = pbx_lua.so\nnoload = pbx_ael.so\nnoload = res_hep.so\nnoload = res_hep_pjsip.so\nnoload = res_hep_rtcp.so\nnoload = app_voicemail_imap.so\nnoload = app_voicemail_odbc.so\n",
  "logger.conf": "[logfiles]\nconsole => notice,warning,error\n",
  "rtp.conf": "[general]\nrtpstart = 10000\nrtpend = 10100\n",
};
const pjsip = (name, other, context) => `[lan]\ntype = transport\nprotocol = udp\nbind = 0.0.0.0\n\n[${name}]\ntype = endpoint\ntransport = lan\ncontext = ${context}\ndisallow = all\nallow = alaw,ulaw\naors = ${name}\ndirect_media = no\n\n[${name}]\ntype = aor\ncontact = sip:${other}\n\n[${name}]\ntype = identify\nendpoint = ${name}\nmatch = ${other}\n`;
const client = (name, uri, tls) => `[${name}]\ntype = websocket_client\nconnection_type = per_call_config\nuri = ${uri}\nprotocols = media\nconnection_timeout = 3000\nwrite_timeout = 500\n` + (tls ? "tls_enabled = yes\nca_list_file = /etc/ssl/certs/ca-certificates.crt\n" : "");

export function prepare({ hook = "" } = {}) {
  for (const d of ["pbx", "network", "sound"]) mkdirSync(join(dir, d), { recursive: true });
  const secret = join(dir, "ari-password");
  if (!existsSync(secret)) writeFileSync(secret, randomBytes(24).toString("hex"));
  const password = readFileSync(secret, "utf8");
  if (!existsSync(join(dir, "ca.pem"))) {
    const tool = openssl();
    if (!tool) throw Error("openssl was not found. It comes with Git.");
    // Its own small settings file: other programs sometimes point OPENSSL_CONF at a file that is gone.
    const conf = join(dir, "openssl.cnf");
    writeFileSync(conf, "[req]\ndistinguished_name = name\nx509_extensions = extra\n[name]\n[extra]\nsubjectAltName = DNS:crm.lab\nbasicConstraints = critical,CA:TRUE\n");
    execFileSync(tool, ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "365", "-subj", "/CN=crm.lab", "-keyout", join(dir, "key.pem"), "-out", join(dir, "ca.pem")], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1", OPENSSL_CONF: conf } });
  }
  const put = (d, files) => { for (const [f, text] of Object.entries({ ...COMMON, ...files })) writeFileSync(join(dir, d, f), text); };
  put("pbx", {
    "http.conf": "[general]\nenabled = yes\nbindaddr = 0.0.0.0\nbindport = 8088\n",
    "ari.conf": `[general]\nenabled = yes\n\n[crm]\ntype = user\nread_only = no\npassword = ${password}\n`,
    "pjsip.conf": pjsip("line", "172.30.77.3", "priority-in"),
    "websocket_client.conf": client("priority", origin.replace("https", "wss") + "/api/media/voice", true),
    "extensions.conf": `[globals]\nPRIORITY_HOOK=${hook}\n\n#include priority-ai.conf\n`,
  });
  copyFileSync(join(root, "ops/asterisk/priority-ai.conf"), join(dir, "pbx", "priority-ai.conf"));
  put("network", {
    "pjsip.conf": pjsip("agency", "172.30.77.2", "phones"),
    "websocket_client.conf": client("customer", `ws://crm.lab:${ports.customer}/phone`, false),
    "extensions.conf": [
      "[phones]",
      `exten => _XXXXXXXXXX${NUMBERS.busy},1,Busy(5)`, `exten => _XXXXXXXXXX${NUMBERS.silent},1,Ringing()`, " same => n,Wait(120)", `exten => _XXXXXXXXXX${NUMBERS.unknown},1,Hangup(1)`,
      "exten => _X.,1,Ringing()", ' same => n,Set(NUM=${EXTEN})', " same => n,Wait(2)", " same => n,Answer()",
      " same => n,MixMonitor(/sound/${EXTEN}-both.wav,r(/sound/${EXTEN}-agent.wav)t(/sound/${EXTEN}-customer.wav))",
      " same => n,Set(CHANNEL(hangup_handler_push)=line-quality,s,1)",
      " same => n,Dial(WebSocket/customer/c(slin)v(number=${EXTEN},from=${CALLERID(num)}))", " same => n,Hangup()", "",
      "[line-quality]", "exten => s,1,NoOp()", ' same => n,System(echo "${CHANNEL(rtcp,all)}" > /sound/${NUM}-rtcp.txt)', " same => n,Return()", "",
      // The customer rings the agency's number.
      "[caller]", "exten => ring,1,Set(CALLERID(num)=919800000009)", " same => n,Dial(PJSIP/918000000001@agency)", " same => n,Hangup()",
      "exten => s,1,Dial(WebSocket/customer/c(slin)v(number=incoming))", " same => n,Hangup()", "",
    ].join("\n"),
  });
  return { password };
}
export async function up(options) {
  const made = prepare(options);
  compose("up", "-d", "--force-recreate");
  for (const which of ["pbx", "network"]) {
    let ok = false;
    for (let i = 0; i < 30 && !ok; i++) { try { ok = /booted/i.test(asterisk(which, "core waitfullybooted")); } catch { /* Not up yet. */ } if (!ok) await new Promise((r) => setTimeout(r, 1000)); }
    if (!ok) throw Error("The exchange " + which + " did not start:\n" + compose("logs", "--tail", "30", which));
  }
  return made;
}
/** A customer rings the agency's number. `hook` is the "Status address" from Provider Management. */
export function ringIn(hook) {
  asterisk("pbx", "dialplan set global PRIORITY_HOOK " + hook);
  asterisk("network", "channel originate Local/ring@caller extension s@caller");
}
export const down = () => compose("down", "--timeout", "3");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "up") { await up(); console.log("The telephone lab is running. Call control: http://127.0.0.1:" + ports.ari + "/ari"); }
  else if (process.argv[2] === "down") { down(); console.log("Stopped."); }
  else console.log("Choose up or down.");
}
