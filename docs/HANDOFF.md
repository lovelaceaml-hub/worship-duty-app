# Handoff: LV Zion Worship Duty

Updated 2026-12-09. Release history lives in the pull requests and in git;
this page keeps only what is true now and what is still open. The deployed
Hosting commit is always in the
[live release record](https://lv-zion-duties.web.app/release.json); for
backend versions, see the
[Functions drift reports](https://github.com/lovelaceaml-hub/worship-duty-app/actions/workflows/functions-drift.yml).

## Live now

- The app at https://lv-zion-duties.web.app is `main` at `54edcaf` (PR #69),
  release `r1796823262167`, built 2026-12-09 13:34 UTC by GitHub "Firebase
  release" (run 48313660821, success). Live builds are writable; branch
  previews are draft-only (README, "Release").
- A hand-started Tests run (48312872256) on `93a70b8`, the same files as
  `54edcaf`, ran all five suites (module check, unit and rules, rules
  emulator, Cloud Functions, browser) and passed.
- PR #69 added: imports stay within their source dates, protected member
  sessions on shared devices, the last known schedule kept until Firestore
  confirms its snapshot, no duplicate saves of Fill's proposals (and
  results dropped after an account switch), concurrent song history edits
  preserved, and Presider writes scoped to the editor. The build ships only
  `.js` from `app/` and `.css` from `styles/`, and a custom `--out` folder
  may not overlap the source.
- Live since the 2026-11-18 release, before PR #69: one shared setup PIN for
  first sign-in and after a reset (PRs #62 to #64, secret
  `MEMBER_SETUP_PIN`), the Duty Assistant (README, "Duty Assistant"),
  Presider song planning in draft-only previews, Schedule search and
  navigation changes, and the PR #65 cleanup.

## Cloud Functions

- Functions are deployed from the Mac with `node scripts/deploy-functions.mjs`.
  "Firebase backend release" on GitHub has run 6 times and failed every
  time. The last real deploy attempt (2026-11-25, run 45716746571) signed in
  but was refused reading the secret `SONG_INGEST_TOKEN` (403,
  `secretmanager.secrets.get`). The keyless deploy account needs read
  access to all three secrets (`SONG_INGEST_TOKEN`, `MEMBER_SETUP_PIN`,
  `WORSHIP_DUTY_OPENAI_API_KEY`), which needs Anthony's approval. The
  2026-12-09 run (48199443822) stopped earlier, at a module check that now
  passes.
- The weekly read-only drift check of 2026-12-07 (run 47845486546, `main` at
  `396e25a`) found every one of this app's functions different from `main`
  and no `plannerAssistant` deployed. Unverified since: whether
  `plannerAssistant` and its secret are live. Until they are, the Duty
  Assistant on the live site cannot answer. The next drift check runs on
  Monday 2026-12-14.
- Server changes in `main` that wait for a functions deploy include PR #69's
  Duty Assistant date handling and the song ingest size check (bytes, not
  characters).
- Changes on branch `claude/happy-brown-paez16` (not merged): the Duty
  Assistant names prayers as the app does (Opening Prayer, Thanks Prayer,
  not the stored Sermon and Prayer of Thanks). Goes live with the next
  functions deploy.

## Open pull requests

- #70 Harden Hosting releases and preserve concurrent worship edits (opened
  2026-12-09): one shared Hosting file list (`scripts/hosting-files.mjs`)
  for the build, local server and release, plus service worker and Presider
  changes.
- #60 Small Sanctuary self-scheduling and first-time PIN setup (open since
  2026-11-22).
- #45 Hosting previews only when asked (draft since 2026-10-12).
- Dependabot: #66 `actions/setup-node` 7.2.0, #67 `@firebase/rules-unit-testing`
  6 and #68 `firebase` 13 (both test tools only).

## Still to check

- A signed-in look at My Duties and Songs on live since `setlists` and
  `songStats` became members-only (proven on the emulator only).
