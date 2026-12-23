# LV Zion Worship Duty review, December 15, 2026

**[Worship Duty](https://lv-zion-duties.web.app) shipped as `r1797385739444` from `97891d1`.** [PR #94](https://github.com/lovelaceaml-hub/worship-duty-app/pull/94) delivered the refactor, design changes, Functions and Firestore rules. [PR #95](https://github.com/lovelaceaml-hub/worship-duty-app/pull/95) aligned Help and What's new with the phone and computer controls.

The review started from `59ff9f3` on main. The full test run passed 849 of 849 tests before the last unused code cleanup. See [production verification](#production-verification) for the focused reruns and live comparisons.

## What was checked

At the start of the review, the [live release marker](https://lv-zion-duties.web.app/release.json) identified writable release `r1797369438888` from `9c84197`. The intervening commits on main changed documentation only. I built that release from a clean archive with the published stamp. All 189 hosted static files matched the rebuild byte for byte. The release marker stayed the same through the comparison.

The [read-only backend comparison](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49688670921) found that all 44 Functions managed by this repository matched main. Two other Functions in the shared project have a different owner and are excluded by that workflow. The first attempt to inspect the previous live rules was denied. The emulator exercised the proposed rules. After deployment, a separate read through the Firebase CLI account verified the released rules.

The review covered the browser module graph, screens and actions, service worker and offline storage, sign-in and role changes, scheduling, department workflows, member availability, requests, covers, swaps, assistant, songs, exports, notifications, Sheet sync, calendars, Functions, Firestore rules, dependency locks, CI and release scripts. Automated checks covered the full module graph and shipped files. Manual review concentrated on code where one action spans users, documents, or systems.

## Findings and changes

| Area | What could go wrong | Change and evidence |
| --- | --- | --- |
| Shared devices | Offline writes, undo actions and late reads could outlive the member who started them. View as could display the administrator's personal tasks. | Cancel queued work on identity changes. Scope subscriptions, pending feedback, roster reads and notification history to the active member. See [member lists](../../tests/unit/member-lists.test.mjs) and [browser interleavings](../../tests/browser/session-integrity.test.mjs). |
| Service edits | Moving a service in two writes could leave two records or lose the original. A stale schedule could overwrite changes on another device. | Read the destination and current source together. Create the new record and delete the old one in a single transaction. Only change focus after the move succeeds. See [schedule rules tests](../../tests/rules-emulator/schedule.test.mjs). |
| Simultaneous decisions | Marking one double duty could remove another leader’s decision or accept a changed assignment. A failed deletion could put an old service back after a refresh. | Merge marks against the current document and check the exact duties. Roll back only the local change that failed. Ignore late responses after a member change. See [interleaving tests](../../tests/browser/session-integrity.test.mjs). |
| Sheet sync | Concurrent edits could disappear, failed writes could count as saved and a completed retry could erase a newer failure. | Require the version used for planning, create only missing services, merge roster additions transactionally and acknowledge only the queue version sent. Check [write-back tests](../../functions/test/write-back.test.js). |
| Duplicate rows and headers | The import used the last matching service row. An edit could update the first, and deleting one could expose the other. | Within a year tab, match the same normalized service for reads, edits and retries. Hold ambiguous deletions. Reject duplicate recognized headings. See [Sheet sync](../../functions/test/sheet-sync.test.js). |
| Imports and assistant | Quoted tabs could break CSV. Trimming could shift a TSV header. The assistant used different prayer names than the schedule. | Separate [table parsing](../../functions/planner-table.js) from model requests, preserve empty columns and reuse the duty names. The Excel precheck allows 240 populated rows including headings. The server counts up to 120 assignments or song rows. Wide tables can contain multiple assignments per row. |
| Tasks and backups | Counting rendered markup produced incorrect totals. Sent swaps could disappear or wait on the wrong person. A backup omitted swaps. | Count the underlying records, separate teammate and leader decisions, expire an exchange when either service starts, and include swaps in the backup. See [swap tests](../../tests/unit/swaps.test.mjs). |
| Notification settings | One device could overwrite another's choices. An unfinished push cleanup could delay sign-out indefinitely. | Queue choices in order and merge against the current document. Start both token cleanups while signed in and bound the wait to four seconds. See [push tests](../../tests/browser/push.test.mjs). |
| Song permissions | Every signed-in member could write lists and counts under the previous source rules. A stale presider name could confer editing access in the app. | The app uses the current scheduled assignment. Editors and admins can plan other dates and correct history. Direct member edits to sung lists are blocked. See [member rules tests](../../tests/rules-emulator/members.test.mjs). |
| Song history and keyboard access | Recording could count a no-op as success or rely on an outdated service. Fast key presses could move focus to the wrong song. | Read the current list and service in one transaction. Count committed changes only. Restore focus during the redraw. Check [recorder tests](../../functions/test/song-recorder.test.mjs) and [browser flows](../../tests/browser/flows.test.mjs). |
| Calendar and display | Impossible dates could roll forward. Identical service labels could generate different identifiers or default times across outputs. | Align date validation, service identifiers, Pacific display times and defaults across the schedule, calendar feed, public schedule and assistant. See [parity tests](../../tests/unit/services.test.mjs). |

## Design and formatting

The changes keep the existing light and dark appearance, service colors, navigation, movable Little and reduced motion settings. I used a writable local build with fake Firebase, a fixed Pacific clock and made-up records so the preview banner did not affect the measurements.

| Area | Finding and change |
| --- | --- |
| Tasks and What’s new | Long names, notes and alert counts ended in ellipses. Task rows now wrap, use the shared card treatment and keep each action beside its content. Group headings are full-width buttons. The actions are at least 44 pixels tall. |
| Headings and page width | Manage repeated its heading on phones. The desktop tabs covered the title slot, leaving account pages without a visible title. Account pages have a centered 640-pixel maximum width and display the content heading where tabs take over. Manage subpages use their own heading once. |
| Save feedback | A pending save could appear behind the desktop tabs. The existing notification area now shows desktop saves and long offline messages. A browser test checks the position of the message against the actual tab bar during a resize. |
| Controls | Settings, Availability, member profiles and Features used several switch designs. They now share one 51 by 31 pixel switch. Focus preserves the state color. The Manage scope selector and New service button wrap in reading order. The current and corrected name fields stack on narrow screens. |
| Text size | Converted 25 fixed text sizes in Help, Your serving, charts and other shared controls to scale with the root size. The Help carousel follows changes in the active card height even when the window size stays the same. |
| Instructions | Help now illustrates all six active alert colors with Little’s actual artwork. Help, Features and assistant confirmations direct members to My Duty. The service editor explains what stays on the original date when moving a service. |

The [screenshot walkthrough](../../tests/browser/shoot.mjs) now opens an upcoming duty, confirms View as, returns to the original account and covers Tasks, What’s new and Your serving. It closes the local server after failures and reports the number of captures. The final run produced 156 screenshots across 39 states, two viewport sizes and both themes. The separate offline comparison pairs these with pre-design captures from the functional branch. Some states look identical. The comparison is not a screenshot of live member records.

The [layout tests](../../tests/browser/design-consistency.test.mjs) exercise widths from 320 to 1280 pixels, both sides of the tablet breakpoint, keyboard focus, long text and enlarged text up to 22 pixels. The screenshots document a subset of app states. Assertions on visible text, geometry and behavior are the automated checks. There is no automatic pixel baseline.

## Redundancy and release checks

- One listener implementation handles permission scope, duplicates and teardown for requests and cover asks. Four paths now share one song catalog load, with retry after failure. The assistant shares its button arrow. The original Signal library and seed are unchanged.
- The module check covered 132 browser modules, 235 actions and 42 Functions modules. It now checks local Functions dependencies without starting the SDK. The [worker installation test](../../tests/unit/service-worker.test.mjs) verifies the complete built asset set against a cold offline installation.
- A PostCSS pass parsed 34 stylesheets and 3,091 rules containing 10,230 declarations after the refactor. I removed a shadowed height declaration and kept four compatibility fallbacks for overflow and transitions. No exact duplicate rules or byte-identical shipped files were found. This scan cannot identify every visually equivalent selector.
- Both npm audits returned zero known vulnerabilities after updating the transitive Functions dependency `semver` from 7.8.5 to 7.8.6. The Hosting source guard passed. The backend source guard passed on a clean export and its 42 self-checks passed. Local private configuration remains excluded from test fixtures and disallowed by the release guard.
- Older PRs [45](https://github.com/lovelaceaml-hub/worship-duty-app/pull/45), [60](https://github.com/lovelaceaml-hub/worship-duty-app/pull/60), [66](https://github.com/lovelaceaml-hub/worship-duty-app/pull/66), [67](https://github.com/lovelaceaml-hub/worship-duty-app/pull/67), [68](https://github.com/lovelaceaml-hub/worship-duty-app/pull/68) and [71](https://github.com/lovelaceaml-hub/worship-duty-app/pull/71) were checked for overlap. The assistant naming and markup issues from 71 are addressed here. Preview policy, self-scheduling and dependency upgrades remain separate decisions. These six PRs and their branches remain open.

## Verification

| Suite | Files | Passed |
| --- | ---: | ---: |
| Client unit tests and source rules | 27 | 179 |
| Functions on Node 22 | 32 | 269 |
| Firestore emulator, demo project | 7 | 126 |
| Chromium with fake Firebase | 40 | 275 |
| **Total** | **106** | **849** |

The suites ran locally in batches. The browser suites ran again during the design pass. The final changes had focused reruns, including all 32 flow tests and 42 Manage tests. The Functions and rules source did not change during the design pass. Focused reruns are excluded from the count. One repeat run exposed a keyboard timeout after a reorder. Following the fix, the same-frame test passed three times in isolation and all 32 flow tests passed together. The final accessibility pass found no serious or critical axe issues on the covered light and dark screens. Run the [documented checks](../../README.md#tests) to reproduce the suites.

### Linux browser verification

The [first GitHub run](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49688230831) passed 848 of 849 tests. At 320 pixels with enlarged text, the suggested member’s name made the whole approval card too wide. A wider local font reproduced the problem. The card now wraps long names, department cards can use one column, and the summary tiles share space according to their labels. The test keeps its original viewport check and also verifies a long unbroken name and the member count label.

The [second run](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49689535554) passed all 849 tests. A [follow-up run](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49689972640) with the final summary tile adjustment exposed a race in the notification test. Registration can finish before the local notification callback. The revised test holds the service worker lookup open until the token is stored, then checks the exact number of alerts and the order of Messaging calls.

The [full GitHub run on `15a10ed`](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49691105474) passed all 849 tests across 106 files with no skips or cancellations. A subsequent cleanup removed the unused song history sort labels, an unused planner filter binding, a test import and redundant test callback parameters. The metadata omitted when moving a service and the permission helpers that inspect their arguments remain intentional.

The offline comparison includes an additional Manage example with 22-pixel text in a wider font. At a 320-pixel viewport the original page measured 372 pixels across and the new one measured 320 in both themes. See the [branch test runs](https://github.com/lovelaceaml-hub/worship-duty-app/actions/workflows/tests.yml?query=branch%3Acodex%2Fduty-integrity-review) for cloud results. The Hosting preview has a separate workflow.

## Production verification

[PR checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49693801801) and the [main build](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694002486) passed. The merged tree at `5c613fe` was identical to the reviewed tree at `c52b88f`. The release workflows ran focused checks. The 849-test result belongs to the separate full run above.

| Check | Evidence |
| --- | --- |
| [Backend release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694080981) | All 44 named Function updates succeeded. The Firestore rules compiled and were published. |
| [Deployed Functions](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694476908) | Source files matched for 44 of 44. The two Functions owned elsewhere were outside the deployment. |
| Firestore rules | The active default rules matched [the release file](https://github.com/lovelaceaml-hub/worship-duty-app/blob/5c613fe/firestore.rules) byte for byte. The SHA-256 was `0e3f33ffa24bbba39ba18e1f702ce736cf4e1de57b22a361cd124213b18b5bcd`. |
| [Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694471865) | The [release marker](https://lv-zion-duties.web.app/release.json) showed `r1797385126769` at `5c613fe` with maintenance and draft mode off. The calendar returned HTTP 200 and `text/calendar`. |
| Static assets | Rebuilt the merged tree with the production release stamp. All 191 static files matched the public site byte for byte. The marker was unchanged before and after comparison. |

### Follow-up checks and Hosting update

- [Cleanup regression checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49694683810) passed 57 Functions and offline tests plus 117 browser tests on the PR #94 release code.
- In My Duty, the request button is exposed by swiping left on a phone or opening a card on a computer. The illustration uses the action name shown in My Duty. The FAQ, numbered steps and What's new explain both paths. The instructions also name the Review songs step.
- The [first check](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695424699) caught an ambiguous test selector. The [rerun](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695681780) passed all 47 browser and four offline tests after matching the exact heading. Both focused runs used temporary runner configuration. Their app and test files matched the respective releases. These counts overlap the 849 tests above. The visual comparison captures the design review before the final Help and What’s new wording changed.
- The [main build](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695903556) and [Hosting deployment](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49695951603) passed at `97891d1`. Release `r1797385739444` was writable, the calendar returned HTTP 200 and all 191 static files matched the rebuilt tree. No Functions or rules changed after `5c613fe`.

## Preview and branch cleanup

The [initial preview](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49688229983) hit the 50-channel limit. Removing 49 obsolete previews freed space for the [successful review preview](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49693762680). The preview attached to the open PR #71 was retained. All temporary previews and branches created for this review and its follow-up checks were retired. At the final check, only live and the open PR #71 preview remained.

A verified Git bundle preserved the original branch tips before cleanup. Of 48 old remote branches retired, 13 had been merged directly or by PR, 29 were part of the December redesign in PR #76, two matched merged trees and four were closed, superseded proposals. The six branches with open PRs and the separate sync source were retained. Local cleanup archived 94 obsolete branch names and removed 27 clean worktrees. Uncommitted work and its shared dependencies were preserved.

For future cleanups, match each branch to the output of `bash .github/scripts/deploy-guard.sh channel "$branch"`. Check the site, current preview release, open PRs, exact branch tip and merged tree before removal. A squash merge can hide ancestry. Preserve active work, `live` and `design-gallery-review`. For this shared Firebase project, scope every Hosting command to site and project `lv-zion-duties`.

## Release boundaries

The stricter song rules are an intentional behavior change. Only the assigned presider, a song editor or an administrator may edit a planned list for a scheduled service. Recorded lists are protected from direct client changes. Deploy the matching Functions and rules before Hosting. The existing preview workflow publishes a temporary site backed by live data when a code branch is pushed. Use the [project release instructions](../../README.md#release) for this shared Firebase project.

Service moves are atomic within the schedule collection. They do not migrate existing requests or song lists to a new service ID. Google Sheets is a separate system and write-back is asynchronous. An interrupted network can still prevent remote token removal even after local sign-out finishes. Real push delivery, live Sheet writes, model calls, Signal ingestion, authenticated production sessions and physical iOS or Android devices were outside the local test run.
