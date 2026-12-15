# Skydive Voice

A macOS menu bar companion for Skydive. Play a saved task-completion alert offline or speak custom messages over a shared OpenAI Realtime connection. Skydive's built-in speech stays unchanged.

## Use

Open **Skydive Voice**, enter your OpenAI API key and click **Save**. The desktop app stores the key in macOS Keychain. **Remove** deletes the entry. Choose a voice to save it as the default. The interface and samples follow macOS language preferences, with English, Chinese, Japanese and Korean available.

- **Fixed alert** — Click **Test voice**, **Test alert**, then **Use for notifications**. This replaces the local recording. `play complete` works without an API key or network.
- **Dynamic speech** — Click **Connect** once to enable local speech for this run. Any process running under your macOS user can then submit billable text to OpenAI. Avoid sending secrets. **Disconnect** stops the session and disables dynamic speech.
- **Menu bar** — Closing the window keeps the service running. Use the **SV** menu to reopen settings or quit. For reliable hidden-window playback use macOS 14 or later.
- **Window** — Drag any non-interactive area to move the fixed-size window. It uses Liquid Glass on macOS 26 or later and a native translucent material on earlier systems. Reduce Transparency keeps the background opaque.

Run these commands from the project directory or use the executable in the app at `Contents/Resources/voice/skydive-voice`. Point your completion workflow at the executable. There is no automatic Skydive hook.

```sh
./skydive-voice status
./skydive-voice play complete
./skydive-voice speak "Build succeeded."
./skydive-voice show --text "Display only"
```

The local CLI uses a private Unix socket. Speech waits for playback, returns a nonzero exit code on failure and rejects overlapping voice commands as busy. A failure after sending may still incur charges. The CLI never reads the API key. Only the fixed WAV persists in `~/Library/Application Support/SkydiveVoice/complete.wav` alongside a separate voice preference. Removing a key leaves the recording intact.

## API usage

Each preview or dynamic utterance requests one billable response using [gpt-realtime-2.1-mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini), WebRTC and text input only. No microphone, shared conversation history or automatic replay of failed requests. Desktop previews reuse the same voice connection for two idle minutes. With CLI speech enabled, the connection stays available until disconnected, interrupted or retired at 58 minutes. A voice change, idle disconnect or expiry opens a fresh session on the next request. See [Realtime session limits](https://developers.openai.com/api/docs/guides/realtime-conversations), [pricing](https://developers.openai.com/api/docs/pricing) and [deprecations](https://developers.openai.com/api/docs/deprecations). Generated speech can change or omit words. API billing and model access are required.

## Run from source

Requires macOS 12.3+ and a working `/usr/bin/python3` (Xcode Command Line Tools). The browser preview keeps the key only in page memory. Run `/usr/bin/python3 -B server.py` and open the printed loopback URL. Add `--mock` for an offline tone.

Desktop builds require the Swift and Clang command line tools, Rust, Tauri CLI v2 and cached crate sources. The offline script uses the local Cargo registry and prints the app path.

```sh
/usr/bin/python3 -B scripts/build-desktop.py --mock-app
/usr/bin/python3 -B scripts/build-desktop.py
```

The default build is locally signed. Use `--sign "Developer ID Application: …"` with your own signing identity for a timestamped release build. Notarization is separate.

## Offline checks

```sh
node --test tests/*.test.mjs
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py' -v
/usr/bin/python3 -B scripts/build-desktop.py --test
```

Use the separate Mock app with `./skydive-voice --mock` for local checks. Offline tones cannot verify the real voice, model access, pronunciation or network.

[MIT License](LICENSE)
