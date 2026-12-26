// The business that is open in this browser. It is sent with every request as a wish; the server checks it against
// the memberships of the signed-in account and refuses everything else.
const KEY = "crm_workspace";
let open = "";
try { open = localStorage.getItem(KEY) || ""; } catch { /* storage is off: nothing is remembered */ }
export const openBusiness = () => open;
export function setOpenBusiness(id) {
  open = id || "";
  try { open ? localStorage.setItem(KEY, open) : localStorage.removeItem(KEY); } catch { /* as above */ }
}
/** Adds the open business to a request or to the values of an address. */
export const inBusiness = (values) => (open ? { business: open, ...values } : values);
