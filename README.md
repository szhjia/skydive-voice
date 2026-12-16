# Skydive Voice

Skydive Voice reads local notifications aloud through OpenAI Realtime. It runs in the macOS menu bar and leaves Skydive's built-in speech unchanged.

## Get started

1. Use a Mac with Apple Silicon, macOS 12.3 or later and a working `/usr/bin/python3` from Xcode Command Line Tools. Verify the ZIP against the release checksum, unzip it and move **Skydive Voice.app** to **Applications**.
2. Open the app, enter your OpenAI API key and click **Save**. Choose a voice and click **Test voice** to preview it. The app follows your macOS language settings for English, Chinese, Japanese or Korean.
3. Click **Connect** to enable speech for this session. **Disconnect** pauses notifications. Closing the window keeps the service running. Use the **SV** menu to reopen settings or quit.

**While connected, any process running as your macOS user can submit billable text.** Keep secrets out of messages and command arguments.

## Codex and the CLI

Click **Set up Codex** → **Copy prompt**. Paste it into a local Codex chat, review the proposed [AGENTS.md instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) and add them once to your project. Start a new chat and authorize spoken summaries. Keep the installed app running and connected. To remove the integration, delete only the Skydive Voice section.

You can also call the CLI directly. From a source checkout, use `./skydive-voice` instead of the installed path.

```sh
voice="/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice"
"$voice" status
"$voice" show --text "Display only"
"$voice" speak "Build succeeded."
```

`show` never speaks. `play complete` plays a previously saved clip offline. `speak` waits for playback and rejects overlapping requests. A `played` result confirms detected audio and subsequent silence, without guaranteeing every word was audible.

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
