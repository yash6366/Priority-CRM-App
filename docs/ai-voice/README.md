# AI Voice

AI Voice is one optional module of Priority CRM. It has no login, database or app of its own.

| Read this | For |
|---|---|
| [Feature acceptance matrix](../VOICE-FEATURE-ACCEPTANCE-MATRIX.md) | **Start here.** What works, what is untested, what blocks real calls |
| [Playground guide](../VOICE-PLAYGROUND-GUIDE.md) | Talking to an agent with your microphone |
| [Agent Builder guide](../AGENT-BUILDER-GUIDE.md) | Kavya, languages, documents, publishing |
| [Automatic calling](../VOICE-AUTOMATIC-CALLING.md) | Calls that start by themselves, the rules and the stop |
| [Speech and language services](../VOICE-PROVIDER-CONFIGURATION.md) | Choosing and connecting them |
| [Telephony guide](../VOICE-TELEPHONY-GUIDE.md) | Exotel, Twilio, Plivo, Asterisk, FreeSWITCH, SIP |
| [Roles](ROLES.md), [what an agent may do](../CRM-TOOL-AUTHORIZATION.md) | Permissions |
| [Security and privacy](../VOICE-SECURITY-AND-PRIVACY.md), [compliance checklist](../VOICE-COMPLIANCE-CHECKLIST.md) | Before real customers |
| [Deployment guide](../VOICE-DEPLOYMENT-GUIDE.md), [release checklist](../VOICE-RELEASE-CHECKLIST.md) | Installing and releasing |
| [Architecture](../PRIORITY-VOICE-ARCHITECTURE.md), [engine development](../VOICE-ENGINE-DEVELOPMENT.md), [provider contracts](../VOICE-PROVIDER-CONTRACTS.md), [API](API.md) | Developers |
| [Performance report](../VOICE-PERFORMANCE-REPORT.md) | Measurements and their limits |
| [Evaluation](../VOICE-OPEN-SOURCE-EVALUATION.md), [proof of concept](../VOICE-POC-REPORT.md), [decision](../VOICE-ENGINE-ADR.md), [assessment](../VOICE-INTEGRATION-ASSESSMENT.md) | Why it is built this way |
| [Integration plan](INTEGRATION-PLAN.md) | Original decisions, kept as history |

Quick look, with fictional data that disappears when you stop it:

```powershell
npm run build
```

```powershell
node tools/demo.mjs
```
