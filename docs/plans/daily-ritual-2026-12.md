# Build plan: the daily ritual (backlog #33-#40)

Written 2026-12-17 at v1.86 from a whole-app review. The owner chose these eight items.
This file is the spec; IMPROVEMENT_BACKLOG.md section F holds the one-line status of each.

**To build:** tell the agent "Build release A from docs/plans/daily-ritual-2026-12.md"
(then B, C, D, E, F). One release per session is a good size.

## Why these items

Live data on 2026-12-17: four family players (Kristen, Cara, Milo, The Oldies), all on
iPhones with the app installed to the home screen. Of their last 120 logged games, 118
were the Daily Challenge. Lifetime accuracy is Kristen 69%, Cara 52%, Milo 48%, The
Oldies 40%. So the typical visit is: open, play today's 10, compare with family, close.
Every item below serves that visit. "Muse" is the owner's AI tester, not a family player.

## Rules for every release

- Read CLAUDE.md first, then the DEVELOPMENT.md sections named in each item.
- Pure logic goes in `game-logic.js` with `node:test` cases in `test/game-logic.test.js`.
  `app.js` only does DOM and wiring, and must not redeclare a top-level name from
  `game-logic.js`, `data-logic.js` or `storage.js`.
- UI checks only through `scripts/visual_check.py` and `scripts/browser_regressions.py`
  (isolated copy). Never open the live site or the real app with a browser tool.
  Add an assertion and a screenshot for each new piece of UI, then open the screenshots
  with the Read tool and look at them. Don't edit runtime files while a check is running.
- The owner is colorblind: never colour alone, never red against green. Right/wrong stays
  blue/orange with ✓/✗ (`--right`/`--wrong`). Rankings and states need words or symbols.
- No native `confirm()`/`alert()`; use `showConfirm()`/`showAlert()`.
- No Firestore rules change is needed by anything here. If you find you need one, stop
  and tell the owner: Claude cannot deploy rules, and the app must degrade without them.
- Every string that reaches `innerHTML` goes through `esc()`; numbers through `Number()`.
- In the same commit: update the DEVELOPMENT.md section the change belongs to, and mark
  the backlog item ✅ DONE with date and version.
- Finish each release with `.\deploy.ps1 -MessageFile <scratchpad file>` (keeps the commit trailers) run in the background (about
  5.5 minutes). Exit 75 "QUEUE BUSY" means nothing ran: wait and rerun.
