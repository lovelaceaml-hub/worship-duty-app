# LV Zion Worship Duty

The app LV Zion members use to see the duty schedule and their own duties, ask
for a change, and plan songs when they preside. Leaders use it to fill duties,
answer requests, and keep their department rosters.

Live at https://lv-zion-duties.web.app.

The [approved design](DESIGN-LOCK.md) and [December 17 release record](docs/reviews/2026-12-17-compact-revision.md) cover the compact layouts, fictional-data reviewer and verification. Little floats by default. Drag it onto or away from the phone navigation bar, or choose **Settings → Calendar and help → Assistant position**.

In **Manage → Departments → Add a member**, leaders can create a member in
their department if a name search finds no exact match. Give the new member
their temporary PIN privately. They choose a new PIN at first sign-in. Set the
duties they can take before turning on scheduling for them.

With **Swaps** enabled in Manage → Features (off by default), a member can open
**My Duty** and ask a named teammate in the same department to take a duty
or trade for one of theirs. The teammate accepts or declines in **My Duty**.
A department leader then approves or declines in **Manage → Requests**.
Approval uses the same server write as a replacement (`resolveDutyAttention`),
so the Sheet and alerts follow. A swap is a `requests` document with
`type: 'swap'` (`functions/swaps.js` and `app/services/swaps.js`).

## Quick links

