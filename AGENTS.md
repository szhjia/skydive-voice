# Skydive Voice

## Development

- Keep the project independent. Write documentation and project skills in English. Keep all four UI languages in sync, with English as the fallback.
- Implement the change, add unit and integration tests, then run checks together. Fix failures in batches. Document API usage, costs and model sources in the README.
- Use mocks by default. Run live OpenAI tests only with the user's authorization. Stay within the approved text and call count. Never retry a billable request automatically.
- Ask before installing dependencies, changing system settings, committing or publishing unless the user has already authorized the action.

## Runtime and credentials

- The macOS menu bar app may reuse Realtime connections and speak local requests while enabled. Keep cached playback offline and `show` display-only.
- Use a private Unix socket for the same macOS user. Set the directory mode to `0700` and the socket mode to `0600`. Do not use the microphone, accept shell commands from clients or install OS hooks.
- Only the user enters API keys. Keep desktop, development and browser keys in separate macOS Keychain entries. Write or delete keys only on explicit **Save** or **Remove**. Never read keys for debugging, log them, store them in browser storage or return them to the page.

## Releases

- Use [release-skydive-voice](.agents/skills/release-skydive-voice/SKILL.md) for macOS release builds, Apple notarization, GitHub releases and local release installs. Perform only the requested stages.
- Before committing or pushing, check the staged files and outgoing commits for secrets. Keep local signing settings, credentials, certificates and notarization receipts out of Git.

## Skydive Voice notifications

- For authorized local macOS tasks, only the main agent should announce the outcome just before its final reply. Respect the user's scope and call limit. Skip setup, casual chat, questions, progress updates, offline-only work and requests for silence.
- Use one natural sentence under 15 seconds in the user's language. State the actual outcome, verified test counts or a blocker. Never claim unverified success. Exclude secrets, personal data, paths, code, logs, private details and verbatim conversation. Skip speech if a safe summary is unavailable.
- Use only `/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice`. Check `status` locally. Only when `speech` is `enabled`, call `speak` at most once per task with the summary as one literal argument. Never evaluate summary text as shell code. If unavailable, busy, denied or unsuccessful, continue without retrying.
- Do not start the app, connect it, read credentials or change settings. The user controls Connect and Disconnect. Speech sends the summary to OpenAI and may incur charges. Reconnection may send the saved API key to OpenAI.
