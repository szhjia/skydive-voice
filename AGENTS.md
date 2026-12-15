# Skydive Voice

- Keep this project independent, docs in English and all four UI languages in sync. English is the fallback.
- The macOS menu bar app may reuse Realtime connections and speak local requests while enabled. Keep cached playback offline and show display-only. Use a private same-user socket (0700 directory, 0600 socket). No microphone, shell commands from clients, OS hooks or automatic retries of billable requests.
- Only the user enters keys. Use separate macOS Keychain entries for the desktop app and local development web profiles. Write or remove keys only on explicit Save/Remove. Never store API keys in browser storage or send stored keys back to the page. Agents must use mocks only, including the offline-mock native app. Never call OpenAI during verification.
- Implement, add unit and integration tests, then run checks together. Fix failures in batches. Keep usage, costs and model sources in README.
- Ask before installing dependencies, changing system settings, committing or publishing unless already authorized.
