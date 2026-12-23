# Sentorin ARGUS 0.2

A local Windows session console for voluntary practice. Follow a sequence of prompts, record explicit choices and review synchronized changes against quiet rest or neutral reading. No account, telemetry, cloud inference or raw recordings.

**Boundaries.** Changes in sound level, eye opening, movement or pulse cannot establish truth, concealed knowledge, guilt, emotions or intent. Never use this for covert observation, employment screening, diagnosis, forensic evaluation or consequential decisions. This is a single-user preview. Use a private OS account and browser profile. A shared computer with untrusted users is outside the supported configuration.

## Try it now

Open **Argus.html** in current Edge or Chrome and choose **Run demo**. No install, server or devices required. During the 35-second demo, answer the arithmetic and recognition prompts. In review, select a step, switch the comparison, play or scrub all traces, and export. Import the JSON from Home to replay without devices. Practice includes a separate effort rating. Session builder starts with a 130-second standard protocol. Export your edited protocol before closing.

## Offline Windows x64 package

Extract the entire ZIP to a short local path. Use a Windows 10/11 x64 desktop with Edge and the x64 Microsoft Visual C++ runtime. Allow about 3 GB free for extraction and installation. The package includes CPython, the local service, the interface, face assets, WebRTC VAD and a small English Vosk model. No external Python install required. The build is unsigned and requires a clean Windows smoke test. Review the source before running.

From PowerShell in the extracted ARGUS folder, choose portable launch or per-user installation.

```powershell
.\Start-Argus.cmd
# Or install, then launch from Start > Sentorin ARGUS
.\Install-Argus.cmd
```

Keep the terminal open while using the app. Launching starts the local service and opens Edge in app mode, falling back to the default browser. Only the automatically launched window receives the temporary service credential. Opening the bare URL or refreshing may require a fresh launch. Close the window to release devices. The service exits after the close signal or two missed minutes of heartbeats. Ctrl+C in its terminal stops it immediately.

Installation copies the application under %LOCALAPPDATA%\Sentorin-ARGUS\Desktop and creates a Start menu shortcut. It checks imports before switching versions. Close the app before repair. Rerun Install-Argus.cmd from a fresh extraction. To uninstall, use the following command from the original extracted folder. Portable users can remove their extracted copy. User exports, separate models and browser history are independent. Delete saved sessions in History first if desired.

```powershell
.\Uninstall-Argus.cmd
```

## Live session

1. Open **Set up live devices**. Choose only the approved inputs and a protocol. Leave USB off without a compatible bridge. Select optional word timing and permission to export or save separately. Every changed selection requires fresh agreement.
2. After consent, grant browser permissions. Inspect microphone level, framing and USB readings. Choose **Begin session**. The live indicator means capture is enabled. A missing channel stays unavailable. An equipment ID is an operator-defined code for a known rig, never a participant name.
3. Rest for 60 seconds, read aloud for 15, remember a cue for 5, calculate for 15, recognize for 15 and recover for 20. Retry weak references or continue with missing changes. Successful feature references keep their original windows. An extended retry adds 15 seconds to that attempt. Two retries per baseline are available.
4. Pause suspends the protocol clock and trace logging. Media streams remain open for monitoring. Select **Withdraw & clear** to stop and discard immediately. End & review retains a partial report in memory. Hiding the live window ends acquisition. Restart through setup. An already saved copy or completed export cannot be recalled.
5. In review, event selection zooms all traces. Gray dashes are the reference, amber lines are markers and the white line is the cursor. The reference selector changes the inspection view only. Exports use each step's configured reference. Blank values indicate insufficient or unknown data. Use Print / PDF and select Save as PDF. JSON holds the detailed report, event CSV the summaries. The v0.1 CSV option preserves its first 12 columns. Imported live v0.1 reports without persistence consent can be reviewed in memory only.

