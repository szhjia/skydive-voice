# Skydive Voice

Skydive Voice reads local notifications aloud through OpenAI Realtime. It runs in the macOS menu bar and leaves Skydive's built-in speech unchanged.

## Get started

1. Use a Mac with Apple Silicon, macOS 12.3 or later and a working `/usr/bin/python3` from Xcode Command Line Tools. Verify the ZIP against the release checksum, unzip it and move **Skydive Voice.app** to **Applications**.
2. Open the app, enter your OpenAI API key and click **Save**. Choose a voice and click **Test voice** to preview it. The app follows your macOS language settings for English, Chinese, Japanese or Korean.
3. Click **Connect** to enable speech for this session. **Disconnect** pauses notifications. Closing the window keeps the service running. Use the **SV** menu to reopen settings or quit.

**While connected, any process running as your macOS user can submit billable text.** Keep secrets out of messages and command arguments.

## Codex and the CLI

Click **Set up Codex** → **Copy prompt**. Paste it into a local Codex chat and review the proposed [AGENTS.md instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md). Replace any previous Skydive Voice section, especially older rules that skip all questions. Start a new local chat and authorize reminders and results within your call budget. Keep the installed app running and connected. To remove the integration, delete only the Skydive Voice section.

The main agent can give one short reminder when it needs a decision or missing information to proceed. It leaves the choices in the original chat. Progress, optional follow-ups and tool approvals stay silent. A pause for input does not count as a completed task. Each reminder, requested reading and final summary can cost a separate response.

These instructions are best effort. The app receives explicit CLI calls. It does not monitor chats, punctuation or idle time. Codex [external notifications](https://learn.chatgpt.com/docs/config-file/config-advanced#notifications) cover turn completion. Structured input requests exist on [App Server](https://learn.chatgpt.com/docs/app-server#toolrequestuserinput) connections. This integration does not subscribe to them or install hooks.

You can also call the CLI directly. From a source checkout, use `./skydive-voice` instead of the installed path.

```sh
voice="/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice"
"$voice" status
"$voice" show --text "Display only"
"$voice" speak "Build succeeded."
```

`show` never speaks. `play complete` plays a previously saved clip offline. `speak` waits for playback and rejects overlapping requests. A `played` result confirms detected audio and subsequent silence, without guaranteeing every word was audible.

For a required question, check `status` first. Skip unless `speech` is `enabled`. When `question_dedup` is true, use `speak --question "Which layout should I use?"`. Otherwise use plain `speak` once for compatibility. Never fall back after an attempted call. The flag requires a Codex-provided `CODEX_THREAD_ID`. The CLI hashes that ID with the whitespace-normalized reminder locally. The running service keeps up to 128 digests in memory for 120 seconds, including failed attempts. A repeat returns `duplicate_question` without another request. Reworded reminders can bypass the check and identical new questions in that window can be suppressed. Neither the ID nor the digest goes to the speech model.

### Read options on demand

If the Skydive assistant has permission to run local commands on this Mac, ask it to read specific, non-sensitive options from the original conversation. It must have the actual text and order. If the question is ambiguous, ask for clarification. Check `status` and, only with speech enabled and the user's permission, run plain `speak` once with all the options in one literal argument. For example, use `"$voice" speak -- 'A. Keep the layout. B. Change the spacing. C. Start over.'`. Pass dynamic text as one argument without shell evaluation. Without local command access, the assistant cannot invoke this CLI directly. Voice has no microphone, option lookup or answer channel. The assistant and user handle the decision in the original conversation.

During **Test voice** and live `speak` playback, the greeting becomes a single line of captions. The bars show recent Web Audio signal levels. Captions use the streamed transcript when available and the requested text otherwise. They start on detected sound and advance at an estimated reading rate on the local audio clock. Pauses hold the text and the quiet tail can reveal remaining words. There are no word timestamps in this playback path, so captions can lead or lag the sound. Stopping or finishing restores the greeting. Captions add no API calls or recordings.

## Privacy and costs

**Save** [checks model access](https://developers.openai.com/api/reference/resources/models/methods/retrieve) before storing the key in macOS Keychain. A failed check preserves the previous key. **Remove** deletes the saved key. Desktop, Dev and browser keys are separate. The browser stores only a profile identifier.

Each preview or spoken message requests one billable [gpt-realtime-2.1-mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) response. The app sends text over WebRTC without microphone input. Reconnecting may send the saved key to OpenAI. Failed requests may incur charges and are never retried automatically. See [pricing](https://developers.openai.com/api/docs/pricing) and [session limits](https://developers.openai.com/api/docs/guides/realtime-conversations).

## Development

Run from the repository root. Open the printed URL to test with a local tone and no Keychain or OpenAI access.

```sh
/usr/bin/python3 -B server.py --mock
```

Desktop development requires pnpm, Swift, Clang, Rust, Cargo Tauri CLI v2 and cached crates. Use `pnpm tauri dev` for development and `pnpm tauri build` for a locally signed app. Dev can make billable requests.

Run the offline checks with Node.js and the desktop tools installed.

```sh
pnpm test
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py' -v
pnpm desktop:test
```

## Star History

![GitHub stars for Skydive Voice over time](https://api.star-history.com/svg?repos=szhjia/skydive-voice&type=Date)

## MIT License

Copyright (c) 2026 Skydive Voice contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