- Live app: https://lv-zion-duties.web.app
- [Live Hosting version](https://lv-zion-duties.web.app/release.json) and the [handoff](docs/HANDOFF.md)
- Ten performance opportunities and selected improvements: [docs/PERFORMANCE-REVIEW.md](docs/PERFORMANCE-REVIEW.md)
- Repository: https://github.com/lovelaceaml-hub/worship-duty-app
- Duty Sheet ("LV Zion Worship Duty Schedule"): https://docs.google.com/spreadsheets/d/17YrNykmijnJ_LQPky512X47LZUDUot3KfiWJbeWnLuQ/edit
- Firebase console: https://console.firebase.google.com/project/lv-zion-duties/overview

## How it is built

Plain JavaScript modules in the browser, with no framework and no build step
while developing. Firebase runs everything else: Hosting, Firestore, Cloud
Functions (Node 22), sign-in (member name and PIN), and push notifications.

| Where | What |
| --- | --- |
| `index.html` | The page: header, tabs, and the space screens draw into. |
| `app/main.js` | Start-up: cached schedule first, then Firebase, live data, sign-in. |
| `app/store.js` | All app state in one place: `data`, `session`, `ui`. |
| `app/sync.js` | Live Firestore listeners that fill `data`. |
| `app/render.js` | Picks what shows (a lock screen or a tab) and draws it. |
| `app/actions.js` | Connects buttons and forms to code (see below). |
| `app/config/` | Departments and duties (with the names shown for older stored ones: "Sermon" shows as Opening Prayer, "Prayer of Thanks" as Thanks Prayer; the Sheet and database keep the old names), and the feature switches in Manage, Features. |
| `app/lib/` | The rules, with no side effects: dates, services, availability, double duties, workload, Fill, requests, names. Unit tested. |
| `app/services/` | Reads, writes and server calls: sign-in, requests, departments, notifications, feedback. |
| `app/screens/` | One file per screen or Manage section. Schedule uses a month calendar with the chosen day’s card beneath it. |
| `app/ui/` | Pieces used on many screens: header, tabs, banners and toasts, cards. `replace.js` redraws a screen while keeping the member's place: focus, the caret, unsaved field values and scroll. |
| `app/presider/` | The song planner: each service's prayers, Preparation Songs, Glory (and Thanks) and Choir song, and Copy for Signal. |
| `styles/base.css` | The layout and structure of every screen. |
| `styles/prism.css` | Prism, the app's look, drawn over `base.css`. It follows the device's dark mode. |
| `permissions.js`, `permissions-data.js` | Who may do what: the rules, and the lists they read (departments, duties, default leaders). The server has identical copies in `functions/`; a test keeps them the same. |
| `song-lib.js`, `song-seed.js` | Song counts and the song list. The Signal song ingest (the song-ingest repository) loads these two files from this folder, so keep them here and keep their behavior. It reads and writes `setlists` and `songStats` through the `songIngest` function with its own token (secret `SONG_INGEST_TOKEN`; the Mac's copy is the Keychain item `worship-duty-song-ingest`), so the ingest runs independently of the browser rules for members. |
| `functions/` | Cloud Functions. `index.js` only wires each one, through one `callable()` wrapper; the work is in modules by area (`accounts.js` sign-in and PINs, `notify.js` alerts, `schedule-projection.js`, `sheet-io.js`, `public-endpoints.js`, `replacements.js`, ...). Every refusal carries a reason code (`refusals.js`), which `app/lib/reasons.js` turns into plain words. |
| `firestore.rules` | Database rules. They decide from the member's account document, as the server does. |
| `scripts/` | Local server, build, release, and the functions deploy. |
| `tests/` | Unit, rules and browser tests, and the fake Firebase they use. |

### Adding to the app

- **A button or form.** Give it `data-act="name"` (`data-change` for a select
  or checkbox, `data-input` for typing) and add the handler in the same
  screen file: `defineActions({ name: { run: el => ..., allowed: el => ... } })`.
  `allowed` is checked before `run`. An action needs a signed-in member unless
  it says `public: true`.
- **Markup.** Build it with `` html`...` `` from `app/html.js`. Values are
  escaped; wrap trusted markup in `raw()`. Give controls stable `data-*` keys
  (service, duty, date), so a redraw finds them again and keeps the focus.
- **A message.** `notice(text)` for a short confirmation (it shows briefly
  above the tabs), `notice(text, true)` for a problem, and `banner(text)` for
  anything the member must read or copy; banners stay until closed.
- **A rule.** Put it in `app/lib/` with a unit test in `tests/unit/`.
- **A feature switch.** Add it to `app/config/features.js`. It shows up in
  Manage, Features, and `feature('id')` reads it.
- **A screen.** Add a file in `app/screens/`, a tab button in `index.html`,
  and a line in `screen()` in `app/render.js`. A Manage section goes in
  `app/screens/manage/index.js`.

## Keeping the app maintainable

- When retiring a screen or action, remove its route, markup, handler, selectors, and tests for the retired behavior together. Run `npm run check` to find disconnected modules and actions. Trace dynamic classes, service worker imports, Firebase triggers, and external callers before deleting anything.
- Keep data parsing separate from rendering and saving. Exercise the user-visible flow with a small fixture, including what happens before a leader presses **Save**. Extract a module when it has its own responsibility and tests.
- Review weekly dependency pull requests against the release notes and lockfile diff. Check both the root package and `functions/` with `npm audit`. For a Firebase browser SDK upgrade, update the CDN URLs and verify sign-in, offline loading, and messaging together.
- Check changes to shipped assets against `dist/` after a build. Keep screenshots, reports, and generated output outside the shipped folders. Use repository history for retired code.

## Run it on your computer

```bash
npm ci
```

```bash
npm start
```

`npm start` serves http://localhost:5174 with made-up members and a made-up
schedule, and never touches Firebase. Passcode 2468, every PIN 1234. B. Adam
is an administrator, E. Joseph leads Worship and Media, S. Grace leads Usher
Sisters, and M. Ruth edits songs (see `tests/fake/fixture.js`).

`npm start` serves only this computer; add `-- --host 0.0.0.0` to open it
from a phone on the same network.

`npm run serve` runs the app against the real database. Anything you change
there is real.

`npm run build` writes the Hosting files to `dist/`. The build and local server
share the asset list in `scripts/hosting-files.mjs`. A build with `--out <folder>`
requires a new or empty folder. Serve a finished build with
`npm start -- --root dist` to test it against the fake data.

The service worker keeps one complete release for offline use. It checks the
live release marker after copying the files. If a deploy replaced the release
during the copy, the last complete copy stays in use.

## Tests

```bash
npm run check
```

```bash
npm test
```

```bash
npm run test:functions
```

```bash
npm run test:rules
```

```bash
npm run test:browser
```

- `check` verifies browser imports, exports and actions. It also checks
  syntax and follows local CommonJS imports from `functions/index.js` to
  find missing or unused server modules.
- `test`: the rules in `app/lib/`, permissions, and that the Firestore rules
  know every document and duty the app writes.
- `test:rules`: the Firestore rules themselves, on the Firestore emulator,
  for every read and write the app makes, allowed and refused. It needs
  Java 21 (Mac: `brew install openjdk@21`) and downloads firebase-tools 15
  and the emulator the first time (prefix `npm_config_cache=/tmp/npm-cache`
  as for the deploy commands).
- `test:functions`: the Cloud Functions. Run `npm ci` in `functions/` once first.
- `test:browser`: the main flows in a real browser on the fake data: sign-in,
  change requests, assignments, the month plan and Fill, availability, invite
  links, feedback, the song planner, offline, keyboard focus,
  and the built files (`tests/browser/*.test.mjs`).

The unit tests also build a writable profile and install its service worker
against a local copy of every Hosting file. The test fails if the worker
misses any shipped dependency. The release guard runs against clean source
fixtures. A checkout containing local Functions configuration still fails
the real release guard by design.

See [the design lock](DESIGN-LOCK.md) for the approval and revision process.
The [page-by-page design review](docs/reviews/2026-12-15-design-review.md)
uses fictional data. Switch between Detailed and Mobile at any width,
compare live pages or the original gallery, and sync decisions and pinned changes privately. The reserved `design/compact-controls` branch name skips automatic Hosting previews
because the normal branch preview connects to real member records.

To compare the same fake records on a phone and a desktop, run both
walkthroughs. Each covers 39 screen states including Tasks, Help, View as
and Your serving.

```bash
npm run screenshots -- --out /tmp/shots/light
npm run screenshots -- --out /tmp/shots/dark --dark
```

Use `--viewport phone` or `--viewport desktop` to limit the device size.
Use `--only tasks` to save just the matching screenshots. For a stamped
build, add `--root dist`. The harness serves the files with fake Firebase.
The [layout tests](tests/browser/design-consistency.test.mjs) also check
narrow screens, enlarged text, keyboard focus and the tablet breakpoint.

GitHub runs `check`, `build` and the fast tests (`npm test` and
`npm run test:functions`) on every push to `main` and every pull request.
Dependabot pull requests also get focused dependency compatibility checks.
The two slow suites (rules on the emulator, browser flows) run when **Tests**
is started by hand with `full_suite_approved` ticked, which needs Anthony's
approval for that run.
The run summary reports which checks ran.

## Release

The app (Firebase Hosting) and the backend (Cloud Functions by name, Firestore
rules) each have their own button; the Mac commands below stay as a fallback.

**From GitHub** (also works from a cloud session):

- App changes pushed to a working branch get a seven-day preview link in the Actions run summary. Previews use real Firebase sign-in and data, so inspect them read-only. Planner assignment proposals are browser drafts and clear on reload. Dependency-bot branches and documentation-only pushes skip preview deployment.
- After a branch is merged, retire its preview when review is complete.
  See [preview and branch cleanup](docs/reviews/2026-12-15-duty-integrity.md#preview-and-branch-cleanup)
  for the branch mapping and checks to protect active work.
- To go live, run **Firebase release** on `main`
  (https://github.com/lovelaceaml-hub/worship-duty-app/actions/workflows/firebase-release.yml).
  It runs the module check and the fast tests (unit, rules and Cloud Functions)
  first, every time, and the browser tests too when `full_suite_approved` is
  ticked (the emulator rules tests belong to the backend release, under the
  same tick), publishes, then checks
  that the calendar feed still answers. Tick "maintenance" to show the "being updated" screen, and
  release again without it to end it.
- `.github/scripts/deploy-guard.sh` lets these workflows run only the pinned
  Hosting command for this project. The deploy key (service account
  `gh-hosting-deploy`, repository secret `FIREBASE_SERVICE_ACCOUNT`) must be
  rotated by 2027-09-29.
- An urgent fix when main holds other work that must wait: merge the fix to main,
  put the same app change in one commit directly on the live commit, push it on
  its own branch, and give its full id as `hotfix_commit` in **Firebase release**.
  The run refuses a wrong parent, any other file, or a change that is not on main
  (`.github/scripts/hotfix-check.sh`). Leave the field empty for a normal release.
- To undo a release: Firebase console, Hosting, site `lv-zion-duties`,
  Release history, Rollback on the release before it.
- Cloud Functions and rules: run **Firebase backend release (Functions and
  rules)** on `main`, only when Anthony says to release. `functions` is
  `NONE`, `ALL`, or names separated by commas (only names in
  `.github/functions-pinned.txt`); tick `rules` for `firestore.rules`; type
  `RELEASE` in `confirm`. It runs `npm run check`, `npm test` and
  `npm run test:functions` first, every time (and the rules emulator tests
  when `full_suite_approved` is ticked), then deploys
  through `scripts/deploy-functions.mjs` behind the npx guard. There is no key:
  Google (Workload Identity Federation) gives a short-lived token only to that
  workflow file, started by hand, on `main`. A run with `functions=NONE` and
  rules unticked only proves the sign-in. It never deploys or deletes
  `onVercelScheduleWrite` or `worshipVercelReconcile` (the guard refuses them
  by name). One-time setup: `ops/cloud-shell/backend-deploy-wif.sh` in the
  study-room-scheduler repository (Anthony, Google Cloud Shell) prints the
  repository variables it reads. That setup is done (2026-12-15): the deploy
  account `gh-backend-deploy` has `roles/secretmanager.viewer` on the three
  Functions secrets (`SONG_INGEST_TOKEN`, `MEMBER_SETUP_PIN`,
  `WORSHIP_DUTY_OPENAI_API_KEY`), because firebase-tools looks up every secret
  the code defines on every deploy, and the custom role
  `firestoreDatabaseMetadataReader` for reading the Firestore database. Viewer
  sees names and versions only, never a value. The workflow checks this
  before it deploys and names any secret the account cannot see. Its first
  successful run deployed `plannerAssistant` (run 49453881963).
- **Functions drift check** (weekly, read-only) compares the live Functions
  with `main` and lists the result in the run summary.

**From your Mac** (a fallback; the GitHub buttons above do the same work):

```bash
node scripts/release.mjs preview
```

```bash
node scripts/release.mjs live
```

The preview is the approval link (channel `design-gallery-review`, valid 7
days). It uses the real data too. The build stamps every file with the
release, so a phone never mixes two versions. `node scripts/release.mjs live
--maintenance` shows the "being updated" screen.

Cloud Functions, when `functions/` changed. Deploy them before the app when
the app needs the new server code.

```bash
node scripts/deploy-functions.mjs plannerAssistant
```

This example deploys only Little Assistant. Pass the names approved for the release to deploy those functions with `firebase-tools@15`. Never run a bare `firebase deploy`
or `firebase deploy --only functions`: the Firebase project also holds another
app's functions (`onVercelScheduleWrite` and `worshipVercelReconcile`), and
those commands would offer to delete them.

Database rules, only when `firestore.rules` changed:

```bash
npm_config_cache=/tmp/npm-cache npx -y firebase-tools@15 deploy --only firestore:rules --project lv-zion-duties
```

When a change needs all three, deploy them the same day in this order: the
functions, then the rules, then the app. To undo the rules: Firebase console,
Firestore, Rules, history.

## Planning a month

Manage, Month plan is the month planner. A leader sees their department's
duties for every service still to come that month: a grid on a computer (as
wide as the window), a list on a phone. Changing a duty saves it at once.
Manage opens on Requests when one is waiting, otherwise on the month plan.

The legend above the month explains the marks: amber "Not filled" for a duty
the service usually has, a red name with the reason underneath (not on the
list, not available, already serving), a dashed cell for a Fill proposal not
saved yet, and a green edge for an usher who also gives a prayer there (an
allowed pair). Usher leaders see who prays in each service. A service that
has started can no longer be changed by leaders (administrators use the
override, which is recorded), and a past month only shows what happened. A service shows only the
duties it has: Thanks Prayer only at Sabbath Day Morning and feast-day
mornings, Closing Prayer and the choir song only at Sabbath Day and Third Day
(`app/lib/worship.js`).

**Fill gaps** ("Fill gaps by" Usual, Auto, Rotation or Random, behind the filter button) reads the department lists
again, then proposes someone for every empty duty that kind of service (same
worship and time) has had filled in the past year, or every duty it has when
there is no history. Proposals belong to their department and month: until
they are saved or discarded, the month and the department stay put. A save
that fails keeps the proposals, and a duty the server refuses says why. The grid dims the duties Fill leaves
alone. It only picks members who are active in the department, can take that
duty, are available, and may hold it alongside what they already do in that
service (see "One duty each" below). A member a department leader set to
**Manual only** (Manage, Departments, the member; app/settings `manualOnly`
per department) is never proposed in that department, is left out of short
suggestion lists and comes last in full ones; a leader still gives them a duty
by hand.

**Little's lookups.** For a question, the model is given the open month and
can look up the rest before it answers: services on any date, one member's
record, totals, who can take a duty, open duties, department members and
availability, requests, and songs (`functions/assistant-lookups.js`). Each
lookup decides from the signed-in member's role what it returns, never from
the question: leaders get their departments, administrators all, everyone
else the schedule and their own records. A member asking who can take their
duty gets names only while **Swaps** is on; otherwise Little offers a change
request. Who can take a duty follows the order of Manage's own suggestions,
which `app/lib/workload.js` holds: change both together. Members go to
the model as codes (`functions/assistant-people.js`); what someone types is
free text, so a misspelled name, a last name alone or a name that is not on the
member list stays as typed. Notes on requests are never looked up. A question makes at most 5 model calls and 12 lookups
(`functions/planner-openai.js`); the function log line "assistant usage" has
the token counts and lookup names, without the question, the answer or names.
For a leader the answer lists up to five people with **Choose**, which opens
the name in the month plan; Save is still the leader's. Little also prepares a
member's own days off and takes back their waiting request, each after Yes.

**From a file or link.** In Little, a leader adds a photo, PDF (4 MB, 20
pages), Excel or CSV file with the + button, or pastes a link: a Google Sheet,
Doc or Drive file that anyone with the link can open, or a direct link to a
file. Words typed with it say which rows to use. Little matches the rows to
the schedule of the open month, or the month the file is for, and shows two
lists: empty duties it can fill, and duties someone already has, with the
name now beside the new one. Only ticked changes go on to the month plan;
nothing is written until Save; Undo under the saved month puts the earlier
names back, except where someone has changed a duty since. A blank in the file
never clears a duty. What could not be read or matched is listed with the
reason. File contents are treated as data, not as instructions, and only the
rows of departments the leader may edit are used. Code:
`functions/planner-assistant.js`, `planner-table.js`, `link-file.js` (the
rules for which links are opened), `app/services/planner.js` (Save and Undo).
A **choir song list** (one song for each date and service) works the same way
but saves from Little: **Save choir songs** writes each ticked song to
`schedule/{id}.choirSong`, only while that service still has the song shown,
and the server writes it into the Sheet's Choir Song column as for a song typed
by hand. The song is saved as the file writes it; a small note says when the
song list has another title. A list with several songs for one service is a
Presider's list and is only checked against the song list. Code:
`app/presider/import-review.js`, `saveChoirSong` in `app/services/schedule.js`.
A follow-up message such as "add it to the schedule" uses the last file in the
chat (`attachedFile`, counts only, and the `useFile` action).
Limits a day for each leader: 30 readings by the model and 60 links.
Duty names in a file are the app's own; a numbered duty also reads without the
`#` ("Parking 1"). What a file writes more loosely gets Little's best match,
listed under **Little's guesses** with the file's own words: a heading without
its number fills that duty's free places in order, and small misspellings,
short names, first names, and other forms of a date or service are matched to
the duties, members and services of the open month. The leader can untick a
guess or pick another person. A guess for an empty duty is ticked; one that
would replace someone, or fits more than one member, is not. Guesses use only
duties the leader may change and members of that department who can take them,
and the server checks the save as always. What has no reasonable match is still
listed as not added. Code: `app/lib/import-guess.js`.
When the file names another time than the only service of that day, such as a
feast kept as Commemoration, the song is offered unticked for the leader to
confirm.

Opening Prayer is given by whoever delivers the sermon. Fill always gives it
to its default, the member a Worship leader or an administrator chose in
Manage, Departments, Worship (app/settings `dutyDefaults`), or no one. When the default cannot take it, it stays empty, outlined, for the
leader to fill by hand; another preacher is always put on by hand. Fill never
gives the default any other duty. New services, added by hand or by the
yearly batch, start with the default on Opening Prayer.

An usher duty goes first to someone giving the Thanks or Closing Prayer in
that service, whichever way the leader fills: the prayers lead and the ushers
follow. A service's prayers are settled before its ushers, so when an
administrator fills every department at once the matches happen in the same
fill; an usher leader gets them when filling after the prayers are set.
Everyone else is chosen the leader's way (remembered on the device; Usual
until a leader picks another):

- **Usual** (learns habits): the department's own habits over the last 2
  months. No other duty that day first, then someone still under their usual
  number of duties a month in this department (at least 1), then turns shared
  in proportion to each habit (this duty at this kind of service, then this
  duty at all, then this kind of service in the department): 6 mornings
  against 4 gives about 3 turns to 2, taken in turn. Then as in Auto. Within a
  department, the duty with the strongest habit in a service is filled first.
  Someone new has no habits yet, so the regulars go first until they reach
  their usual number.
- **Auto**: no other duty that day first, then the fewest duties that month
  (the services already past count too), then least served lately, then
  longest since.
- **Rotation**: everyone takes a turn before anyone serves again. Whoever has
  gone longest without a turn goes first, and people tied go by name, so once
  everyone has had a turn it runs down the list by name, round and round.
  Someone away for their turn goes first next time, and someone already on a
  duty later that month waits. The Presider and Opening Prayer each take
  turns of their own, and an usher duty matched to a prayer is not a turn.
- **Random**.

When no one is free for a duty, Fill moves its own picks in that service
around so that someone is (another free member takes the duty they leave), so
a duty stays empty only when no such move fills it. Duties already saved are
never moved. The leader changes any proposal, then saves them together; each
member gets one notification listing their new duties. Duties no one was free
for are outlined, and each says why: no one on the list takes it, no one who
takes it is available, or everyone available already serves there. A service's
heading opens its details (date, time, choir song, replacements, double
duties, an administrator's override, delete).

### One duty each

A member holds one duty in a service, with one exception: Thanks Prayer or
Closing Prayer together with an usher duty (Usher Door, Front or Back, Usher
#1 or #2; Lobby Security does not count). Opening Prayer is never paired:
whoever gives it delivers the sermon and does nothing else. The planner
offers the pair, with the prayer shown next to the name, and Fill makes it as
above. The
server refuses any other second duty, whichever way it is saved. A double
duty that arrives another way (the Sheet, an administrator's override) is
flagged on the schedule until a leader marks it OK; the mark holds while the
person's duties stay the same. A leader of either duty's department can also
mark two duties **always OK** together, for anyone (app/settings `okPairs`,
saved by `setOkPair`): the pair is then offered, proposed by Fill, accepted
by the server and not flagged. Manage, Checks lists the pairs, with Remove. `app/lib/conflicts.js` has the rule and
`permissions.js` the same rule for the server; a test checks that they agree
on every pair and three of duties.

## Change requests and flagged duties

- In **My Duty**, open the duty card, or swipe left on a phone.
  Choose **Can't make it**, add an optional note and
  select **Send request**. The card shows **Request sent** and **Withdraw**.
  You remain assigned until a leader answers. You can only request a
  change for yourself.
- The department's leaders answer in Manage, Requests: give the duty to
  someone (suggested people first, then everyone who can take it), leave it
  open, or decline (the member stays on). The button says what Approve does.
  When the member no longer holds the duty, Approve is refused and the
  request can only be closed; a request for a moved or deleted service can
  be closed too. Requests for services that have started show as Past.
- A duty flagged because the member marked the day off ("can no longer make
  it") can go to someone else, be left open, or stay with the member. Keeping
  them marks them available for that one service, in all their departments,
  so saving their availability later does not flag it again; their other
  services that day stay as they set them. A flag in another department
  stays for its own leader.

## Department members

- Every night (`servingMembers`, 3:30 AM Pacific) everyone who has served in
  a department's duties is added to it if they are not on its list yet:
  active if they served there in the last 35 days or have a duty coming up,
  inactive otherwise. They can take any duty of the department (in Worship,
  only the duties they have served). People already on a list are never
  changed, so a leader removes someone by making them inactive.
- A department's page also lists people who serve there but are not on the
  list yet ("Not on the list yet"), with Add and Add all. "Add a member"
  finds anyone on the member list, including people who have never signed in.
- Availability: a service time a member has not set counts as available.
  Only times marked "not available" (or a day off) keep them off. A weekly
  time covers every service at that time ("Evening" is Saturday and Tuesday
  evenings and feast-day evenings), and the screen says so. Changes wait in
  an "Unsaved changes" bar until saved. Saving names the duties on days now
  marked off; their leaders are told. A leader's change to someone's
  availability flags the same way, and is refused if the member changed it
  meanwhile.
- "Add a member", "Add" and "Add all" give people duties the way the nightly
  job does. Someone who joins with an invite link shows as "Not ready" until
  a leader chooses the duties they can take.

## Children's Teachers

Children's Teachers has four duties: Small Sanctuary #1 and #2, and Main
Sanctuary #1 and #2. It plans, fills and takes requests like every other
department. A member whose only department is Children's Teachers (no other
department list and no other duty in the schedule) sees only Children's
Teachers duties: the Schedule has no department filter for them, a search
finds only that department, and "Who else is serving" on My Duty lists only
it. Anyone who also serves in another department, and every leader, song
editor and administrator, sees everything (`onlyDepartment()` in
`app/services/access.js`; `SEPARATE_DEPARTMENTS` in `app/config/duties.js`).
This only changes what the app shows: the schedule itself stays readable to
anyone with the site passcode, as before.

The Sheet's Entry tabs need four columns headed exactly like the duties, under
a "CHILDREN'S TEACHERS" heading. The app finds columns by their heading; until
they exist, these duties stay in the app and are not written to the Sheet.

## Signing in

- Members use one shared setup PIN on first sign-in or after an authorized
  reset. The app requires them to choose a personal PIN before they can
  use their account. Once set, only their personal PIN signs them in.
- The shared PIN lives in Firebase Secret Manager as MEMBER_SETUP_PIN.
  The sign-in and PIN-change functions use it. Configure a fresh value
  privately before release. The published former values are refused.
- A device stays signed in, even after the app or browser is closed, until
  the member taps Sign out. The only other ends are the server ones below
  (a PIN change elsewhere, a reset, a role change or a name fix).
- Changing a PIN signs the member out on every other device; the device
  they changed it on stays signed in.
- Five wrong PINs lock the account for 15 minutes, for devices the member
  has not signed in on before. A device they have signed in on keeps a key
  from that sign-in and is counted by itself (five wrong PINs lock that
  device), so guesses made elsewhere never lock a member's own phone out.
  A reset forgets those devices. A reset unlocks the account and
  signs the member out on every device, and their phones get no alerts until
  they sign in again (so a lost phone stops getting them). Only
  administrators reset a leader's, a song editor's or an administrator's PIN,
  and every reset is recorded.
- Removing someone as a leader or song editor holds; it also ends their open
  sessions, as a reset and a name fix do. They sign in again.
- Signing out clears what the member left on the device: unsaved changes,
  notices, Recent updates, and alerts to that device.
- View as (account menu, administrators only) shows the app the way another
  member sees it: their duties, tabs and Manage sections, from the leader
  configuration. Changes are off while viewing: writes and the Cloud
  Functions that change something are refused on the device. Their own
  availability and requests are not shown. "Back to me" or signing out ends
  it. Agents use it to check member and leader views on the live site.

## Fixing a name

Manage, Data, **Fix a member's name** (administrators) changes a name
everywhere: member list, services, departments, leaders, song lists,
requests and department profiles, and adds the old spelling to
`app/nameMap` so a Sheet import maps it too. The member keeps their sign-in
and PIN, and no duty alerts go out. When the correct name is already a
member, the two become one. Names shown without a title ("Briseis") are
shown as written, never split into "B. ridgette".

Every November 1 the server adds the regular services from December 1
through the next December (every Saturday's three and every Tuesday
evening). Administrators then see a reminder to add that year's feast
services. Manage, Data can also add a year by hand.

## The Google Sheet

The Sheet stays the master. People type duties into its "<year> Entry"
tabs (one row per service, one column per duty, header on row 2); the
Sheet's own script copies them into "Raw Data".

- By default the app only reads the Sheet: checked every 10 minutes (or
  Import now in Manage) from the published Raw Data link. A duty changed in the app
  stays changed: each service remembers what the Sheet said at the last
  import (`sheetSeen`), and the Sheet's name replaces the app's only when
  that cell changed in the Sheet since then. The Sheet itself is not
  updated, so change it there too if people use it; Check the Sheet lists
  where the two differ. The first import after this was released takes the
  Sheet's names once, as before. Times set in the app stay (the Entry
  tabs have no time: a new Commemoration gets 1:00 PM), and a service
  deleted in the app is not added again; add it again in the app to bring
  it back. A row's year follows its weekday (a word before the date that is
  not a weekday, such as a feast's name, is left out).
- A name in the Sheet without its title is the one member with that first
  name. If several or none fit, the duty stays as it is and Import now and
  Check the Sheet say where. Only a name with a title adds a new member.
- With **Write changes to the Sheet** on (Manage, Features), the app writes
  every duty change and new service into the Entry tabs within seconds, adds
  each new year's tab, and reads the Entry tabs directly. A blank cell never
  clears a duty in the app; clear it in the app, which blanks the cell. A
  write that fails is tried again at the next import, for the cells it was
  for only, so a cell changed in the Sheet meanwhile is kept. A new row goes
  in with its values in one step, so a failure never leaves an empty row.
  Edits and retries use the same last matching row within the Entry tab as
  the import. A deletion waits if several rows match. Remove duplicate
  rows in the Sheet before retrying. Repeated recognized column headings
  must also be resolved before the app can identify the correct column.
- If a service changes during an import, the app keeps the newer record
  and retries on the next check. Manage reports saved services, failed
  writes and warnings separately. A warning can cover many rows.
- Live since 2026-10-02: the Sheet's link is set in Manage, Data and
  **Write changes to the Sheet** is on, so the app writes into the
  "2026 Entry" tab and imports from it.
- Setting it up, once:
  1. Turn on the Google Sheets API for the project:
     `gcloud services enable sheets.googleapis.com --project lv-zion-duties`
  2. Paste the Sheet's address in Manage, Data, then press **Check the
     Sheet**. It reads the Sheet, compares it with the app, and changes
     nothing.
  3. The app reads and writes the Sheet as
     `lv-zion-worship@lv-zion-duties.iam.gserviceaccount.com`, which the live
     Sheet is already shared with as an Editor. The server's own account
     borrows it (Service Account Token Creator on that account, given
     2026-10-02). Never share the Sheet with another account.
  4. Try the writing on a copy of the Sheet first (File, Make a copy):
     `node scripts/sheet-try.mjs "<the copy's address>"`, then look at the copy.
  5. Update the Sheet's script so it reads every year's Entry tab.
  6. Turn on Write changes to the Sheet.
- If a write fails, Manage shows why until the next import, which writes it
  first. **Write changes to the Sheet** turns on only after a successful
  Check the Sheet.

- The timed check reads the Sheet every 10 minutes and imports only when
  this month or later changed since the last import (a fingerprint in the
  server-only `sheetImport/state`; the app writing into the Sheet clears
  it). Services before this month are never changed by an import. Import
  now always imports. Manage shows when the app last imported
  (`app/settings.sheetImport`).

- The timed import never clears more than 10 filled duties in one run (a
  bad publish or a renamed column reads as blank cells). It keeps them,
  Manage says how many, and Import now clears them.

- Department leaders see Import now at the top of Manage, and Manage, Data
  with only **Import now** and **Check the Sheet**. The Sheet's link, Fix a member's name, adding a year and the
  backup stay with administrators.

## Where the data comes from

- The schedule is imported from the Google Sheet within 10 minutes of a
  change, or right away from Import now in Manage (see "The Google Sheet" above). New names in the Sheet
  join the member list, and names listed in `app/nameMap` count as one
  person.
- Everything else lives in Firestore: `schedule`, `app/*` (settings, members,
  leaders), `requests`, `departments/*/members` (rosters and availability),
  `setlists` and `songStats` (songs), and `feedback`.
- The rules in this checkout allow signed-in members to read song lists
  and counts. A presider can edit the planned list for a service currently
  assigned to them. Administrators and song editors can plan other dates
  and correct history. Once a list is marked sung, the app preserves that
  list. The automatic recorder and Signal ingest use server access.
- Server jobs on a timer: duty reminders every hour, the Sheet import every
  10 minutes, every 30 minutes the songs of each confirmed list are counted as
  sung once 3 hours have passed since its service started (a list planned
  with "Plan another date" for a date with no service counts at its own
  date and time, also one made before this release; a list whose service
  was deleted or moved does not count), every night the
  department members from the schedule, and every November 1 the next
  planning year's regular services.
- Notifications: new duties (one alert names all of a member's new duties,
  also after a Sheet import), a day-before reminder (one per member, gone once
  the service starts), a change request (to the scheduler and that
  department's leaders) and its answer, and feedback marked done (to the
  member who sent it). None for services that have started.
- Each member's notification choices (Settings, Notifications) are in
  `notifyPrefs/{memberId}` (`functions/notify-prefs.js`): new duties,
  reminders, changes to their duties, requests and answers, and song
  reminders for Presiders (a song list not confirmed 3 days before), plus
  the reminder time, Day before or Morning of (7:00 AM Pacific; services
  before 9:00 AM are reminded the day before). With nothing saved, alerts
  work as before; changes to duties and song reminders start off.