- Left out on purpose (owner declined in backlog #28): timer, hints, sharing, avatars,
  onboarding, passwords. Don't add them as a side effect.

## Release order

| Release | Backlog items | Why this order |
|---|---|---|
| A | #33, #34, #35 | Owner's first picks; small; seen by every player every day |
| B | #40 Christmas theme | Dated: it is only useful before Dec 25, so it jumps the queue |
| C | #36 family reveal | |
| D | #38 "your report was fixed" | |
| E | #39 text size | |
| F | #37 finish-the-lyric questions | Content only; follows QUESTION_AUDIT.md, no code |

The owner listed the Christmas theme last. It is second here only because of the date.
If the owner says otherwise, follow the owner.

---

## #33 One-tap daily from home (release A)

**Now:** logged-in home shows one card ("Let's play!"). Tapping it runs `selectUser` →
the setup screen → the player taps "⭐ Daily Challenge". Two taps and a screen for what
is 98% of all play.

**Build:** on logged-in home only, a full-width primary button directly under the
greeting, above the player card. It has the same three states as the setup screen's
daily button (`renderSettings`, the `played` / `resumeCount` / else branches):

| State | Label | Tap |
|---|---|---|
| Not played today | ⭐ Play today's challenge | starts today's daily |
| Started on this device | ▶️ Resume today's challenge (3/10) | resumes it |
| Played today | ✓ Played today · Review answers | `renderDailyReview('home', today)` |

Under the button keep the existing streak line. The player card stays, relabelled
"More games & practice" with the sub-line "Custom games, missed questions, weakest
category"; it still opens the setup screen.

**How:**
- Extract the state decision into a pure `dailyButtonState(user, progress, today)` in
  `game-logic.js` (returns `{state, resumeCount}`) and use it from both home and
  `renderSettings`, so the two never disagree.
- Home tap handler: set `currentUser = user`, `_offlinePractice = false`, then keep the
  two prompts `selectUser` gives today: a saved regular game (`offerGameResume`) and an
  unfinished earlier daily (`offerUnfinishedDaily`). Simplest correct path: `startDaily()`
  already calls `offerGameResume('start')` and syncs older pending dailies; call
  `offerUnfinishedDaily` first only when `oldestPendingDaily(user.id)` is an earlier date,
  and start today's when that prompt resolves without navigating away.
- `startDaily` disables `#btn-daily-challenge` and sends an already-played day to
  `renderDailyReview('settings', date)`. Give it the launching button and a back target so
  the home button is the one disabled and Back from the review returns home.
- Leaving a daily (`exitGameFlow`) may land on the setup screen as today; that is fine
  because `currentUser` is set.
- Logged-out home, offline practice and the setup screen's own daily button are unchanged.
- While the player list is still loading, show the button disabled with "Loading…" rather
  than hiding it, so the layout does not jump.

**Accept:** at 375x667 the button and the player card are both above the fold (extend the
"Remembered player" block in `visual_check.py`, which already asserts the card's bottom).
One tap from a cold start reaches question 1. After finishing, home shows the "Played
today" state without a reload. Unit tests for `dailyButtonState`: unplayed, resumed,
played, progress from an earlier reset revision (use `dailyResumeCount`).

**Docs:** DEVELOPMENT.md → "Remembered player per device".

## #34 Where you landed, on the results screen (release A)

**Now:** `renderResults` shows your score and points. To see the family you go home.

**Build:** for a scored daily (`gameState.isDaily && !gameState.isPractice &&
!gameState.lateDaily`), a "Today's Challenge" block between the points and the category
breakdown:

- A headline in words: "🥇 1st so far today", "2nd so far · 150 pts behind Kristen",
  "Tied for 1st with Cara". With nobody else played: "First to play today!".
- The same rows as home's daily card (name, `8/10 · 1,650 pts`), your row marked with
  "(you)" and bold, not colour alone.
- One line "Still to play: Cara, The Oldies" when anyone is missing.

**How:**
- Pure `dailyPlacement(standings, meId)` in `game-logic.js`: input is the output of the
  existing `dailyStandings(users, result)`; returns `{rank, of, tiedWith[], aheadName,
  gap, waiting[]}`. Rank by points, ties share a rank.
- Your own row comes from `gameState` (`score`, `pointsEarned`), not from the users list,
  so it is right while "Saving…" and after an offline finish. Others come from
  `_lastUsers`; then fetch `storage.getUsers()` once in the background (bounded, errors
  ignored) and re-render through the existing `renderResults({refresh:true})` path. That
  path must keep an open missed list open and not scroll to top (backlog #27b).
- Offline with no cached list: omit the block; never show a wrong rank.
- Show every player the home card shows (Muse included) so the two always match.

**Accept:** browser check with two seeded players where the other has played today:
headline and gap are right, and "(you)" is on the right row; screenshot at 375x667.
Unit tests: first, last, tie, alone, others unplayed.

**Docs:** DEVELOPMENT.md → "Practice and content" or a new short "Results screen" section.

## #35 Kinder results titles (release A)

**Now** (`renderResults`): 100% "Perfect Score!", ≥80 "Enchanting!", ≥60 "Well Done!",
≥40 "Keep Practicing!" 📚, below "Keep Trying!" 🪄. Three of four players average under
60%, so most days they are told to practise.

**Build:** judge a game against the player's own usual, not a fixed bar.

- `usualPct` = lifetime accuracy *before* this game: `totalCorrect / totalAnswered` from
  `currentUser` captured in `endGame` and stored on the game state (`saveGame` replaces
  `currentUser` with the updated doc, so do not compute it at render time). Needs at
  least 30 lifetime answers; otherwise `null`.
- Pure `resultsHeadline(pct, usualPct)` in `game-logic.js` returning `{emoji, title, note}`:

| Case | Emoji | Title | Note under the percentage |
|---|---|---|---|
| 100% | 🏰 | Perfect Score! | |
| ≥ 80% | ✨ | Enchanting! | |
| usual known, pct ≥ usual + 10 | 🌟 | Your best kind of day! | Well above your usual N% |
| usual known, pct ≥ usual - 5 | 🐭 | Right on track! | Your usual is N% |
| usual known, lower | 🧚 | A little pixie dust tomorrow! | Tough set today |
| usual unknown, ≥ 60% | 🐭 | Well Done! | |
| usual unknown, lower | 🧚 | A little pixie dust tomorrow! | |

- Never show "Keep Practicing!" or "Keep Trying!" again. Practice games use the same
  function. Offline practice has no player, so `usualPct` is `null`.

**Accept:** unit tests for each row and the 30-answer floor; `grep` finds no "Keep
Trying" or "Keep Practicing" in `app.js`; existing browser checks that match on a
results title are updated.

---

## #40 Christmas theme (release B)

The owner's wife loves Christmas. This has to look made with care, not like a filter.
Budget real time for the look-and-fix loop at the end; that loop is the feature.

**When it shows:** 1 December to 31 December by the device's *local* date (not the
08:00 UTC daily key). Pure `seasonFor(date)` in `game-logic.js` returns `'christmas'` or
`null`; adding another season later is one more branch. At boot (`bootstrap.js`, before
first paint) set `<body class="season-christmas">`. Override for testing and screenshots:
`?season=christmas` and `?season=none` in the URL win over the date. `visual_check.py`
runs its existing passes with `?season=none` so screenshots are the same all year, plus
one Christmas pass over every screen. All theme CSS lives under `.season-christmas` at
the end of `style.css`; with the class absent the app is pixel-identical to today.

**Constraints**
- Inline SVG and CSS only, in the app's existing hand-drawn style (see the rose and the
  castle in `index.html`). No image files, no new fonts, no network requests, no
  character artwork beyond the Mickey silhouette the app already draws.
- Christmas red and green are decoration only. Nothing is told apart by red against
  green: right/wrong stays blue/orange with ✓/✗, and answer buttons, progress dots and
  category colours keep their current colours. Body text keeps at least 4.5:1 contrast.
- Palette to add: frost white `#f4fbff`, ice blue `#bfe6ff`, warm gold (existing
  `--gold`), cranberry `#b8204c` (already the rose's red), evergreen `#2f6b4f`. The
  midnight-blue background stays.
- Animation uses `transform` and `opacity` only, at most about 60 moving elements on
  screen, everything static under `prefers-reduced-motion`. The game screen stays calm:
  nothing moves behind or near the question and answers.
- No layout shift: every fold assertion (backlog #14, and #33's button) passes in
  Christmas mode too.

**What to build**

1. **Snowfall.** Replace the `#stars`/`#stars2` twinkle with three depth layers of soft
   snowflakes (small/slow/faint at the back, larger/faster in front), a slight sideways
   drift, falling behind all content. Home, setup, results and leaderboard get all three
   layers; the game screen keeps only the faint back layer. A low, soft snowbank along
   the bottom edge of home.
2. **Home hero.** The bell jar becomes a snow scene: snow resting on the jar's dome and
   in drifts at its base, a sprig of holly with berries at the foot, a few slow flakes
   inside the glass, and the rose still glowing at the centre. The falling petal
   (`.rose-petal`) becomes a falling snowflake. The Mickey silhouette wears a Santa hat
   (a separate SVG group, so the base shape is untouched). Kicker "Be Our Guest" →
   "Merry Christmas"; caption → "Belle's Enchanted Christmas"; welcome line → "A tale as
   old as time… and the most wonderful time of the year."
3. **String lights.** A drooping garland of small bulbs across the top of the hero card,
   following its arched top, in warm white, gold and ice blue with a slow staggered
   twinkle. Bulbs are decoration only.
4. **Countdown.** Under the greeting: "🎄 8 sleeps until Christmas" from 1 to 23 Dec,
   "🎄 Christmas is tomorrow!" on the 24th, "🎁 Merry Christmas, <name>!" on the 25th
   (plain "Merry Christmas!" when logged out), nothing from the 26th. Pure
   `christmasCountdown(date)` with tests, local date.
5. **Results.** The castle gets snow on every turret and along the wall, and a net of
   tiny warm lights over the towers that shimmers (a nod to the parks' holiday castle
   lighting). Fireworks stay; on a perfect score add a burst of snowflakes. "~ The End ~"
   becomes "~ Merry Christmas ~" with a small holly mark either side.
6. **Right-answer sparkle.** `spawnSparkles` throws ❄ and ❅ instead of ✦ and ✧ while the
   season is on.
7. **Sound.** The results fanfare (`sounds.fanfare`) plays the first seven notes of
   "Jingle Bells" (1857, public domain: E E E, E E E, E G C D E) in a bell-like timbre
   built from the existing `tone()` helper (a sine with a quieter octave above and a
   short decay). Correct/wrong sounds are unchanged. Mute still mutes everything.
8. **Small touches.** Chip the teacup wears a tiny Santa hat and says "You found Chip!
   Merry Christmas, and there's always room for one more story." The boot quotes
   (`BOOT_QUOTES`) get a Christmas set ("Hanging the stockings…", "Checking it twice…",
   "Warming up the cocoa…"). The existing hidden Mickeys (`.hidden-mickey-*`) become three
   snowballs. `theme-color` stays.

**The quality loop (do not skip)**
- Run the Christmas pass at 375x667 and 390x844, open every screenshot, and write down
  what looks wrong: clipped art, a hat that sits oddly, lights crossing text, snow that
  reads as noise, a crowded hero. Fix and rerun. Do this at least three rounds, and the
  last round must find nothing.
- Check the game screen specifically: question text and all four answers are as readable
  as without the theme.
- Check `?season=none` screenshots against the pre-change ones: no difference.
- Check reduced motion (`page.emulate_media(reduced_motion='reduce')`): nothing moves,
  nothing is missing.

**Accept:** all of the above, plus unit tests for `seasonFor` (30 Nov off, 1 Dec on, 31
Dec on, 1 Jan off) and `christmasCountdown`.

**Docs:** new DEVELOPMENT.md section "Seasonal theme" (window, override, where the CSS
lives, how to add a season, the screenshot rule).

---

## #36 Family reveal after each daily answer (release C)

**Now:** you learn what the others picked only afterwards, in "Review All Questions".

**Build:** in a daily, after you answer, one compact row of chips under the feedback
message showing everyone who has already played that day's challenge:
"👸 Kristen ✓ · 🦁 Cara ✗ Stitch". A right answer shows ✓; a wrong one shows ✗ and the
answer they picked. Players who have not played are not listed. Nobody else played yet:
no row.

**How:**
- The data is already on the player docs: `lastDailyAnswers` / `prevDailyAnswers`, each
  `{questionId, selectedText, correct}`, keyed by `lastDailyDate` / `prevDailyDate`.
  `renderDailyReview` has this lookup inline as `getUserAnswers`; move it to a pure
  `dailyAnswersFor(user, dateKey)` in `game-logic.js` and use it in both places.
- When a daily starts (`startDaily`, after the questions are known), take `_lastUsers`
  and also fetch `storage.getUsers()` in the background (bounded, errors ignored); keep
  the others' answers for `gameState.dateKey` on the game state. No fetch per question.
- Render in `handleAnswer` after `renderExplanation(q)`, into a new element between
  `#feedback-msg` and `#answer-explanation`. Reuse the review's chip look (`.dr-chip`,
  `.dr-chip-correct`, `.dr-chip-wrong`), which already pairs ✓/✗ with the colour.
- It appears only after the answer is locked in, so it cannot help anyone answer.
- It also shows when replaying an earlier day for practice (late daily); it does not show
  in regular or practice games.
- "Next" must stay pinned and visible (backlog #28): with four players and long answer
  text the row wraps to at most two lines; truncate a picked answer at about 24
  characters with "…".

**Accept:** browser check with a seeded second player who played today: the row shows
their ✓ on one question and "✗ <their pick>" on another, and is absent on question 1's
screen before answering. Next is inside the viewport at 375x667 with the row shown.
Unit tests for `dailyAnswersFor` (last slot, prev slot, neither).

**Docs:** DEVELOPMENT.md → "Daily questions and dates".

## #38 "Your report was fixed" (release D)

**Now:** a player flags a question and never hears back. Kristen flags most (18 flags in
total, about one a week); the admin page records a decision for each.

**Build:** on logged-in home, when one of this player's reports has been resolved since
they last looked, a small dismissible card: "✓ Thanks, <name>! We fixed the question you
reported:" then the question text, and the reviewer's reason when there is one. For a
"no change needed" decision: "We checked the question you reported and it stands:" plus
the reason. One card per report, newest first, at most three at once; "Got it" dismisses.

**How:**
- Data (see `firestore.rules`, already readable, no rules change): `flags/{id}` has
  `reportedBy` (the player's *name*), `questionText`, `_resolved`, `_resolutionId`;
  `flags/{id}/resolutions/{_resolutionId}` has `outcome` (`fixed` | `accepted` |
  `reopened`), `reason`, `at`. `accepted` is the admin page's "Reviewed — no change needed".
- New adapter method on both `FirebaseAdapter` and `LocalStorageAdapter` in `storage.js`:
  `getResolvedFlags(name)` → flags where `reportedBy == name` and `_resolved == true`,
  each with its current resolution. Bounded by `_withTimeout`; a failure shows nothing.
- Fetch once per home render for the logged-in player, after the rest of home has
  drawn; it must never delay or block the player list.
- Remember what was shown in localStorage: `disney_flag_seen_<userId>` = list of
  `_resolutionId`. First run with no key: mark everything resolved more than 14 days ago
  as seen, so nobody gets a pile of old notices.
- Legacy flags with `_resolved` but no resolution doc: skip. A reopened flag
  (`_resolved == false`) shows nothing.
- `reason` is admin-written free text: `esc()` it, cap at 300 characters.
- Matching is by name because the app has no accounts; a renamed player simply stops
  matching old reports. That is acceptable.

**Accept:** emulator test for `getResolvedFlags` against the real rules (fixed, accepted,
reopened, legacy). Browser check: seeded resolved flag shows the card; "Got it" removes
it; it stays gone after reload.

**Docs:** DEVELOPMENT.md → "Practice and content"; one line in SECURITY.md noting that
home now reads the flags collection.

## #39 Text size (release E)

**Why:** The Oldies play on an iPhone; a bigger-type option is cheap. Nobody has asked
for it, so keep it small and out of the way.

**Build:** at the bottom of home, above the version line: "Text size  A  A  A" (three
buttons growing in size, labelled Normal / Large / Larger for screen readers,
`aria-pressed` on the active one). Saved per device in `disney_text_size`
(`1`, `1.15`, `1.3`) and applied at boot in `bootstrap.js` before first paint.

**How:**
- `style.css` has about 120 `font-size` rules in px, so try the cheap route first:
  CSS `zoom: var(--text-zoom)` on `#app` (supported in Safari, Chrome, and Firefox 126+).
  Zoom reflows the layout as if the screen were narrower, which is the wanted effect.
- Things outside `#app` need the same treatment or a check: `#confirm-overlay`,
  `#update-toast`, and the body-level sparkles (`spawnSparkles` uses
  `getBoundingClientRect`, which is in zoomed coordinates).
- If zoom breaks the pinned Next button, the screen wipe or the fold layout, fall back to
  a `--ts` multiplier: `font-size: calc(15px * var(--ts))` on the text that matters
  (question, answers, feedback, explanation, review lists, cards), not all 120 rules.
- The background layers (`#stars`, and the Christmas snow) must not zoom.

**Accept:** browser pass at 375x667 in Large and Larger: on the game screen the question,
four answers and, after answering, Next are all reachable (scrolling is fine, overlap is
not); home, results and the daily review have no clipped or overlapping text. The
setting survives a reload. Normal is pixel-identical to before.

**Docs:** DEVELOPMENT.md → "Runtime".

## #37 Finish-the-lyric questions (release F, content only)

**Why:** easy questions are the daily's scarcest supply (backlog #25), music has only 56
easy, and "finish the lyric" is a format players enjoy. The bank has about 14 already.

**Build:** 40 new questions, category `music`, about 25 easy and 15 medium, in the bank's
existing wording: `Complete the lyric from <Film>: '<line with ___>.'` (see #154, #155,
#3150). Next ID and current shard come from `python scripts/validate_corpus.py` and
`python scripts/question_audit.py status`, not from this file.

**Follow QUESTION_AUDIT.md in full** (recon first, four-option source evidence in the
ledger, manual review). Use #3150's ledger entry as the evidence template. On top of
that, for this format:

- List every existing lyric question first (`grep -i "lyric" questions/q-*.json`) and
  read the music topic digest. The same line with a different blank is a duplicate.
- Theatrical films only (no TV, rule 1). Pixar films go in `pixar` only if the bank
  already does that for songs; check how existing Pixar song questions are filed.
- At most 2 per film across old and new; spread over eras, not ten from Frozen.
- Quote no more than about 12 words of a lyric, and blank 1 to 3 words.
- The blank must not appear in the film title, the song title or elsewhere in the stem
  (rule 2). If the song's title contains the answer, don't name the song.
- Pick lines people can sing: chorus and title-adjacent lines are easy; a second-verse
  line is medium. Don't write hard ones.
- Wrong answers must fit the rhythm and grammar and be plainly not the lyric. No
  synonyms a player could argue for, and no option that is the lyric in a reprise or a
  different recorded version of the song (check the soundtrack and the film version).
- Where a line differs between the film and a later remake, name the year.

**Release:** content-only, so bump `APP_VERSION` by one in `app.js` by hand before
`deploy.ps1` (CLAUDE.md → Verification and deploy). Record the run under `audit/runs/`.

---

## Not in this plan

The other twelve ideas from the review are listed in IMPROVEMENT_BACKLOG.md section F
for later. The largest is the evening reminder (web push from a scheduled GitHub Action),
which needs a rules deploy and the owner's OK.
