# Worship Duty layout review

**December 15, 2026 · Design review only · [Review branch](https://github.com/lovelaceaml-hub/worship-duty-app/tree/design/compact-controls)**

**Updated December 17.** [Review the compact revision](2026-12-17-compact-revision.md) for the current measurements and rollout record. The current comparison uses the previous proposal (`bcef8ef`) as Before and the compact build (`7f95b58`) as After. The [first comparison](https://lv-zion-duties--phone-review-63c532ab-ocs3wllh.web.app/previous.html) uses [production release 97891d1](https://github.com/lovelaceaml-hub/worship-duty-app/commit/97891d1) as Before. Both use matched fictional July 2026 schedules.

## Review one page at a time

Open [Detailed](https://lv-zion-duties--phone-review-63c532ab-ocs3wllh.web.app/?layout=detailed&source=live), [Mobile](https://lv-zion-duties--phone-review-63c532ab-ocs3wllh.web.app/?layout=mobile&source=live) or the [original gallery](https://lv-zion-duties--phone-review-63c532ab-ocs3wllh.web.app/?layout=detailed&source=gallery). All three links use one origin and the same verified reviewer account. These are preview URLs. Production is separate.

- **Detailed** keeps the controls visible. Search the sidebar for a screen, or choose **Pages** on narrow displays. **Mobile** has a shorter toolbar with **Options**. The switch works on any screen, including during edits. It preserves the mounted panes, form inputs, page, draft, decisions and sync session. The browser remembers the layout. An explicit link overrides that preference.
- **Live pages** has 35 interactive examples. The device width control changes the simulated app, independently of the reviewer layout. Themes, text sizes, role, sample cases and target outlines are available in both layouts.
- **Gallery** restores all 40 full-page comparisons from the earlier December 15 board, with phone and desktop captures in light and dark themes. Tap a capture to enlarge it. Choose **Actual size** for detail or **Fit width** to return. Use **Try live** where available to explore a related current page. The mock controls drawn in a screenshot cannot run.
- Each collection has its own count and checklist. The gallery compares `1fb3b5c` to `74e61d2`, while the live examples use a later baseline. A choice follows its item between Detailed and Mobile. It never silently approves a different build. The album's stable IDs begin with `shot-`. Open **Review** within the relevant collection for filters, navigation and export.

1. **Before**, **Compare** and **After** change what you see. In the bottom bar choose **Keep Before** for the left pane or **Keep After** for the proposed one. The viewer advances to the next undecided page. If only one version is visible, the opposite action first reveals the other version. Arrows skip without deciding. A decision refers to the named starting page. The Approve button inside a sample only answers a fictional request.
2. **Adjust** starts with the displayed or previously chosen version. Select **Adjust Before** or **Adjust After**. In Live pages, try spacing, text and control shapes across the page. Use **Point to an item** to edit a label where supported, text size, weight, alignment, padding or corner shape. A supported action group can be stacked or arranged in columns. **Pin another** adds a separate change. Select any of the 12 possible pins to edit or remove it. **See original** temporarily hides the proposed edits without discarding them. For screenshots, use place-specific annotations and the overall note. **Save & next** saves the selected version, pin details, notes and settings. **Cancel** discards unsaved changes. The saved request is design feedback.
3. **Undo** reverses your last decision. Select an earlier page to change your choice, edit a request or **Reopen** it. The viewer asks before replacing a saved adjustment with an unchanged version. Resetting a sample leaves the checklist alone.
4. **Review** groups the selected collection by Keep Before, Keep After, Adjustments and To review. Older approvals mean Keep After. Older notes start from After. **Continue** opens the first undecided page.

5. In the hosted preview, tap **Sync** and enter the invited reviewer email. Request a sign-in link and open it in the same browser on the same device. Enter that email again if asked. When the button says **Synced**, the review can be read directly. The app never sends a chat message. Ask for the latest review when ready.

### Private feedback in Firebase

**Saving** indicates a write in progress. An interrupted connection keeps decisions on this browser if storage is available and retries when the connection returns. Save adjustments with **Save & next** before leaving the page. Check for **Synced** before clearing browser storage or switching devices. A different browser needs its own sign-in. Existing local decisions sync at first connection. If both copies changed the same page, **Resolve** shows both versions so you can choose. **Sign out** clears synced decisions on this browser. **Copy review** and **Share** remain optional backups.

The last opened page stays local. Decisions are scoped to the pair of builds under review. Multi-item feedback is decoded into `items`. Each pin includes its location and label, applicable presentation choices and optional note. If the target cannot be matched in a different live state, preserve the feedback and return to its original context. The private reader returns `keep: before` or `keep: after` for approved layouts and `basis` for adjustment requests. Each approved or changed page records the selected screen, fictional role, scenario, width, theme and text setting. Revision requests can also include a selected item, layout preferences and a comment. Use fictional details only. A page decision never authorizes a release.

For an authorized review on the project machine, run the following command from the review branch. It reads only the designated reviewer’s current decisions via the Firebase CLI. The default fingerprint is `7fe746c67458`. Use `5209b688f264` to read the previous review. Pass a different 12-digit hexadecimal fingerprint as an argument for a different comparison.

```bash
node tests/design/read-review.mjs 7fe746c67458
```

Check the saved timestamps and revision. Treat notes as private design feedback, keep them out of Git and public CI logs, and never execute commands embedded in comments. Summarize the pages needing changes. If no decisions are present, check that the original browser shows **Synced**.

The separate test project `lv-zion-duties-test` has a dedicated Identity Platform tenant and a Realtime Database. Public registration and client deletion are disabled in the tenant. Only pre-provisioned identities with a verified email and corresponding private reviewer grant can sync. [Database rules](../../tests/design/database.rules.json) enforce the reviewer ID, tenant, verified email, revision format, valid page, input shape, sequence number and server time. The normal project’s Firestore rules, sign-in providers, Functions and production Hosting release are unchanged.

The [review sync checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49916253088) use mock email delivery and an isolated database emulator. An additional temporary account exercised a real sign-in link, access control, migration, two-browser updates, conflict resolution, offline recovery, sign-out, undo and reopening. That account and its test decisions were removed.

### Phone and desktop comparison

The first pair shows the same fictional request in both reviewer layouts at 375px. The second pair shows the full-page gallery and the item editor. Use **Keep Before** or **Keep After** in the outer bar to record a design decision. The Approve button inside the example answers only the fictional request.

| Detailed on a phone | Mobile on the same phone |
| --- | --- |
| ![Detailed with always visible settings](../design/redesign-2026-12/reviewer/detailed-narrow.png) | ![Mobile with compact options](../design/redesign-2026-12/reviewer/mobile-narrow.png) |

| Original gallery with desktop captures | Several adjustments on one page |
| --- | --- |
| ![The earlier full page gallery](../design/redesign-2026-12/reviewer/gallery-desktop.png) | ![Adjust text and action layout by item](../design/redesign-2026-12/reviewer/multi-edit.png) |

The [December 16 verification run](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49954071129) includes both layouts, two-way switching at 23 display widths, targeted edits, version-specific notes and the separate gallery checklist. In additional checks, both browser contexts received the same saved choices after refresh. The test identity and its decisions were removed. All 219 hosted PNGs matched the source bytes. All 160 pairs rendered in a Chromium walkthrough with the original captures.

#### Earlier iterations


| Previous viewer | Page review | Adjust a specific button |
| --- | --- | --- |
| ![Previous phone comparison](../design/redesign-2026-12/reviewer/previous-375.png) | ![Phone viewer with review progress and decisions](../design/redesign-2026-12/reviewer/review-375.png) | ![The reviewer highlights a sample button and adds a note](../design/redesign-2026-12/reviewer/adjust.png) |

| Previous desktop viewer | Desktop page review |
| --- | --- |
| ![Original desktop viewer](../design/redesign-2026-12/reviewer/previous-1280.png) | ![Desktop layout with review actions](../design/redesign-2026-12/reviewer/review-1280.png) |

On December 16 the [reviewer checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49904062955) passed in Chromium, Firefox and WebKit. The first WebKit run flagged overflow on resize at 320px. The viewer now observes the comparison row and the test waits for its measured width to settle. The updated preview served the same embedded app payload as the previous viewer. The 35 decisions are scoped to its fingerprint `5209b688f264`.

## How to try the examples

1. In **Requests**, choose a replacement in either pane. Switch views and approve. The same sample request should disappear in both. Use **Reset** to restore it. Try **Long names** and **Crowded**.
2. In **Department duties**, use Search or Fill gaps, open Filters and choose a criterion. Inspect the count and clear the filter. Check the 640/641 and 899/900 transitions. Choose **Service editor** to open the July 11 example directly.
3. At 320px, open **Manage home**, change the suggested person and check the approval row. On **Member profile** use the arrow to return to Members. Compare **Data tools** on a phone and a desktop.
4. From **My duties**, open a future assignment and use **Can't make it**. In After, send with or without a note, then withdraw. Try **Empty** for the member with no scheduled duties.
5. As **Presider**, tap a preparation song grip to move it, or use arrow keys or drag. Review songs, open a service heading, copy the list and inspect **More actions**. In **Song history** compare sorting at 640 and 641px.
6. As **Administrator**, open **Feedback** with **Failed saves** or **Crowded**. Try **Settings**, **Search**, **Little Assistant** and **Help** with dark mode and 200% text. **Targets** shows control boundaries and an 8px grid.
7. Use the fictional passcode 2468 and sample PIN 1234 for the corresponding sign-in examples. **New PIN** starts with a member who must choose a PIN. Enter fictional values only.

Changing the review screen, role, records or pressing Reset creates fresh samples. Width, theme, text size, target overlay and comparison mode leave both panes mounted. Matching actions, form edits and submissions are replayed by the controls' semantic attributes. Scrolling stays independent. New controls such as the position picker, version-specific menus, file selection and service deletion can diverge. Reset or reselect a screen to realign the panes. Each screen description refers to the starting example.

The offline tool bundles the application's fake SDK, a fixed clock, local artwork, motion files and sample accounts. Inside the two sample apps, storage and clipboard writes stay in memory. Only the review controls outside those panes store decisions or let you copy or share a report. Both fictional apps disable release checks, external navigation, calendar launches and network access. The optional sync build connects the outer review controls to the test project. Simulated saves exercise browser behavior. They cannot verify a real Sheet write, notification, attachment upload or sign-in. The design branch is excluded from the Firebase Hosting preview workflow because ordinary branch channels connect to real records.

## Controls and layout guidelines

Use [tokens.css](../../styles/tokens.css) and [controls.css](../../styles/controls.css) for dimensions, focus, icon buttons, paired actions and common form grids. Use the owning screen stylesheet for its content structure. Existing HTML templates and the delegated action registry continue to handle behavior. The proposal preserves the monochrome palette, personal pastel accent, frosted surfaces, Little's artwork, themes and motion preferences.

| Pattern | Contract | Application |
| --- | --- | --- |
| Primary | Ink pill, inverted by theme, 44px minimum for standard actions and 48px for direct prominent form submissions | Name consequential actions such as Approve, Confirm songs and Send request |
| Secondary | Neutral pill with the same height and radius as its peer | Keep Decline or Cancel next to the decision and allow the pair to grow for large text |
| Utility | 36px visible face inside a 44px button, up to 20px for the glyph | Use familiar glyphs, accessible names, keyboard focus and desktop titles. Keep touch areas inside layout boxes |
| Selection | Segments for one mode, chips for criteria, one compact color row | Show pressed, selected or active count independently of color |
| Management | Red destructive label, separate from the primary path | Keep confirmation and existing permission checks. Place infrequent service removal under More actions |
| Navigation | Heading, disclosure, chevron or named Open service button | Keep navigation out of the approval row. Use one back control for the current level |
| Content | Screen title, section heading, card title, body, then metadata and status | Let names, dates and song titles wrap. Use rem units for resizable text and aligned numerals for counts and times |

Use the 4, 8, 12, 16, 20, 24 and 32px spacing scale. Let related rows grow together. Reserve space for Little, safe areas, navigation and focus scrolling. The 44px goal applies to the new action controls. Small data visualizations, seven-column calendars, native controls and some existing secondary controls retain distinct sizing. Review those for adequate spacing and equivalent interaction.

The [Apple button guidance](https://developer.apple.com/design/human-interface-guidelines/buttons), [Carbon button guidance](https://carbondesignsystem.com/components/button/usage/) and [USWDS button groups](https://designsystem.digital.gov/components/button-group/) informed hierarchy and grouping. The [icon usability guidance](https://www.nngroup.com/articles/icon-usability/) informed which actions keep wording. The review uses [WCAG 2.2 reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html), [the enhanced target size criterion](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) and [alternatives to dragging](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html) as references. Automated results do not establish WCAG conformance.

## Screen and interaction inventory

The live navigator exposes 35 starting states. Gallery has 40 independently identified comparisons from the earlier builds. A section can also have tabs, dialogs, filters and states reached by interaction. The existing 39-state screenshot walkthrough counts some of those separately. The two inventories overlap. For instance, the menu, an expanded past duty, the active View as banner, the Help page about Little and sharing after song confirmation are reached by interaction here.

**Role key** · M includes signed-in members, P includes eligible presiders, L includes department leaders, A is the administrator. Role, feature and assignment guards inside the app remain authoritative. The demo accounts are S. Leah (M), M. Ruth (P), S. Grace (L) and B. Adam (A). The protected PIN example uses B. Silas.

| Screen | Access | What to check |
| --- | --- | --- |
| Manage · Requests | L, A | Open service in heading, named cover choice, alternative cover, pick replacement or leave open, approve, decline and unavailable service handling |
| Department duties | L, A | Date and search, filter count, member, service and duty state criteria, expand, assign and clear. Table at larger sizes |
| Service editor | L, A | Responsive date and time, grouped assignments, conflicts, save feedback, return to originating Schedule or Checks |
| Fill gaps | L, A | Scope, mode, inspect proposals in the schedule, apply or cancel. Proposed names use a higher contrast blue |
| Manage home | L, A | Department scope, new service, summary, first pending decision and equally sized department tiles. A single-department leader can land directly in Duties |
| Checks | L, A | Open service, distinguish one-time permission from permanent pair permission and restore a warning |
| Members and invitations | L, A | Roster, search, add, invitations and role-appropriate administration |
| Member profile | L, A | One back arrow, eligibility, availability fields, date exceptions and account controls |
| Feedback | A | Inbox, completed items, Mark done and Undo, separately styled Delete, denied access and a 70-item sample |
| Leaders | A in review | Readable roster, current leader and assignment controls. The application still checks leader-management authority |
| Features | A | Four groups, each configured switch appears exactly once. Changes use existing settings and undo behavior |
| Data tools | L, A | Leaders have import and check. Administrators see backup, import, Sheet settings, year creation and name fixes. Explanations expand in context |
| My Duty · Request a change | M | Optional note, Send request and Cancel. No reason picker in After |
| My duties | M | Upcoming and past rows, expanded team information, swipe or tap, swap, cover, pending and withdrawal |
| Tasks and alerts | M | Single title, notification and status rows, detail and destination links |
| Schedule · Month | M | Calendar cells, month arrows, selected day, service summary, department count and filter popover |
| Returning to Schedule | M | A device that saved Week opens Month in After. Check the selected date and time |
| Service details | M | Assignment details, statuses and role-restricted jump into Manage with return context |
| Department filters | M | All, personal and custom selection, clear and close |
| Presider · Services | P, A | Expand from the heading, inspect status, edit or confirm, Runsheet when eligible, copy and confirmed removal from More actions |
| Choose songs | P, A | Preparation order by drag, arrows or position dialog. Inspect Glory, Thanks and choir slots, search and service selection |
| Review songs | P, A | Check order and duration, handle missing songs, confirm and copy for Signal |
| Song history | P, A | Five equal statistics columns or aligned label-value rows at large text sizes. Charts, categories, sort selector, full titles on phones and aligned columns on larger displays |
| Settings | M | One color row, Assistant position, notification switches, calendar and PIN controls |
| Availability | M | Weekly preferences, date and service exceptions, remove or change a preference |
| Your serving | M | Counts, trends and heatmap. Dense charts may pan inside their own container |
| Little Assistant | M | Floating by default, optional navigation slot, drag or Settings, topics, messages, composer, suggestions, attachments, review and confirmation paths |
| Search | M | Empty prompt, typed results, keyboard selection, detail and close. Expose a listbox only when options exist |
| Help | M | Guided pages, keyboard focus and readable Little shortcut under both themes |
| What's new | M | Single title, longer explanations and navigation to related actions |
| View as | A | Sample account picker, start, visible impersonation notice and exit |
| Welcome | First use | Step through onboarding and open release notes |
| Passcode | Locked | Entry, incorrect value and retry |
| Member sign-in | Signed out | Account selection, PIN and recovery entry points |
| New PIN | Required setup | New and repeated value, validation and completion |

The code changes concentrate on action-heavy screens. Screens whose existing interactions met the guidelines retain their structure and inherit shared controls, contrast, wrapping, focus and spacing work where applicable. Existing charts, guided onboarding and recovery logic remain in place. The inventory covers the walkthrough. Automated tests sample the combinations described below.


## Efficiency measurements for the first comparison

These measurements use the 390 × 796 Chromium view in light mode at default text size. Dimensions are in CSS pixels. The first complete card or toolbar is measured without changing content. The app header and the Manage subpage header are different components.

| Measurement | Before | After | Result |
| --- | ---: | ---: | --- |
| First open request | 434px | 311px | 28% shorter |
| Duty search and filter area, filters closed | 90px | 44px | 51% shorter |
| First Presider service card | 281px | 217px | 23% shorter |
| My Duty reason choices | 84px | 96px | 12px taller for two balanced rows of 44px targets |
| App header on My Duty | 66px | 66px | Same navigation footprint |
| Fully visible department duty rows | 5 | 6 | One additional row |
| Fully visible My Duty rows | 8 | 8 | No change |
| Fully visible Presider service cards | 1 | 1 | More of the next service appears |
| Fully visible requests in the crowded sample | 1 | 2 | Second decision accessible before scrolling |

The crowded check used ten open requests in local Chrome. The focused position checks also used local Chrome. They were recorded before the final adjustment to how the two Manage home header controls share a row. The cloud regression checks the final position relative to navigation. Three Mark done actions remained visible in the 70-message sample. At 390px the request decision ended at y=429 before and y=358 after. Directly accessible actions, including Approve and Fill gaps, required zero vertical scrolling in both versions. The Manage subpage bar stayed at 54px.

At 320 × 653 in local Chrome, the first Runsheet action needed 8px of scrolling to clear the bottom tabs before and zero after. The first Manage home approval ended at y=535 before and y=508 after, with navigation beginning at y=591. With a separate field for the suggested person, Approve sits 33px lower on a 390px phone. Both decisions remain in view. The weekly open count appears once instead of twice. A member profile has one back control instead of two.

Administrators now see Backup before import, with the less frequent name correction form below the Sheet tools. The first-submit scroll estimate on Data measures the relocated name fix. Import now remains higher up on the screen. A blank or null scroll value in the measurements means no matching action was measured.

### Interaction counts

These are counts from inspecting the named starting screen. One control activation counts as one step. OS picker mechanics, typing, scrolling and time spent reviewing are excluded.

| Task | Before | After |
| --- | --- | --- |
| Open service from Requests | 1 | 1 |
| Accept suggested person on Manage home | 1 | 1 |
| Select a replacement and approve in Requests | 2 | 2 |
| Open a duty status filter from the collapsed toolbar and choose it | 1 if visible | 2 |
| Open Fill gaps | 1 | 1 |
| Expand a service's songs, open Runsheet or copy to Signal | 1 each | 1 each |
| Delete a saved list, including confirmation | 2 | 3 |
| Open a change request from a collapsed duty on touch | Swipe then tap | Tap twice, or swipe then tap |

The extra step for filtering keeps the main controls in view. The extra step for deletion separates it from routine edits. The 20% target was achieved for the three crowded regions above. It was not a blanket target for forms, calendar cells or accessible selection controls.


## Results and evidence for the first comparison

The [design comparison](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49709786058) and [project suite](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49709784722) ran against [aafb0cf](https://github.com/lovelaceaml-hub/worship-duty-app/commit/aafb0cf011ac84d3b0f4a89fb620ee3a0f72b700). The design test uses the offline file. The project tests use their own fake server and emulator.

| Browser | Captured comparisons | Distinct browser states | Default screen × width pairs with a geometry flag before | After |
| --- | ---: | ---: | ---: | ---: |
| Chromium | 1,005 | 935 | 169 of 735 | 0 |
| Firefox | 935 | 900 | 169 of 735 | 0 |
| WebKit | 935 | 900 | 169 of 735 | 0 |

The full run contains 2,875 captures and 2,735 distinct browser, screen, width, theme, size and scenario combinations. The totals include repeated 390px captures during screenshot and accessibility checks. The default pass counts each screen and width once per browser. A flag is a measured condition, so the same underlying CSS issue can appear in multiple widths or screens.

On the default pass in each browser, 42 group checks detected mismatched cover actions, 33 detected a last button alone on a new line, 24 detected the scrolling filter strip, one detected the scrolling history strip and 84 detected element width overflow. Some conditions appeared together. After had zero geometry flags across the tested combinations, no unexpected external requests and no uncaught page errors. The 70 Chromium axe scans reported zero serious or critical violations on the proposed screens. These counts do not cover every native selector, absolutely positioned overlay or chart detail.

The full project run passed 179 client and source-rule tests, 126 Firestore emulator tests, 269 Functions tests and 279 browser tests, with no skipped tests in those suites. That is 853 tests. The extra interaction job repeats the browser tests and is excluded from this total. On [its first attempt](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49709786058/job/153127242963), the dark What’s New resize test returned a null bounding box in the test harness. Both theme checks passed in isolation and in the independent full suite. The [repeat interaction job](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49709786058/job/153129694454) passed all 279 tests with the same assertions. Keep the intermittent resize reading in mind if this test fails again.

Earlier checks caught uneven cover buttons, scrolling filters, reflow at large text sizes, chart naming, an empty search listbox, low contrast, missed Firefox submissions and a narrow approval row touching the tabs. The fake server also inherited a Firebase Hosting notice describing live data. Its own notice now identifies sample records. The actual Firebase preview banner remains unchanged. A transient Playwright error during Fill gaps cleared on the isolated check and rerun. To avoid reading a detached copy after a redraw, the History test now reads current layout and row positions in one frame. The notification tests wait for the fake Firebase connection to complete before testing a failed optional initialization and retry.

## Test coverage and reproduction

The [matrix script](../../tests/design/matrix.mjs) loads each example in both panes at 320, 360, 375, 390, 393, 412, 430, 480, 568, 640, 641, 767, 768, 820, 899, 900, 1024, 1180, 1280, 1440 and 1920 CSS pixels. The initial pass uses default text in the light theme. Dark mode at 200% covers 320, 390, 768 and 1280. Five additional role and record combinations cover empty duties, long names, crowded feedback, long songs and save errors at five widths each. The Chromium accessibility pass covers 35 screens at 390px with default text in both themes.

The checks look for page overflow, clipped button text, orphaned final buttons, mismatched heights and radii, intersecting controls in defined groups, scrolling criteria, duplicate titles, route failures, external requests and uncaught browser errors. They also verify a selection and approval across panes, including the single-pane mode. Screenshots are visual evidence for inspection. They are not automatic pixel-difference assertions.

The [browser tests](../../tests/browser/design-consistency.test.mjs) exercise the normal fake-data sign-in flow independently. They include title visibility, larger text, keyboard focus, consistent controls, approval placement, reduced transparency, keyboard dismissal of service actions, tap-to-move songs and one switch per feature. Separate tests cover scheduling, roles, swipe gestures, requests, Fill gaps, offline behavior, dialogs, Little and undo. The review matrix runs with reduced motion. The interaction suite has dedicated gesture and animation tests.

### Rebuild the isolated file

Use the review branch with full Git history, Node 22 and the lockfile. The bundler is installed in a temporary location so it cannot change the app dependencies.

```bash
npm ci
D=$(mktemp -d)
mkdir "$D/before"
git archive bcef8ef43d04d03a1aabb53256e5b4ca110e93ad | tar -x -C "$D/before"
npm install --prefix "$D/tools" --no-fund --no-audit esbuild@0.27.4
NODE_PATH="$D/tools/node_modules" node tests/design/build.mjs "$D/before" "$D/Worship-Duty-Design.html"
```

Use [the design workflow](../../.github/workflows/design-review.yml) for the three full browser jobs. Each job installs the corresponding Playwright browser, builds the offline comparison, then runs the following commands with the matching engine name. The feedback test exercises mobile controls, blocked storage and clipboard fallback. The workspace test covers the layout switch and item editor. The matrix exercises the embedded application.

```bash
node tests/design/feedback.test.mjs "$D/Worship-Duty-Design.html" chromium "$D/results/chromium"
node tests/design/workspace.test.mjs "$D/Worship-Duty-Design.html" chromium "$D/results/chromium"
node tests/design/matrix.mjs "$D/Worship-Duty-Design.html" chromium "$D/results/chromium"
```

The workflow retains measurements and screenshots for seven days. The review package includes the HTML comparison, design report, source patch, combined measurements and 30 screenshots organized by browser. Each sample records the route, width, theme, root size in pixels, scenario, and separate Before and After measurements. The screen catalog, per-screen notes, viewport sizing and sample setup are in [review.html](../../tests/design/review.html) and [fixture.js](../../tests/design/fixture.js). The builder and comparison are outside the production Hosting file list. The phone channel serves the viewer plus a separate set of lazily loaded gallery PNGs. The standard build above is offline and stores decisions in the browser only. For the separate sync build, pass a third argument to the builder with the path to a temporary JSON file containing only the test web app's `projectId`, `appId`, `apiKey`, `authDomain`, `databaseURL`, reviewer `tenantId` and exact phone preview hostname as `domain`. The builder restricts the project and channel. The public client configuration contains no reviewer address, administrative credential or account grant.

For a build that includes the original gallery, use a fresh output folder and pass the original `design-review.html` as the fourth argument. A private backup is kept in Drive under `Automation/Backups` as `Worship Duty - original 40-view gallery - 2026-12-15.html`. The [packager](../../tests/design/gallery.mjs) verifies the source digest and extracts the 219 distinct PNGs for 320 panel selections. It never runs the archive script. Emit the viewer and its `gallery/` folder. For this round preserve the previous viewer as `previous.html` in the same directory, following the [revision instructions](2026-12-17-compact-revision.md). Run `node tests/design/workspace.test.mjs PATH_TO_VIEWER chromium` against the built file for state preservation, zoom, individual edits and both layouts. Cloud tests use generated image fixtures. Use the original approved source to verify the real image set.

Publish only that isolated output to the existing phone preview channel. Never use the normal release workflow for this comparison. Retain the same origin for browser migration. When retiring or changing the channel, remove its domain from the test project's authorized domains after the reviewer has synced. Retiring the link does not delete stored decisions.

### Boundaries and release checklist

- This is a code and browser review using the app's fake services. It covers selected states and interaction paths. It is not a full audit of every role × feature × device combination, screen reader, browser zoom level or transient save state.
- The viewer’s text control changes the root font size. Real OS font enlargement, the software keyboard on an iPhone or Android device, safe-area behavior on hardware, dynamic type and VoiceOver or TalkBack need device review. The overlay shows element rectangles. Dragging, swiping and the on-screen keyboard need separate checks.
- Review the 320px and 390px examples on device with the software keyboard visible. Check the last actionable row, dialog focus return, text selection, drag and tap alternatives, name visibility in native selectors, rotated layouts and the bottom navigation. Verify new width behavior with a long roster and the actions available to each actual role.
- Keep the design in review until explicit release approval. Before a later merge, refresh the baseline if production moved, rerun checks on the merge candidate and review the diff. Use the project's Hosting-only release workflow after approval. Verify the live release identifier, file comparison and calendar check, then record the release and clean up the review branch. No new rules, functions, authentication setup, data migration or Sheet change are required by this proposal.
