# Handoff: LV Zion Worship Duty

The deployed Hosting commit is available in the [live release record](https://lv-zion-duties.web.app/release.json). For backend versions, use the [Functions drift reports](https://github.com/lovelaceaml-hub/worship-duty-app/actions/workflows/functions-drift.yml). The dated notes below describe earlier releases.

## Held: close what is open before sign-in (prepared December 23, 2026, not released)

Not part of the December 27 release. Three separate parts:

1. **App.** The schedule, `app/departments` and `app/leaderConfig` are read only while a member is signed in (`watchDuties()` in `app/sync.js`). It works with the live rules, so it goes out first.
2. **Rules.** The same three then need a signed-in member. Release a few days after part 1: an older copy of the app that signs in afresh would show no schedule or leader tools until it is reloaded. Undo: release the earlier `firestore.rules`.
3. **First sign-in.** The shared setup PIN opens an account only for 24 hours after a leader or administrator resets it. Members who never chose a PIN need that reset. Release `verifyMemberPin`, `changeMemberPin` and `resetMemberPin` together, after a new `MEMBER_SETUP_PIN` value is saved: Functions keep the value they were released with.

Still open before sign-in: `app/members` (the sign-in name list), `app/settings`, `app/nameMap`, the calendar feed and `publicSchedule`.

## December 23, 2026 no member names in the code (merged, not released)

No member name, and no role tied to a member, is written in this repository any more. Administrators, leader managers, department leaders and song editors come only from `app/leaderConfig`, which the server alone writes; spelling corrections come only from `app/nameMap`; the default for Opening Prayer comes only from `app/settings.dutyDefaults`. Tests and examples use made-up names. A role change keeps the two administrator lists as they are.

**Do not release before the first step below is done. Planned for Sunday, December 27, 2026, with the coordinator's go.** Undo: Firebase console, Hosting, Release history, Rollback to `r1797646954158` (commit `ec7c19b`); the saved setting can stay, because the older app reads it too. Release Hosting only; the live Functions and rules keep working unchanged.

**Before releasing:** `app/settings.dutyDefaults.Sermon` must hold the current default, or Opening Prayer starts empty in new services and Fill. It was not saved on December 23, because the default lived in the code. Set it in Manage, Departments, Worship, then check it. The other two documents already hold every value the code held. Restoring a database without `app/leaderConfig` leaves no administrator, so restore that document first.

Compared with the saved settings on December 23: 5,504 role checks and 52,556 name checks, none different.

## December 19, 2026 Little keyboard fix (live)

Anthony: "The screen gets all messed up when I try to message assistant". Typing to Little on a phone made the sheet jump and the page behind scroll, because two rules sized the sheet for the keyboard differently. Now, while the keyboard is up, the sheet fills exactly the visible area (`fitToViewport` from visualViewport, the old `base.css` keyboard rule removed) and the page behind is held still while Little is open. Check: `tests/browser/little-sheet.test.mjs`. Released with the coordinator's approval on December 19, 2026 as `r1797646954158` from `ec7c19b` ([Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50431080622) passed); the live `styles/assistant.css` carries the keyboard rules and the old `base.css` rule is gone. Physical phone check pending.

## December 19, 2026 Presider song sections (live)

Anthony, on his iPhone Duo: "Instead of saying glory song, choir song, thanks song, just drop the song part. And then it shouldn't take up more lines, but it should match the preparation songs as well. And then the word change, you can get rid of that because the X serves the same purpose." On Presider Home the slots now read **Glory**, **Thanks** and **Choir**, and a chosen song sits on the label's line with its number, title and time lined up under the preparation songs' columns, then the X. There is no Change button: the X takes the song off and starts choosing the next one (a choir song too). An empty slot still shows Not chosen with Pick. Hosting only (`app/presider/screens.js`, `app/presider/index.js`, `styles/ux-round7.css`, `styles/controls.css`); check the two song planner tests in `tests/browser/flows.test.mjs` and `tests/browser/presider-preview.test.mjs`. Released with the coordinator's approval on December 19, 2026 as `r1797646477468` from `b6c0377` ([Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50430246068) passed); live `release.json`, `app/presider/screens.js` and `styles/ux-round7.css` carry the change. Physical phone check pending.

## December 19, 2026 Little Assistant phone sheet (live)

Anthony could not leave Little on his iPhone Duo: on phones it covered the whole screen and its close button sat under the Duo's Dynamic Island and status column on the right. His words: "Make it so it doesn't take over the entire screen". On screens up to 640 px wide Little is now a sheet: the dimmed page stays visible above it, the close button is on the top left, and a tap on the page above, a drag of the header down (with a grab handle) or Escape puts it away. Side safe areas are padded. Computers keep the corner panel. Hosting only (`styles/assistant.css`, `app/screens/manage/plan-assistant.js`); check `tests/browser/little-sheet.test.mjs`. Released with the coordinator's approval on December 19, 2026 as `r1797645039893` from `a227d01` ([Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50427681771) passed); the live `styles/assistant.css` carries the sheet rules. Physical phone check pending.

## December 17, 2026 compact layout release

[Production](https://lv-zion-duties.web.app/) was published as `r1797549240645` from [`de62af5`](https://github.com/lovelaceaml-hub/worship-duty-app/commit/de62af5865af4487a3e617f844dc307cb675a937) on December 17, 2026. The [Hosting-only release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50179915929) passed. All 192 static files matched the release build. The calendar feed returned HTTP 200. The [release record](reviews/2026-12-17-compact-revision.md#production-verification) includes verification, fallback and cleanup.

[PR #103](https://github.com/lovelaceaml-hub/worship-duty-app/pull/103) implements the [approved design](reviews/2026-12-17-compact-revision.md#approved-design-target). All 35 page decisions are resolved across reviews `5209b688f264` and `7fe746c67458`. The user authorized a Hosting-only deployment separately from the eight final approvals. The production source matched commit `7f95b58` throughout the Hosting file list. No change to the backend, rules or Sheet configuration is required.

For future reviews, use [DESIGN-LOCK.md](../DESIGN-LOCK.md), the [page review workflow](reviews/2026-12-15-design-review.md) and the [test record](reviews/2026-12-17-compact-revision.md#verification-and-hosting). Check live release metadata before preparing a new comparison. Protect old decisions and keep new proposals on the sample-data channel.

## December 15, 2026 Hosting update, PR #95

The [live site](https://lv-zion-duties.web.app) is running `r1797385739444` at
[`97891d1`](https://github.com/lovelaceaml-hub/worship-duty-app/pull/95).
Help and What's new explain how to reveal **Can't make it** by swiping left
on a phone or opening the duty on a computer. My Duty uses the same label.

The [focused run](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695681780)
passed 47 browser and four offline tests. After the
[Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695951603),
all 191 static files matched the rebuild and the calendar returned HTTP 200.
The Functions and rules remain at the verified PR #94 versions below.

## December 15, 2026 production release, PR #94

[Worship Duty](https://lv-zion-duties.web.app) was released as `r1797385126769`
from [`5c613fe`](https://github.com/lovelaceaml-hub/worship-duty-app/pull/94).
The app is writable. The [Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694471865)
passed the calendar check, and 191 of 191 live files matched the release build.

The [backend release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694080981)
updated all 44 named Functions and Firestore rules before Hosting.
[All 44 deployed sources matched](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694476908).
The live default Firestore rules matched the release file byte for byte.
The two Functions managed elsewhere were excluded.

See the [review, test results and cleanup](reviews/2026-12-15-duty-integrity.md)
for coverage and limitations. Song planning now checks the current assignment.
A Sheet deletion that matches multiple rows waits for reconciliation.
Moving a service leaves separate requests and song lists on the original ID.
Use the [release steps](../README.md#release) for future changes.

## Released 2026-12-15: full review (PR #91)

Live: app release r1797369438888 (commit 9c84197), every Function released
from GitHub (backend run 49648580066), rules unchanged.

- Fixed: Little lost the cursor while typing; signing out or starting View as
  within the Undo window of a declined request or a note marked done made it
  fail (sign-out now sends it first, waiting at most 4 seconds); the swap
  picker stayed open after a session ended; leftovers between members on a
  shared device; backup download; CSV cells starting with = + - @; a
  dateless setlist; Fill from search.
- My Duty's past days are quiet by size and grey, no longer faded (they
  failed the 4.5:1 contrast check).
- Cleanup: duplicate helpers and unused exports in Functions and the app;
  222 dead or overridden stylesheet lines (computed styles of 67 screens,
  light and dark, compared before and after).
- Tests: 8 stale browser tests updated. Full suites passed locally (unit 172,
  Functions 254, rules 122, browser 258) and on GitHub.
- Main after this: 7f9fcd4 and the docs-only follow-ups; nothing of the
  app or Functions is waiting to be released.
- Still open on GitHub, from before this review and left alone: PRs #45,
  #60, #66, #67, #68, #71, and about 50 old branches.
- Left as is: the spreadsheet import pre-check allows 240 rows while the
  server caps 120 assignments (the server's message is the one shown).

## Released 2026-12-15: backend release from GitHub works

- The "Firebase backend release (Functions and rules)" workflow on GitHub now deploys. The deploy account `gh-backend-deploy` was given `roles/secretmanager.viewer` on the three Functions secrets (`SONG_INGEST_TOKEN`, `MEMBER_SETUP_PIN`, `WORSHIP_DUTY_OPENAI_API_KEY`) and the custom role `firestoreDatabaseMetadataReader` for reading the Firestore database. Its first successful run deployed `plannerAssistant` (run 49453881963).
- [PR #81](https://github.com/lovelaceaml-hub/worship-duty-app/pull/81) (5d81c49, on `main`) adds a step to that workflow that stops early and names the exact command if the deploy account cannot see the Functions secrets.
- The Mac commands in the README stay as a fallback. The earlier notes saying the backend could not be released from GitHub are history.

## Released 2026-12-13: song slider, Songs, My Duty and Fill

App only, live as release `r1797193891176`, commit `f077ac7` ([PR #90](https://github.com/lovelaceaml-hub/worship-duty-app/pull/90)), built 2026-12-13. No Functions or rules change. In plain words, one line per pull request:

- [PR #83](https://github.com/lovelaceaml-hub/worship-duty-app/pull/83): bump stops on the song slider. While a finger or the mouse drags it, the thumb catches on 1, 101, 201, 301, 401 and Appendix, the mark darkens, and phones that allow web vibration (Android, not iPhone) give a small tick. Arrow keys still move one song at a time.
- [PR #84](https://github.com/lovelaceaml-hub/worship-duty-app/pull/84): Songs are on Home only, and the Library page is gone. Every song shows its length, a filter narrows the list to one category, and Glory and Thanks songs can be cleared. Little's cards each have an x, and there is Clear all.
- [PR #85](https://github.com/lovelaceaml-hub/worship-duty-app/pull/85): on Home, preparation songs are reordered by dragging a grip (the up and down arrows are gone), chosen songs are bold gold instead of glowing, the step line is gone, and the times-sung circle is smaller.
- [PR #86](https://github.com/lovelaceaml-hub/worship-duty-app/pull/86): Glory, Thanks and Choir songs show as rows, tapping a song no longer jumps the screen, and History has count-up numbers, a chart of songs sung each month and a sortable song table.
- [PR #87](https://github.com/lovelaceaml-hub/worship-duty-app/pull/87): My Duty's highlighted card moves on 15 minutes after its service starts, and the page shows the whole month, with served duties as slim grey rows.
- [PR #88](https://github.com/lovelaceaml-hub/worship-duty-app/pull/88): the next duty is highlighted only from 24 hours before its service, today's date box says Today, and a service day with no duty says so. Each card also got a day label (Today, Tomorrow or the date), which PR #89 removed.
- [PR #89](https://github.com/lovelaceaml-hub/worship-duty-app/pull/89): the day label above each duty card is taken out again. The highlight, the Today box and the no-duty note stay.
- [PR #90](https://github.com/lovelaceaml-hub/worship-duty-app/pull/90): Fill gaps lists the department's free people under an empty duty, so one tap assigns one. Assign shows only when nobody is listed.

## Released 2026-12-12: gliding song slider

App only ([PR #82](https://github.com/lovelaceaml-hub/worship-duty-app/pull/82), 94b17eb, release r1797096692836). The slider over the Pick list now moves one song at a time, and the list glides along with the thumb (`app/presider/glide.js`) instead of jumping by 100 songs. The 100s and Appendix marks sit under the song where each starts. Scrolling the list moves the thumb to match. Under Reduce Motion the list moves at once.

## Released 2026-12-12: round 8

App only. The page background has no color wash, and the chosen time on the Schedule is plain ink instead of the service's color.

## Released 2026-12-12: round 7 phone feedback

App only (no Functions or rules change). Anthony's calls from his phone review:

- My Duty: more space under the header; the card arrow steps your department, then every duty, then closed; the sliders button, the calendar and + buttons and the "Set your availability" line are gone; date boxes and cards are flat; song tags are gone and a small music note sits after the duty name (grey = not planned, blue = planned, opens the Presider tab). Can't make it stays only on devices without touch (swipe left on phones).
- No screen flash: entry animations run only when the page opens, and looping effects keep their place across redraws.
- Schedule: crossed-out days and times have no color; duty rows fit inside the box.
- Presider: wider margins, labels on one line, smaller "Used for" tag.
- Header: settings only in the side menu; page title centered.
- Little: waits for the chat history before showing anything, then shows notices; no suggestion buttons.
- Bottom bar: no grey pill, the active icon turns black. The sheep button has no disc, depth by shadow.

## Released 2026-12-12: December redesign pass

Merged to main ([PR #76](https://github.com/lovelaceaml-hub/worship-duty-app/pull/76), 0a087ac) after a full suite run on GitHub (run 48958993237). Released 2026-12-12: all 44 Functions and the rules from the Mac (`scripts/deploy-functions.mjs`, then the pinned rules command), then the app through "Firebase release" (run 48962854400, release r1797071047587). "Firebase backend release" could not run: its account `gh-backend-deploy` lacks `secretmanager.secrets.get`, and the Firebase CLI checks every secret in the codebase even for a subset of functions. Granting it `roles/secretmanager.viewer` would let the server release from GitHub. Includes the tab-flash fix, the five motion pieces, and Anthony's first round of phone feedback (2026-12-12): no section label, day card date or section bar follows under the header; My Duty is a timeline like Manage's; one What's new card with a Learn more page (`app/ui/welcome.js`, `app/screens/whats-new-page.js`) replaces the three-card welcome; a swipe right from the left third of any screen opens the menu (`app/ui/gestures.js`); the month calendar is about a third shorter; pastel accents (`app/lib/pastel.js`, `styles/ux-pastel.css`): a color per service time and per member, with the member's own pick in Settings kept on their device only.

Second round (2026-12-12): My Duty cards are one line, joined to their date by a branch line; calendar dots sit to the right of the day number and the service count under the month is gone; a swipe right on a service page goes back; a Tasks button (`app/screens/tasks.js`: Needs you, Waiting on your leader, Updates, Notices, History) replaces search in the header, and search shows on the Tasks page; Recent activity moved out of Little Assistant into Tasks; the page title shows at the top of each tab; the bottom bar is plain; no color dots by names; only the member's own duty row is tinted, in its service's color.

Third round (2026-12-12): the Songs library is one line per song with no boxes or dividers (`styles/ux-songs.css`); the Pick step shows the whole song list under the search, and its slots hang off the step line instead of sitting in a box of pill buttons; Upcoming as presider has no box; an expanded duty card no longer runs off the right edge when a song title is long. Lyrics: `data/accompaniment-lyrics.json` (Anthony's file from his Drive, Church/New Songs/Lyrics) builds `assets/lyrics/search.json` with `node scripts/lyrics.mjs`; only the Presider's Pick search uses it, loaded on the first search (`app/presider/lyrics.js`).

Fifth round (2026-12-12): My Duty is one timeline of every service date in range (dates with no duty for the member are light, with the worship name); spacing by day (Sat to Tue wider, Tue to Sat medium, same day close, feasts colored and widest, prayer and preaching weeks lighter and close); the next duty starts open with a soft glow; cards are time, a thin line, the duty (no "No songs yet"); a round + (Service details) and a round note (Presider) sit centered in an opened card; members see their own name instead of You, on a fainter tint; songs show a small circle with times sung, colored by how recently (red 10 days, yellow 31, grey older, empty never), and in the Pick list it opens who sang it and when.

Sixth round (2026-12-12): see-through frosted glass boxes over a soft pastel wash (`styles/ux-glass.css`); the Pick list sits in a frosted scroll box, inset from the edge, with a slider that jumps by 100 songs and to the Appendix; the next duty glows, shines and sparkles, this week's dates float and the cards arrive one after another; Little on the opening What's new card pops in, hops, tilts, says Hi with sparkles; on Tasks a swipe right goes back to where it was opened from; the Schedule's day title and time take the service's color. All motion stops under Reduce Motion, and the glass turns solid under Reduce Transparency.

Release fixes (2026-12-12, from the full suite): Pick results carry their action in screen-reader text instead of a label that hid the song name; Manage's request queue wraps at large text sizes instead of widening the page.

Fourth round (2026-12-12): one title per screen, the small one in the top bar, always (big titles kept for screen readers only; Manage's bar shows the page name); My Duty joins this week to later this month with a dotted line instead of a "Later in" label; duty cards are the time in a grey pill, the duty, then the chevron, with no colored dots; the member's own row is a soft tint with no side bar; the sheep button is colored only for something new since Little was last opened (`markAlertsSeen` in `app/services/alerts.js`); Little's header uses the same 3D sheep picture as the button and topics sheet again (the drawn SVG sheep from the motion pass is gone from there).

## Released 2026-11-18: Create a member from department search

- [Live Worship Duty](https://lv-zion-duties.web.app) serves release
  `r1794991662667` from commit `08e685a`. In Manage → Departments →
  Add a member, a leader can create a new member when their search finds
  no exact match. The app shows a temporary six-digit PIN and opens the new
  profile so the leader can choose duties and enable scheduling.
- Deployed `createDepartmentMember`, `searchDepartmentCandidates`,
  `renameMember`, `syncSheetNow` and `scheduledSheetSync` by name, then
  Hosting. The Sheet importer and name correction now preserve additions
  to the member list made during those operations.
- Focused checks passed for member creation, sign-in, name correction,
  Sheet import and both browser search paths. The live release stamp and
  files match the build, the new callable requires sign-in, and the live
  calendar feed still answers. Browser checks used made-up members.
- The release commit is on local branch `in-app-member-creation`. The
  configured GitHub repository is public.

Updated 2026-11-11 (the review's suggestions built and released).

## Released 2026-11-11: the review's suggestions

Anthony: "do all 15", build and release without stopping, no forced PIN
change. What went live, in order (each merged after its checks; functions
from the Mac with `scripts/deploy-functions.mjs`, the app with GitHub
"Firebase release"):

- [PR #54](https://github.com/lovelaceaml-hub/worship-duty-app/pull/54)
  (1, 8): a PIN change signs the member out on their other devices; a device
  the member has signed in on before is not locked out by wrong PINs typed
  elsewhere.
- [PR #55](https://github.com/lovelaceaml-hub/worship-duty-app/pull/55)
  (5, 6, 7, 10, 11, 12, 13, 14): import alerts after a partly failed
  import, the timed import holds more than 10 clears for Import now, leader
  settings saved in one transaction, request listeners, song list saves,
  the update screen, override name spelling. App release run 43078403713.
- [PR #56](https://github.com/lovelaceaml-hub/worship-duty-app/pull/56)
  (4): `setlists` and `songStats` are for signed-in members only. The
  Signal song ingest uses the new `songIngest` function with a token
  (Secret Manager `SONG_INGEST_TOKEN`; Mac Keychain item
  `worship-duty-song-ingest`); its side is
  [song-ingest PR #6](https://github.com/lovelaceaml-hub/song-ingest/pull/6),
  merged, and the Mac's live folder is on it. Rules deployed last with the
  pinned command. Read back: an open read of `songStats` is refused (403),
  the schedule is still public, the endpoint answers with the token and
  refuses without. App release run 43082713939.
- [PR #57](https://github.com/lovelaceaml-hub/worship-duty-app/pull/57)
  (15, server): firebase-admin 14, firebase-functions 7,
  google-auth-library 11 (`npm audit`: 0), and a new year's Sheet tab made
  in one request. After the deploy: public schedule, calendar feed, the
  ingest endpoint and a sign-in call with an unknown name all answered as
  they should; no errors in the functions log in the first minutes.

- [PR #58](https://github.com/lovelaceaml-hub/worship-duty-app/pull/58)
  (15, browser): Firebase browser SDK 10.12.2 to 12.19.0. Anthony signed in
  on the preview and said to release. App release run 43085656411; live is
  r1794424687832, commit 6110592, and the page, the app and the service
  worker all name 12.19.0.

- [PR #59](https://github.com/lovelaceaml-hub/worship-duty-app/pull/59)
  (15, splits): `fill()` in three steps, `app/services/rosters.js`,
  `functions/profile-patch.js` and `permissions-data.js` (the page loads it
  before `permissions.js`; `functions/` has identical copies). No change in
  behavior. Anthony approved one full run ("Yes, run it", 2026-11-11):
  Tests run 43086873714 on the branch passed the module check, unit and
  rules, the rules emulator, Cloud Functions and browser suites. Functions
  deployed, app release run 43088143272; live is r1794425628249, commit
  4d90f59.

Not done, with the reason:

- 2 (everyone chooses a PIN): Anthony said no.
- 3 (site passcode hash): the schedule is public on purpose, so hiding the
  hash protects nothing. Also, the site passcode is switched off on live
  (`features.siteLock` false, no hash saved, read 2026-11-11).
- 9 (two song list listeners): they cover different ranges; merging them
  would make every member load all song history.

Still to check:

- A signed-in look at My Duties and Songs on live (the song rules are
  proven on the emulator, `tests/rules-emulator/members.test.mjs`, 37
  passed, not with a real sign-in).
- The next Signal song post: `ingest.log` on the Mac should say
  `song data: endpoint (us-central1-lv-zion-duties.cloudfunctions.net)`.
- Functions log over the next day (reminders hourly, Sheet check every 10
  minutes) on the new libraries.
- When the Signal hub VM is set up, give it the token:
  `sudo put-secret.sh worship_song_token` (same value as the Mac's).
- One full suite ran, for PR #59 only (see above). Everything before it had
  focused test files only.

For agents on this Mac: the browser tests need Playwright's Chromium 1243,
which is not downloaded; `WDS_CHROMIUM=<path to chrome-headless-shell>`
points them at the 1248 copy in `~/Library/Caches/ms-playwright`. The rules
emulator runs with `JAVA_HOME=~/tools/jdk/Contents/Home`. A browser test
file hangs if `--test-name-pattern` matches none of its tests.
`functions/.env.lv-zion-duties` (the other app's settings, 2026-09-03,
ignored by git) makes one backend-guard unit test fail locally.

## Released 2026-11-10: review cleanup

- [PR #53](https://github.com/lovelaceaml-hub/worship-duty-app/pull/53):
  four small fixes, a `qs` patch, a Firebase SDK version test and README
  corrections. Functions, then the app (run 42979627657).
- Review: [reviews/2026-11-10-review.md](reviews/2026-11-10-review.md).

Previously updated 2026-11-06 (leader added, release verified).

## Released 2026-11-06: Children's Teachers

- [PR #50](https://github.com/lovelaceaml-hub/worship-duty-app/pull/50):
  new department with Small Sanctuary #1, #2 and Main Sanctuary #1, #2. A
  member only in Children's Teachers sees only that department (README,
  "Children's Teachers"). This release also carried PR #47 (calendar
  grouping), merged earlier but not released until now.
- Released with Anthony's go-ahead: the 36 functions (Mac,
  `scripts/deploy-functions.mjs`), then the rules (Mac, pinned command),
  then the app (GitHub "Firebase release", run 42317978431).
- Tests: Anthony approved one full run for PR #50 (run 42316560828): unit,
  rules emulator and Cloud Functions tests passed; browser flows 110 of 111.
  The one failure was the test's own wording (the empty-lists message now
  also names Children's Teachers); fixed and that test passed locally. The
  full suite was not rerun.
- Sheet: both "2026 Entry" and "2027 Entry" have the four columns (AG to AJ)
  under a merged "CHILDREN'S TEACHERS" heading. The "Header" and "Dates"
  locks on 2026 Entry let only the owner's church account through: heading or column
  changes there go through that account in Chrome. The Sheet's script lists
  Children's Teachers in GROUPS.
- Leader: one member, named by Anthony on 2026-11-06. Added on 2026-11-06 with
  Anthony's approval by running the server's own updateRoleConfiguration
  as the administrator (no PIN sign-in), the same step as Manage, Leaders, Add.
  Read back: app/leaderConfig has that leader for Children's Teachers and nothing
  else changed; her account is a departmentLeader for Children's Teachers
  and must choose a new PIN at her next sign-in; the audit record exists.
- Verified live on 2026-11-06: the site serves release r1794011505918
  (commit b31a425), all 36 functions were updated at 00:23 UTC on
  2026-11-07, and the live Firestore rules equal `firestore.rules`.
- Backend release workflow: [PR #51](https://github.com/lovelaceaml-hub/worship-duty-app/pull/51)
  fixed its guard self-test call. It still fails at deploy: the account
  `gh-backend-deploy` gets 403 reading the Firestore database. Granting it
  read access to the database (for example Cloud Datastore Viewer) needs
  Anthony's approval; until then deploy functions and rules from the Mac.
  (Resolved 2026-12-15, see the top of this file.)

Previously updated 2026-11-04.

## Status recorded on 2026-11-04

- [PR #47](https://github.com/lovelaceaml-hub/worship-duty-app/pull/47)
  (the calendar groups services by date once per screen, item 8 of the
  [performance review](PERFORMANCE-REVIEW.md)) was merged on 2026-10-23 but
  not released: the last "Firebase release" run is still the 2026-10-11 one
  (commit `41e1cdc`). It goes live with the next release.
- A whole-repository review on 2026-11-03 is in
  [reviews/2026-11-03-review.md](reviews/2026-11-03-review.md).
- Two draft pull requests from mid-October are still open: #45 (Hosting
  previews only when asked) and #46 (full test suite only with approval).

## Hosting release check (2026-11-04)

- `firebase-tools` 15.34.1 (2026-10-21) added a check that the Hosting API is on.
  A Study Rooms release stopped on 2026-11-04 because its deploy account could
  not run that check. Worship Duty uses `firebase-tools@15` too, so it was checked.
- No change was needed here, and Anthony chose to leave the account as it is.
  `gh-hosting-deploy@lv-zion-duties` holds Firebase Hosting Admin, Cloud Run
  Viewer and Cloud Functions Viewer. Cloud Functions Viewer includes
  `serviceusage.services.get`, so do not remove it without adding
  `roles/serviceusage.serviceUsageConsumer` instead.
- Evidence: three previews with that account passed on 2026-11-04, for example
  [run 41775211340](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/41775211340).
  By publish dates they used 15.34.2; the logs do not print the version.
- Not yet proven: a live release. The last was 2026-10-11, before the check
  existed. It runs the same check, so it should pass; the next real release is
  the proof.
- Keyless settings went on 2026-11-04 with Anthony's approval and were read back
  from GitHub: `GCP_BACKEND_WIF_PROVIDER`, `GCP_BACKEND_DEPLOY_SA`,
  `GCP_DRIFT_WIF_PROVIDER` and `GCP_DRIFT_SA`. "Firebase backend release" can now
  sign in, but has not been run with them and still starts only by hand. The
  read-only Functions drift check should first really check on Monday 2026-11-09.

## Released performance improvement

- [PR #43](https://github.com/lovelaceaml-hub/worship-duty-app/pull/43),
  merged and released on 2026-10-11 with Anthony's approval, defers Firebase Messaging
  until push registration or saved-token cleanup needs it. Ordinary startup
  no longer waits for the optional push SDK. Enabled push on reopen, local
  alerts, unsupported browsers, retry and sign-out cleanup are covered.
- [Performance review](PERFORMANCE-REVIEW.md) records ten opportunities,
  the selection rationale and the controlled startup comparison.
- Module checks, 106 unit/source-rules tests, all 110 browser tests and the
  release build passed. One existing server property test skipped because
  Functions dependencies were not installed.
- Production release: `r1791754381268`, commit `41e1cdc`, maintenance off.
  The [Hosting-only release workflow](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/38176442125)
  passed its pre-release checks, deployment and live calendar check.
- Read-only verification confirmed the live site and documented calendar
  feed return HTTP 200, release metadata identifies the deployed commit,
  and the live app serves the deferred-Messaging code. No real member
  sign-in or production record changes were used for verification.
- No Functions or Firestore rules were changed or deployed.

## Where things stand

- Merged on 2026-10-06, released by Anthony's go-ahead the same day
  (functions, then the app):
  [PR #41](https://github.com/lovelaceaml-hub/worship-duty-app/pull/41): the
  Sheet is checked every 10 minutes and imported only when this month or
  later changed; earlier months are no longer touched by an import. Manage
  shows Import now at the top, with the time the app last imported.
  [PR #42](https://github.com/lovelaceaml-hub/worship-duty-app/pull/42):
  Fill's Usual mode (the default) learns each department's last 2 months of
  habits, shared in proportion; Manual only per member in each department;
  two duties can be marked always OK together for anyone.
- Live at https://lv-zion-duties.web.app. On 2026-10-02
  [PR #35](https://github.com/lovelaceaml-hub/worship-duty-app/pull/35)
  (leaders: Import now and Check the Sheet) and
  [PR #36](https://github.com/lovelaceaml-hub/worship-duty-app/pull/36)
  (Prism is the only look) were merged, the functions deployed, then the app
  released.
- [PR #37](https://github.com/lovelaceaml-hub/worship-duty-app/pull/37) adds
  View as (account menu, administrators only): the app as a chosen member or
  leader sees it, with changes off. Use it to check member and leader views
  on the live site; agents never sign in with someone's PIN.
- [PR #33](https://github.com/lovelaceaml-hub/worship-duty-app/pull/33): the
  round feedback button is back on phones, smaller and above the tabs; the
  account menu keeps it too.
- [PR #30](https://github.com/lovelaceaml-hub/worship-duty-app/pull/30)
  (Fill and duty rules, whole-app review fixes) is merged. Functions, Firestore
  rules and the app were all deployed on 2026-10-02, in that order.
- [PR #31](https://github.com/lovelaceaml-hub/worship-duty-app/pull/31) is
  merged and its functions deployed: the server reads and writes the Sheet as
  `lv-zion-worship@lv-zion-duties.iam.gserviceaccount.com`, the agents' own
  service account, which the Sheet is shared with as an Editor. The functions'
  default account holds Service Account Token Creator on it.
- Sheet writing is on (see README, "The Google Sheet"). Check the Sheet on
  2026-10-02: 192 services in "2026 Entry", no duty differences, 4 services in
  the Sheet that the app deleted, no warnings.
- October 2026 choir songs are entered for all 19 Sabbath Day and Third Day
  services, in the app and the Sheet.

## Follow-ups recorded on 2026-11-04

- Watch the functions logs for a few hours after a deploy: reminders hourly,
  the Sheet check every 10 minutes, song counting every 30 minutes. The errors
  from `worshipVercelReconcile` ("time must not be empty") belong to another
  app in the same project and predate this release.
- After-deploy checks in the app: a leader marks a double duty OK in Manage,
  Requests; a presider sets a choir song.
- One read-only look for "phantom" 2027 services the old Raw Data import may
  have made (on a day with no regular service, with `sheetSyncedAt`). Anthony
  deletes any himself in the app.
- Check that the November 1 job added December 2026 to December 2027
  (Manage, Data), then add the 2027 feast services by hand. Not checked
  from the repository on 2026-11-04.
- When a 2027 Entry tab is added, update the Sheet's own script so Raw Data
  reads every year's Entry tab (README, "The Google Sheet", step 5).

## Later

- Availability by weekday.
- Release safety: GitHub Environments cannot lock a key to `main` on GitHub
  Free private repositories (no environment secrets, no deployment branch
  rules). Instead, Functions and rules now release keylessly from "Firebase
  backend release" (Google only issues the token to that workflow on `main`),
  and `scripts/deploy-functions.mjs` pins firebase-tools@15. Later: move the
  Hosting key to the same keyless sign-in, and run the tests in the Mac
  release script.
- The older issues in PR #30's "Not blocking" comment.

## How to undo

- App: Firebase console, Hosting, Release history, Rollback.
- Rules: Firebase console, Firestore, Rules, history.
- Sheet: File, Version history in Google Sheets. To stop the app writing,
  turn off Write changes to the Sheet in Manage, Features.
