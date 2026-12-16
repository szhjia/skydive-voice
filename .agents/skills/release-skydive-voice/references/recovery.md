# Resume or repair an existing release

Use the same repository, version, SHA and output directory as [the release workflow](../SKILL.md). Reconstruct the shell variables from that workflow. Never rebuild just to resume a completed stage. Do not move an existing tag.

## Apple review

First look under `dist/releases/<tag>/` for the original commit directory. A missing receipt under the current HEAD does not prove a previous upload failed. Check any archived evidence from earlier tooling, including `dist/notary-<tag>/`. Resume only against the matching source commit. Avoid checking out over user changes.

- `submitted/$zip` is the original signed upload. `submission.json` records its SHA-256, code directory hash, commit, Keychain alias and submission ID. Keep this directory private. An ID means Apple received a submission. Resume with `finish` after a timeout. A failed network call does not justify another upload.
- A receipt without an ID indicates an uncertain upload. Use the same profile name with `xcrun notarytool history --keychain-profile "$profile" --output-format json`. Filter locally by archive name and time. Inspect the candidate via `notarytool info` and the completed log via `xcrun notarytool log "$id" --keychain-profile "$profile"`. Restore the ID only when the job, archive SHA-256 and executable hash match. If there is no confirmed upload, preserve the receipt and resolve uncertainty before any new submission.
- On rejection, read the issues in the Apple log. Stop public distribution. Fix the cause and create a fresh candidate with distinct evidence. For an interrupted stapling or packaging operation, retain the original input and receipt, move aside only the proven incomplete output pair and rerun `finish`.
- For an existing release lacking a ticket, use its exact original Developer ID signed ZIP. Verify the tag commit, GitHub asset digest and checksum first. Place a copy under `$out/submitted/$zip` in a fresh release directory. Run `submit`, `finish` and `verify`. The helper checks the signature, resource allowlist and version before upload. If Apple already accepted this input, recover its receipt and log instead. Legacy Apple JSON alone lacks the helper’s commit, profile and digest fields. Reconstruct a private `submission.json` with `id`, `commit`, `profile`, `sha256` and `cdhash` only from confirmed evidence. Never infer the submission from a version string alone. Avoid any source or version change for a ticket-only repair.

## GitHub interruptions

Read back local and remote tag targets, `gh release view`, drafts and assets before retrying any command. If the tag already matches, skip creation. Push only missing authorized refs. For a draft, verify the owner, target, notes and uploaded files before completing it. If the public pair already matches, run `download` and skip publication. A stale CDN response warrants a later read, never another upload.

## Replace published attachments only when requested

Use the exact tag's mutable, stable release. Record release ID, notes, asset IDs, names and digests in the ignored release directory. Download and verify the old pair first, in a **separate** directory. Preserve other assets. Stop on an immutable release, any conflict, or an unverified original. Avoid `--clobber`, which deletes before uploading.

1. Fetch the original release metadata once before either upload. Stage both new files under unused temporary names. Capture the two new IDs. For each expected filename `$file` (ZIP, then checksum) use the release's numeric ID and GitHub's upload host. Use `application/zip` and `text/plain` respectively.
   ```sh
   gh api "repos/$repo/releases/tags/$tag" > "$out/original-release.json"
   gh api "https://uploads.github.com/repos/$repo/releases/$release_id/assets?name=notarized-$file" -X POST -H "Content-Type: $mime" --input "$out/$file"
   ```
2. Set `release_id` from the original response and `old_id` and `new_id` from the original and upload responses for each individual file. Compare GitHub's `state` and `digest` with each local file. Re-read the release and match old and staged IDs and digests before switching. For each filename rename the old asset to an unused backup name, then assign the original name to the staged one.
   ```sh
   gh api "repos/$repo/releases/assets/$old_id" -X PATCH -f "name=previous-$file"
   gh api "repos/$repo/releases/assets/$new_id" -X PATCH -f "name=$file"
   ```
3. On error, inspect actual names and IDs. Restore the old pair and notes if activation or public checks fail. First move this attempt's new assets off the canonical names. Never rename or remove unrelated assets. Keep both pairs if ownership is uncertain.
4. Update notes with `gh release edit "$tag" --repo "$repo" --notes-file "$out/notes.md"`, preserving other changes. Identify the new checksum and remove stale warnings only after notarization succeeds. Verify canonical public URLs with `download`. Recheck the release ID, notes, tag and new digests. Only then remove the two superseded backups by individually verified old IDs using `gh api "repos/$repo/releases/assets/$old_id" -X DELETE`. Confirm final assets again.

## Installation

For an identical signed binary missing only the ticket, compare the downloaded notarized app with the installed bundle. Confirm the same bundle ID, team, version, CDHash and byte-identical contents except `Contents/CodeResources`. With installation authorization, `xcrun stapler staple "/Applications/Skydive Voice.app"` can update it in place. Recheck `stapler validate`, strict code signing, `spctl --assess --type execute -vv` and a recursive byte comparison against the downloaded app. Otherwise use `install`. Preserve any failed staging directory for diagnosis. Do not change quarantine or Gatekeeper settings.
