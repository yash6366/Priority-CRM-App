# Developing the voice engine

`voice-engine/` is a small Python service around Pipecat 1.19.0. It turns audio into text and text into audio, and asks the CRM about everything else.

| File | Purpose |
|---|---|
| `main.py` | Starts the service, checks the secret, limits simultaneous conversations |
| `session.py` | The setup message: allowed providers, limits, addresses |
| `conversation.py` | The pipeline: hearing, turn-taking, model, speech, interruption, failure handling |
| `channel.py` | The connection to the CRM |
| `speech.py` | Local models and hosted services |
| `fetch_models.py` | Downloads local models at fixed versions and checks them |
| `evaluation/` | Kannada recognition check |

## Run it locally

Python 3.12. In `voice-engine/`:

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install --no-deps -r requirements.txt
```

```powershell
.venv\Scripts\python fetch_models.py models tts-kn stt-kn
```

The download is several hundred MB; sizes and licences are in [THIRD-PARTY.md](../voice-engine/THIRD-PARTY.md). Set `ENGINE_TOKEN` (32 or more characters) and `ENGINE_MODELS=models`, then:

```powershell
.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8765
```

Give the CRM the same secret as `CRM_VOICE_ENGINE_TOKEN` and set `CRM_VOICE_ENGINE_URL=http://127.0.0.1:8765`. With both set, `node tools/demo.mjs` adds local services and Kavya to the demo.

### Run everything together

With `CRM_VOICE_ENGINE_TOKEN` and `VOICE_MODEL_KEY` set in an environment file, one command checks the model files, starts the language model, meaning search and speech, and restarts a part that stops:

```powershell
node --env-file=.dev-data/voice-demo.env tools/voice-service.mjs start
```

Use `status`, `log`, `restart llm` (or `embed`, `speech`), `off`, `on` and `stop` in place of `start`. `off` stops the models but keeps the manager, so that the owner can start them again under AI Voice, Settings, Local AI. A second start is refused. Logs are in `voice-engine/runtime/logs` and hold no conversation. Paths, ports and graphics use are settings, listed at the top of the file.

**Start with Windows.** This changes the computer, so the owner decides. The owner approved it on 26 December 2026 and the task "Priority Voice AI" is set up on the development laptop. It starts the AI without a window when that person signs in, needs no administrator rights, and never starts a second copy. Starting it through Windows was tested; a real restart of the computer was not. For another computer, replace the folder and the settings file:

```powershell
$me = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" -Argument "--headless `"$((Get-Command node).Source)`" --env-file=.dev-data/voice-demo.env tools/voice-service.mjs start" -WorkingDirectory "D:\Priority\Priority-CRM"
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "Priority Voice AI" -Action $action -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $me) -Principal (New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited)
```

To undo it: `Unregister-ScheduledTask -TaskName "Priority Voice AI"`.

### The model program

llama.cpp for Windows with Vulkan, build 13712, commit `0376b39f9`, unpacked into `voice-engine/runtime/llama`. It is not in Git. Compare a new copy before using it:

```powershell
Get-FileHash voice-engine/runtime/llama/llama-server.exe, voice-engine/runtime/llama/llama.dll, voice-engine/runtime/llama/ggml-vulkan.dll
```

| File | SHA-256 |
|---|---|
| llama-server.exe | `f73f616139e260b58e1d66f5621f739fb866d039e986bc04aed04d8eaa54bf42` |
| llama-server-impl.dll | `ba3ca4c27fac4c6423fdc6ba84f6eb9b0d9c636df4d74e4d951dd6ff32ba81d6` |
| llama.dll | `c80f36d53ba61ee5c440778449a81f4936400da43bf2615779d7b1e32420ebae` |
| ggml-vulkan.dll | `40412ddeff90b368e3d52b97d8f05dee01e3b48e7929390e2f21949e806f1666` |

These are the sums of the copy in use here, not sums published by the project. Models are fetched with `voice-engine/fetch_models.py` and checked against `voice-engine/models.json`.

Or start parts by hand. For a local language model, run any server that speaks the OpenAI format, such as llama.cpp. For Gemma, start llama.cpp with `--reasoning off`; otherwise replies can come back empty.

## Protocol

One WebSocket per conversation, `/session`, with `Authorization: Bearer <secret>`. Connections that carry a browser `Origin` are refused.

- **Binary:** 16-bit mono PCM. 16 kHz towards the engine, 24 kHz back.
- **First message:** setup, sent by the CRM: prompt, greeting, language, limits, actions, providers.
- **Engine to CRM, needs an answer:** `turn` (what the customer said), `check` (may this sentence be spoken?), `tool` (may this be done?), `idle` (the customer is silent).
- **Engine to CRM, for information:** `state`, `transcript`, `latency`, `provider`, `usage`, `clear`, `ended`.

Close codes: 4429 busy, 4500 cannot start.

## Tests

```powershell
.venv\Scripts\python -m pytest
```

```powershell
node --test tests/voice-engine.test.mjs
```

The first uses fake speech and model services and tests the engine. The second is run from the repository root, uses a fake engine and tests the CRM side. Neither proves that a real conversation works; use the Playground for that.

Kannada recognition:

```powershell
.venv\Scripts\python evaluation/evaluate.py
```

To use real voices, have people read the sentences in `evaluation/kannada.json` and pass the folder of WAV files. Get their permission, and do not commit the recordings.

## Settings worth knowing

- `PATIENCE` in `conversation.py` (0.9 s): how long to wait after the caller stops. Lower answers sooner but may cut people off.
- Reconnecting: if the browser's connection drops, the conversation waits 10 s (`WAIT` in `server/aivoice/sessions.mjs`).
