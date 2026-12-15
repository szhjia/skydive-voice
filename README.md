# Skydive Voice

A macOS menu bar companion for Skydive. Read incoming messages aloud over a shared OpenAI Realtime connection. Skydive's built-in speech stays unchanged.

## Use

Open **Skydive Voice**, enter your OpenAI API key and click **Save**. The desktop app stores the key in macOS Keychain. **Remove** deletes the entry. Choose a voice to save it as the default. The interface and samples follow macOS language preferences, with English, Chinese, Japanese and Korean available.

- **Voice preview** — Click **Test voice** to hear the greeting under the title in the selected language. Both the browser and the desktop app play the incoming stream directly. The playing indicator appears when the preview detects an audio signal. The preview does not replace any saved recording.
- **Dynamic speech** — Click **Connect** once to enable local speech for this run. Any process running under your macOS user can then submit billable text to OpenAI. Avoid sending secrets. **Disconnect** stops the session and disables dynamic speech.
- **Title bar** — The Codex voice indicator shows the local voice connection. Standby means the app can reconnect on demand. A voice preview alone leaves notifications disconnected. The indicator cannot verify that Codex has loaded the project instructions.
- **Menu bar** — Closing the window keeps the service running. Use the **SV** menu to reopen settings or quit. For reliable hidden-window playback use macOS 14 or later.
- **Window** — Drag any non-interactive area to move the fixed-size window. It uses Liquid Glass on macOS 26 or later and a native translucent material on earlier systems. Reduce Transparency keeps the background opaque.

Run these commands from the project directory or use the executable in the app at `Contents/Resources/voice/skydive-voice`. Point your completion workflow at the executable. There is no automatic Skydive hook.

```sh
./skydive-voice status
./skydive-voice speak "Build succeeded."
./skydive-voice show --text "Display only"
```

The local CLI uses a private Unix socket. Speech waits for playback, returns a nonzero exit code on failure and rejects overlapping voice commands as busy. A failure after sending may still incur charges. The CLI never reads the API key. If you saved a recording in an earlier version, `./skydive-voice play complete` still plays it offline from `~/Library/Application Support/SkydiveVoice/complete.wav`. Removing a key leaves the recording intact.

For streamed speech, `played` means the app detected audio and waited for local silence after [the server finished sending audio](https://developers.openai.com/api/reference/resources/realtime/server-events/#output_audio_buffer.stopped). It cannot verify every word or whether the speakers were audible. A silent stream fails without retrying.

## Codex task summaries on macOS

1. Click **Set up Codex** → **Copy prompt** and paste it into a local Codex chat for the intended project. The prompt follows the interface language. If clipboard access fails, select the preview and press **⌘C**. Copying changes no files and makes no requests.
2. Review the proposed [AGENTS.md instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) and add them once to the project's instructions. This repository already includes an example. Keep existing rules. If you previously enabled a separate completion notification, disable it yourself to prevent duplicates.
3. Start a new local chat in that project. On the same Mac, open Skydive Voice in /Applications, save your key yourself and click **Connect**. Authorize spoken summaries for the intended tasks. The installed app must stay running. A browser, Dev or Mock instance cannot receive this command.
4. Start a substantive task yourself. Before replying, Codex can check `status` and, when `speech` is `enabled`, use `speak` once with a short outcome in your language. A verified result or blocker is useful. Questions, updates and sensitive details should stay silent.

These instructions are best effort. The agent may skip them or lack permission to reach the local app. No event registration is required. Summaries can appear in command arguments and are sent to OpenAI for speech, which may incur charges. Reconnecting may send the saved API key to OpenAI. Avoid confidential content. A failed request may still cost money. Do not retry automatically.

Click **Disconnect** to pause notifications. To remove the integration, delete only the Skydive Voice section from your project instructions and start a new chat.

## API usage

On **Save**, the local service checks the key with [Retrieve model](https://developers.openai.com/api/reference/resources/models/methods/retrieve) for the configured Realtime model. This requires permission to read model metadata. A failed check leaves the previous key intact. No speech is generated during validation. A successful check does not guarantee quota or Realtime call access.

Each preview or dynamic utterance requests one billable response using [gpt-realtime-2.1-mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini), WebRTC and text input only. No microphone, shared conversation history or automatic replay of failed requests. Desktop previews reuse the same voice connection for two idle minutes. With CLI speech enabled, the connection stays available until disconnected, interrupted or retired at 58 minutes. A voice change, idle disconnect or expiry opens a fresh session on the next request. See [Realtime session limits](https://developers.openai.com/api/docs/guides/realtime-conversations), [pricing](https://developers.openai.com/api/docs/pricing) and [deprecations](https://developers.openai.com/api/docs/deprecations). Generated speech can change or omit words. API billing and model access are required.

## Run from source

The application lives under `src/`. The Python service in `backend/` serves the UI in `frontend/`. The notification client lives in `cli/`, and `desktop/` contains the Tauri project and its minimal shell page. The desktop development app reads live sources. Builds copy only the required service, client and UI files into `Contents/Resources/voice/`.

Run the commands below from the repository root. The `server.py` and `skydive-voice` links point to the source entry points.

Requires macOS 12.3+ and a working `/usr/bin/python3` (Xcode Command Line Tools). Run `/usr/bin/python3 -B server.py` and open the printed loopback URL. **Save** stores the development key in macOS Keychain separately from the desktop app. Reopen the same browser profile, host and port to reuse it. The browser stores a random identifier, never the API key. Use **Remove** before clearing site data or switching ports. If the identifier is lost, delete the old `com.szhjia.skydive-voice.web` entry in Keychain Access.

Use `--mock` to play a local test tone without calling OpenAI. Mock mode never accesses Keychain. Its Save button is session-only and changing voices does not change the sound.

Desktop builds require the Swift and Clang command line tools, Rust, Cargo Tauri CLI v2 and cached crate sources. From the repository root, run either command with pnpm. Both use the installed Cargo CLI and prepare the app resources without downloading dependencies.

```sh
pnpm tauri dev
pnpm tauri build
```

**Skydive Voice Dev** uses a separate Keychain entry and notification directory. To check the development app, run `./skydive-voice --runtime-dir "$HOME/Library/Application Support/SkydiveVoiceDev" status`. Quit the dev app before starting another instance. Development uses real OpenAI requests when you save a key or generate speech.

`pnpm tauri build` creates a locally signed app at `.build/target/release/bundle/macos/Skydive Voice.app`. It does not install the app. The Python entry points also work without pnpm.

```sh
/usr/bin/python3 -B scripts/build-desktop.py --mock-app
/usr/bin/python3 -B scripts/build-desktop.py
```

The default build is locally signed. Use `--sign "Developer ID Application: …"` with your own signing identity for a timestamped release build. Notarization is separate.

## Offline checks

```sh
pnpm test
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py' -v
/usr/bin/python3 -B scripts/build-desktop.py --test
```

To test remote audio without an API key, run `/usr/bin/python3 -B tests/integration/run-loopback.py` and open the printed URL. Click **Test voice** to send a 523 Hz tone between two local WebRTC peers. The preview should detect a signal, play once and return to idle. Only this fixture substitutes loopback for local mDNS candidates.

Use the separate Mock app with `./skydive-voice --mock` for local checks. Offline tones cannot verify the real voice, model access, pronunciation or network.

## GitHub star history

[![GitHub star history for szhjia/skydive-voice](https://api.star-history.com/svg?repos=szhjia/skydive-voice&type=Date)](https://www.star-history.com/#szhjia/skydive-voice&Date)

[MIT License](LICENSE)
