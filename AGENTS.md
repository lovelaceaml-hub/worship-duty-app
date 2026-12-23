# LV Zion Worship Duty

Shared defaults: `~/.claude/INSTRUCTIONS.md`

## Design review

Use the shared `design-pass` workflow. Start with [the design lock](DESIGN-LOCK.md) for the correct app, current comparison, private feedback reader and layout checks. When asked to check design feedback, read the current synced decisions directly. Keep production and live member data out of the comparison.

## Verification

- `npm run check`: module imports, exports and actions.
- `npm test`: client logic, permissions and source-rules checks.
- `npm run test:browser`: real-browser flows against fake Firebase.
- `npm run build`: stamped Hosting files.
- For backend changes, run `npm run test:functions` and
  `npm_config_cache=/tmp/npm-cache npm run test:rules` as applicable.
- Use fake data for agent walkthroughs. Use real production member sign-ins and
  records when the requested work calls for it.

## Do not release before this is saved (December 23, 2026)

- Do not release this app (Hosting or backend) until `app/settings.dutyDefaults.Sermon` holds the
  current default in the live database. The default used to live in the code and no longer does, so
  a release without it leaves Opening Prayer empty in new services. The release is planned for
  Sunday, December 27, 2026, after the coordinator's go. Steps and undo: "Before releasing" in
  [docs/HANDOFF.md](docs/HANDOFF.md). Remove this section once the setting is saved and released.
- Names, roles and spellings come from the saved settings. Never put a member's name in this
  repository: tests and docs use made-up names.

## Technical notes and conventions

- Prefer a feature branch and carry merges and releases through when the request covers them.
  Pushing a code branch automatically publishes a temporary Hosting preview backed by real data,
  so inspect previews read-only.
- Because another app has Functions in this Firebase project, use the README's pinned release
  commands rather than bare `firebase deploy` or `--only functions`.
- The Google Sheet is the schedule master, updated through the documented server write-back path.
- Preserve `song-lib.js` and `song-seed.js` behavior, which the external Signal ingest depends on.
- Keep credentials in provider secret stores rather than code, logs, or docs.
- This repository is public. Keep the details of any open weakness out of pull requests, commits, comments
  and docs. Record them in the project's private register and describe the change in neutral words here.
- Preserve unrelated edits. Handle data deletion, account changes, and deployment within the scope
  of the request.
