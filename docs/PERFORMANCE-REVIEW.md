# Performance review

The table records the October 2026 review. The estimates describe expected effects. For observed timings, see the measurements below.

The December 2026 pass addressed items 5 and 10. Schedule sync skips repeated metadata notifications when neither documents nor the cache/server source changed. The service worker fetches up to six release assets at once and finishes the current batch before discarding an incomplete cache. Browser and service-worker tests exercise the cache-to-server transition and failed installs.

## Ten opportunities

| # | Improvement | Evidence | Expected impact | Effort and safeguards |
| --- | --- | --- | --- | --- |
| 1 | Load Firebase Messaging only when needed for push. | [`connect()`](../app/firebase.js) previously awaited the optional SDK and its support check before startup could attach schedule and sign-in listeners. | Removes an optional network dependency from every ordinary startup. | Low. Preserve enabled push on reopen, local alerts, unsupported browsers, retries and saved-token cleanup. Shipped in PR #43. |
| 2 | Load privileged and infrequently used screens on demand. | [`render.js`](../app/render.js) statically imports Manage and other screens; [`Manage`](../app/screens/manage/index.js) imports all of its sections. | Less JavaScript downloaded and evaluated before the first screen. | Medium. Action registration, circular imports and offline release caching need care. |
| 3 | Reduce historical song data loaded by the planner. | [`presider/data.js`](../app/presider/data.js) listens to the complete `setlists` and `songStats` collections. | Lower initial reads and memory as song history grows. | Medium. Preserve editors' history and counts, and request older data when needed. |
| 4 | Separate near-term schedule loading from history loading. | [`sync.js`](../app/sync.js) subscribes to every schedule document, whereas the device cache retains services from 62 days back. | Lower first-load reads and memory as years accumulate. | Medium to high. Past services, annual workload, Fill's history and planning must still receive their full required data. |
| 5 | Avoid schedule-wide work for snapshots with no document changes. | [`sync.js`](../app/sync.js) always rebuilds `data.services`, queues a cache save, checks alerts and requests a redraw after processing `docChanges()`. | Avoids unnecessary work on an unchanged snapshot. Frequency is unmeasured. | Low to medium. The first snapshot, including an empty schedule, must still settle loading and remove stale cached records. Done in the December 2026 pass. |
| 6 | Cache derived filtered and sorted schedule lists. | [`shownServices()`](../app/screens/schedule/index.js) filters and sorts the schedule whenever the screen is recomputed. | Less repeated CPU work on redraws. | Medium. Invalidate for schedule, clock, feature, filter, name-map and search changes. |
| 7 | Precompute searchable service text. | The October code was [`matches()`](../app/screens/schedule/index.js), which rebuilt date labels, assignment text and normalized strings per service per search. The Schedule has no search of its own now; the search that replaced it is [`app/ui/search.js`](../app/ui/search.js), which looks through what is already loaded. | Faster search with a large schedule. | Medium. Rebuild when services or displayed member names change. |
| 8 | Group calendar services by date once per render. | [`monthGrid()`](../app/screens/schedule/calendar.js) filters the month's service list separately for every day cell. | Replaces repeated scans with one grouping pass. Benefit is bounded by the relatively small monthly list. | Low. Keep day ordering, selected-day behavior and accessible labels unchanged. Merged in PR #47. |
| 9 | Avoid full-screen DOM replacement for unrelated live updates. | [`render.js`](../app/render.js) requests a screen render for background updates; [`replaceMarkup()`](../app/ui/replace.js) recreates markup while preserving fields, focus and scroll. | Less DOM work and fewer layout changes while the app is open. | Medium to high. Preserve live badges, unsaved fields, focus, caret and clock transitions. |
| 10 | Download service-worker release assets with bounded concurrency. | [`storeRelease()`](../sw.js) fetches and caches discovered files sequentially. | Faster completion of an offline release install on a high-latency network. | Medium. Keep all-or-nothing activation, release stamps and rollback behavior. Done in the December 2026 pass: six files at a time. |

## Selected change

Item 1 was the strongest overall benefit relative to its small scope and was
shipped in PR #43. Of the remaining opportunities, item 8 is the smallest
contained improvement: the calendar previously scanned every service for
every day cell. It now groups services by date once, then looks up each cell.
This changes grouping from 42 scans of the monthly services to one pass plus
one lookup per cell, while preserving service order within each date. The
benefit is bounded because a month normally has relatively few services.

Larger opportunities, such as splitting screen code or narrowing schedule and
song history, have more potential impact but need broader changes and
additional safeguards. Calendar grouping does not change data reads, state,
ordering, filtering, or accessibility labels.

The optional-Messaging implementation and its startup comparison remain
documented in PR #43 and the build log below.

## Verification

### PR #43 startup comparison

The fake-browser comparison ran the original source from starting commit
`ed133b9` and the changed source against the same fake Firebase, with a
deliberate 1,500 ms delay on the Messaging response:

| Version | Messaging requests before the passcode screen | Passcode screen ready |
| --- | --- | --- |
| Original | 1 | 1,987 ms |
| Changed | 0 | 122 ms |

This is a controlled demonstration of removing a blocking dependency, not
a live-site speed estimate. Network latency and device speed vary.

- The calendar browser test checks that all three services remain present
  for a multi-service day and that its accessible label still reports the
  service count.
- Module check: 69 modules and 147 actions passed.
- Unit and source-rules tests: 106 passed; one server Fill property test
  skipped because the Functions packages were not installed.
- Browser tests: all 110 passed, including seven new push tests.
- Release build: passed; existing browser tests also exercised stamped
  builds, maintenance mode and offline releases.
- The push tests simulate notification permission, token delivery and
  cleanup. They do not send real notifications or change production data.
- No Functions or Firestore rules changed. Their deployment is not needed.

### Calendar grouping

- `npm run check`: 69 modules and 147 actions passed.
- `npm test`: 106 passed; one server Fill property test skipped because the
  Functions packages were not installed.
- Browser tests: all 110 passed serially against fake Firebase, including the
  multi-service calendar count and accessible-label check.
- `npm run build`: passed.
- No Functions, Firestore rules, or production records were changed.

## Build log

- 2026-10-10: Reviewed the ten opportunities against the current source,
  selected optional Messaging loading, implemented it, and verified startup
  and notification regressions with fake data. Production was not deployed.
- 2026-10-11: Both PR checks passed after the GitHub billing restriction
  cleared. With Anthony's explicit approval, [PR #43](https://github.com/lovelaceaml-hub/worship-duty-app/pull/43)
  was merged to `main` at `41e1cdc` and released as a full replacement through
  the [Hosting-only production workflow](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/38176442125).
  The workflow passed its pre-release checks, deployment and live calendar
  check. Production serves release `r1791754381268` with maintenance off.
  Read-only checks confirmed HTTP 200 for the live site and documented
  calendar feed, the expected release metadata and deferred-Messaging code.
  No Functions, Firestore rules or production records were changed by this
  release. Updated the handoff to record the completed deployment.
- 2026-10-18: Grouped calendar services by date once per render, selected as
  the smallest contained improvement among the remaining opportunities.
  Module checks, unit tests, all 110 serial browser tests, and the Hosting
  build passed. No production deployment was performed.
