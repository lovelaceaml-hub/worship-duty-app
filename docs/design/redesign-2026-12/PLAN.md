# Worship Duty redesign: minimal look, sheep assistant, motion throughout

## Context
Anthony wants the app simpler and more modern with very little color, following his references (Codex / Claude / Gemini mobile, ElevenLabs app, anthropic.com, openai.com). Decisions so far:
- Bottom bar: icons only, soft grey pill behind the active tab (names kept for screen readers / tooltips).
- Duty Assistant stays behind the round button, which also becomes the notification light.
- Mascot: the sheep. The second sheet he sent has a clean white sheep plus seven colored sheep, each with a badge (i, ✓, ⚠, ✕, bell, sync, mail).
- Dark mode follows the phone.
- Animation throughout the app (SVG, JSON/Lottie, CSS), with the sheep floating and bobbing.
- He wants an artifact that shows the design before it is built.

Work continues on branch `claude/duty-assistant-chat-layout` (PR #73, not merged), since the assistant work builds on it.

## Step 1: Design artifact (first thing after approval)
A private claude.ai artifact, "Worship Duty redesign", so Anthony can review and react before app code changes:
- Color and type tokens (light and dark), shown as swatches.
- A phone frame with the new header, a Schedule card list, and the icon-only bottom bar with the sliding grey pill (tap to switch).
- The sheep button in every notification state (toggle buttons), with the float/bob and colored throb.
- The assistant: welcome screen, a conversation with Yes/No, and the composer.
- A motion gallery: page entrance, word rise, card hover, tab pill slide, toast, Yes/No confirm burst, loading sheep.
- Sheep images embedded from the cut-out PNGs (Step 3).
Follow the artifact guide (`guide` intent design, then topics pages and design) before publishing. Send the link; iterate on his comments before touching the app.

## Step 2: What the references do (inspected in the browser)
- **anthropic.com**: warm off-white canvas (#faf9f5), one sans font, no animation library. Headlines enter word by word (`word-rise` 0.42em + `unblur` 4px), content `fade-in`, slow ambient `drift` loops on images, tiny tooltip fade. Easing `--ease-out-quart cubic-bezier(.165,.84,.44,1)`, `--ease-in-rise cubic-bezier(.16,1,.3,1)`; button transitions 0.15–0.2s.
- **openai.com**: Tailwind-style enter/exit (opacity + 6px rise), word reveal, gentle `float` loop (±1.4% Y, ±0.65° rotate), segmented pill switcher (the cryo-EM card tabs), progress fills drawn with SVG `stroke-dashoffset`. Easing `cubic-bezier(.4,0,.2,1)`, dialogs `.2s cubic-bezier(.17,.17,.3,1)` with scale 0.96 → 1.
- **ElevenLabs app**: white surfaces, Inter, black primary buttons, grey cards, `scale-in` (1.05 → 1), `ping`, `opacity-pulse`, `errorShake` for bad input, SVG circular progress spinner, shimmer on orbs, scroll-driven fade masks at list edges, backdrop blur on floating chrome, rounded icon tiles, dotted pager.
Shared lesson: motion is small (2–10px, 150–500ms), ease-out, CSS-only, and always skippable.

## Step 3: Sheep assets
- Cut the eight sheep from Anthony's second sheet (1742×903 class, about 380px each) into transparent PNG/WebP at 1x/2x/3x in `assets/sheep/` (`white`, `blue-info`, `green-check`, `yellow-warning`, `red-x`, `orange-bell`, `purple-sync`, `pink-mail`). Background removal with a scripted flood fill on the light card, then a soft edge; checked visually on light and dark backgrounds.
- Also review his screen recording (`ScreenRecording_12-10-2026_16-05-43_1.mov`, frames extracted to the scratchpad) for any motion he wants copied.

## Step 4: Notification sheep (round button) — `app/services/alerts.js` (new), `app/ui/feedback-button.js`, `app/render.js`
The most important waiting item picks the sheep; highest first:
| Sheep | Meaning | Source |
|---|---|---|
| Red ✕ | A duty needs a replacement (leader), or my change request was declined | `replacementsNeeded()` in `app/services/attention.js`; request status |
| Yellow ⚠ | Change requests or double duties waiting (leader); my service's songs not confirmed (Presider, within 3 days) | `attentionCounts()`; setlist `confirmedAt` |
| Orange bell | I serve today or tomorrow | my upcoming duties |
| Blue i | New duty assigned to me | `hasNewDuties()` in `app/services/notifications.js` |
| Purple sync | One of my duties changed (moved, swapped, removed) or changes are still saving offline | existing duty-change alerts; sync status |
| Pink mail | A reply waiting: assistant answered while closed, or my feedback was marked done | assistant state; feedback status |
| Green ✓ | My change request was approved | request status |
| White | Nothing new | — |
- Button shows the sheep image, sets `aria-label` ("Open Duty Assistant: 2 change requests waiting"), and a matching color ring.
- Motion: white sheep floats gently (3–4s, ±3px, ±1.5° like openai's `float`); colored sheep bob faster and throb a soft ring in its color (`ping`-style). Still under `prefers-reduced-motion`.
- Opening the assistant shows a "What's new" card listing each item with a button straight to it; blue, green, pink and purple clear once seen, leader items stay until handled.

## Step 5: Minimal visual system — `styles/prism.css` tokens (light ~line 9, dark ~line 88)
- Light: canvas `#f7f7f8`, surface `#fff`, ink `#111113`, muted `#6e6e73`, line `#e7e7ea`, pill `#efeff1`, primary buttons black with white text, neutral focus ring, neutral soft shadows.
- Dark: canvas `#0e0e10`, surface `#18181b`, ink `#f2f2f3`, primary white with black text.
- Morning / afternoon / evening chips go neutral grey and keep their sun / sunrise / moon icons.
- Color only for meaning: the sheep, small ok/warn/danger text and dots.
- Header: black circular LV mark, plain round initials button, menu as a white rounded card with backdrop blur.
- `<meta name="theme-color">` and `manifest.json` match the canvas, light and dark.

## Step 6: Bottom bar — `index.html` nav.tabs, `app/ui/tabs.js`, prism.css phone block (~line 655)
- Phone: full-width bar, translucent white with backdrop blur, four icon-only tabs. A single grey pill slides between tabs (one positioned element moved with a transform, 300ms ease-out-quart); the active icon switches from grey outline to solid black with a slight scale.
- Icons in the references' rounded style, outline and filled: Schedule calendar, My Duties checklist, Presider music note, Manage 2×2 grid.
- Computer: same language in the header pill group, labels kept there.

## Step 7: Assistant redesign — `styles/assistant.css`, `app/screens/manage/plan-assistant.js`
- Light sheet in the same tokens. Header: round glass buttons (menu, close), plain title.
- Welcome: floating white sheep, "What can I help with?", full-width grey suggestion cards with ↪ arrows.
- Messages: my question in a light grey bubble; answers as plain text with a word-rise entrance; times small grey; Yes black pill, No outlined; Yes plays a short check burst.
- While thinking: the sheep bobs next to three pulsing dots (replaces "Thinking…").
- Composer: white pill with "+" and a round send button (grey empty, black ready).
- Keeps all PR #73 behavior.

## Step 7b: Department duty lists (from the ElevenLabs docs/table references)
- Phone: each service is a numbered date box joined by a thin vertical line (step style); its duties sit in one bordered box of rows that expand (chevron turns) to show the note and actions (Assign / Ask the assistant, Approve and replace / Decline, Swap / Remove). Empty duties show a dashed "Empty" pill; asked-off duties a small yellow dot. Search field, filter chips (+ Service, + Member, Empty only), grey info callouts, and a "1–3 of 6 services · Show all" footer.
- Computer: department tabs (Duties, Members, Requests, Availability), three stat cards, search plus chips, a quiet table (Service, Duty, Member, Status, ⋯) whose lower rows fade, and an "On this page" week list with the active bar.
- Assistant header follows Anthony's Dot recording: sheep centred on top, name, and a status line that shimmers while it works; tapping the sheep opens topics and earlier chats.

## Step 7c: Settings, What's new and Manage home (Google Labs, Antigravity, AI Studio references)
- Settings (phone): grouped white cards of rows; Appearance as two choice cards (Match my phone / Always light); black switches; a white sliding segment for "Day before / Morning of"; icon-tile rows with chevrons; Sign out at the bottom.
- What's new: bell with a blue unread ping opens a popover (scale .8 to 1) of items with grey icon tiles and outlined "Try it →" pills.
- Manage home (computer): "My departments / All" pill switch; a featured card whose department icon tiles float on separate X and Y loops (Y is 1.83 times slower, as on labs.google) and enter with a blur-and-scale; pager whose active dot stretches into a filling progress bar; department list with grey icon tiles, small red or yellow status pills, ⋯ buttons, and a sort menu with checkmarks.
- Motion values taken from those pages: blur-scale entrance (scale .35, blur 14px, 1.4–1.6s, cubic-bezier(.16,1,.3,1)), unread ping (scale .375 to 1.25), download-drop for "saved", stepped shimmer text, 150–300ms ease-out-expo for menus.

## Step 8: Motion across the app — new `styles/motion.css`, small `app/ui/motion.js`
Tokens: `--ease-out: cubic-bezier(.165,.84,.44,1)`, `--ease-rise: cubic-bezier(.16,1,.3,1)`, `--dur-fast: .15s`, `--dur: .3s`, `--dur-slow: .5s`.
- Screen changes: View Transitions API cross-fade + 8px rise when switching tabs (plain fade fallback).
- Lists and cards: staggered fade-rise on first paint (40ms steps, max 8 items); cards lift 1px with a softer shadow on hover/press.
- Headings on empty states and the assistant welcome: word-by-word rise and unblur.
- Dialogs and menus: scale 0.96 → 1 with fade, 200ms.
- Toasts slide up; banners fade down; wrong PIN shakes (`errorShake`).
- Loading: SVG circular progress (stroke-dash) and skeleton shimmer instead of plain text.
- Scroll edges: fade masks on long lists (scroll-driven where supported).
- Lottie JSON for three celebration moments only: request sent / feedback sent check, songs confirmed sparkle, empty "all caught up" sheep. `lottie_light` vendored into `vendor/` and loaded only when needed; the JSON files hand-built small in `assets/motion/`.
- Every effect is off under `prefers-reduced-motion`, and nothing delays taps.

## Files
- New: `styles/motion.css`, `app/ui/motion.js`, `app/services/alerts.js`, `assets/sheep/*`, `assets/motion/*.json`, `vendor/lottie_light.min.js`
- Changed: `styles/prism.css`, `styles/assistant.css`, `styles/base.css` (hard-coded colors only), `index.html`, `manifest.json`, `app/ui/tabs.js`, `app/ui/feedback-button.js`, `app/render.js`, `app/screens/manage/plan-assistant.js`, `scripts` build list if it copies asset folders
- Tests: new browser tests for each sheep state, labels, and the What's new card; reduced-motion check; update tests that read tab text or old assistant markup.

## Verification
- `npm run check`, `npm test`, `npm run test:functions`, `npm run test:browser`, `npm run build` (confirm assets ship in `dist`).
- Phone screenshots in light and dark: each tab, the bottom bar, each sheep state, assistant welcome and a conversation with Yes/No; a short screen recording of the motion; sent to Anthony.
- Lighthouse-style check that the first screen still loads quickly (Lottie lazy).
- Push to PR #73; merge and release only when Anthony says so.