- The next Signal song post: `ingest.log` on the Mac should say
  `song data: endpoint (us-central1-lv-zion-duties.cloudfunctions.net)`.
  When the Signal hub VM is set up, give it the token with
  `sudo put-secret.sh worship_song_token` (same value as the Mac's).
- That the November 1 job added December 2026 to December 2027 (Manage,
  Data), then add the 2027 feast services by hand.
- One read-only look for "phantom" 2027 services the old Raw Data import may
  have made (on a day with no regular service, with `sheetSyncedAt`).
  Anthony deletes any himself in the app.
- That the Sheet's own script reads every year's Entry tab now that
  "2027 Entry" exists (README, "The Google Sheet", step 5).

## Facts worth keeping

- The Sheet: "2026 Entry" and "2027 Entry" have the four Children's
  Teachers columns (AG to AJ) under a merged "CHILDREN'S TEACHERS" heading,
  and the Sheet's script lists Children's Teachers in GROUPS. The "Header"
  and "Dates" protected ranges on "2026 Entry" let only Anthony's own
  Google account through, so heading or column changes there go through
  his signed-in Chrome.
- Hosting deploy account `gh-hosting-deploy` holds Firebase Hosting Admin,
  Cloud Run Viewer and Cloud Functions Viewer. Cloud Functions Viewer
  includes `serviceusage.services.get`, which firebase-tools 15.34 and later
  check before a Hosting deploy: do not remove it without adding
  `roles/serviceusage.serviceUsageConsumer`.
- The site passcode is off on live (`features.siteLock` false, no hash
  saved, read 2026-11-11). The schedule is public on purpose, so the
  readable passcode hash protects nothing.
- Song lists are read by two listeners (`app/sync.js` and
  `app/presider/data.js`) on purpose: they cover different date ranges, and
  one would make every member load all song history.
- Errors from `worshipVercelReconcile` ("time must not be empty") in the
  project's logs belong to the other app in the same Firebase project.

## Performance

From the October 2026 review of ten ideas. Four are done: Firebase
Messaging loads only when push needs it (PR #43), the calendar groups
services by date once per screen (PR #47), and in December (PR #69)
schedule sync skips repeated notifications when neither the documents nor
the cache or server source changed, and the service worker fetches up to
six release files at once, finishing the current batch before it discards
an incomplete copy. PR #43's fake-browser comparison, with a deliberate
1,500 ms Messaging delay, had the passcode screen ready in 122 ms instead
of 1,987 ms; that shows a removed blocking step, not a live-site speed.

Still open, each with what it must keep working:

- Load Manage and other rarely used screens on demand (action
  registration, circular imports, offline release caching).
- Load less song history in the planner (editors' history and counts;
  fetch older data when asked).
- Separate near-term schedule loading from history (past services, annual
  workload, Fill's history and planning still get all they need).
- Cache the filtered and sorted schedule list (invalidate on schedule,
  clock, feature, filter, name and search changes).
- Precompute each service's search text (rebuild when services or shown
  names change).
- Avoid redrawing a whole screen for unrelated live updates (live badges,
  unsaved fields, focus, caret and clock transitions).

## Later

- Availability by weekday.
- Move the Hosting deploy key to the same keyless sign-in as the backend,
  and run the tests in the Mac release script.
- `PLANNER_ASSISTANT_ORIGINS` in `functions/index.js` still allows one
  preview channel from the draft-only test period; remove it when that
  channel is no longer used.
- App Check: enforcement waits for the song app that shares this
  Firestore database.

## For agents on the Mac

- The browser tests need Playwright's own Chromium; when it is not
  downloaded, `WDS_CHROMIUM=<path to chrome-headless-shell>` points them at
  another copy in Playwright's browser cache.
- The rules emulator needs `JAVA_HOME` set to a Java 21 JDK.
- A browser test file hangs if `--test-name-pattern` matches none of its
  tests.
- `functions/.env.lv-zion-duties` (the other app's settings, ignored by git)
  makes one backend-guard unit test fail on the Mac.

## How to undo

- App: Firebase console, Hosting, Release history, Rollback.
- Rules: Firebase console, Firestore, Rules, history.
- Functions: check out the previous commit and deploy those functions by
  name with `node scripts/deploy-functions.mjs <names>`.
- Sheet: File, Version history in Google Sheets. To stop the app writing,
  turn off Write changes to the Sheet in Manage, Features.
