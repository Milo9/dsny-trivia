# Development and release notes

This remains a static app. There is no build step. npm dependencies are for
verification only; production uses the Firebase compat CDN scripts.

## Runtime

`bootstrap.js` loads `game-logic.js`, `data-logic.js`, `storage.js`, then `app.js`.
Firebase loads independently with bounded waits, so a CDN failure cannot prevent
practice. The default adapter remains FirebaseAdapter. Never switch the real app
to LocalStorageAdapter to test it: `scripts/visual_check.py` makes an isolated copy,
changes only that copy, and blocks Firestore requests.

`data-logic.js` contains the pure stats, reset, and homework transformations shared
by both adapters. Keep rule changes there and in `game-logic.js`, with regression
tests. Both the local adapter and actual Firebase transactions are exercised.

Text size (backlog #39): "Text size A A A" at the bottom of home (Normal / Large /
Larger, `aria-pressed` on the active one) saves `disney_text_size` (`1`, `1.15`,
`1.3`; `TEXT_SIZES`/`textSizeValue` in game-logic.js) per device. `bootstrap.js`
sets `--text-zoom` on `<html>` before the app loads (only for Large/Larger), and
`style.css` applies `zoom: var(--text-zoom, 1)` to `#app`, `.confirm-sheet` and
`.update-toast`; `#app`'s `min-height` is divided by the zoom so it still fills one
screen. The background layers (`#stars`, `#snow`, `body::before/after`) and the
body-level sparkles are outside `#app` and do not zoom. Normal sets nothing, so it
renders exactly as before. Zoom needs Safari, Chrome or Firefox 126+; older Firefox
just ignores it. `browser_text_size_checks.py` (`visual_check.py --text-size-only`,
also with `--browser webkit`) checks Large and Larger at 375x667: question, answers
and Next reachable and uncovered, no sideways scroll, no new clipping on home,
results and the daily review, the confirm sheet on screen, and the setting surviving
a reload. Its checks wait for the screen wipe: its `clip-path` also blocks hit-testing.

## Saved games

- Regular games receive a random persistent `gameId`. Checkpoints preserve the
  ID, start-day date, question snapshots, answers, and player `resetRevision`.
- Daily games use `daily_YYYY-MM-DD`; the date belongs to the challenge, even if
  completed after a reset. Pending daily games are archived by date. An old
  single-slot checkpoint migrates automatically.
