# Worship Duty compact layout review

December 17, 2026. Design approved and release authorized. The [design lock](../../DESIGN-LOCK.md) defines the visual identity, data boundaries and release process.

[Production](https://lv-zion-duties.web.app/) was published as `r1797549240645` from [`de62af5`](https://github.com/lovelaceaml-hub/worship-duty-app/commit/de62af5865af4487a3e617f844dc307cb675a937) on December 17, 2026.

## Production verification

- [PR #103](https://github.com/lovelaceaml-hub/worship-duty-app/pull/103) merged the approved application. The [main branch check](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50179915934) and [Hosting release](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50179915929) passed. The release reran 179 client and source rule tests, 269 Functions tests and 283 browser tests on the merged commit. All 731 passed with no skips. Firebase Hosting recorded release `1797549245992000`.
- All 192 static files matched the build using the live release stamp. The root document and service worker matched. [Release metadata](https://lv-zion-duties.web.app/release.json) reported maintenance off and draft mode off. The calendar route returned HTTP 200 and a calendar content type. No backend code, database rules or Sheet configuration were deployed.
- The preceding Hosting build was `r1797385739444` at `97891d1`. If a rollback is needed, confirm the active release in the Hosting console and locate that exact version.
- The merged design branch, the completed phone-review channel and the obsolete preview for PR #101 were removed. The test project's corresponding sign-in domain was retired. Both review rounds were preserved in the private database and an offline archive. The remaining previews belonged to open PRs #97 and #98. Uncommitted worktrees were preserved.
- Private backup in Drive under `Automation/Backups`, named `Worship Duty - design approval and project archive - 2026-12-17.zip`. The ZIP includes the offline two-round comparison, historical outputs, private decisions and a checksum manifest. The Drive checksum matched the local archive before local cleanup. Never serve the archive or its Decisions directory.

## Approved design target

The first round resolved 27 pages in favor of After. The follow-up integrates the five requested changes and restores the three earlier layout choices. The final review covers the eight rows in the table below, all **Keep After** for comparison `7fe746c67458`, at 390px with standard text, light appearance and the fictional administrator. This resolves all 35 page decisions across both rounds. The earlier review remains a separate record.

The approval source is the completed review export supplied on December 17. The eight choices were saved via the authenticated reviewer and verified by direct readback. The separate instruction to merge and deploy authorizes this release. Private comments and reviewer identities stay out of the repository.

The approved implementation is [7f95b58](https://github.com/lovelaceaml-hub/worship-duty-app/commit/7f95b58e09bf28a68bc294a7e4155d0526380403). Its Git trees are `1299cdb0d4c321bf9162299fa914d8d2702e52db` for app and `21c14d49051d566fceeb500e2c1ac2392e63a0b0` for styles. The original screenshots and the approved review fingerprint are the references for future visual comparisons. Keep the interactive reviewer and sample SDK out of Hosting releases.

## How to replay this review

Extract the private archive and open `Review/index.html?review=compact` or use the [rebuild instructions](2026-12-15-design-review.md#rebuild-the-isolated-file). Offline copies use fictional data and have no cloud session. The first round is complete. Its private decisions stay with review `5209b688f264`. The December 17 changes follow that review and the additional direction for compact spacing and Little. The new comparison has a separate fingerprint, `7fe746c67458`. **Before** is the previous proposal from [bcef8ef](https://github.com/lovelaceaml-hub/worship-duty-app/commit/bcef8ef). **After** is the compact revision from [7f95b58](https://github.com/lovelaceaml-hub/worship-duty-app/commit/7f95b58).

1. Start with the eight revisions. **Review → All live pages** opens the full list. **Review → Review revisions** returns to the shorter list. The two lists and the Mobile and Detailed layouts share the same records for each page. The gallery and the previous round have their own scopes.
2. Use **Compare** to see both full device frames. Choose **Before** or **After** to try a single pane. On a phone, the single app pane uses the height available above the review controls. On very short displays the outer page can still scroll. The simulated app and review controls have independent navigation.
3. Choose **Keep Before**, **Keep After** or **Adjust**. In Adjust, choose the starting pane, point to individual elements, try changes, and use **Save & next**. **Undo** and **Reopen** remain available. Reassigning or approving inside a simulated app never records a design decision.
4. In a future hosted review, check **Synced** for private feedback. Each browser needs its own verified sign-in. No prior decision is submitted as a new vote. See the [feedback guide](2026-12-15-design-review.md#private-feedback-in-firebase) for offline changes and conflicts. Design approval remains separate from a release.

## What to test

| Page | Behavior in After |
| --- | --- |
| Checks | The member, date and both duties stay visible. **Reassign** reveals eligible alternatives per duty. **Allow once** keeps a single exception separate from permission to pair duties permanently. The heading opens the service. |
| Leaders | Role, members and Add align across rows. Long names remain readable. The native picker adds a member and removal still asks for confirmation. |
| Request a change | Send immediately or type an optional note. The heading takes initial focus so a phone keyboard can stay closed. A failed send preserves the note. Administrator assignment overrides retain their separate required explanation. |
| Returning to Schedule | Both samples simulate an old Week preference. After ignores it and opens Month. Sliders show department filters only when a choice exists. Weekly availability, date groupings and planning periods remain available. |
| Song history | Check the compact chart, aligned category counts and song titles. An unsung song needs no extra last-sung row. Sung songs show their count and last date. Large type uses stacked controls. |
| Settings | One row of compact color swatches. Under **Calendar and help → Assistant position**, choose Floating, Navigation bar or Hidden. The alert colors and chat entry remain available to authorized users. |
| Month | Compact calendar rows are 28px at default phone text size. Duty markers sit below the numbers. The grid grows with enlarged text. |
| Choose songs | Compact titles expand on tap or keyboard focus. The grip still supports drag, keyboard movement and a position dialog. |

Little starts above the phone tabs. Drop Little into the bar to reserve a slot or drag it away to return to floating. The normal app remembers a placement on the device. The sandbox deliberately keeps that preference in memory for the current sample. Switching reviewer layouts keeps the mounted sample. Reset and selecting a different starting page create new samples. On wide screens the navigation bar is at the top, and docking uses spare room beside it when available.

The broader spacing pass shortens My Duty date gaps, Manage summaries and data instructions. Service date and time share a line where both fit. Closing the editor uses a named icon. A single prayer summary replaces repeated text. Fill actions stay above the navigation fade. Little yields space to sticky decisions and returns to its corner after they scroll away. Scrolling can temporarily pass content behind a floating launcher. The page provides extra end clearance, and the launcher can be moved, docked or hidden.

## Measurements

Local Chromium, 390 × 796 CSS pixels per pane, light theme, 100% text, July 7 fictional administrator. Each number describes the named component in the same starting state. Values are rounded. The percentages do not describe the entire app.

| Component | Previous | Compact | Height saved |
| --- | ---: | ---: | ---: |
| First conflict, collapsed | 248px | 142px | 43% |
| Nine-department roster | 736px | 478px | 35% |
| Request sheet | 522px | 276px | 47% |
| Calendar grid with weekdays | 247px | 167px | 32% |
| History month chart and readout | 343px | 277px | 19% |
| Song table in the initial sort | 943px | 560px | 41% |
| Color swatches | 116px | 52px | 55% |
| My Duty timeline | 719px | 629px | 13% |
| Manage home first request | 257px | 222px | 14% |
| Service editor | 1,278px | 1,079px | 16% |
| Data tools | 1,270px | 1,060px | 17% |

Four complete conflicts fit where two were visible. Reassigning takes one additional tap to reveal the suggestions. Allowing once still takes one tap. An open change request can still be sent in one tap. The picker retains full-height buttons even when keeping the more compact song layout. A saved Week preference now opens a larger month calendar, an intentional increase for that starting state.

[Checks](../design/redesign-2026-12/reviewer/revision-planning.png) · [Leaders](../design/redesign-2026-12/reviewer/revision-leaders.png) · [Request](../design/redesign-2026-12/reviewer/revision-request.png) · [History](../design/redesign-2026-12/reviewer/revision-history.png) · [Phone reviewer](../design/redesign-2026-12/reviewer/revision-phone.png) · [Desktop reviewer](../design/redesign-2026-12/reviewer/revision-desktop.png)

## Verification and hosting

- [Cross-browser design checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50175863880) and [full suite](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/50176036182) run on the application revision. The full suite passed all 857 tests with zero skips. This includes 179 client and source rules tests, 126 Firestore emulator tests, 269 Functions tests and 283 browser tests. The design workflow repeated the 283 browser tests successfully. They count once.
- All 2,875 paired measurements passed the [matrix](../../tests/design/matrix.mjs), including repeated states. Chromium recorded 1,005 samples, Firefox 935 and WebKit 935. The matrix checks 35 states at 21 widths in Chromium, Firefox and WebKit, plus enlarged dark text at four widths and extra scenarios. Chromium found no serious or critical axe issues on the 35 standard examples in both themes. The [reviewer tests](../../tests/design/workspace.test.mjs) check both layouts, short and full queues, frame state, notes, simulated saves and gallery images. The previous reviewer and new reviewer share the same private test project. The earlier round's 35 decisions were verified through readback. This round's automated checks use fresh sessions and avoid writing real reviewer choices.
- On the hosted revision, touch simulation passed for dragging into and out of navigation at 320px and 390px. A simulated reassignment, sending a blank-note request, the settings selector, and end-of-page checks at 320, 390, 768 and 1280px also passed. Device checks use browser emulation. A physical device, OS keyboard, screen reader and native text preferences need hands-on verification. Automated geometry and accessibility results cover the tested states only.
- Firebase Hosting site `lv-zion-duties`, channel `phone-review-63c532ab`, release `1797547460454000`, version `73a5915dcf689220`. Retired after release. During design review, the live site stayed on release `1797385742428000` at commit `97891d1`. The design review did not change production.
- The original hosted review files were `index.html` (SHA-256 `f3f1bf5bff0fd358274b67faa1b5badcce8296e12742df5fbb672c4d8b55362e`), `previous.html` (`38d7154c1405a92ebb943a0fed2369d4e0f8bc9ffb0d1e8dab6bb9c043e49591`) and the existing 219 fictional gallery images. All 221 files matched the staged bytes. The temporary URL was retired. Access to cloud review records requires a verified reviewer.

## Next revision

Read both versions from the project checkout. Do not redirect the private reports into the repository or public build logs.

```sh
node tests/design/read-review.mjs 7fe746c67458
node tests/design/read-review.mjs 5209b688f264
```

For an offline rebuild of this comparison, follow [the isolated build procedure](2026-12-15-design-review.md#rebuild-the-isolated-file) with the exact Before commit. Preserve the archived viewer bytes separately. Use a fresh output directory and check the gallery digest. Restore the archived HTML as `previous.html` at the same level as `index.html` so both can use the same relative `gallery/` paths. Keep the Firebase CLI config and temporary files outside that directory. The review build must use the restricted test-project configuration and fake app SDKs. For a newly authorized review, create a new isolated channel, restrict sync to its exact host in the test project and deploy only that channel with `--no-authorized-domains`. Use the latest released code as the new baseline. Verify the served bytes, the active revision in each viewer, private readback, the production release and the expiry. A future design revision requires its own release authorization.
