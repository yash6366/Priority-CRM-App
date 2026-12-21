export const channels = ["WhatsApp", "Instagram", "Facebook", "Other"];
export const services = [
  "Meta Ads",
  "Website Development",
  "Video Editing",
  "Social Media",
  "Google Ads",
  "SEO",
  "Branding",
  "General enquiry",
];
export const stages = [
  "New",
  "Contacted",
  "Qualified",
  "Proposal",
  "Won",
  "Lost",
];
export const colors = ["#10af85", "#ef6097", "#4385ef", "#a8b2c5"];
export const day = 86400000;
export const uid = () => crypto.randomUUID();
export const fresh = (kind, values = {}) => ({
  id: uid(),
  kind,
  created: Date.now(),
  ...values,
});
export const newLead = () =>
  fresh("lead", {
    name: "",
    phone: "",
    channel: "WhatsApp",
    service: "General enquiry",
    stage: "New",
    owner: "me",
    company: "",
    city: "",
    email: "",
    tags: "",
    permission: "Unknown",
    value: 0,
  });
export const money = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
export const startOfDay = (n) =>
  Math.floor((n + 19800000) / day) * day - 19800000;
export const dateTime = (t) =>
  new Date(t + 19800000).toISOString().slice(0, 16);
export const parseDate = (s) => new Date(s + ":00+05:30").getTime();
export const fmt = (t, options) =>
  new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...options });
export const date = (t) => fmt(t, { day: "numeric", month: "short" });
export const time = (t) =>
  fmt(t, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
export const relative = (n, now) => {
  let m = Math.floor((now - n) / 60000);
  return m < 1
    ? "Just now"
    : m < 60
      ? m + " min ago"
      : m < 1440
        ? Math.floor(m / 60) + " hr ago"
        : date(n);
};
export const digits = (p) =>
  String(p || "")
    .replace(/\D/g, "")
    .replace(/^(\d{10})$/, "91$1");
export function readCSV(text) {
  const rows = [];
  let row = [],
    v = "",
    quotes = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? "\n";
    if (c === '"') {
      if (quotes && text[i + 1] === '"') {
        v += '"';
        i++;
      } else quotes = !quotes;
    } else if (!quotes && (c === "," || c === "\n")) {
      row.push(v.trim());
      v = "";
      if (c === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (c !== "\r") v += c;
  }
  if (quotes || rows.length < 2)
    throw Error("Use a CSV with column names and at least one contact.");
  const keys = rows.shift().map((k) => k.toLowerCase().replace(/[^a-z]/g, ""));
  if (
    !keys.some((k) =>
      ["name", "fullname", "phone", "phonenumber", "mobile"].includes(k),
    )
  )
    throw Error("Include a Name or Phone column.");
  if (rows.length > 200) throw Error("Import up to 200 leads at a time.");
  return rows
    .map((r) => {
      const val = (...names) =>
        r[keys.findIndex((k) => names.includes(k))] || "";
      const phone = val("phone", "phonenumber", "mobile").replace(
        /^'?(p:)?/,
        "",
      );
      const ch = val("channel", "source").toLowerCase();
      const when = val("created", "date", "createdtime", "enquirydate");
      const india = when.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
      const input = india
        ? india[3].padStart(4, "20") +
          "-" +
          india[2].padStart(2, "0") +
          "-" +
          india[1].padStart(2, "0")
        : when;
      const created = !when
        ? Date.now()
        : /^\d{4}-\d{2}-\d{2}$/.test(input)
          ? parseDate(input + "T00:00")
          : /^\d{4}-\d{2}-\d{2}T/.test(input)
            ? Date.parse(input)
            : NaN;
      if (!Number.isFinite(created) || created > Date.now() || created < 1)
        throw Error(
          "Check the enquiry date. Use DD/MM/YYYY or YYYY-MM-DD, up to today.",
        );
      return {
        ...newLead(),
        created,
        name: val("name", "fullname") || phone,
        phone,
        channel:
          channels.find((c) => c.toLowerCase() === ch) ||
          (!ch && phone ? "WhatsApp" : "Other"),
        service: val("service", "requirement") || "General enquiry",
        company: val("company", "business"),
        email: val("email"),
        city: val("city"),
        tags: val("tags"),
        value: Number(val("value").replace(/[^\d.]/g, "")) || 0,
      };
    })
    .filter((x) => x.name);
}
export function csv(rows) {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const s = String(v ?? "");
          return (
            '"' +
            (/^[\s]*[=+@-]/.test(s) ? "'" : "") +
            s.replace(/"/g, '""') +
            '"'
          );
        })
        .join(","),
    )
    .join("\r\n");
}