- **Closed dailies are practice** (owner rule 2026-11-29, backlog #22). Once its day
  has reset (08:00 UTC), an unfinished daily can still be finished, but as practice:
  no points, bonus, streak, stats or "played" record, nothing saved (`isLateDaily`,
  `markIfLateDaily`). It is checked on resume and at every answer, so a game left
  open across the reset turns into practice at its next answer (one straddling
  08:00 UTC also stops counting). A game *fully answered* on its own day is not late:
  if its save failed it still saves later for full points. Late answers are never
  archived, and the entry is dropped when the game is finished. Picking a player
  offers the oldest one (`unfinishedDailies`, skipping days already completed on any
  device) with "Finish for practice" / "Discard"; settings shows "Finish the
  challenge from … · practice", or "Save your challenge from …" for an unsaved
  finished one.
- The results screen's "Review All Questions" opens the challenge just played
  (`gameState.dateKey`), not today's: after finishing an earlier day late, or past
  the daily reset, today's set would show answers the player hasn't played yet.
- Streaks shown on home, standings, settings and the admin page use
  `liveDailyStreak`: the stored `dailyStreak` is only rewritten when a daily is
  saved, so it counts only while the last daily was today or yesterday.
- A transaction reads the player and `users/{id}/games/{revision_gameId}` receipt
  before applying stats. A retry returns the saved receipt. Concurrent devices
  completing the same daily share one receipt and one score award. Daily bonus
  eligibility is computed from fresh stored data inside the transaction.
- Local cleanup happens after server success and cannot reclassify the server
  write as failed. The UI displays Saving, Saved, Already saved, or "Not saved yet
  · it will save by itself" (with an optional "Try again now").
- Saving needs no player action (app.js `saveGame` / `syncUnsavedGames`, pure
  selection in `completedUnsavedGames`). The save starts when the last answer is
  recorded, not on "See Results". Every fully answered game left on the device, for
  any player, is saved automatically at launch, on return to the foreground, on the
  `online` event and on a 15 s to 5 min backoff, oldest first per player so the daily
  streak bonus counts earlier days; starting a newer daily first flushes older ones
  (bounded 5 s wait). Partially answered games are never auto-committed: picking a
  player offers an unfinished earlier challenge instead. Recovered saves carry
  `recovered: true` in the game log. Firebase loading (`loadFirebase` in bootstrap.js)
  retries after a failed launch, and `updateStats` is bounded at 20 s; the receipt
  makes a late-landing transaction plus a retry count once.
- A regular game's exit save can time out yet still land, leaving a receipt for only the
  first answers. When the resumed game saves, `continuationKey` / `prepareContinuation`
  (data-logic.js) credit just the remaining answers under a follow-up receipt
  (`<key>_after<answers already saved>`) that holds the whole game so far. Receipts stay
  immutable, `gamesPlayed` rises once, and points end up as if the game was never exited.
- Reset and restore increment `resetRevision`. Older unfinished games cannot
  bring reset points back. Each admin reset/restore backs up the outgoing player.
  A reset's backup is `backups/reset_<revision it created>`, so Undo reset works only
  while that reset is the player's latest change; pressing it again changes nothing.
  Resetting a player who hasn't played since their last reset does nothing.
- Points belong to the game's captured start month (daily: challenge month).
  `monthlyTotals` preserves older buckets, so a delayed save cannot roll newer
  totals backward. Legacy current/previous monthly slots are migrated on write.

## Right/wrong marks and game keys

- Never show right/wrong by colour alone, and never as red against green. Use `--right` (blue) and `--wrong` (orange) plus ✓/✗ (`markDot`, and
  `::after` on `.answer-btn`). `--green`/`--red` are for other uses.
- In a game, A-D answers and Enter goes on. Keys are ignored while typing a flag comment
  or when a confirm sheet is open; a focused button keeps its own Enter.
- Today's and Yesterday's Challenge rank by points, unplayed last (`dailyStandings`).

## Remembered player per device

Home has two states (app.js `setHomeMode`, `renderHome`):

- **Logged out** (no `disney_device_user` in localStorage, or an id that is no longer
  a player): "Who's playing?" with name-only cards and Add Player. Tapping a name asks
  "Play as X?"; Yes stores the id (`pickPlayer`), Cancel or dismissing stores nothing.
- **Logged in:** "Hi, X 👋", then the one-tap daily button (backlog #33), the streak
  line, X's own card ("More games & practice", opens the setup screen), and a
  "Not X? Log out" link below it. No other players and no Add Player: switching
  players means logging out. Log out asks first ("Stay" / "Log out"), then clears the
  key and `currentUser` and shows the picker. Scores, streaks and unfinished games are
  per player and untouched (`syncUnsavedGames` still saves every player's games).
- The id and name (`disney_device_user_name`, refreshed on each load to follow a
  rename) set the mode at startup, before questions or players load, so a logged-in
  player is greeted at once and never sees the picker label. The label ships hidden.
- **Monthly standings** ("🏆 This Month" card, `renderStandings`) carry the rivalry
  numbers that used to sit on every player card: every player, ranked by
  `effectivePeriodPoints` (same as the leaderboard's This Month view), with streaks;
  the logged-in player is highlighted. "Full leaderboard" opens the month view. It
  sits below Today's and Yesterday's Challenge, which players check while they play.
- **One-tap daily** (`renderHomeDaily`, backlog #33): ⭐ Play today's challenge /
  ▶️ Resume today's challenge (n/10) / ✓ Played today · Review answers. The state
  comes from `dailyButtonState` (game-logic.js), which the setup screen's daily button
  also uses, so the two never disagree. A tap sets `currentUser`, asks about an
  unfinished earlier daily first (`offerUnfinishedDaily(user, 'screen-home')`), then
  `startDaily(today, null, {button, back:'home'})`, which still asks about a saved
  regular game (`offerGameResume('start')`); a played day opens the review with Back
  to home. While the list loads the button shows disabled ("Loading…") so the layout
  does not jump. Logged-out home and offline practice have no such button.
- The old unconfirmed `disney_last_user` is removed at load. Clearing site data, or
  Safari evicting storage of a non-installed tab, just logs the device out.
- It prevents mis-taps only; it is not access control (SECURITY.md). Session-gated
  features such as a player's homework shuffle key off `currentUser` (a tap this
  session), never off the remembered id.
- Browser checks: `visual_check.py` ("Remembered player"); every other scripted pick
  goes through `pick_player` in `browser_regressions.py`, which logs out first when
  the device is logged in as someone else.

## Daily questions and dates

The shared reset is **08:00 UTC year-round**, displayed in the player's local
time with a countdown. It is 4 a.m. Toronto in summer and 3 a.m. in winter; it is
not defined as 2 a.m. Mountain year-round. Weekly homework uses the same boundary
on Thursday. Returning from the background refreshes player/day/homework state.
"Watched" sends the movie ID on screen; if another device shuffled (or the week rolled
over) in the meantime, nothing is marked and the player is told to check the new pick.

`dailies/{date}` stores immutable `questionIds` and complete question snapshots.
Existing ID-only records can be upgraded exactly once, keeping their order and
IDs. Removed duplicate questions are retained in `questions/retired.json` for
legacy daily migration and old checkpoints, and never enter a new game's pool.
Never randomly replace a missing historical question. Show an unavailable state
if its original record cannot be recovered.

**Voided days** (backlog #45): the admin page can void today's challenge when its set is
broken (reason required, final). The void is a separate record, `dailyVoids/{date}`.

- Home and the setup screen show "Today's challenge was cancelled" with the button off
  (`dailyButtonState` state `void`). Opening the daily reads the voids again, so a screen
  drawn earlier can't start it. A half-played one is dropped, not offered later as practice.
- Streaks skip a voided day: it neither counts nor breaks the run (`dailyRun`,
  `playableDaysDiff`; `liveDailyStreak` and `nextDailyStreak` take the voids).
- Points already saved stay. `rejectVoided` (data-logic.js) refuses a save only when the
  game's `finishedAt` (set at the last answer, kept in the daily archive) is later than the
  void, so a game finished before it but saved later still counts. The player sees +0 and why.
- `updateStats` reads the voids for every daily save; if they can't be read, the save fails
  and is retried. Installed apps older than v1.97 don't know about voids until they update.
- Checks: `visual_check.py --void-only` and `--admin-only`.

**Family reveal** (backlog #36): in a daily (scored or a late replay, never a regular
or practice game), once an answer is locked in, a row of chips under the feedback
message shows what everyone else who has played that day picked: "Anna ✓" or
"Elsa ✗ Stitch" (pick cut at 24 characters with "…", `shortAnswer`). The data is the
player docs' `lastDailyAnswers`/`prevDailyAnswers` (`dailyAnswersFor`, shared with the
daily review), so a day older than the last two slots shows nothing. `startDaily`
seeds `gameState.family` from `_lastUsers` and refreshes it once in the background
(8 s bound, errors ignored); it is not checkpointed and nothing is fetched per question.
`familyReveal` (game-logic.js) lists others only, sorted by name; nobody else played
means no row. Checked in `visual_check.py` (absent before answering, ✓ and truncated ✗
picks, Next stays in the 375x667 viewport).

### Question selection (game-logic.js)

Both modes pick from priority tiers with `pickBalanced`; an earlier tier always
wins over a later one, so freshness beats mix.

- **Mix:** when the pool has more than one difficulty, targets are 20/50/30
  easy/medium/hard (`difficultyTargets`: 2/5/3 per 10). No category fills more
  than 30% of a round (3 of 10) unless fewer categories are in play, and a round
  touches at least 5 categories when 5 are available. When a tier runs dry, a
  medium stands in for a missing easy or hard, then limits relax in order.
  Player filters always win: a single-difficulty or single-category pool is not
  balanced against itself. Easy is capped at 20% because the bank had 396 easy
  (596 since the v1.60 easy round; on 2026-11-29 3/4/3 was simulated and held off,
  backlog #25, rerun with `scripts/simulate_daily_mix.cjs`)
  questions and the daily excludes 180 days of pins; a 500-day simulation from real
  2026-11-24 data gave no repeats and 2/5/3 on every day but one (1/6/3 in 2028-02;
  easy stock bottoms out at 36 fresh). Relabelling or retiring more easy questions
  needs new ones, or a shorter `DAILY_HISTORY_DAYS` (170 removed the shortfall).
- **Daily:** tiers are fresh, then excluded (oldest exclusion first). Exclusions are
  every pin of the last `DAILY_HISTORY_DAYS` (180) days plus every player's
  `recentQuestionIds`, plus the surviving question of any that were retired as
  duplicates (`withReplacements` over `replacedBy`): without it a fact pinned under
  its retired ID came back under the survivor (#242 2026-09-10, #656 2026-11-21).
  Past pins come from `meta/dailyHistory`, a small cache of
  `dailies/*` written best effort after each claim; `getDailyHistory` fills
  missing days from `dailies/*` (one query when more than 14 are missing; these reads
  use `source: 'server'`, because offline the SDK answers a query from its often empty
  cache instead of failing) and
  records unplayed days as `[]`, but only those more than 7 days before the newest
  pin (`unplayedDays`): recorded days are immutable, so a device with a fast clock
  must not blank a day others will still play. **If past pins can't be read, the daily is not
  picked** and the player is asked to retry: the first pick is saved for
  everyone and is immutable. Failing open caused 4 repeats on 2026-10-13 and 6 on
  2026-11-03. Other players' recent IDs fall back to the current player's own.
- **New questions:** a daily takes at most `MAX_NEW_PER_DAILY` (1) question with ID
  from `NEW_QUESTION_MIN_ID` (2656) to `NEW_QUESTION_MAX_ID` (2995), the v1.48-v1.50
  rounds, unless fresh uncapped questions run out. Uncapped they were 36% of dailies.
  Later rounds (the 2996+ easy batch) and regular games are not capped.
- **Regular games:** tiers are never answered by this player (`questionStats`,
  kept since 2026-10-29, and `missedQuestionIds`), then answered before but
  outside the recent window (fewest answers first), then the recent window (least
  recently seen first). The final order is shuffled.

Shared recent history is merged inside transactions, deduplicated, and capped at
300 IDs.

## Results screen

- **Title** (`resultsHeadline`, backlog #35): 100% and ≥80% keep "Perfect Score!" /
  "Enchanting!"; below that a game is judged against the player's own usual
  (`usualAccuracy`: lifetime `totalCorrect/totalAnswered` *before* the game, captured in
  `endGame` as `gameState.usualPct`, null under 30 answers or in offline practice):
  ≥ usual+10 "Your best kind of day!", ≥ usual−5 "Right on track!", else "A little pixie
  dust tomorrow!", with a note under the %. Unknown usual: "Well Done!" from 60%.
  "Keep Practicing!" / "Keep Trying!" are gone for good.
- **Today's Challenge block** (`renderResultsPlacement`, backlog #34), scored dailies
  only: a headline in words (`dailyPlacement` + `placementHeadline`: rank by points,
  ties share a rank, gap to the nearest player above), the same rows as home's daily
  card with "(you)" in bold, and "Still to play: …". Your row comes from `gameState`
  (right while saving and after an offline finish); others from `_lastUsers`, then one
  bounded background `getUsers()` re-renders through `renderResults({refresh:true})`.
  No loaded list: no block. A day finished after the reset drops the word "today".

## Seasonal theme

Backlog #40. Christmas runs 1-31 December by the device's **local** date (not the
08:00 UTC daily key).

- **Switch:** `seasonFor(date)` and `activeSeason(search, date)` in game-logic.js
  (tested). `?season=christmas` / `?season=none` in the URL win over the date and
  survive in-app navigation (history entries keep the query). bootstrap.js puts
  `season-christmas` on `<body>` before first paint with a copy of the same rule;
  `applySeason()` in app.js re-applies it from `activeSeason()` and sets `_season`, which
  the sparkles, fanfare, boot quotes and countdown read. `showScreen()` sets
  `body[data-screen]` so the CSS can keep the game and review screens calm.
- **CSS:** everything lives in the "SEASONAL THEME" block at the end of style.css,
  under `.season-christmas`. Season-only markup carries `.season-art` (hidden by
  default) or a `.season-on`/`.season-off` pair of spans for swapped text. Without the
  class the app is pixel-identical to the non-seasonal version.
- **Rules kept:** inline SVG/CSS only (no image files, fonts or requests); red and green
  are decoration, never meaning (answers, dots and categories keep their colours); only
  `transform`/`opacity` animate (about 28 animated elements on home); everything is
  static under reduced motion; the fold assertions pass in Christmas mode too.
- **Pieces:** snow layers `#snow` (one repeating-gradient tile per layer, falling one
  tile per loop); string lights drawn by `drawGarland()` to fit the hero arch at any
  width; `christmasCountdown()`; `CHRISTMAS_BOOT_QUOTES`; the Jingle Bells branch of
  `sounds.fanfare`.
- **Adding a season:** one more branch in `seasonFor`, its name in `SEASONS`, a CSS block
  under `.season-<name>`, and any season-only markup as `.season-art`/`.season-on`.
- **Screenshots:** visual_check.py runs every existing pass with `?season=none`, so
  those screenshots look the same all year, then `browser_season_checks.py` forces
  Christmas on at 375x667 and 390x844 plus a reduced-motion pass (`--season-only` runs
  just that). Look at those screenshots after any change to the theme.

## Practice and content

The current editorial audit procedure is [QUESTION_AUDIT.md](QUESTION_AUDIT.md).
Its version-bound ledger distinguishes structural checks, manual review and
four-option source verification. CI and deployment run its read-only release gate.
The frozen adoption baseline is a disclosed backlog, not factual approval.
For conversational sequential audits, "Audit the next shard" means perform the
next 50-question batch via `question_audit.py next`, resuming unfinished work.
AGENTS.md defines the shortcut; `question_audit.py status` is read-only.

Reported questions get an answer (backlog #38): after home draws for a logged-in player,
`renderFlagNotices` calls `storage.getResolvedFlags(name)` (flags where `reportedBy` is
the player's name and `_resolved` is true, each with its `resolutions/{_resolutionId}`
event; legacy flags with no event are skipped, reopened ones are not resolved) and
`flagNotices` (game-logic.js) picks what to show: `fixed` and `accepted` decisions not
yet seen, newest first, at most three, reason capped at 300 characters. Seen resolution
ids live per device in `disney_flag_seen_<userId>`; the first run with no key marks
everything decided more than 14 days ago as seen. "Got it" adds the id and, without
waiting, sets `_seenResolutionId` on the flag (`markFlagSeen`, backlog #48);
`getResolvedFlags` leaves out flags whose current decision is marked, so it holds on
every device. Ids seen here but not marked there are sent again, once per launch. Both
reads are server-only: an empty offline answer must not become the first run. A failed or
slow fetch shows nothing and never delays the player list. Matching is by name, so a
renamed player stops matching old reports (accepted). The cards sit below the player
card so they never push the daily button down.

Missed-question and weakest-category practice are available from player settings
after there is relevant history. Practice does not award competitive points or
update competitive accuracy. Its one write: a correct practice answer takes that
question off `missedQuestionIds` (`clearMissed`, `withoutMissed`; owner decision
2026-11-29, backlog #23), best effort and never in offline practice. The separate home-screen practice entry also works
offline after an initial online visit and cache installation. `sw.js` caches only
same-origin app assets and questions; database requests remain network-only.
Install fetches with `cache: 'reload'`: through the HTTP cache (Pages `max-age=600`)
a new cache could store the previous release's `index.html`, whose `?v=` scripts the
new cache lacks, and the first offline launch after a deploy would not boot.
Requests are network-first, but a request that gets no answer within 4 s (stalled
wifi) is served from the cache while the network request finishes in the background;
for 30 s after a stall, later requests wait only 300 ms. `loadQuestions()` publishes
`QUESTIONS` only after every file loads, so the static practice button cannot open
settings mid-boot. Its `fetchJson` bounds the headers (10 s) and, separately and
more generously for slow wifi, the body (30 s): a mid-file stall used to hang boot.
Firestore writes that once had no bound (add player, homework, flag reports) now
fail after 15 s (`WRITE_WAIT` in storage.js) instead of leaving a button disabled; a
late-landing write is harmless (at worst a duplicate flag). The isolated browser suite serves the test copy through
`scripts/stall_server.py` and checks a stalled-wifi reload in both browsers, plus a
stall with the real FirebaseAdapter and a never-answering Firebase CDN/Firestore
(practice must start and stay running past bootstrap's CDN time limits).

**Game screen (backlog #28):** the Next/Flag row is sticky at the bottom of the viewport.
`.feedback-area` is `display: contents` so that row's containing block is the whole
screen; don't wrap it again. After an answer `handleAnswer` scrolls the message or fun
fact clear of the row (`scroll-margin-bottom` must stay about the row's height). The
streak badge shares the difficulty badge's row. A correct answer shows its points
(`answerPoints`, tested to add up to `scoreBreakdown`); practice shows none.
`showScreen` adds `.settled` 0.7 s after a screen change, ending the iris wipe by timer:
a browser that freezes animations would otherwise leave the screen clipped to nothing.
Add Player re-renders home from the list it already read instead of reading again.

The home hero shrinks on short screens (style.css, max-height 760/700/600 px) so the
first two players fit at 375x667 (~60 px spare) and at Safari's ~548 px usable
height. The browser suite asserts the 667 px case and prints 647/548 px positions.
The service worker never caches the admin page or update probes.

There are 2,391 active questions plus 189 preserved retired snapshots in the
working bank after forty-two sequential audit batches and four generation rounds
adding 340 questions. The latest 100 questions cover 16 live-action films, two
Pixar features, Disneyland Paris and Disney Adventure. See
audit/runs/generation-0004-notes.md for coverage and evidence. The prior rounds
are recorded in audit/runs/generation-0001-notes.md through generation-0003-notes.md.
See questions/retired.json for preserved snapshots and replacement IDs.
Optional question metadata:

```json
{
  "factId": "cinderella.transformation-spell",
  "film": "Cinderella",
  "explanation": "The Fairy Godmother's magic helps Cinderella attend the Royal Ball.",
  "source": "https://movies.disney.com/cinderella-1950",
  "verifiedAt": "2026-10-29"
}
```

Fact IDs must be unique across active questions. Sources must be HTTPS. As of
2026-12-17, 555 active questions have an explanation (the "fun fact" shown after
answering). A question with a `source` but no explanation shows nothing: a bare "Learn
more" link is not a fun fact (owner, 2026-12-17). An explanation must add something beyond the stem and correct answer;
one that only restates the answer ("X voices Y") is omitted rather than shown
(audit/runs/2026-11-29-fun-fact-sweep-notes.md). New fun facts come from a page read
at the time (normally the question's own `source`, so the link cites the fact; when the
fact comes from another page, that page must also state the correct answer, since it
becomes the displayed `source`; if it doesn't, the fact is added without a link, and the
page and quote are kept in the ledger only: owner, 2026-12-17), must
not reveal any other question's answer, and avoid changeable park/cruise claims
(audit/runs/2026-11-29-fun-fact-backfill-notes.md, -backfill-2-notes.md, -backfill-3-notes.md, -backfill-4-notes.md, 2026-12-06-fun-fact-backfill-5-notes.md, 2026-12-17-fun-fact-backfill-6-notes.md, 2026-12-17-fun-fact-no-link-notes.md). All 2,390 active questions
now have current manual review and four-option evidence; explanations and links
embedded in the playable question objects remain incremental metadata.
The admin page exports difficulty recommendations once a question has at least
20 attempts: 80%+ correct suggests easy, 45%+ medium, otherwise hard. These are
review suggestions, not automatic changes. Existing labels remain editorial
until sufficient player data exists.

## Verification

Use Node 24, Python 3.13+, Java 21+, and Playwright 1.60.0. On Windows, the emulator
runner also detects an optional portable JRE under ignored `.tools/jre/`.

```
npm ci
pip install playwright==1.60.0
python -m playwright install chromium webkit
npm test
python -m unittest discover -s test -p "test_*.py"
python scripts/validate_corpus.py
npm run test:emulator
python scripts/visual_check.py --out artifacts/chromium
python scripts/visual_check.py --browser webkit --out artifacts/webkit
```

`visual_check.py` aborts with exit code 3 if a run exceeds 20 minutes
(`VISUAL_CHECK_WATCHDOG_S`), printing the last completed check, so a hung browser
step fails deploy/CI instead of freezing it.

GitHub's runners are slower than the dev PC: browser checks must wait for a condition,
not a fixed time, or a slow runner fails them. To read a failed run: `gh run list`, then
`gh run view <run> --log-failed` (gh is for reads only here; its token can't use
`gh run watch`).

Each failed check, crash or hang is also published as an annotation, which is readable
without signing in: take the job `id` from
`https://api.github.com/repos/Milo9/dsny-trivia/actions/runs/<run>/jobs`, then read
`.../check-runs/<id>/annotations`.

The emulator command explicitly uses `demo-disney-trivia`; it must never target
production. Browser checks cover keyboard controls, persistence, lost save
responses, rollover, delayed responses, explicit movie watches, practice, and
actual offline reload in addition to the original game flows. Inspect screenshots
in `artifacts/`. CI runs both browsers, unit tests, corpus checks, and emulator
tests. `deploy.ps1` syncs version strings in the page, bootstrap, admin page, and
offline cache, and moves `main` only to a commit those checks passed:

**Releases are tested on GitHub first** (owner, 2026-12-23). `deploy.ps1` runs the quick
checks here, commits, pushes the commit to the `release-test` branch, waits for "App
checks" on exactly that commit (usually 8-10 min, at most `-GitHubWaitMin`, default 30),
then fast-forwards `main` to it. Players get only `main`.

- **Red, cancelled or timed out:** `main` doesn't move and the commit stays local. Commit
  the fix on top by running `deploy.ps1` again; the version isn't bumped twice (it is
  compared with the live one). Run it unchanged to test the same commit again; a run still
  going or already green is picked up. Never push `main` by hand meanwhile.
- **GitHub down or slow:** `-LocalChecks` runs the browser and emulator checks on this PC
  and pushes `main` directly.
- **`-DryRun`** covers the quick checks only (all of them with `-LocalChecks`).
- **`-SkipChecks`** skips the quick checks only and is refused with `-LocalChecks`.
- Notes-only releases still go straight to `main` after the quick checks (see below).
- `checks.yml` skips the push to `main` when that commit already passed on `release-test`.
- `scripts/release_github.ps1` holds this logic; `test/test_release_github.py` tests it.

**Shared test lock (dev PC).** With `deploy.ps1 -LocalChecks`, the three heavy steps
(Chromium and WebKit `visual_check.py`, emulator tests) each take the PC's shared test
lock (the lock tool's own docs on the dev PC, project `disneytrivia`), so other projects'
timing-sensitive tests never run alongside them. A normal release never takes it. Each step
waits at most `-LockWaitSec` (default 360 s). Exit 75 with "QUEUE BUSY" means that step did
not run and nothing was committed or pushed: run it again later. Running `visual_check.py`
or the emulator directly does not take the lock. If the lock tool is missing or switched
off, the steps run unlocked with a warning. Either way a release can pass an agent's
10-minute foreground limit, so agents run `deploy.ps1` in the background.

The offline reload check uses full browser offline emulation in Chromium. WebKit
1.60 uses an unavailable-origin control (the isolated HTTP server is stopped),
and asserts the reload is served by the service worker. This avoids Playwright's
[known WebKit offline-emulation defect](https://github.com/microsoft/playwright/issues/42775),
fixed upstream in 1.64. This is not a substitute for a real iPhone airplane-mode test.

Development dependency overrides pin patched grpc, telemetry, uuid, re2 and undici
versions. On 2026-11-12 `npm audit` reported 11 moderate advisories, all in the
firebase-tools dependency tree (CLI/emulator tooling, never shipped).

The emulator tests load Firebase through the `firebase-cdn` alias
(`npm:firebase@10.12.0`), the same compat SDK version that bootstrap.js and review.html
load from the CDN, and fail if those versions diverge. Upgrade the CDN URLs and the
alias together. `@firebase/rules-unit-testing` keeps its own newer `firebase` peer.

## Deployment

GitHub Pages builds `main` with Jekyll; `_config.yml` excludes `audit/`, `docs/`,
`scripts/`, `test/`, Markdown and other development files from the published site
(they remain public in the repository). Anything the app or review.html fetches must
stay published; add new runtime files outside those excluded paths.

`deploy.ps1` bumps APP_VERSION only when a code file changed. For a question-only
release, raise APP_VERSION in app.js by hand first so installed clients refresh the
offline bank; the script then syncs `?v=` strings and the service-worker cache.
The bump compares against HEAD, so code that reached HEAD without a bump also needs
a hand bump.

**Notes-only releases.** When everything going out (the change plus unpushed commits)
is `*.md`, `audit/` or `docs/`, files the site never serves and the heavy checks never
read, `deploy.ps1` runs the quick gates only and skips the Chromium, WebKit and emulator
steps (about a minute instead of 5-10). Anything under `scripts/` or `test/`, or any
runtime file, still runs everything. The status file then shows the run ending after `quick`.

It records the exact tree it is about to check and refuses to commit (exit 1, nothing
staged) if anything in the folder changed while the gates ran: only checked files are
released. Don't edit the repo while a deploy runs; if one aborts this way, rerun it.

Backlog #41 (2026-12-18) replaces calendar rechecks of stable facts with one annual
announcement sweep (all 178 stable rechecks now due 2027-09-15), adds light rechecks
(`recheck`) for the 6 changeable facts (due 2027-02), tiers by whether the answer can
change, and lets code-only releases pass an overdue recheck with a warning
(`check --allow-overdue`). See audit/runs/2026-12-18-recheck-sweep-notes.md.

Release v1.55 tiers scheduled rechecks (QUESTION_AUDIT.md rule 7, backlog #5): the
220 rechecks due 2027-01/02 became 48 historical (no recheck), 11 changeable (due
2027-01/02) and 158 stable (staggered 2027-07..10, ~50/month), and #2560, #2561
and #2277 (single-listing questions) were retired without replacement, leaving
2,391 approved active questions. `status` prints the upcoming recheck calendar.
See audit/runs/2026-11-12-recheck-tiers-notes.md.

Release v1.60 publishes generation round 5: 200 easy questions (IDs 2996-3195) in the
new q-011.json, and bounds the daily new-question cap at ID 2995. See
audit/runs/generation-0005-notes.md.

Release v1.52 removes answer giveaways from ten questions, replaces #2432's
implausible distractors, and retires #976 (leak; duplicate of #1399's fact), leaving
2,194 approved active questions. See audit/runs/release-1.52-flag-followup-notes.md.

Release v1.50 publishes generation round 4 and brings the active bank to
2,195 approved questions. q-010 contains 220 questions. The app and offline cache
use v1.50. See audit/runs/release-1.50-notes.md for release verification.

Release v1.49 publishes generation round 3: 100 new questions across 20 classic
live-action theatrical films, bringing approval to 2,095 of 2,095 active questions
with no open findings. q-010 now holds 120 questions. All 185 retired historical
snapshots are preserved. This release changes no Firestore rules or player data.

The version and offline cache are synchronized to v1.49 so installed clients can
refresh the updated bank. Release verification results are recorded in
audit/runs/release-1.49-notes.md. Earlier v1.48 published generation rounds 1 and 2
and their 140 additions, bringing the bank to 1,995 before this release.

The next question audit work follows new content, new concerns or scheduled
rechecks; the sequential queue has no remaining unaudited chunk.

No production data migration, app publishing, or rule deployment is performed by
tests. App deployment uses `deploy.ps1`; rules require a separate authenticated
Firebase deployment. See `SECURITY.md` for the password-free access tradeoff and
rule deployment command. The app and rules should be deployed together.

Older historical notes (archived from CLAUDE.md) live in `docs/history/CLAUDE-through-v1.50.md`. This file
and the current code take precedence for the behaviors changed in v1.39.

## Player flags

`python scripts/flags.py list` prints the open player reports, oldest first (read-only).
`python scripts/flags.py close <flagId> accepted|fixed "<reason>" [<https link>]` closes
one the way review.html does (a resolution event plus the flag's pointer, in one commit
that fails if the flag changed meanwhile); "fixed" needs the link to the change. It is
the only production write the script can make, and still needs the owner's OK
(CLAUDE.md, "Diagnosing player reports"). Outside testers' reports: docs/tester-brief.md.

## Script menu

`run-menu.toml` lists the scripts the owner can start himself from a script menu on his
PC. A new script written for him to run gets its entry in the same commit. Tests,
generators and anything that needs a review first (`deploy.ps1`, `flags.py close`) stay
out. The file is public: generic wording, no names or addresses.

## Outside readers of the question files

A separate home display (live since 2026-12-24) reads `questions/manifest.json` and its shards from the
published site, and the daily pins (`meta/dailyHistory`, `dailies/{date}`) to avoid them.
Read-only. Tell its session (named in Claude's project memory) before changing: those
paths, the manifest's `shards` list and `retired` path, `id` and `replacedBy` in the
retired file, `id`/`question`/`answers`/`difficulty`/`category`/
`explanation`, the correct answer at index 0, plain text only, the pins' format or the
08:00 UTC day. New optional fields need no notice.

## Release status file

`deploy.ps1` writes `artifacts/release-status.json` (not in git) while it runs, through
`scripts/release_status.ps1`, so a dashboard can show a progress bar, a time left and the
last result. Display only: a failed write never affects a release. Swapped in whole, at
most about once a second. All times are Unix seconds.

| Field | Meaning |
|---|---|
| `v` | Format version, 1. Fields are only added within a version. |
| `state` | `running`, `waiting` (queued for the shared test lock, `-LocalChecks` only) or `idle`. |
| `version`, `dry_run` | The version being checked; a dry run never releases. |
| `pid`, `pid_start` | The script's process. If `state` isn't `idle` and that process is gone, the run was killed: show it as stopped. |
| `since`, `updated` | Run start; last write. A quiet check can leave `updated` still for many seconds. |
| `step` | `name`, one of this run's steps: `quick`, `github` normally; `quick`, `visual`, `visual-webkit`, `emulator` with `-LocalChecks`; `quick` alone for notes-only and dry runs. `github` has no check count (`done` 0, `total` null). Also `index`, `count`, `since`, `done`, `total` (checks in the last pass). `null` outside a step. |
| `pct`, `eta` | Estimated percent, and finish time. From each step's median time over its last 5 passes; `null` until every step has passed once. `eta` is `null` while waiting. It can fall in the past: show "finishing". |
| `last` | Last real run: `version`, `outcome` (`released`, `failed`, `queue-busy`), `end`, `secs`, `waited_secs`, `step` (where it stopped: a step name, `commit` or `push`; `null` = not named, e.g. a failure before the first step). |
| `released` | Last successful release: `version`, `end`. |

**Read by the test-lock tool** (since 2026-12-17; it serves the file to a home dashboard).
Tell that tool's session before moving the file, changing what a field means or
renaming a step. A step's name must equal its `Invoke-Heavy` name in `deploy.ps1`, or the
lock's test count stops matching.

Step times are kept in `artifacts/release-timings.json`; deleting it only resets the estimate.

## Completed verification — October 29, 2026

`deploy.ps1 -DryRun -IncludeUntracked` completed successfully for v1.39:

- 45 JavaScript tests for game rules, adapters, and actual admin handlers.
- Five Python regression tests for content tooling.
- Nine tests against the real Firestore emulator and versioned rules.
- Full Chromium and WebKit smoke/regression suites; no live database traffic.
- Structural validation of all 2,037 active questions.
- Mobile screenshots reviewed for home, settings, game, results, and review.

No files were staged or committed, and nothing was published. No live player data
was changed. Password-based or account-based access was not added, per owner request.
