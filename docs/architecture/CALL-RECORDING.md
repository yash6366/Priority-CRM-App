# Employee calls and their recordings

State: 26 December 2026. Not live. Tested on a virtual phone and on a real Vivo V2204, with invented data. **No real call and no real dialer recording has been tested yet.**

## What it does

1. The employee presses *Open dialer* on a customer. The CRM first stores the call, encrypted on the phone, and then opens the phone's own dialer.
2. After the call, the phone's call list tells how long it took and which SIM was used. Without that permission the employee enters it.
3. If the dialer saved a recording as a file, the app looks for the one that belongs to this call.
4. The file is copied only after the employee confirmed that the customer agreed.
5. The copy waits encrypted on the phone and is uploaded in parts. It is deleted from the phone when the server confirms the same fingerprint (SHA-256).
6. On request, the company's own voice engine writes the call down and its own language model suggests needs, concerns and next steps. A person confirms, corrects or rejects each one.

Priority CRM never records or listens to a telephone call itself. Android does not allow it, and the app does not try to get around that.

## Which recording belongs to which call

| Situation | Result |
|---|---|
| One file fits time and length, and no other call fits it | Matched |
| Several files, a length that does not fit well, or another call fits too | The employee chooses |
| The file names another number, lies in another folder, or clearly belongs to a private call | Not offered |
| The number belongs to several customers | The employee chooses the customer |
| The number belongs to no customer | Nothing about this call is kept |

## Where recordings can come from

| Source | State |
|---|---|
| Import from the phone's dialer | Built. Internal app version only |
| Attached or shared by the employee | Built. Both app versions and the web |
| Internet call inside the app | Not built. Shown as not available |
| Telephone provider | Not connected. Shown as not available |

A new source is one more entry in `app/recordings.mjs` and `Recordings.kt`. Matching, queue and upload stay the same.

## Device compatibility

"Documented" means read in the maker's own or other public descriptions, not tried. Only a test call on the very phone counts: *More → Profile & settings → Call recording on this phone* shows what was found.

| Phone or dialer | Can record | Saves a readable file | Automatic import | By hand | Proof |
|---|---|---|---|---|---|
| Vivo V2204, Android 12, Phone by Google (one SIM) | Unknown | None found yet | Not expected | Expected, through Share | App installed and all 50 phone tests passed with made-up calls and files; **no real call or dialer recording tried** |
| Virtual phone, Android 16, Phone by Google | No | A test file was placed there | Worked with that file | Not tried by hand | Tested, pretend call |
| Phone by Google in general | In some countries and models | No, only Share | Not possible | Expected | [Google](https://support.google.com/phoneapp/answer/9803950) |
| Samsung Phone | In some countries and models | `Recordings/Call` | Expected | Expected | [Samsung](https://www.samsung.com/sa_en/support/mobile-devices/how-to-use-the-call-recording-feature-on-your-samsung-galaxy-smartphone/) |
| Xiaomi, Redmi, POCO with their own dialer | In some models | `MIUI/sound_recorder/call_rec` | Expected | Expected | [Xiaomi](https://www.mi.com/global/support/faq/details/KA-541461/) |
| Oppo, Realme, OnePlus with ODialer | In some models | Reported | Unknown | Expected | [Smartprix](https://www.smartprix.com/bytes/how-to-record-calls-on-oppo-realme-and-oneplus-phones-with-odialer/), not the maker |
| Vivo's own dialer | Unknown | Unknown | Unknown | Expected if there is a file | Nothing official found |
| Any phone without a recorder | No | No | Not possible | Not possible | A call log is still kept |

## Tested and not tested

| Requirement | Server | Virtual phone | Real phone |
|---|---|---|---|
| Outgoing call to a customer | Yes | Yes, pretend call | **No** |
| Incoming call from a customer | Yes | With a made-up call list | **No** |
| SIM 1 and SIM 2 | Yes | With a made-up SIM | **No** |
| Import of a dialer recording | Yes | With a placed file | **No** |
| Two customers one after the other; one customer twice | - | Yes | **No** |
| Waiting without network, app restart | - | Yes | **No** |
| Large file in parts, second sending, broken upload | Yes | Parts and second sending | **No** |
| Switching business; refused access | Yes | Yes | **No** |
| Kannada writing and AI reading | Real models, 40 s of computer-made voice | - | **No** |

The computer-made Kannada voice was written down with a few wrong words. The language model then took one statement of the agency ("three weeks") for a wish of the customer; the employee rejected it. That is why nothing counts before a person confirms it.

## Who may do what

- Employees reach only recordings of customers they may see. Listening, reading, AI and downloading are separate rights. Each use is noted.
- A Business Admin sets the rules under *CRM Studio → Notifications*: allowed or not, automatic import, by hand, AI never/on request/always, language, days until the sound is deleted, the sentence to say first.
- The customer's agreement cannot be switched off.
- *Calls → How recordings stand* shows a Business Admin their business and the Super Admin all of them. It shows no conversation.
- Asking for agreement is a tool, not legal advice. Have the wording checked for India before daily use.

## Limits

- One recording channel holds both voices, so the text does not say who speaks.
- 20 MB for each recording.
- A number that is a customer in two businesses is logged in the business opened first.
- Release the server before the new app. Older apps keep working with the new server.

## Where it is

Server: `server/recordings.mjs`, `server/call-analysis.mjs`, `server/voice.mjs`, `drizzle/0016_call_recordings.sql`. Voice engine: `voice-engine/recording.py`. Web: `app/components/recordings.jsx`, `voice.jsx`. Android: `AutoCallCapture.kt`, `Recordings.kt`, `Workspace.kt`, `Sync.kt`, `ui/CallCapture.kt`. Tests: `tests/call-recordings.test.mjs`, `CallRecordingTest.kt`, `CallCaptureTest.kt`, `CallUploadTest.kt`.
