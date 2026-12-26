# Priority CRM — Administrator User Guide

## 1. Universal Configuration Studio
Owners can open **Management → CRM Studio → Configuration** to customize the workspace without code changes:

- **Industry Presets:** Apply presets for *Digital Marketing Agency*, *Education & Admissions*, *Real Estate*, *Healthcare & Clinics*, *Interior Design*, *Retail & Distribution*, or *General Service Business*.
- **Branding:** Set company name, app name, login tagline, primary colour, logo/favicon URLs, contact details, custom domain, and default light/dark theme.
- **Modules:** Enable, disable, or rename sidebar modules (`Leads`, `Pipeline`, `Workflows`, `Tasks`, `Calls`, `Inbox`, `Social planner`, `Reports`, `AI assistant`). Dependent modules automatically follow parent modules.
- **Custom Fields:** Add custom Lead fields (`Text`, `Number`, `Currency`, `Email`, `Phone`, `Date`, `DateTime`, `Dropdown`, `MultiSelect`, `Checkbox`, `File`, `Notes`) with mandatory flags and sections.
- **Pipelines:** Customize pipeline stages, stage colours, and mandatory field requirements per stage. Every stage change automatically records `stageHistory`. Each stage is marked **Still open**, **Won** or **Lost**; the board, dashboard, reports and the Android app count by that mark. Leads in a stage that was removed stay visible in their own column until they are moved.
- **Roles:** Configure default record scopes (`own`, `team`, `all`) per role, with per-member overrides on the **Team** page. A member has the access of their role until a box is changed; then they have their own complete rules, and **Use role defaults** removes them. Rights that were never given are never assumed.
- **Dashboard:** Enable/disable dashboard widgets (`Sales performance`, `Lead conversion`, `Employee activity`, `Follow-up metrics`, `Task completion`, `Pipeline summary`).
- **Automations:** Create trigger-based rules (`lead_created`, `stage_changed`, `call_logged`) with actions (`create_task`, `send_notification`, `assign_owner`, `set_stage`). Built-in dedupe prevents duplicate runs and loops. The person must be a member of the team and the stage must exist, otherwise the rule is refused with the reason. A rule that fails later is noted in its history and never stops saving or loading.
- **Notifications & Security:** Toggle assignment/stage/task alerts, set data retention days, and enforce recording consent.
- **Data & Install:** Export/import portable installation configs, download full JSON backups, and inspect automation/import history.

## 2. Approved AI Features
- **AI Conversation Summary & Follow-up Suggestions:** Open any Lead → click **AI Conversation Summary** or **AI Follow-up Suggestion** (editable before sending).
- **Multilingual Transcripts & Translation:** In **Calls → Call Review → Transcript**, enter or transcribe Kannada, Hindi, English, or mixed-language audio and use **Translate (keeps original)** to view a translation without overwriting the original transcript.
- **Call Analysis:** Structured summary, requirements, objections, discussion points, and action items with explicit recording consent.
- **Employee Performance Insights:** Available to Owners/Managers under **Reports → Employee Performance Insights** (advisory coaching only).
