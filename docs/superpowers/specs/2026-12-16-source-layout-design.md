# Skydive Voice source layout

## Goal

Keep application code under `src/` so contributors can find each runtime without sorting through root-level files. Preserve the existing user experience, commands and installed application paths.

## Approaches

- **A. One source tree (selected).** Move the Tauri project alongside the frontend, backend and CLI. This keeps all application code together and requires explicit Tauri project paths in the build scripts.
- **B. Keep `src-tauri/` at the root.** This reduces build script changes but leaves two top-level source trees.

## Layout

| Directory | Contents |
| --- | --- |
| `src/frontend/` | Browser and desktop UI, JavaScript modules, translations, CSS and SVG |
| `src/backend/` | Python HTTP server, notification service, live speech and browser Keychain adapter |
| `src/cli/` | Python notification client, sharing the existing backend socket client |
| `src/desktop/` | Tauri project, Cargo files, Rust and Objective-C sources, and the minimal Tauri placeholder in `shell/` |
| `tests/{frontend,backend,integration}/` | JavaScript tests, Python unit tests and cross-process, packaging and loopback checks |
| `scripts/` | Build, resource staging and icon generation tools |

## Compatibility

- Keep `./skydive-voice`, `start.command` and existing pnpm commands at the root. Preserve the documented `python3 -B server.py` invocation with a relative symlink to `src/backend/server.py`. Keep one implementation per entry point.
- Run Tauri from `src/desktop/` and point Cargo at its manifest. Update icon paths, generated-file exclusions, test discovery and the English README. Keep build outputs in their current locations.
- In development, launch the source backend and serve only allowlisted files from `src/frontend/`. In the app, stage the same flat allowlist under `Contents/Resources/voice/`, including the executable CLI and excluding the browser Keychain adapter. Resolve paths independently of the caller's working directory. Keep Python isolation and the loopback fixture separate from production resources.

## Boundaries and verification

Keep all four UI languages, API behavior, Keychain separation, socket permissions and offline playback unchanged. Add no dependencies. Leave local media, historical notes, backups and installed apps untouched.

After updating the implementation and tests, run the Node, Python and Rust suites together with offline packaging checks. Verify source and bundled mock startup, static asset access and denial, CLI communication, socket cleanup, bundle contents and signature. Use temporary runtimes and mocks only. No live OpenAI requests, installation or publishing.
