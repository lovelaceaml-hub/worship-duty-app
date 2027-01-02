# Handoff: LV Zion Worship Duty

Updated January 1, 2027. Members still use this app every week. It is moving into [lvz.app](https://lvz.app): the new Worship Duty is live there, and members change over on a day Anthony picks. New features go into lvz.app, so this app gets fixes only.

- **Live now:** the newest release. Until the full-width release of January 1, 2027 (evening, Pacific) it was `r1798847062838`, main `d703492` (#144: the Presider's service stays put), which is the way back by Hosting rollback. The server function `plannerAssistant` is from `03a442e` (#134: Little's guesses for loosely written files). Other functions: see the lines below. The [live release record](https://lv-zion-duties.web.app/release.json) always shows the current one; for the server, see the [Functions drift reports](https://github.com/lovelaceaml-hub/worship-duty-app/actions/workflows/functions-drift.yml).
- **Merged, server code not released yet:** the limit on server instances (#98) and the pause switch for the change-over ([writer-pause.md](writer-pause.md), #111), for every function except `plannerAssistant`, `scheduledSheetSync`, `syncSheetNow` and `checkSheet`.
- **Live since January 1, 2027, 20:32 UTC** (`scheduledSheetSync` and `syncSheetNow`, main `6cd3852`, #132): a Commemoration read from the Sheet's Entry tabs gets 1:00 PM, because those tabs have no time column and members saw 12:00 PM. A time set in the app stays. Way back: revert on `main` and release the same two.
- **Live since January 1, 2027, 20:57 UTC** (`scheduledSheetSync`, `syncSheetNow` and `checkSheet`, main `c89cf6e`, #133): the Sheet import no longer adds a second member for a name without its title. It uses the one member who fits, or leaves the duty and warns. Members already listed twice are not touched. Way back: revert on `main` and release the same three.
- **Done January 1, 2027:** the five members who were on the list twice are joined, for the owner, by a one-time run in `scheduledSheetSync` (#139, #141; the code is in Git history). 25 past duties moved to the kept names and nothing else changed. Copies made before each join are in the closed collection `joinDoubles`; deleting them is proposed for February 1, 2027 and needs the owner's yes.
- How to release: [README](../README.md#release).

## January 1, 2027 the whole screen on the closed iPhone Duo

The side strip (#140) never appeared on the owner's phone. Since iOS 27.2 a Home Screen app on the closed Duo is given a page 382 wide on a screen 466 wide. The clock's column is left out, and every safe area reads 0, so the app saw an ordinary narrow phone. Confirmed in the iPhone Duo simulator (iOS 27.2).

- **`app/ui/full-width.js`** asks for the screen's own size in the viewport tag, only for the Home Screen app on a closed Duo. The page then reaches the right edge and the strip appears. Everything else keeps the normal viewport.
- **Taps.** iOS gives a tap in the column to the page, not to the button under it. The app passes it on to that button.
- **Sheets and the menu.** No tap at all arrives in the column over an open sheet or the menu's scrim, so a sheet's contents stop left of it, and the scrim is only painted over it (`styles/side-strip.css`, `html[data-column]`).
- **Typing.** iOS shrank the page to 94% for the keyboard and left it so. `minimum-scale=1` stops that, and the page is laid out again if it happens anyway.
- **Sizes.** `innerWidth` and `innerHeight` still report 382 wide. Use `pageSize()`.
- **Settings, Calendar and help, Screen check** (Duo Home Screen app only) shows the sizes the phone gives the app. No member details.
- **Not checked:** opening and closing the phone in the simulator, because GitHub's Mac has no control for it; it is tested in an imitated phone only. Nothing here was tried on a real Duo.

Tests: `tests/browser/full-width.test.mjs`, `tests/unit/side-strip.test.mjs`. The simulator runs on GitHub's `xcode-27` Mac.

## January 1, 2027 the Presider's service stays put

Found in the owner's screen recording of the closed iPhone Duo.

- **The service changed by itself every six seconds.** The pager on Home had a countdown that moved to the next Presider service, so a song could go to the wrong one. It is removed: only a tap changes the service. Home also keeps the service it shows when live data changes, until the member leaves the tab or is away for half an hour (`view.held`).
- **Each change showed the top of the page and slid back.** The page scrolls smoothly by default, and so did the step that restores the place. It is instant now.
- **The dark smudge over the tabs** was the black "Review songs" button under a clear bar. The bar is now nearly solid behind the icons.
- **Little stood on the last tab** when it was placed before the tabs appeared. It is placed again when the bar appears or changes height.

Test: `tests/browser/countdown.test.mjs`.

## December 23, 2026 no member names in the code (released December 27)

No member name, and no role tied to a member, is written in this repository any more. Administrators, leader managers, department leaders and song editors come only from `app/leaderConfig`, which the server alone writes; spelling corrections come only from `app/nameMap`; the default for Opening Prayer comes only from `app/settings.dutyDefaults`. Tests and examples use made-up names. A role change keeps the two administrator lists as they are.

The default for Opening Prayer was saved in `app/settings.dutyDefaults.Sermon` before the release. Restoring a database without `app/leaderConfig` leaves no administrator, so restore that document first.

Compared with the saved settings on December 23: 5,504 role checks and 52,556 name checks, none different.

## December 26, 2026 attachments in Little (released as a hotfix)

Released alone on top of the live app, because the owner needed it at once: #121 and #123 as `c407833` and `88d599c`, through the `hotfix_commit` input of the Hosting release (#122, [README](../README.md#release)). App files only. Both commits sit on `claude/little-attach-hotfix`, and `main` already holds the same changes. Undo: roll back Hosting to `r1797646954158` (commit `ec7c19b`).

- **On an iPhone the menu closed before the picker opened.** Safari moves focus to the sheet when Camera, Photos or Files is pressed, and the app took that as leaving the menu. Found by tapping through in the iPhone Duo simulator; this is most likely what the owner met.
- **A chosen photo could vanish without a word.** If the leader had typed something and the chat redrew while the phone's photo picker was open (the earlier chat arriving is enough), the redraw removed the file input and the photo never arrived. The question box is no longer redrawn for text it already shows.
- **Phone photos were refused.** Over 4 MB, or HEIC, was turned away. The phone now makes a smaller JPEG first (`app/services/photo.js`). The original stays on the phone.
- **Files greyed out PDFs and other files with no reason.** Any file can now be chosen, and Little says which kinds it reads.

Still true: an attachment is read as a duty or song schedule at once, and only leaders and administrators see the + button. Checked before the release with made-up files: the iPhone Duo simulator (iOS 27.2, the real photo picker), Safari's and Chrome's engines, and an Android 15 emulator. Not checked on a real phone or signed in on the live site. Known in that release: cancelling the camera or file chooser closes Little (fixed below). Test: `tests/browser/assistant-attach.test.mjs`.

## December 26, 2026 update the schedule from a file or link (live)

The owner asked to give Little a photo, PDF, spreadsheet, CSV or link and have it update the schedule. How it works: [README, Planning a month](../README.md#planning-a-month). Released with #125: the function `plannerAssistant`, then Hosting through `hotfix_commit`; no database rules and no data change. Undo: roll back Hosting to `r1798257288667` (commit `88d599c`), which works with the new function; to undo the function, revert on `main` and release it again. An app page still open from before keeps working with the new function: it gets only empty duties, as before.

- **Filled duties** are listed apart, old name beside new, none ticked. Save checks that the old name still holds the duty. Two people can trade duties. A member given a duty is alerted as with any month plan save; a member taken off is not.
- **Pause switch:** the released function also obeys `app/writerPause`. The switch is believed to be off, not confirmed. When it is on, Little says "Worship Duty changes are temporarily paused. You can still view the schedule." and saves nothing.
- **Cancelling the camera or file chooser** no longer closes Little.
- **Not proven yet:** the first real photo, PDF and link read by a signed-in leader. Before release nobody could test the model reading a real photo or PDF, because the function answers only the live site. Tests stand in for the model and run the rest of the real server code: `tests/browser/assistant-files.test.mjs`, `functions/test/planner-files.test.js`, `functions/test/link-file.test.js`.

## January 1, 2027 Little looks things up (live)

A leader asked Little who could replace them on Saturday and it could not say: it was given only the open month's schedule. Now it looks up what a question needs, within what the member may see, and a leader can choose a suggested name and review it in the month plan. How it works: [README, Planning a month](../README.md#planning-a-month). Also new: days off and taking back a request, each after Yes; "When am I serving?" looks past the open month.

Released as the function `plannerAssistant`, then Hosting. No rules, no data change, no other function. An app page still open from before works with the new function, and the new page works with the old function. Undo: roll back Hosting to the release before, then release the function from the earlier commit.

Tested with made-up people and a stand-in for the model, on Safari's engine (phone, and the iPhone Duo closed and open sizes) and Chrome on an Android emulator. Not tested on a real iPhone or in the iPhone Duo simulator. Not proven yet: the real model choosing its lookups, which can only be tried on the live site, and its real cost per question (the "assistant usage" log lines show it).

## January 1, 2027 choir song lists in Little (live)

The owner's first real photo was a month's choir song list. Little read all 20 rows but offered only a check against the song list: nothing in the app could put a song into its service, and a follow-up question was not told about the file. Now a list with one song for each service is matched to the schedule, saved from Little and undone there ([README](../README.md#planning-a-month)). No rules and no data change. Administrators, song editors and the service's own Presider can save these songs; only administrators and department leaders can attach a file. Not proven yet: the model reading that photo with the new instructions, and real phones (an Android emulator and Safari's engine passed).

## January 1, 2027 side strip on the closed iPhone Duo (live)

Live since 21:41 UTC as `r1798839683902` (commit `c7e91c9`, PR 140). The release before it is `r1798838230958`.

The owner approved it from pictures ("The closed is good"). The open phone keeps its layout in both directions.

- On a closed iPhone Duo opened from the Home Screen, the menu (Back on an inner page), Tasks, the page's own button, the tabs and Little stand in the column under the clock. The page ends beside it. This follows [Apple's guide](https://developer.apple.com/design/human-interface-guidelines/designing-for-iphone-duo).
- `app/ui/side-strip.js` decides: an upright window of the closed phone's size whose right safe area alone is 56 to 120px. It sets `html[data-strip]` and `--strip-w`, and follows folding, opening and turning. With no such inset the normal bars stay, clear of the clock as before.
- All of its look is in `styles/side-strip.css`, which loads last. A new page with its own Back needs a line there.
- Little cannot be dragged out of the column. The member's own spot is kept for the open phone.
- Tests: `tests/browser/side-strip.test.mjs` (Chromium only, because the insets are emulated) and `tests/unit/side-strip.test.mjs`. Not checked on a real phone.

Way back: revert on `main` and release Hosting.

## January 1, 2027 one button size and a compact layout (live)

Live since 21:17 UTC as `r1798838230958` (commit `f964811`, PR 138). The release before it is `r1798836789871`.

The owner asked for a simpler, compact design with one button size, and a much smaller **Can't make it**.

- **Two control sizes.** Every button, chip and toolbar field is a 36px face inside a 44px touch box. Form fields and a form's one submit button fill the 44px. The rules are in `styles/controls.css`; do not add a size in a screen's own stylesheet. `tests/browser/button-sizes.test.mjs` measures them.
- **My Duty.** Can't make it and Swap sit at the right of the song line in the open card, or just under it on a narrow phone. The sheet they open is unchanged. The day-before reminder is not repeated above the same card.
- **Month plan.** "Fill gaps by" is behind the filter button. Ask Little stands with the suggested names.
- **Closed iPhone Duo only.** Its clock and battery column covered the Tasks button, the month arrow and the filter button. Controls there stop 64px short of the edge (`--status-clear`). Other phones are unchanged on that point.

Way back: revert on `main` and release Hosting. No function, rule or data change.

## Things to know before changing something

- **Sheet:** the app checks it every 10 minutes and imports only when this month or later changed. An import that would clear more than 10 duties waits for Import now. The server uses the service account `lv-zion-worship@lv-zion-duties.iam.gserviceaccount.com`. The "Header" and "Dates" locks on the Entry tabs let only the owner's church account change headings and columns.
- **Sheet limits:** the import pre-check allows 240 rows, while the server stops at 300 duties (120 songs) and shows its own message. A deletion that matches several rows waits for a person. Moving a service leaves its requests and song lists on the original ID.
- **Songs:** `setlists` and `songStats` are for signed-in members only. The Signal song robot writes through the `songIngest` function with a token (`SONG_INGEST_TOKEN` in Secret Manager). The cloud Signal hub, if it is ever switched on, needs the same token.
- **Another app shares this Firebase project.** Errors from `worshipVercelReconcile` ("time must not be empty") belong to it.
- **View as** (account menu, administrators only) shows the app as a chosen member sees it, with changes off. Use it for live checks; never sign in with someone's PIN.
- **Accounts for releases:** `gh-hosting-deploy` needs Cloud Functions Viewer, because the Firebase tool checks that the Hosting API is on. Do not remove it without adding `roles/serviceusage.serviceUsageConsumer`.
- **Decided, not to be reopened:** members are not made to choose a new PIN (Anthony, 2026-11-11). The schedule is public on purpose.
- **Browser tests:** a test file hangs if `--test-name-pattern` matches none of its tests. A local `functions/.env.lv-zion-duties` makes one backend-guard unit test fail.

## January 1, 2027 guesses for loosely written files (live)

The owner asked Little to be less strict, because the leader approves every row anyway. Little now offers its best match where a file says "Parking" without a number, has a misspelled or short name, or writes a date or service another way ([README](../README.md#planning-a-month)). The matching is in the app (`app/lib/import-guess.js`); the function only lets a heading repeat in a table and keeps an unreadable date on its merged rows. Who may change what, the month plan review and Save stay as they were. Tests: `tests/unit/import-guess.test.mjs` and `tests/browser/assistant-files.test.mjs` (all nine departments). Before the release: an Android 15 emulator and Safari's engine with made-up files. Not checked: a signed-in import on the live app, and how the model reads a real loosely written photo.

## Still open

- The December 19 changes to Little and the Presider page have not been checked on a real phone.
- Check that December 2026 to December 2027 exist (Manage, Data), add the 2027 feast services by hand, and make sure the Sheet's own script reads the 2027 Entry tab ([README](../README.md#the-google-sheet), step 5). Not checked from this repository.
- Look for "phantom" 2027 services from the old Raw Data import: a day with no regular service, with `sheetSyncedAt`. Only Anthony deletes them, in the app.

## Release history

Newest first. The full notes for each release are in this file's Git history (before December 24, 2026) and in the linked pull requests.

| Released | What changed for members | Record |
|---|---|---|
| Dec 26, 2026 | Little updates the schedule from a photo, PDF, spreadsheet, CSV or link, with Undo | `b1b83a3`, #125 |
| Dec 26, 2026 | Photos and files work in Little on a phone | `88d599c`, #121 and #123 |
| Dec 19 | Little holds still while you type on a phone | `ec7c19b`, #107 |
| Dec 19 | Presider: Glory, Thanks and Choir on one line, X instead of Change | `b6c0377`, #108 |
| Dec 19 | Little opens as a sheet on phones, not the whole screen | `a227d01` |
| Dec 17 | Compact layout, from the [approved design](reviews/2026-12-17-compact-revision.md) | `de62af5`, #103 |
| Dec 15 | Help explains how to reach Can't make it | `97891d1`, #95 |
| Dec 15 | [Duty checks](reviews/2026-12-15-duty-integrity.md), all 44 Functions and the rules | `5c613fe`, #94 |
| Dec 15 | Full review: undo and sign-out fixes, contrast, cleanup | `9c84197`, #91 |
| Dec 13 | Song slider stops, Songs only on Home, whole month in My Duty, one-tap Fill gaps | `f077ac7`, #83 to #90 |
| Dec 12 | December redesign: timeline, Tasks, pastel colors, glass, lyrics search, gliding slider | `0a087ac`, #76 and #82 |
| Nov 18 | A leader can create a member from the department search | `08e685a` |
| Nov 11 | Fifteen review suggestions: PIN changes sign out other devices, safer imports, song data closed to the public, newer libraries | #54 to #59 |
| Nov 10 | [Review cleanup](reviews/2026-11-10-review.md) | #53 |
| Nov 6 | Children's Teachers | #50 |
| Oct 11 | Faster start: push notifications load only when needed ([review](PERFORMANCE-REVIEW.md)) | `41e1cdc`, #43 |
| Oct 6 | Sheet checked every 10 minutes; Fill learns two months of habits | #41, #42 |
| Oct 2 | Fill and duty rules, View as, Import now, one look | #30 to #37 |

## How to undo

- App: Firebase console, Hosting, Release history, Rollback.
- Rules: Firebase console, Firestore, Rules, history.
- Sheet: File, Version history in Google Sheets. To stop the app writing,
  turn off Write changes to the Sheet in Manage, Features.
