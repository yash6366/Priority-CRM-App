# Priority CRM — Priority Ads Agency Internal Pilot Onboarding Guide

**Release:** `v1.1.0` (Controlled Internal Pilot)  
**Target URL:** `https://prioritycrm.vercel.app` (once authorized and deployed)

---

## 1. Owner First-Time Setup (Web)
1. Open the CRM URL and sign in as the configured `CRM_OWNER_EMAIL`.
2. Open **Management → CRM Studio → Configuration**:
   - Confirm **Digital Marketing Agency** preset (or customize branding, custom fields, and pipeline stages).
   - Review **Roles** (`Manager`, `Sales`, `Social media`, and any custom roles).
3. Open **Management → Team**:
   - Add each pilot employee with their email, role, and **Allow workspace access** checked.
   - Click **Give password** next to each employee and pass on the temporary password privately. They set their own within 24 hours, otherwise the account locks until you press **Unlock**.

---

## 2. Employee Onboarding (Web & Android)
### Web App (Desktop / Mobile Browser)
1. Open the CRM URL and sign in with your email and the temporary password from your admin. Then press **Set my password** and choose your own, within 24 hours.
2. You can install the PWA from Chrome/Edge (**Install app**) for quick desktop/mobile access.

### Android App (`standard` vs `internal` Flavor)
- **Standard APK (`standard`):** No device call-log permission. Use for managers, social media staff, or personal phones.
- **Internal APK (`internal`):** Includes optional device call-history import and caller identification for agency sales phones.
- **SIM calls and recordings:** Calls open in Android's native dialer, which handles SIM selection on dual-SIM devices. Priority CRM does not intercept or record SIM audio. The internal build can import a recording only when the device dialer exposes a matching audio file and the user has enabled call history and audio access. Physical-device availability must be confirmed for each supported dialer.
1. Install the signed release APK provided by the administrator.
2. Sign in with your CRM address (`https://prioritycrm.vercel.app`), email, and password.
3. **Offline & Sync:** Edits made offline are queued in encrypted local storage (SQLCipher) and sync automatically when connectivity returns. If a lead was edited on the web at the same time, use the **Conflict** screen to compare and merge changes.
4. **Calling & Recording Consent:**
   - Always confirm **"I am authorised to contact this customer"** before dialing.
   - Only import or upload call recordings when the customer has explicitly consented to recording.

---

## 3. Pilot Feedback & Issue Reporting
During the controlled internal pilot, report any issues with:
- Role/scope visibility (`own` vs `team` vs `all`)
- Custom fields or pipeline stage transitions
- Android offline sync or call-recording import
- AI summary / follow-up suggestion quality (once live AI Gateway is enabled)
