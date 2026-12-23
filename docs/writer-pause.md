# Legacy Worship Duty handoff pause

The operator-controlled Firestore document `app/writerPause` sets the legacy app's admission flag. An absent document or a false `paused` field leaves ordinary behavior in place. Only the Boolean value `true` pauses writers. The document is server-only. Changing it is a separate production action.

## What it covers

- Browser writes for schedule, shared settings, requests, notifications preferences, feedback, usage, song history and setlists stop at Firestore Rules, including older browser clients using those paths.
- The existing legacy callable API stops assignments, availability, roles, membership, requests and cover, defaults, renames, manual Sheet imports and year creation. The mixed read/write planner assistant is unavailable while paused. Read-only roster, swap candidates, member search and Check the Sheet remain available.
- Existing schedule triggers, notices, Sheet sync, reconciliation of serving members, cover timeouts and the song recorder skip work while paused. The song ingest endpoint still accepts authorized reads and refuses authorized patches with HTTP 503. Public schedule and calendar reads retain their existing behavior.
- Sign-in, choosing or resetting a PIN and this phone's push token remain available. These auth and token records are outside the roster transfer. Rules and the backend make an extra private flag lookup for guarded operations, without caching the decision.
- Shared-project integrations outside this repository, external Sheet editors/scripts, and direct server/Admin SDK scripts or console writes need their own operator barrier. The pause covers this repository's owning entry points. It does not acquire a transaction lock across Firebase, Sheets and other systems.

## Activation and reversal

1. Rehearse with fictional data. Keep the flag missing or false while shipping and verifying the authorized Rules and owner-managed Functions. The member sign-in bridge must be usable for the members and leaders who need to act before setting the flag in production. Verify deployed versions for this project's Functions and Rules.
2. Before the final capture, record the current settings, disable incoming external writers, and drain pending app saves, Sheet writebacks, jobs and delivered events. Set the flag as the operator and confirm client and backend denial, continued sign-in and reads, and no changes in a second source snapshot. A handler admitted before the flag changed can still finish its work. Reconcile before treating an export as final.
3. A background event that arrives during the pause is acknowledged and skipped. These events are not automatically replayed. Check projections, the Sheet queue and downstream state before switching or reopening, and repair any missed work through the existing authorized tools.
4. To reopen the legacy app, first stop LVZ writers and reconcile any changes written there. Set `paused` false or remove the flag. Verify fresh legacy requests work and restore only the legacy writers that the handoff owner approves. The off switch leaves all records in place.

The branch-preview workflow automatically publishes a Firebase Hosting preview for source branches. Treat a push as a preview deployment and use a separately authorized test-only release path before publishing this branch.
