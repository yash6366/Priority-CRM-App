// Portable templates contain only the shape of a workflow. Record data is stored separately.
export const tones = [
  "#057861",
  "#3755bc",
  "#8248ba",
  "#ae5331",
  "#136782",
  "#a6386d",
];
export const types = [
  "Text",
  "Number",
  "Date",
  "Choice",
  "Phone",
  "Amount",
  "Notes",
];
const templateDefinitions = [
  ["Blank workflow", "Record", "Contact", "New|In progress|Complete", ""],
  [
    "Sales enquiries",
    "Opportunity",
    "Prospect",
    "Enquiry|Contacted|Quote sent|Negotiating|Won",
    "Requirement,Lead source:Choice:WhatsApp/Phone/Walk-in/Website/IndiaMART/Referral/Other,Expected close:Date",
  ],
  [
    "Retail & distribution",
    "Order",
    "Customer",
    "Received|Confirmed|Packed|Dispatched|Delivered",
    "Order number,Product,Quantity:Number,Delivery date:Date,Payment:Choice:Pending/Part paid/Paid",
  ],
  [
    "Appointments",
    "Appointment",
    "Visitor",
    "Requested|Confirmed|Checked in|Complete",
    "Service,Appointment date:Date,Time slot,Branch,Staff member",
  ],
  [
    "Repairs & service",
    "Job card",
    "Customer",
    "Booked|Inspected|Estimate sent|In repair|Ready|Delivered",
    "Item,Issue:Notes,Technician,Estimate:Amount,Warranty until:Date",
  ],
  [
    "Manufacturing",
    "Work order",
    "Buyer",
    "RFQ|Estimate|Approved|Production|Quality check|Dispatched",
    "PO number,Product specification:Notes,Quantity:Number,Dispatch date:Date",
  ],
  [
    "Admissions",
    "Application",
    "Student",
    "Enquiry|Counselling|Demo|Documents|Enrolled",
    "Course,Batch,Enquiry source,Counselling date:Date,Fee pending:Amount",
  ],
  [
    "Real estate",
    "Property enquiry",
    "Buyer",
    "Enquiry|Shortlisted|Visit booked|Negotiating|Booked",
    "Locality,Property type,Budget:Amount,Visit date:Date",
  ],
  [
    "Projects",
    "Project",
    "Client",
    "Brief|Proposal|Approved|In progress|Review|Delivered",
    "Scope:Notes,Project lead,Deadline:Date,Advance:Amount",
  ],
  [
    "Rentals",
    "Rental",
    "Renter",
    "Requested|Reserved|Checked out|Returned|Closed",
    "Item,Start date:Date,Return date:Date,Deposit:Amount",
  ],
  [
    "Memberships",
    "Membership",
    "Member",
    "Trial|Active|Renewal due|Renewed",
    "Plan,Join date:Date,Expiry date:Date,Renewal fee:Amount",
  ],
  [
    "Collections",
    "Receivable",
    "Customer",
    "Invoice raised|Due|Part paid|Settled",
    "Reference,Invoice date:Date,Due date:Date,Amount collected:Amount",
  ],
  [
    "Support",
    "Ticket",
    "Customer",
    "Open|Assigned|In progress|Resolved",
    "Category,Priority:Choice:Low/Normal/High/Urgent,Issue:Notes,Resolution:Notes",
  ],
  [
    "Delivery & logistics",
    "Shipment",
    "Recipient",
    "Pickup booked|Collected|In transit|Delivered",
    "Tracking reference,Origin,Destination,Driver,Expected date:Date",
  ],
  [
    "Recruitment",
    "Application",
    "Candidate",
    "Applied|Screening|Interview|Offer|Joined",
    "Position,Location,Interview date:Date,Notice period",
  ],
  [
    "Events & bookings",
    "Booking",
    "Guest",
    "Requested|Reserved|Advance paid|Confirmed|Complete",
    "Venue,Event date:Date,Guests:Number,Deposit:Amount",
  ],
  [
    "Procurement",
    "Purchase",
    "Supplier",
    "Requested|Quoted|Ordered|Received|Settled",
    "Product,Quantity:Number,Purchase reference,Expected date:Date",
  ],
  [
    "Stock requests",
    "Stock request",
    "Requester",
    "Requested|Approved|Supplied|Closed",
    "Item code,Quantity:Number,Location,Required by:Date",
  ],
];
export const presets = templateDefinitions.map(
  ([name, record, party, steps, spec], i) => ({
    format: "priority-workflow/1",
    name,
    record,
    party,
    business: "",
    accent: tones[Math.max(0, i - 1) % tones.length],
    stages: steps.split("|"),
    trackValue: ![3, 12, 14, 17].includes(i),
    days: 1,
    fields: spec
      ? spec.split(",").map((s, k) => {
          const [label, type = "Text", choices = ""] = s.split(":");
          return {
            key: "f" + k,
            label,
            type,
            required: false,
            options: choices ? choices.split("/") : [],
          };
        })
      : [],
  }),
);
export function template(raw) {
  const fail = (message) => {
    throw new Error(message);
  };
  const str = (v, max = 55, optional = false) => {
    if (
      typeof v !== "string" ||
      v.trim().length > max ||
      (!optional && !v.trim())
    )
      fail("Each name or label needs 1–" + max + " characters.");
    return v.trim();
  };
  const uniq = (xs) =>
    new Set(xs.map((s) => s.toLowerCase())).size === xs.length;
  if (
    !raw ||
    raw.format !== "priority-workflow/1" ||
    !tones.includes(raw.accent)
  )
    fail("Choose a Priority workflow configuration.");
  if (
    !Array.isArray(raw.stages) ||
    raw.stages.length < 2 ||
    raw.stages.length > 14
  )
    fail("Use 2–14 workflow stages.");
  const stages = raw.stages.map((s) => str(s, 32));
  if (!uniq(stages)) fail("Use different stage names.");
  if (!Number.isInteger(raw.days) || raw.days < 0 || raw.days > 365)
    fail("Enter 0–365 days for follow-up.");
  if (!Array.isArray(raw.fields) || raw.fields.length > 24)
    fail("Use up to 24 custom fields.");
  const fields = raw.fields.map((f) => {
    if (!f || !types.includes(f.type) || !/^f[a-zA-Z0-9_-]{1,50}$/.test(f.key))
      fail("Invalid field key or type.");
    const options =
      f.type === "Choice" && Array.isArray(f.options)
        ? f.options.map((v) => str(v))
        : [];
    if (
      f.type === "Choice" &&
      (options.length < 2 || options.length > 40 || !uniq(options))
    )
      fail("Each choice field must have 2–40 different options.");
    return {
      key: str(f.key),
      label: str(f.label),
      type: f.type,
      required: f.required === true,
      options,
    };
  });
  if (!uniq(fields.map((f) => f.key)) || !uniq(fields.map((f) => f.label)))
    fail("Use different field names.");
  return {
    format: raw.format,
    name: str(raw.name),
    record: str(raw.record, 32),
    party: str(raw.party, 32),
    business: str(raw.business, 72, true),
    accent: raw.accent,
    trackValue: raw.trackValue === true,
    days: raw.days,
    stages,
    fields,
  };
}
export function validEntry(raw, b) {
  const text = (v, len = 200) => {
    if (typeof v !== "string" || v.length > len)
      throw Error("Check the length of the record fields.");
    return v.trim();
  };
  const title = text(raw.title),
    contact = text(raw.contact),
    stage = text(raw.stage);
  if (!title || !b.stages.includes(stage))
    throw Error("Enter a title and select a valid stage.");
  const due = raw.due === null ? null : raw.due;
  if (
    due !== null &&
    (!Number.isSafeInteger(due) || due < 0 || due > 9000000000000)
  )
    throw Error("Choose a valid follow-up time.");
  const price = (v) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12;
  if (b.trackValue && !price(raw.amount)) throw Error("Check the amount.");
  const values = {};
  for (const f of b.fields) {
    const v = text(raw.values?.[f.key] ?? "", f.type === "Notes" ? 2400 : 250);
    if (!v && f.required) throw Error(f.label + " is required.");
    if (v) {
      if (
        f.type === "Date" &&
        (!/^\d{4}-\d\d-\d\d$/.test(v) ||
          !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0, 10) !== v)
      )
        throw Error("Check " + f.label + ".");
      if (f.type === "Choice" && !f.options.includes(v))
        throw Error("Choose a valid " + f.label + ".");
      if (
        f.type === "Phone" &&
        (!/^[+\d ()-]{7,24}$/.test(v) ||
          !/^\d{7,15}$/.test(v.replace(/\D/g, "")))
      )
        throw Error("Check " + f.label + ".");
      if (
        (f.type === "Amount" && !price(Number(v))) ||
        (f.type === "Number" && !Number.isFinite(Number(v)))
      )
        throw Error("Check the number in " + f.label + ".");
    }
    values[f.key] = v;
  }
  return {
    title,
    contact,
    stage,
    due,
    amount: b.trackValue ? raw.amount : 0,
    values,
    lead: text(raw.lead || "", 100),
    owner: text(raw.owner, 100),
    note: text(raw.note || "", 2500),
    archived: raw.archived === true,
  };
}
export const businessId = "priority_business_profile";
export function businessProfile(raw) {
  const clean = (x, max) => {
    if (typeof x !== "string" || !x.trim() || x.trim().length > max)
      throw Error("Use a name between 1 and " + max + " characters.");
    return x.trim();
  };
  if (
    !raw ||
    !tones.includes(raw.accent) ||
    !Array.isArray(raw.services) ||
    !raw.services.length ||
    raw.services.length > 30
  )
    throw Error("Enter 1–30 products or services and choose a colour.");
  const services = raw.services.map((x) => clean(x, 80));
  if (new Set(services.map((s) => s.toLowerCase())).size !== services.length)
    throw Error("Remove duplicate products or services.");
  return {
    name: clean(raw.name, 72),
    owner: clean(raw.owner, 55),
    accent: raw.accent,
    services,
  };
}
