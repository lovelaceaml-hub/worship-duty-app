# Worship Duty design review

Applies to the Worship Duty project served at [lv-zion-duties.web.app](https://lv-zion-duties.web.app/). This record describes the December 16, 2026 proposal and its review process. The current live release is always identified by [release.json](https://lv-zion-duties.web.app/release.json).

## Preserve during layout changes

- The existing monochrome foundation, pastel choices, glass surfaces, light and dark themes, Little's artwork and personality, familiar navigation and subtle motion.
- Authentication, role visibility, permissions, confirmation requirements, business logic, the data model and Sheet write-back. The side-by-side reviewer uses fictional data in both panes.
- Dense and readable phone layouts. Use familiar compact tools with named, non-overlapping touch targets. Keep consequential decisions labeled. Put variable names above the actions, navigation in headings and destructive operations behind the existing confirmation.
- A shared layout and spacing system across pages. Use equal-height actions, intentional grids and responsive stacks. Preserve complete titles and names, 200% text, keyboard access and alternatives to gestures. Use constrained desktop widths or additional columns that actually help the task.

These are the requested constraints. Individual redesigned pages still need their own decisions.

## Review the current version

1. Open the [phone comparison](https://lv-zion-duties--phone-review-63c532ab-ocs3wllh.web.app/). The current temporary channel is scheduled to expire January 15, 2027. Confirm the channel and build fingerprint before relying on it. The original comparison uses baseline `97891d1` and fingerprint `5209b688f264`.
2. Choose **Detailed** or **Mobile** at any width. Both layouts share decisions. **Live pages** contains 35 working examples. **Gallery** contains the 40 earlier screenshot comparisons. Treat `shot-` IDs as historical, never as approval of a newer build. Users can pin multiple edits in one adjustment. **Before**, **Compare** and **After** control the view. **Keep Before** keeps the current layout, **Keep After** accepts the proposed one and **Adjust** records a request based on either version. The arrows skip without deciding. A sample request's Approve button affects only that fictional request. The [review inventory](docs/reviews/2026-12-15-design-review.md#screen-and-interaction-inventory) lists all 35 starting pages.
3. Use **Sync** with the invited email in the original browser and check for **Synced**. Each browser signs in independently. Opening the offline file, requesting an email and completing a verified sign-in are separate steps. If a device may hold unsynced decisions, preserve its storage.
4. For feedback requests, use the [private reader instructions](docs/reviews/2026-12-15-design-review.md#private-feedback-in-firebase). Check the active comparison ID and run `node tests/design/read-review.mjs 5209b688f264` for this revision. Read the current results each time. Respect the `keep` field on approvals and the `basis` of adjustments. Both legacy approvals and legacy adjustment notes refer to After. Keep private feedback, email addresses, user IDs and sign-in links out of public source, screenshots and logs.
5. Apply requested changes at the source. Recheck affected screens including those sharing components. Review long and crowded states first at 320px and 390px, then all specified widths, themes, enlarged text, desktop and browser engines. Check point selection, save, focus, keyboard, accessibility, overlap, label clipping, wrapping and safe areas. Record actual results and hardware gaps.
6. Preserve the prior version and approvals. New paired builds get a new fingerprint. Reconcile changes with the previous review before requesting more feedback. Keep unresolved items pending. Never overwrite an approved reference to make a comparison pass.

## Operational record

- [Draft review](https://github.com/lovelaceaml-hub/worship-duty-app/pull/103) and [verified browser and database checks](https://github.com/lovelaceaml-hub/worship-duty-app/actions/runs/49916253088).
- The dedicated test project holds private decisions. The design branch skips the ordinary live-backed branch preview. Only the isolated viewer belongs on the phone channel. See the [build instructions](docs/reviews/2026-12-15-design-review.md#rebuild-the-isolated-file).
- The review is awaiting decisions. No release is implied. Refresh the comparison if production moves. Obtain separate authorization before production rollout or retirement of a still-needed review.
