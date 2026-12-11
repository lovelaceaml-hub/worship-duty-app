# Redesign, December 2026

Anthony asked for a simpler, modern look with almost no color, a sheep mascot for the Duty Assistant, and small motion throughout. This folder keeps everything the design was built from.

- **Live design:** [Worship Duty redesign artifact](https://claude.ai/artifact/KufWwZJz7wZFhdvpXNWo7k) (private, slug `991ee88b-c0bb-4ae1-bf3a-404299df0dd7`). The `artboards/` folder is a copy of its source, so it can be rebuilt or reread without the artifact.
- **Plan:** [PLAN.md](PLAN.md), the approved build plan with every decision.
- **Sheep:** `sheep-source/` holds the full-size cut-outs from Anthony's sheet. The app uses the 192px WebP copies in `/assets/sheep/`. Colored sheep are the blue sheep recolored to match his badge sheet; badges are drawn as SVG on top. If Anthony saves his badge sheet as a file, swap in his originals.

## Decisions (Anthony, Dec 10, 2026)
- Bottom bar: icons only, grey pill slides behind the active tab. Computers keep labels.
- The round assistant button stays and doubles as the notification light. Its sheep changes color by the most important waiting item and pulses in that color.
- Priority: red ✕ (replacement needed, request declined) > yellow ⚠ (leader requests or double duties; presider songs unconfirmed within 3 days) > orange bell (serve today or tomorrow) > blue i (new duty) > purple sync (my duty changed, or saves pending offline) > pink mail (reply waiting) > green ✓ (request approved) > white (nothing new).
- Dark mode follows the phone.
- Assistant feels like Anthony's "Dot" app: sheep pinned on top over a blurred header, a shimmering status line that grows out of the name pill, a typing bubble with a tiny sheep, "Seen" under your message, and a topics sheet when you tap the sheep.
- Department duty lists: dated step list with bordered duty rows that open to actions (phone); a quiet table with filters, stat cards and an "On this page" week list (computer).
- Settings in grouped cards, What's new popover with an unread ping, Manage home with floating department tiles.

## Name: Little Assistant (Anthony, Dec 10, 2026)

**Little Assistant** is the official name, and **Little** is its personal name. It replaces "Duty Assistant". Tagline: *Always here to lend a little help.* The word "little" runs through the app to keep it friendly:

| Moment | Wording |
|---|---|
| Conversational help | Ask Little (Anthony wrote "Ask Little Helper"; shortened to the personal name for consistency) |
| Background work | Little is on it! |
| Notifications | A little reminder |
| Proactive suggestions | A little insight |
| Daily briefing (future) | A little update |

The same name and assistant are planned for lvz.app. The design boards in `artboards/` still say "Duty Assistant"; the name above wins.

Anthony also said to follow the boards rather than the old layout, and the account menu became a left side menu.

## Reference sites inspected
anthropic.com (word rise and unblur), openai.com (float loop, pill switcher, dialog scale .96 to 1), ElevenLabs app (scale-in, ping, error shake, SVG spinner, fade masks), labs.google (separate X and Y float loops, blur-scale entrance, filling pager), Antigravity customizations (unread ping, download drop, stepped shimmer text), AI Studio apps (jelly pop, white pill filters). Shared rule: motion is small (2 to 10px), quick (150 to 500ms), ease-out, CSS only, and off under Reduce Motion.

The same design is being applied to lvz.app in a separate session (lovelaceaml-hub/lvzion-official).

## Built so far (Dec 10, 2026, PR #73)
- Minimal tokens in `styles/prism.css` (light and dark), black primary buttons, neutral morning/afternoon/evening chips, theme-color for both modes.
- Phone tab bar: icons only, translucent with blur, a grey pill that slides to the active tab (`--tab-index` set in `app/ui/tabs.js`); Manage uses a 2×2 grid icon. Computers keep labels with a white selected segment.
- Sheep button (`app/ui/feedback-button.js`, `app/services/alerts.js`): white floats; red, yellow, orange, blue and purple bob with a ring in their color. Its name stays "Open Duty Assistant" and what is waiting is its description. Green and pink wait on request-status and reply data.
- Assistant (`styles/assistant.css`, `plan-assistant.js`): light sheet that follows dark mode, sheep on the name pill, shimmer status line while working, typing bubble with a tiny sheep, "Seen", word-by-word welcome, grey suggestion cards, black Yes.
- Motion (`styles/motion.css`, `app/ui/motion.js`): screen entrance with staggered blocks, dialog and menu scale-in, toast and banner entrances, dot pop, everything off under Reduce Motion.
- Still to build: Dot-style topics / What's new sheet, department duty list redesign, Settings in grouped cards, Manage home, presider songs and request-status sheep, Lottie celebrations.
