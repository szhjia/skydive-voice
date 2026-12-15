# Skydive Voice

- Work only in this independent project. Keep docs in English. Do not change Skydive, install dependencies, change system settings, commit or publish without explicit user instructions.
- Never initiate real OpenAI calls. Only the user enters their own key and starts generation. Never inspect credentials or put keys in files, logs, URLs, arguments, chat or screenshots. Only explicit desktop Save and Remove may change the app's Keychain item. Browser keys stay in page memory.
- Keep one personal click per Realtime call and one response. No microphone, probing, automatic synthesis, retries, persistent connections or fallbacks. Check official model and deprecation docs before changing the model. Keep usage, pricing, limitations and sources in README.
- Local notifications support only status, list, display-only text and offline playback of the fixed complete slot. Preserve same-user Unix socket permissions (0700 directory, 0600 socket). Save only validated WAV audio on an explicit click. No arbitrary execution, OS hooks or autostart.
- Keep English as fallback and update all four locales together.
- Implement first, then write unit and integration tests. Run checks together, fix failures in batches and rerun affected checks. Never weaken tests.
- Use fake credentials and mocked HTTPS. Verify browsers only with `server.py --mock` and native behavior only with the separate offline-mock app and runtime. Mock tones cannot validate real models, access, network or pronunciation.

```sh
node --test tests/*.test.mjs
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py' -v
/usr/bin/python3 -B scripts/build-desktop.py --test
/usr/bin/python3 -B scripts/build-desktop.py --mock-app
```
