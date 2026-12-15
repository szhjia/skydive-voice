# Skydive Voice

- Keep this project independent, docs in English and all four UI languages in sync. English is the fallback.
- The macOS menu bar app may reuse Realtime connections and speak local requests while enabled. Keep cached playback offline and show display-only. Use a private same-user socket (0700 directory, 0600 socket). No microphone, shell commands from clients, OS hooks or automatic retries of billable requests.
- Only the user enters keys. Keep desktop, development and browser keys in separate macOS Keychain entries. Write or remove keys only on explicit Save/Remove. Never read keys for debugging, log them, store them in browser storage or return them to the page.
- Use mocks by default. Live OpenAI tests are allowed when the user authorizes them. Stay within the approved text and call count. Never retry a billable request automatically.
- Implement, add unit and integration tests, then run checks together. Fix failures in batches. Keep usage, costs and model sources in README.
- Ask before installing dependencies, changing system settings, committing or publishing unless already authorized.

## Skydive Voice notifications

- For authorized local macOS tasks, only the main agent should announce the outcome just before its final reply. Respect the user's scope and call limit. Skip setup, casual chat, questions, progress updates, offline-only work and requests for silence.
- Use one natural sentence under 15 seconds in the user's language. State the actual outcome, verified test counts or a blocker. Never claim unverified success. Exclude secrets, personal data, paths, code, logs, private details and verbatim conversation. Skip speech if a safe summary is unavailable.
- Use only `/Applications/Skydive Voice.app/Contents/Resources/voice/skydive-voice`. Check `status` locally. Only when `speech` is `enabled`, call `speak` at most once per task with the summary as one literal argument. Never evaluate summary text as shell code. If unavailable, busy, denied or unsuccessful, continue without retrying.
- Do not start the app, connect it, read credentials or change settings. The user controls Connect and Disconnect. Speech sends the summary to OpenAI and may incur charges. Reconnection may send the saved API key to OpenAI.
