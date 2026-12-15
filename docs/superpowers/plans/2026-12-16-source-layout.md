# Source Layout Implementation Plan

> Follow the repository's backend sequence for this single migration. Complete the implementation, update unit and integration tests, then verify in one round.

**Goal** — Put all product implementation under `src/` while retaining the root launchers and installed app paths.

**Architecture** — Use sibling frontend, backend, CLI and desktop directories during development. Stage explicit files by basename into the existing flat app resources directory.

**Tech Stack** — Python standard library, browser JavaScript, Node, Rust, Tauri, Objective-C and Swift.

**Spec** — [Source layout design](../specs/2026-12-16-source-layout-design.md)

## Global Constraints

Keep four locales, English fallback, offline playback, isolated Python launchers, private sockets and separate Keychain entries. Use mocks and installed tools only. Preserve local output locations and user files. No installation, commits or publishing.

## Review Focus

- A different working directory must not change the CLI or server module search path.
- The root server symlink must resolve the correct frontend.
- Tauri development must use live sources and the placeholder must remain separate.
- Only the 14 approved files may enter the staged directory. Reject unexpected files without deleting them.
- Both server layouts must expose the same public paths, never backend or fixture files.

## Task 1 — Migrate the source tree and its consumers

**Interfaces** — Keep the CLI arguments, HTTP routes and `Contents/Resources/voice/` filenames. Expose `stage_resources(target: Path)` in `scripts/prepare-desktop.py` for temporary bundle tests.

- [x] Move the web files into `src/frontend/`, Python service into `src/backend/` and notification client into `src/cli/`. Update static lookup, the root `server.py` link, `start.command` and `skydive-voice`.
- [x] Move the Tauri project to `src/desktop/` and placeholder to `shell/` within it. Update `src/main.rs`, `tauri.conf.json`, `scripts/{build-desktop.py,prepare-desktop.py,icons.swift}` and `.gitignore`. Keep Tauri's working directory at the manifest and the Cargo target at the repository's `.build/target`.
- [x] Update `package.json` and `README.md` for nested discovery and source commands.
- [x] Move JS tests to `tests/frontend/` and Python unit tests to `tests/backend/`. Pin the static allowlist and reject both old and new private paths.
- [x] Move process, HTTP, packaging and WebRTC fixtures to `tests/integration/`. Test source and staged startup from a temporary directory, CLI status, public assets, private paths, EOF cleanup, Tauri source paths, exact staged contents and unexpected-file rejection.
- [x] Run `pnpm test`, `/usr/bin/python3 -B -m unittest discover -s tests -v` and `pnpm desktop:test`. Expect all suites to pass with existing coverage retained.
- [x] Run `/usr/bin/python3 -B scripts/build-desktop.py --mock-app` and `pnpm tauri build`. Verify both signatures, resource contents, mock startup and loopback routing. Review the working tree for stray generated files and stale references.

## Verification

All 64 Node, 45 Python and 6 Rust tests passed. The local Mock and release bundles passed strict signature checks. Each contained exactly 14 expected files matching the sources byte for byte. The development service and both packaged services ran in mock mode with private pipes and temporary sockets. The checks covered CLI status, public and private HTTP routes, shutdown and socket removal. Both loopback fixture paths served the test module. No GUI session or live OpenAI request was used.
