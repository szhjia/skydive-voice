# Skydive Voice

A macOS companion for Skydive. Choose one of ten AI voices and save a short task-completion alert for offline playback. Skydive's built-in speech stays unchanged.

## Use

1. Open **Skydive Voice**, enter your own OpenAI API key and click **Save**. The desktop app uses macOS Keychain. **Remove** deletes its entry.
2. Choose a voice and click **Test voice** to hear “Hi, I’m your Skydive voice assistant.” The interface and samples follow the preferred language on macOS. Choose English, Chinese, Japanese or Korean in the menu. English is the fallback.
3. Click **Test alert** to hear the completion message, then **Use for notifications** to replace the saved recording.
4. While the app is open, run the following command from your completion workflow. The app does not install a Skydive hook.

```sh
/usr/bin/python3 -B voice-notify.py play complete
```

The local CLI also supports `status`, `list` and `show --text "Done"` (display only). It cannot synthesize speech or read your key. Preview audio lives in memory. The saved WAV persists separately in `~/Library/Application Support/SkydiveVoice/complete.wav`, even after you remove the key.

## API usage

Each new preview makes one billable [OpenAI Realtime](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) call using `gpt-realtime-2.1-mini`, WebRTC and text input only. No microphone or automatic retries. Generated speech can change or omit words, so listen before saving. Cached playback is offline. Check [API pricing](https://developers.openai.com/api/docs/pricing) and [deprecations](https://developers.openai.com/api/docs/deprecations). API billing and model access are required.

## Run from source

Requires macOS 12.3+ and a working `/usr/bin/python3` (Xcode Command Line Tools). The browser preview keeps the key only in page memory. Run `/usr/bin/python3 -B server.py` and open the printed loopback URL. Add `--mock` for an offline tone.

Desktop builds require Rust, Tauri CLI v2 and cached crate sources. The offline script uses the local Cargo registry and prints the app path.

```sh
/usr/bin/python3 -B scripts/build-desktop.py --mock-app
/usr/bin/python3 -B scripts/build-desktop.py
```

The default build is locally signed. Use `--sign "Developer ID Application: …"` with your own signing identity for a timestamped release build. Notarization is separate.

[MIT License](LICENSE)
