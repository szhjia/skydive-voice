---
name: release-skydive-voice
description: Build, sign, notarize, publish, verify or locally install a Skydive Voice macOS release. Use for a new GitHub release, resuming Apple review, or repairing existing release assets. Routine development builds and code review use the normal project workflow.
---

# Release Skydive Voice

Use the repository root on macOS arm64. Run only the stages requested. A full release includes the signed build, Apple notarization and a verified GitHub Release. Include local installation when requested. Respect the user's existing authorization for version changes, commits, tag creation, pushes, publication, attachment replacement and installation. A check or a build alone makes no public changes. Keep all release notes in English.

## Check the workspace

```sh
tool=.agents/skills/release-skydive-voice/scripts/release.py
/usr/bin/python3 -B "$tool" inspect
git status --short --branch -uall
git worktree list
git log -1 --oneline
```

Stop here for local inspection. In a release task also check the fetch and push destinations and the current remote state.

```sh
git ls-remote origin refs/heads/main 'refs/tags/*'
gh release list -R szhjia/skydive-voice --limit 10
```

- A dry run ends before mutations. For an existing trusted local package use `verify --archive <zip>` with the adjacent `.sha256` file. This checks the extracted bundle and starts only an isolated mock service.
- Keep the user's version. For a new stable release without a specified version, use the next unused patch after checking source, tags and GitHub. A prepared but unpublished version can be used as is. An existing tag must resolve to the intended commit. For the same version, existing assets, interruption or review failure, follow [recovery](references/recovery.md).
- Use existing pnpm, Node, Python, Swift, Clang, Rust, cached crates, cargo-tauri v2, Xcode tools and authenticated `gh`. Resolve tool or sandbox failures before publishing. Do not install dependencies or change security settings implicitly.
## Local signing settings

Set `SKYDIVE_TEAM_ID` to the expected Apple team ID and `NOTARY_KEYCHAIN_PROFILE` to the saved notarytool profile name. Use environment variables or one plain `NAME=value` line per setting in the ignored `.env.skydive-release` file. Keep that file private and never source it. The helper selects the team's valid Developer ID Application certificate. If several match, set `SKYDIVE_SIGN_IDENTITY` in the environment to the intended fingerprint.

Use the saved profile through `notarytool`. If none is available, let the user configure it privately. Never collect passwords, export private keys, dump Keychain contents or include local identifiers in release notes.

## Prepare the commit

Synchronize `package.json`, `src/desktop/tauri.conf.json`, `src/desktop/Cargo.toml` and only the `skydive-voice` package in `src/desktop/Cargo.lock`. Inspect staged, unstaged and untracked files. Preserve unrelated work. Stage explicit paths and review the entire staged diff. Exclude local settings, certificates, Keychain aliases, signing identifiers, receipts and logs. Check the outgoing commit range for secrets before pushing. If Gitleaks is available, use `gitleaks git --staged --redact` and `gitleaks git --redact --log-opts="origin/main..HEAD"`. Resolve any findings before continuing. Run these checks on the final candidate, collect all failures and fix in batches.

```sh
git diff --check
git diff --cached --check
pnpm test
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py' -v
pnpm desktop:test
```

Require successful test discovery, no failed checks and no unexplained skips. Sandboxed `iconutil` can reject a valid icon set and `stapler` can report a missing application with `kLSDataUnavailableErr`. Check the actual files, then rerun the affected local check in the approved environment. Never repeat a submission to diagnose a local validation error. Commit only authorized paths. Confirm clean `main`, the intended SHA and fast-forward ancestry against the current remote. If the release commit already exists, verify that exact commit. Recheck the head before each external change. Run each command separately and stop at a failed stage.

## Build, notarize and validate

```sh
/usr/bin/python3 -B "$tool" inspect
/usr/bin/python3 -B "$tool" build
/usr/bin/python3 -B "$tool" submit
/usr/bin/python3 -B "$tool" finish
/usr/bin/python3 -B "$tool" verify
```

`build` runs the repository's release builder with `--sign`. Tauri's initial `--no-sign` flag is expected. The wrapper signs with hardened runtime and Apple timestamp. Plain `pnpm tauri build` produces an ad-hoc build. Keep that out of releases.

`submit` claims the input before contacting Apple. `finish` waits for that ID, matches the Apple log to the submitted ZIP and executable, staples a copy, repacks it and generates the **new** checksum. It is safe to resume waiting. Inspect any reported issues. Require strict signing, ticket, Gatekeeper, architecture, identifier, version, resource and mock CLI checks on the extracted final archive. Use only the final pair from the directory printed by `inspect`. Keep receipts, logs and the unstapled input private.

## Publish a new stable version

After successful verification, set the following variables again if the shell changed. Confirm the release SHA matches the tested commit, the branch is `main`, and there is no conflicting local or remote tag or release. Distinguish a verified missing release from authentication or network errors.

```sh
repo=szhjia/skydive-voice
version=$(node -p "require('./package.json').version")
tag="v$version"
sha=$(git rev-parse HEAD)
out="dist/releases/$tag/$sha"
zip="Skydive-Voice-$version-macos-arm64.zip"
```

Write `$out/notes.md` from the actual changes. Include Apple Silicon, the configured minimum macOS version, the system Python requirement, signing and notarization, the checksum command, verified test counts and a version-pinned README link. Omit internal paths, credentials, submission details and private configuration. Verify that both origin URLs point to `szhjia/skydive-voice`. For a fresh tag use the following sequence when authorized.

```sh
git tag -a "$tag" "$sha" -m "Skydive Voice $tag"
git push --atomic origin refs/heads/main:refs/heads/main "refs/tags/$tag:refs/tags/$tag"
git ls-remote origin refs/heads/main "refs/tags/$tag" "refs/tags/$tag^{}"
```

Confirm the remote branch and peeled tag point to `$sha`. Never force push. Recheck the local pair immediately before uploading. Publish the two explicit files only.

```sh
/usr/bin/python3 -B "$tool" verify
gh release create "$tag" "$out/$zip" "$out/$zip.sha256" --repo "$repo" --verify-tag --title "Skydive Voice $tag" --notes-file "$out/notes.md" --latest
/usr/bin/python3 -B "$tool" download
gh api "repos/$repo/releases/latest" --jq '{tag_name,html_url,assets:[.assets[]|{name,state,digest}]}'
```

Require the expected latest tag, release notes and two uploaded assets. `download` checks the tag, GitHub digests, both public links, the local pair when available, ticket and runtime. A successful upload alone is insufficient.

## Local update and handoff

Check for an existing process with `pgrep -fl "^/Applications/Skydive Voice.app/Contents/MacOS/"` before installing. When authorized, run `/usr/bin/python3 -B "$tool" install`. It downloads and verifies the public pair again, stages it under `/Applications`, checks the existing identity, swaps atomically and rolls back if verification fails. The previous bundle is removed only after successful checks. Preserve data, preferences, connections and running sessions. Never restart or connect the app automatically. Report separately whether an old process remains running.

Report the exact version, commit, tag, release link, SHA-256, verification results and actual installation state. Distinguish pending review, partial publication, installed files and the running version. Respect the repository notification policy.