**Privacy.** The desktop service accepts only loopback requests. Local processing sends JPEG previews and opt-in microphone frames to the local Python process. Frames, raw samples and transcripts are never written by ARGUS. A saved derived report includes responses, free-text annotations, protocol prompts, timestamps, derived traces and device statistics. Avoid identifiers. Manual JSON, CSV and PDF downloads are plaintext. Save privately uses a new salt and nonce for each AES-GCM encrypted record in browser storage. Use a strong, unique passphrase. Expired records are purged when the app next opens or unlocks. Browser quotas can prevent saving longer reports. File and service origins use separate storage. Private browsing or clearing site data may erase saves. No cloud recovery.

## Rebuild from source

Run PowerShell with Git, Python 3.12 x64, Node 24 and npm. The checked-in HTML already includes the application. Source setup needs internet once. The main service has no Node dependency.

```powershell
git clone https://github.com/rmanna80/Sentorin-ARGUS-chatGPT-.git ARGUS
Set-Location ARGUS
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.lock
.\.venv\Scripts\python.exe app.py
```

Stop the server before tests. The test runner opens its own loopback service. Use a fresh source checkout for the package build.

```powershell
npm ci
npm run build
npm test
.\.venv\Scripts\python.exe -m pip install -r tests\requirements.txt
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe check_face.py
.\.venv\Scripts\python.exe check.py
.\.venv\Scripts\python.exe tests\bench.py
.\.venv\Scripts\python.exe tests\filter_study.py
.\.venv\Scripts\python.exe windows_build.py
```

The output is dist\ARGUS-0.2-Windows-x64.zip. The builder fetches the official embedded runtime and pinned wheels plus a checksum-checked local English model. Source repair uses a fresh virtual environment with the same lock file. Use Start-Argus.cmd to recreate its environment. No hardware is flashed. See firmware/README.md in the repository for the optional bridge.

For optional word timing in source mode, run the following after the package build. Use the package itself to skip these steps. No files are fetched at inference time.

```powershell
.\.venv\Scripts\python.exe -m pip install -r speech.lock srt==3.5.3
New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\Sentorin-ARGUS\models"
Copy-Item -Recurse .\build\runtime\english "$env:LOCALAPPDATA\Sentorin-ARGUS\models\en"
$env:ARGUS_TEST_MODEL = "$env:LOCALAPPDATA\Sentorin-ARGUS\models\en"
.\.venv\Scripts\python.exe -m pytest -q tests\test_speech.py
```

The speech fixture needs FFmpeg with flite. Word timestamps use finalized US English segments only. Short or unfinished utterances can be missed. Pauses of at least 500 ms, explicit “um” and “uh” tokens, word confidence and onset latency are descriptive. Overlapping speakers and other sound sources are not separated. No prompt audio is played. Paused sessions suppress word timing summaries. To disable model use, uncheck word timing or use Settings. To remove the bundled model while stopped, move runtime\english outside the app directory. A source install checks the separate en directory above. Restart to refresh diagnostics.

## Troubleshooting

- **No app window** — Check the terminal, close a previous ARGUS process on port 8765, and restart. Use Edge as the default browser if app launch fails. Direct file mode remains available for the demo.
- **DLL import fails** — Verify x64 Windows, the [Visual C++ x64 runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe), extraction of the entire package and a short folder path. Run the bundled runtime with check_face.py to isolate a camera engine failure.
- **No face** — Use one well-lit, forward-facing participant. Close other camera apps and check Windows and browser permissions. Slow frames, multiple faces, poor framing and extreme pose suppress measurements.
- **No sound or USB** — Check Windows input device settings, disable exclusive use by other applications and retry setup. Digital silence and clipping are rejected. Select the correct port in the browser picker. Wait eight seconds after contact for an initial estimate. Windows device validation is pending.
- **Cannot save** — Check retention consent, browser storage access and available space. Exports, when authorized, can be kept separately. Never include report contents or participant data in issue reports.

See CHECKLIST.md for verification results and remaining release gates. See NOTICE.md for third-party sources.
