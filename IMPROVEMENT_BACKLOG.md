# Improvement Backlog — holistic audit of 2026-11-11 (v1.50)

Produced by a whole-project audit (code, docs, repo hygiene, question bank, live
Firestore read-only probes), reviewed by an advisor pass. Numbers are stable IDs —
refer to them as "backlog #N". Mark items done here (with commit) as they land.

**Baseline health at audit time:** 48 JS unit tests, 76 Python tests, 10 Firestore
emulator tests, the isolated Chromium browser suite, `validate_corpus.py` (2,195
questions, 0 errors) and `question_audit.py check` (0 unverified) all passed. GitHub
CI green on the last 4 commits; live site serves v1.50; versioned Firestore rules are
deployed (unknown-collection read returns 403).

**Not checked:** real iPhone, the WebKit browser run, live player stats.

**Advisor corrections already applied:** "easy games will repeat" was wrong (423 easy
vs 300-question seen window always leaves ≥123 unseen); all 59 "As of November 2026"
anchors are parks/cruise and are deliberate under QUESTION_AUDIT.md rule 7 (not an
item); new-film clusters are a uniform ~5/film by design. **Any reword of a question
invalidates its ledger approval and needs a fresh four-option source review** —
factor that into every content-edit estimate.

---

## A. Safe cleanup — no decision needed (all done 2026-11-11)

Done: old CLAUDE.md archived to `docs/history/CLAUDE-through-v1.50.md`, new thin
CLAUDE.md; doc/script references repointed; Claude memory refreshed; APP_AUDIT.md
deletion committed; `debug.log` ignored; `artifacts/release-*-t(e)mp` pruned (245→99 MB);
two dead functions removed and two stale app.js comments corrected.

**1. ✅ DONE 2026-11-11 (v1.51) — CLAUDE.md is stale; make it a thin pointer file.** *Medium.*
545 lines / 115 KB, contradicts code: claims no service worker, no npm, open
`allow read, write: if true` rules, "append to q-009, IDs 2579+" (max ID 2995, q-010
current), 2,037 questions (actual 2,195), 2am MDT reset (code: 08:00 UTC), old
monthlyKey/prev model (now `monthlyTotals`), homework rollover "assumed watched"
(now explicit), file map missing bootstrap.js / data-logic.js / sw.js /
firestore.rules / audit tooling. Root cause: the audit agent ("Codex") maintains
AGENTS.md / DEVELOPMENT.md, nobody maintains CLAUDE.md. Fix: ~100-line CLAUDE.md
pointing at the shared docs; move history out; refresh Claude memory files.
Absorbs the doc-sprawl item (CLAUDE.md / AGENTS.md / DEVELOPMENT.md /
QUESTION_AUDIT.md / audit/README.md / EFFICIENT_WORKFLOW.md overlap; DEVELOPMENT.md
accumulating per-release notes).

**2. ✅ DONE 2026-11-11 (v1.51) — Dirty tree blocks the documented deploy path.** *Tiny.*
`APP_AUDIT.md` deletion uncommitted since ~v1.43; `debug.log` untracked (`.gitignore`
has `*-debug.log`, not `debug.log`). `deploy.ps1` does `git add -A`, so v1.44/v1.45
release notes record publishing via hand-picked file lists instead. Fix: commit the
deletion (findings addressed in v1.39), ignore/delete `debug.log`.

**3. ✅ DONE 2026-11-11 (v1.51) — Local `artifacts/` is 245 MB.** *Tiny.*
Mostly `release-*-tmp` / `release-*-temp` full site copies. Prune only those —
`artifacts/question-audit/` is read by `question_audit.py next`.

**4. ✅ DONE 2026-11-11 (v1.51) — Dead code.** *Tiny.*
`pickFromMoviePool` (app.js:312) and `upsertWatched` (app.js:912) are never called
(also not from scripts/ or test/).

## B. Needs owner OK / decision

**5. ✅ DONE 2026-11-12 (v1.55) — 220 scheduled rechecks fall due Jan–Feb 2027.**
Done: rule 7 now tiers rechecks (historical none / stable 12 months / changeable ~90
days, from the evidence date). New `reschedule` command re-tiered the wave without
touching evidence: 48 historical, 11 changeable (1 due 2027-01-08, 10 due 2027-02), 158
stable staggered by topic 2027-07..10 (~50/month, one session each). #2560, #2561,
#2277 retired with the new `retire --no-replacement`. `status` shows the recheck
calendar. See audit/runs/2026-11-12-recheck-tiers-notes.md. Original item:
(221 at audit; #976 retired in v1.52). *Large if done properly.*
`nextReviewAt`: 9 in 2027-01 (first 2027-01-08), 212 in 2027-02 — mostly parks/cruise
time-anchored facts. Once one is overdue, `question_audit.py check` fails, blocking
`deploy.ps1` and CI. Plan December recheck batches (or consciously re-date — not
recommended, it games the gate).

**6. ✅ DONE 2026-11-12 (v1.52) — Close the 6 open player flags + fix the answer-in-question pattern.**
Done: 10 rewords + #976 retired (audit/runs/release-1.52-flag-followup-notes.md); #138
left as is (Magic-class wording verified); flags closed in Firestore after publish
(see notes). Original item: *Small (flags) / Medium (rewords).*
Firestore flags on #911 (x2), #2432, #2080, #708, #138 have no `resolutions` records —
content was already reworded/retired but flags were never closed (production write,
needs OK; do it via review.html). Still worth a look: #2432's distractors
(B227/C118/T809) remain obviously fake; #138's reword may not settle "plays both
songs." Answer-in-question is the most-flagged complaint, and ~10 approved questions
still do it: #1355 (presidents → The Hall of Presidents — same shape as retired #911,
flagged twice in a day), #2243 (Frozen-themed → Frozen Kingdom), #2642 (Pixar Pier →
Pixar Promenade), #1236 (Mickey silhouettes → Hidden Mickeys), #976 (cruise ships →
Disney Cruise Line Navigator), #427 (Castaway Cay → Castaway Cay 5K), #2589
(Elemental → Element City), #518 (Oliver & Company → Oliver Twist), #521 (Treasure
Planet → Treasure Island), #925 (riverboat). Source: `find_leaks.py --tier2`.

**7. ✅ DONE 2026-11-12 (v1.52) — 144 MB of audit records tracked in git and publicly served on GitHub Pages.**
Done: `_config.yml` Jekyll `exclude` keeps audit/, docs/, scripts/, test/, *.md off
Pages (no settings change). Still public in the GitHub repo by design. Original item: *Medium.*
`audit/ledger.json` (28 MB, +~0.7 MB/release) is public at
`/dsny-trivia/audit/ledger.json`; each `audit/runs/*-result.json` embeds a ~1.4 MB
whole-bank `report`. Git pack is only 3 MB (compresses well) — this is Pages/checkout
weight and public exposure, not history size. Safest fix: exclude `audit/` from what
Pages publishes (Actions-based Pages deploy uploading only app files). Stripping
`report` blobs is technically safe (queue reads only status/plan/scopeHashes/removedIds)
but audit policy treats run records as history — leave them.

## C. Content direction — owner's call

**8. ✅ CLOSED 2026-11-12 — owner decision: fine as is.** The app is now a general
Disney trivia app (still used for cruise prep, but also for fun), so no rebalancing
toward cruise. Original item: Category mix drifting from cruise prep. Last 340 added: movies 217, characters
60, music 31, pixar 22, parks 5, cruise 5, walt 0. Totals: movies 661, characters 402,
pixar 315, parks 276, music 217, walt 170, cruise 154 (smallest). Audit retirements
also shrank parks (306→276), walt (207→170), cruise (167→154). Suggest next
generation round targets cruise/parks/walt.

**9. Thin easy coverage in some categories + suspect easy labels.** Easy by category:
walt 12, cruise 32, music 37, parks 44, characters 84, pixar 89, movies 125. Some new
"easy" labels look wrong (#2836 Kurt Russell in a 1969 film; #2846 Jodie Foster,
Freaky Friday 1976). Use admin difficulty hints once attempts accrue; target easy in
the thin categories.

Update 2026-11-24 (#17): new easy labels re-reviewed, 26 moved to medium/hard. Easy is
now 396 and is the daily's tightest resource, so a generation round aimed at genuinely
easy questions is the most useful next content.

**10. ✅ DONE 2026-12-18 — owner: no new ones.** Rule in QUESTION_AUDIT.md item 6;
`validate_batch.py` rejects the stem. Approved ones stay. Original item: Formulaic cast questions. ~31 "Who voices X in the original English-language
Y (year)?" + ~35 "Who plays X in Y (year)?", many on obscure 1960s–70s live-action
films. Decide if that's the desired flavor; if not, stop generating more rather than
retiring approved ones.

**11. Fun facts (explanations) shown on only 555 of 2,390 questions.** The
2026-11-29 sweep deleted 366 that merely restated the answer, and the same-day
backfill added 112 sourced ones to questions that already show a `source` link
(see its run notes for the rest of that group: unread, truncated or nothing worth adding). Next supply: the ~1,870
questions with no displayed `source` (their ledger evidence lists the pages to read;
adding a fact there also means adding that page as `source`). Round 2 (v1.68) read 16
unmined d23 A-to-Z film pages for 93 of those questions and added 12 (yield ~12%: these
pages are mostly credits and plot points other questions already ask); see
audit/runs/2026-11-29-fun-fact-backfill-2-notes.md. Round 3 (v1.69) sent 161 questions
from 16 pixar.com film pages and added 10: Brave, WALL-E and Cars returned navigation only,
Coco, Ratatouille and Monsters, Inc. only a synopsis, and Luca, Up and Toy Story truncated;
see audit/runs/2026-11-29-fun-fact-backfill-3-notes.md. Round 4 (v1.70) sent 61 questions
from 15 more pixar.com pages and added 7: Finding Dory and Cars 3 were empty, Monsters University
truncated after its synopsis, Toy Story 4 after Combat Carl; see audit/runs/2026-11-29-fun-fact-backfill-4-notes.md.
Round 5 (v1.71) read the plain-text prose of 14 Wikipedia Pixar film articles (downloaded via the
MediaWiki extracts API, so nothing truncated; tables are not included) for 127 questions and added 65, keeping a fact only
when the article also states the correct answer; see audit/runs/2026-12-06-fun-fact-backfill-5-notes.md.
Round 6 (v1.84) did the same for 16 Walt Disney Animation films: 236 questions sent, 129 added; of 44 more whose
article never states the answer, 39 were added without a link in v1.85 (owner decision; round 5 parked 12
the same way, listed in its notes). See audit/runs/2026-12-17-fun-fact-backfill-6-notes.md.
Remaining pool: 1,565 (next: the other Walt Disney Animation films, listed in those notes).
Helpers (usage in each docstring): `scripts/fun_fact_pool.py` lists eligible questions by
evidence page and builds agent prompt blocks; `scripts/fun_fact_tool.py` checks, applies and
renews ledger reviews for a round's facts TSV. `scripts/fun_fact_wiki.py` fetches full Wikipedia
article text, builds blocks that also target a film's pixar.com citers, and verifies quotes. *Medium.*

## D. Verify before changing

**12. ✅ DONE 2026-11-12 (v1.53) — Offline fallback likely fails on stalled (not dead) wifi.**
Confirmed: with the old sw.js a stalled reload hung >30 s. Now 4 s network wait then cache
(300 ms while stalled); stalled-wifi browser test added; also fixed a boot race where
the practice button opened settings and boot sent it back home. Original item: `sw.js` is
network-first with no timeout. `fetchWithTimeout` (app.js ~1799) aborts at 10 s, which
probably surfaces the load error before the SW cache fallback runs. Browser tests only
cover an unavailable origin. Verify with a throttled/stalled connection; fix by racing
network vs ~4 s then cache in sw.js. *Small–Medium; most cruise-relevant item.*

**13. ✅ DONE 2026-11-12 (v1.53) — Firebase SDK mismatch.** Emulator tests now use
`firebase-cdn` (npm:firebase@10.12.0) and assert it matches the CDN URLs. Original item: Production CDN 10.12.0 (bootstrap.js, review.html);
emulator tests use firebase 13.1.0; browser tests stub the CDN. Production SDK path
never exercised. Prefer pinning the dev dependency to 10.12 over bumping production
before the cruise. *Small.*

**14. ✅ DONE 2026-11-12 (v1.53) — Home screen at 375×667: player list below the fold.**
Hero tightens under 760/700/600 px tall; both players fit at 375x667 and at ~548 px
(Safari with toolbars); browser check asserts the 667 case. Not yet seen on a real phone.
Original item: Belle hero card fills the
first viewport; "Who's playing?" sits at the bottom edge, the second player is off-screen. Confirm
on a real phone; shrink hero on small heights. Only 2 of 19 screenshots were viewed —
a fuller visual pass may find more. *Small.*

**15. ✅ DONE 2026-11-15 (v1.56) — Finished games could be silently lost.** Player report:
The Oldies' 2026-11-14 daily never reached Firestore (no receipt, user doc untouched
since the Nov 13 save; no reset/restore). A game only saved on "See Results", so closing
the app on the last answer sent nothing; a failed save needed a tapped Retry or a buried
settings button; a Firebase CDN timeout at launch was cached for the whole session. Now:
save starts on the last answer; every fully answered game on the device (any player)
saves itself at launch / foreground / reconnect / backoff timer, oldest first (streak
order), and before a newer daily starts; Firebase loading retries; `updateStats` is
bounded at 20 s; the player list retries itself; picking a player offers an unfinished
earlier challenge; Today/Yesterday cards show their date (a rolled-over card was
mistaken for a vanished score). Also fixed two latent bugs found on the way: a double
`history.back()` that could leave the app after a reload, and the Retry button's
`classList.toggle(…, undefined)` flipping instead of showing. Not covered: playing a
daily that has never been loaded while offline (pins come from the server).

**16. ✅ DONE 2026-11-18 (v1.58) — Question selection audit: repeats, difficulty and topic mix.**
Found: daily exclusions failed open, so a timed-out read pinned a pick with no
protection for everyone (2026-10-13: history read failed, 4 repeats; 2026-11-03: both
reads failed, 6 of 10 repeated, confirmed by replaying the picker). Neither mode
balanced anything (10% of dailies had no easy question, 13% had 5+ from one
category), and regular games forgot answers after 300, so heavy players got ~20-30%
repeats with hundreds of questions never seen. Done: the daily refuses to pick
without past pins (`meta/dailyHistory` cache + gap fill, rules added); both modes
use `pickBalanced` (2/5/3, ≤30% per category, ≥5 categories, filters win); regular
games serve never-answered questions first (`questionStats`). See DEVELOPMENT.md →
Question selection. Rules deployed and `meta/dailyHistory` seeded from production
pins on 2026-11-19 (181 days: 145 pinned, 36 pre-launch marked empty), so the first
v1.58 pick needs no full read. Not covered: answers before 2026-10-29 are only known through
the 300-ID recent window; same-film clustering is unmeasured (`film` is on 339 of
2,191 questions).

**17. ✅ DONE 2026-11-24 (v1.59) — "Dailies got harder", plus a repeat gap.**
Family accuracy fell from 59% (10-29 to 11-10) to 43% (11-11 to 11-24). About 5 of the
16 points came from the 340 new questions (35% correct, 36% of dailies but 16% of the
bank), 4 from an unusually easy early November, and 7 from older questions, unexplained
(never-edited ones fell most; audit-edited ones held, 56% to 53%). The v1.58 picker did
not cause it: the drop started a week earlier and its 2/5/3 matches the Aug-Oct average.
Done: at most 1 new question per daily; 79 relabels (classic live-action round hard,
audit/runs/release-1.59-difficulty-notes.md); retired duplicates also exclude their
replacement (42 were eligible to repeat); a fast device clock can no longer blank a
day's history. 2 easy per daily kept. Not covered: regular games don't map retired IDs
to survivors. Accuracy recheck 2026-12-16: see #18.

**18. ✅ DONE 2026-11-25 (v1.60) — Generate 200 easy questions.** IDs 2996-3195 in
q-011.json: 75 movies, 44 characters, 35 pixar, 19 music, 16 parks, 6 walt, 5 cruise.
Easy is now 596 of 2,391. The daily's new-question cap ends at ID 2995; simulated
dailies take 0.9-1.3 of the new questions a day (at most 2) with no repeats. The walt
and cruise shares are small because most famous facts there were already asked. The
"famous title, few easy" table in the brief is mostly used up; next easy supply should
come from relabelling headline mediums.
**Accuracy recheck 2026-12-16** (daily receipts, family players only, test player excluded):
11-26 to 12-16 is 55% (330/600), up from 43% and near the 59% of early November, which had
more easy and fewer hard questions (its tier rates at today's 2/5/3 would give about 55%).
By tier: easy 76%, medium 53%, hard 44%. The new easy batch scored 76% (59/78), the same as
older easy ones (32/42). Every daily since 11-25 is 2/5/3 with at most one ID in 2656-2995.
Only 29 of the 200 have been played, at most 4 answers each, so no label changes yet.

**19. ✅ DONE 2026-11-28 (v1.61) — Players tapping someone else's name.** Owner request
(from his wife). The first pick on a device asks "Play as X?"; once confirmed the device
remembers X (`disney_device_user`), home greets "Hi, X 👋" with a "Not you? Switch
player" link, X's card comes first, and tapping anyone else asks "Switch to Y?".
Replaces the unconfirmed `disney_last_user` border. Not access control, matching the
no-accounts choice. See DEVELOPMENT.md → Remembered player per device.

**20. ✅ DONE 2026-11-28 (v1.62) — Logged-in home and a real log out.** Owner follow-up
to #19: once a device is logged in, home shows only that player's card ("Let's play!")
under the greeting, with "Not X? Log out" (confirmed) in place of the other players'
cards and the "Switch to" confirm. Points/streaks moved off the cards into a
"🏆 This Month" standings card shown in both states. Add Player shows only when logged
out. See DEVELOPMENT.md → Remembered player per device.

## E. Bug audit of 2026-11-29 (v1.63)

Code, admin page, rules and docs reviewed. All gates were green before and after.
Live data read only (all four players' streaks were current, so #21a hadn't shown yet).

**21. ✅ DONE 2026-11-29 (v1.64) — Fixes with a clear solution.**
- a. Broken streaks kept showing ("🔥 32 day streak · keep it going" after a missed
  day) on home, standings, settings and admin: `dailyStreak` is only rewritten on a
  saved daily. Now `liveDailyStreak` (game-logic.js).
- b. Spoiler: the results screen's "Review All Questions" always opened *today's*
  challenge. After finishing an earlier day late, or past the 08:00 UTC reset, it
  showed answers to a daily the player hadn't played. It now opens the day played.
- c. A daily started on one device and finished on another was offered forever on the
  first ("Finish your challenge?"), replaying for 0 points. Now `unfinishedDailies`
  skips completed days. The settings button also named a random pending date (raw
  key) while opening the oldest; now both use the oldest, shown as a friendly date.
- d. "Mark watched" re-enabled itself after a successful watch.
- e. Boot could hang forever on a mid-file stall (timeout covered headers only);
  `fetchJson` also bounds the body and checks the HTTP status.
- f. Flag reports, Add Player and homework writes had no time bound. Offline, a flag
  left "Send Report" disabled for the rest of the session.
- g. Admin page put the untyped `dailyStreak` into `innerHTML` unescaped.
- h. Smaller: daily review no longer writes into a screen the player has left, and it
  lists players who completed older days as played; stale counts in comments and
  the DEVELOPMENT.md header.

**22. ✅ DONE 2026-11-29 (v1.65) — owner: "paused games can be finished, but do not
count".** After the reset an unfinished daily plays as practice and saves nothing;
the prompt offers "Finish for practice" / "Discard". Same check at each answer, so a
game left open (or straddling 08:00 UTC) can't score after the reset. Fully answered
games with a failed save still count. See DEVELOPMENT.md → Saved games. Original item:
Unfinished dailies never expire and can't be dismissed. Any started daily can
be finished days later for full points, the daily bonus and a repaired streak. With
home's "Yesterday's Challenge → View Questions" (open to everyone), a player who
started yesterday's can read the answers, then finish it. Options: hide yesterday's
review for a player with yesterday unfinished on this device; allow late finishing
only within N days; and/or add "Discard" to the "Finish your challenge?" prompt.

**23. ✅ DONE 2026-11-29 (v1.65) — owner: a correct answer removes it.** Any practice
game (missed, weakest, closed daily) clears a correctly answered question from
`missedQuestionIds` and writes nothing else; existing rules allow it (emulator test).
Original item: "Practice missed questions" never clears the missed list. Practice saves
nothing, so answering a missed question right in practice keeps it there. Only a
correct answer in a scored game removes it. Decide whether practice-correct should
clear it (a small non-scoring write, online only).

**24. ✅ DONE 2026-11-29 (v1.65) — owner: remove it, "it's just Disney Trivia now".**
Subtitle and its CSS removed; web manifest renamed "Disney Trivia" with a general
description. The "Cruise Line" category is unchanged.

**25. Easy share is still 20% (2 per 10)** though easy grew from 396 to 596 in v1.60
(#18). Owner asked whether to go to 3. 500-day simulation from 2026-11-29 (real
`pickDailyQuestions`, live 181-day pin history, players' 388 recent IDs held fixed):

| Mix | Repeat window | Days short of the easy target | Fewest fresh easy | Repeats |
|---|---:|---:|---:|---:|
| 2/5/3 (now) | 180 | 0 | 77 | 0 |
| 3/4/3 | 180 | 53 (from 2027-05, some 0/7/3) | 11 | 0 |
| 3/4/3 | 165 | 10 | 28 | 0 |
| 3/4/3 | 150 | 0 | 73 | 0 |

A short day comes out *harder*, not repeated. Stress rerun adding 100 regular-game IDs
per player (4 players, disjoint, at each mix's easy share, from unpinned questions,
which regular play serves first): 2/5/3 at 150 days still 0 short days, but 3/4/3 at
150 days falls short on 98 days from 2027-04. The mix also drives regular games.
**2026-12-16 recheck (#18): still hold.** Accuracy has recovered at 2/5/3, and player data can't
pick ~150 mediums to relabel: 202 have 3+ answers, and only 38 of those were always right.
**Recommendation: hold at 2/5/3.** Revisit after ~150-200 more easy questions (or
relabelled headline mediums from the 2026-12-15 review), then rerun this simulation:
`scripts/simulate_daily_mix.cjs` (read-only; `HD=150`, `SYN=100 PLAYERS=4` for the stress case).

**26. ⏸ DEFERRED 2026-11-29 (owner: low risk, later). Admin "Undo reset" restores the latest backup, which isn't always a pre-reset
one.** Undo and file restores also write backups, so a second "Undo reset" reverts the
first undo, and "Undo" after a file restore reverts the restore. Labelling backups
(`kind: 'reset'|'undo'|'restore'`) needs a `firestore.rules` change (backups allow only
`at`/`user`), which the owner deploys. Low priority: admin-only, and every step is
itself backed up. Re-confirmed 2026-12-07 (owner agreed: leave it).

**27. Open low-severity findings from the 2026-12-07 bug sweep** (v1.73 fixed the rest:
seed retry after an offline start, `safeLocal` preferring unsaved in-memory writes,
"Start new" clearing the wrong player's checkpoint, the stale-device homework "Watched",
server-only reads of past daily pins, `cache: 'reload'` service-worker install, numeric
coercion of receipt breakdowns before `innerHTML`, and an exited daily pushing the whole
local seen list to the server). Still open (none can drop answers):
- a. ✅ DONE 2026-12-07 (v1.74, `waitForOwnSave`). Rematch (or Change Settings → Start) while the finished game is still "Saving…"
  offers "Unsaved game" for that same game; "Save it" ends on "Already saved · counted
  once", dismissing cancels the new game. Daily: "Resume Daily Challenge (10/10)" likewise.
- b. ✅ DONE 2026-12-07 (v1.74, `renderResults({refresh})`). A save finishing while the results screen is open re-renders it: the open missed
  list closes and the page scrolls to top.
- c. ✅ DONE 2026-12-17 (v1.82, `continuationKey`). Resuming a regular game whose exit save timed out but landed: the final save sees the
  partial receipt as "already saved", so the resumed answers are not recorded.
- d. Two overlapping `renderHome` calls (slow boot load, then Logout) share an epoch; the
  last to finish wins and can redraw the logged-out player's card.
- e. Rematch after offline or weakest-category practice replays the same 10 questions
  (intended only for missed-question practice?).
- f. Offline, `getUsers()` can resolve from the SDK's empty cache instead of failing, so a
  daily picked then excludes only the current player's recent IDs (the documented
  fallback, reached silently). Past pins themselves are now read server-only.
- g. A daily paused and never finished stays in `disney_daily_archive_<id>` forever (sync
  only saves completed ones): a few KB per abandoned day, and its presence makes
  `startDaily` await `syncUnsavedGames()` (instant when nothing is complete to save).
- h. ✅ DONE 2026-12-08 (`dailyResumeCount`). Settings' "Resume Daily Challenge (N/10)" counts raw saved answers without the
  reset-revision/question checks `buildDailyGameState` applies, so after an admin reset
  it can say 3/10 and then start at question 1.
- i. Offline with a finished but unsaved regular game, a new regular game can't start
  ("Save & start new" fails, dismiss aborts) until the connection returns. Protects the
  single checkpoint slot; probably intended, but the results screen says it "will save
  by itself".
- j. ⏸ Owner 2026-12-07: leave it (a rules change can't close it without accounts). Anyone can create a receipt (`users/{id}/games/{key}`; keys are predictable), which
  makes that day's daily count as "already saved" without crediting it. Inherent in the
  password-free design (SECURITY.md); the rendering side is now safe.

**28. ✅ DONE 2026-12-11. Outside-tester feedback (an AI agent played v1.75).** Done: Next
pinned on screen (it was below the fold after about half of answers on a 390x844 phone
and nearly all on shorter ones), streak badge moved off its own row, per-answer points, a timer that
ends the screen-change animation if a browser freezes it (the likely cause of the
tester's "blank results"), a "player added" note that doesn't wait on a second read,
readable excluded categories, Let's Play disabled with none chosen, and a message for a
blank name. Checked and wrong: inconsistent scores, reset-clock mismatch, the quoted
question defects. Not doing: passwords, the difficulty mix (#25), timer, hints, sharing,
avatars, onboarding. Noticed: no homework movie has been marked watched since
2026-10-29, so unmarked movies can be picked again.

**29. ✅ DONE 2026-12-13. Tester re-check of v1.76.** The tester confirmed every #28 fix
(including the reset label in a Toronto time zone). Done: the monthly boards no longer show
an unexplained "—" under each player's points (accuracy % is lifetime-only). Left as is:
"ADMIT ONE" clipped at the card edge (intended ticket-stub look), the brief "Loading…"
on home after the leaderboard (it corrects itself), results buttons below the fold on short
screens (the score is above the fold; scrolling is fine), and small text-link tap targets.

**30. ✅ DONE 2026-12-15 (v1.79). Questions that hint at a film without naming it.** A player
flagged #2898 ("Who and what are thy talking about ??"), fixed in v1.78 by naming National
Treasure. A pattern search for "the/Disney's YEAR film" stems found #249, #520, #2114, #2297 and
#2921, whose titles gave away the answer; each now names its film and asks a different fact.
Rule added to QUESTION_AUDIT.md. Follow-up 2026-12-16 (v1.80), from the tester plus a wider search:
#548, #937, #1337 and #1339 got new facts (their titles gave away the answer) and #2769 now names
its film. Left as is, because the stem already makes the film clear: #459, #724, #1201, #1202,
#2027, #2323, #2538, #2703, #2722, #2776, #2868. Don't add the full title to #2027 or #2323: it
gives away the answer.

**31. ✅ DONE 2026-12-16 (v1.81). Play-test of v1.80 by "Claude (tester)".** Done: right/wrong is blue/orange
with ✓/✗ on answer buttons and Mickey dots (colour is never the only signal; `--right`/`--wrong` in
style.css); Today's and Yesterday's Challenge sort by points with unplayed last (`dailyStandings`);
A-D and Enter work in a game; "Select all" for categories; "Review N Missed Questions" looks like a
button; the sound button has a label; the streak stars say how many days are left to five. Questions:
#1068, #1146, #1252, #2281 and #2442 fixed, #2564 retired (audit/runs/2026-12-17-tester-v180-notes.md).
Checked, not changed: "In November 2026" stems don't go stale (QUESTION_AUDIT.md rule 7, historical);
film and Pixar characters belong under Characters (rule 6); explanations only on some answers is the
fun-fact backfill; new players sharing the eight icons (more icons would change existing players').
#2419 and #2478, which also leaned on one named article, were reworded 2026-12-17 (v1.84). Exclude this player from accuracy
analysis, like Muse.

**32. ✅ DONE 2026-12-17 (v1.86). Muse play-test of v1.85.** Checked and wrong: "per-answer points
don't add up to Base". Muse's game log (question IDs) gives Daily base 1,400 (Q3 #1340 missed; Q5 #2686
and Q7 #3176 are the Easy ones, not Q9) and Custom base 1,550 (2 Easy, 5 Medium, 3 Hard), streak
125 and 200, exactly the results screen. In-game points and results come from the same `SCORING` and
the same answer objects (`answerPoints` / `scoreBreakdown`), so they can't differ; Muse misread badges.
"6 days · 3 today" on home isn't text the app has ever shown (git history); before this daily Muse had
no live streak, so no 🔥, and after it "🔥 1". Done: question count on Custom setup uses a thousands
separator. Left as is: the header scrolls away after an answer when the explanation needs room (each
question starts at the top; Next stays pinned), "tap to exclude" label, brief celebration overlap.

## F. User-impact review of 2026-12-17 (v1.86)

Whole-app review asking what the common player wants most. Finding: of the family's last
120 logged games, 118 were the Daily Challenge, all on installed iPhone apps; lifetime
accuracy ranges from about 40% to 70% across the four players. The owner chose eight items.
All eight were built in releases A-F (2026-12-17/18). The build spec was deleted once done;
it is in git history (commit f7b9f99). How each works is in DEVELOPMENT.md.

Chosen:

**33. One-tap daily from home.** ✅ DONE 2026-12-17 (v1.87). "Play today's challenge" button on logged-in home
(play / resume / played-review states). Release A. *Small.*

**34. Where you landed, on the results screen.** ✅ DONE 2026-12-17 (v1.87). Rank, gap to the player ahead, and who
has still to play, after a scored daily. Release A. *Small.*

**35. Kinder results titles.** ✅ DONE 2026-12-17 (v1.87). Judge a game against the player's own usual accuracy;
drop "Keep Practicing!" / "Keep Trying!". Release A. *Tiny.*

**36. Family reveal after each daily answer.** ✅ DONE 2026-12-18 (v1.89). Chips showing who got it and what the
others picked, once your answer is locked. Release C. *Medium.*

**37. Finish-the-lyric questions.** ✅ DONE 2026-12-18 (v1.92). 40 questions, IDs 3196-3235 (24 easy / 16 medium;
36 music, 4 pixar), 28 films. Record: audit/runs/2026-12-18-lyrics-notes.md. Release F. *Medium.*

**38. "Your report was fixed."** ✅ DONE 2026-12-18 (v1.90). Home card telling a player their flag was
resolved ("fixed" or "it stands", with the reviewer's reason), up to three, "Got it" per
card, seen ids per device; first run skips decisions over 14 days old. No rules change.
Release D. How it works: DEVELOPMENT.md → "Practice and content".

**39. Text size.** ✅ DONE 2026-12-18 (v1.91). Normal / Large / Larger at the bottom of home, per device,
applied before first paint; CSS `zoom` on `#app` (the cheap route worked, no `--ts`
fallback needed). Release E. How it works: DEVELOPMENT.md → "Runtime".

**40. Christmas theme.** ✅ DONE 2026-12-18 (v1.88). 1-31 December by local date
(`seasonFor`/`activeSeason`, `?season=christmas|none` override), body class set in
bootstrap.js. Snowfall in three depth layers (game screen keeps only the faint one),
snow-globe bell jar with holly, Mickey's Santa hat, string lights and a bow on the hero
arch, countdown under the greeting, snow resting on cards and buttons, snowbank with
firs, snowy castle with a light net, snowflake sparkles and perfect-score burst, Jingle
Bells fanfare, Christmas Chip, boot quotes and snowball hidden Mickeys. How it works:
DEVELOPMENT.md → "Seasonal theme".
*Found while building it:* the two shooting stars (`body::before/::after` in style.css)
sit still and fully visible in the top-left during their 5 s / 11 s animation delay
after every load, because the animation had no `backwards` fill. ✅ FIXED 2026-12-18
(v1.93, owner's OK): `backwards` added, so they stay invisible until they fly.

Not chosen yet (ideas only; ask the owner before building any):
evening reminder by web push from a scheduled GitHub Action (largest; needs a rules
deploy); streak forgiveness (one free missed day a week) and a best-streak record; more
fun facts (#11, ongoing); bonus round / redo today's misses after a daily; a calendar to
catch up on missed dailies as practice; monthly champion and hall of fame; themed
dailies (holidays, a weekly Pixar day); emoji-puzzle questions; milestones; an easy
question first in each daily; emoji reactions on the daily card (rules deploy); a year
in review card; fix or shrink Weekly Homework (nothing marked watched since 2026-10-29).

## G. Recheck framework review of 2026-12-18

**41. ✅ DONE 2026-12-18. Recheck framework: annual sweep, light rechecks, softer gate.**
Owner approved A-D: stable facts covered by one annual announcement sweep (`sweep`,
first 2027-09-15) instead of yearly per-question reviews; `recheck` for light rechecks;
tier by whether the answer can change (5 moved to stable, 6 changeable left, due
2027-02); overdue rechecks block only releases that change questions. See
audit/runs/2026-12-18-recheck-sweep-notes.md and QUESTION_AUDIT.md rule 7.

**42. ✅ CHECKED 2026-12-19, no change needed. Muse play-test of v1.95.** Both findings checked and wrong.
(1) "Results don't show the +210 daily bonus": Muse's saved game has `firstDaily: true`, 1,785 points =
1,400 base + 175 streak + 210 daily (200 + 10 x streak 1), and `renderResults` prints any daily bonus as
"📅 Daily: +210" inside a "+1,785 pts" total. The wording Muse quoted ("Great job, Muse!", "Base 1,400 +
streak 175", "🎯 +500 perfect bonus") isn't text the results screen has. (2) "'What the family picked' heading
hidden": there is no visible heading; it is the `aria-label` on the chips (screen readers only), since v1.89.
Its open custom-game doubt: 2 Easy, 5 Medium, 3 Hard = base 1,550 + streak 200 + perfect 500 = 2,250,
so its row sums were right and its quoted "1,500 + 250" wasn't.

## H. External audit of 2026-12-23

**43. ✅ DONE 2026-12-23. Undo reset, pressed twice, put the reset back.** Undo took the newest
backup, which after one undo was its own. Reset backups are now found by revision
(DEVELOPMENT.md → "Saved games"). No player had ever been reset, so there was no old data to handle.

**44. PLAN ONLY, owner decides. Move per-question history out of the player record.** *Medium; needs
a rules deploy.*

*Checked:* true that home, daily start, daily answers, results and the daily review each fetch every player's
whole record (`getUsers`), and that every save sends the player's whole record back (`updateStats`).
The audit's "about 117 KB per long-time player" is not today's size. Measured read-only on 2026-12-23:

| | Now | Without `questionStats` | Without `questionStats` and `gameLog` |
|---|---|---|---|
| All players, Firestore's JSON | 353 KB | 173 KB | 81 KB |
| Same, gzipped (estimate of the download) | 26 KB | 15 KB | 7 KB |

The largest record is about 35 KB as Firestore stores it. It grows about 38 bytes per question first
answered, so a player who has seen the whole bank would reach about 110 KB, far under the 1 MiB limit.
Not measured: real transfer on a phone. Saves are the larger cost there (up to about 90 KB, probably uncompressed).

*Who needs the two fields:* `questionStats`: picking a regular game (own record only), the save itself, the
admin difficulty report. `gameLog`: diagnosis only. No all-player screen uses either.

*Design:* one document per player, `users/{id}/history/main`, holding `questionStats` and `gameLog`.
`missedQuestionIds` (about 1 KB) stays, because removals can't be merged safely. No bulk migration:

1. Owner downloads a full backup, then deploys rules that add `history/main` (shape-checked, no delete).
   The player rules keep accepting the old fields, so nothing changes yet.
2. Release the app. Reading: own history document plus whatever is still in the player record. Saving: in the
   same transaction as the receipt, add the record's `questionStats` counts and `gameLog` entries to the
   history document and delete them from the record. Each player moves at their first save.
3. A phone still on an old version just starts a small new `questionStats` in the record. Those are only new
   answers, so the next new-version save adds them in: nothing lost or counted twice.
4. Admin page in the same release: a reset's backup holds the record and history joined in today's format;
   reset and restore clear the history document and write the old-format record, which step 2 moves again.
   Download backup and the difficulty report read both. Update the diagnosis notes in CLAUDE.md.
5. Undoing it: a release that joins the two again on save. The step 1 backup is the last resort.

*Tests first:* old record, moved record, old phone after the move, retry after a lost response, partial-save
continuation, reset/undo/file restore, all in the emulator; total answers before and after must match.

*Recommendation:* wait. Today's download is small and no limit is near. Do it if loading or saving feels slow
on a phone, or when the largest stored record passes about 60 KB.

**45. ✅ DONE 2026-12-23 (v1.97, owner said yes) — A bad daily set is permanent.** The admin page can void
today's challenge: DEVELOPMENT.md, "Voided days". The owner deployed the new
`firestore.rules` the same day; checked read-only on the live database. No real day has been voided yet.

**46. ✅ DONE 2026-12-23 (owner said yes) — Prune old run results in `audit/`.** Removed the whole-bank `report`
copied into each of the 57 `audit/runs/*-result.json` files and the 16 superseded results in `*-result-history/`:
`audit/runs/` went from 162 MB to 33 MB. Kept: plans, short results (the queue reads them), reviews, notes,
sources and comparisons (the ledger cites 274 of them). New results are saved without the report. The removed
files are in git history up to v1.97.

**47. Low, no decision needed. The audit queue says old batches still need closing.** `question_audit.py status`
stops at batch 2 ("close this batch before advancing") although all questions are complete: nine of its questions
were edited and re-reviewed after it closed on 2026-11-02, so its saved hashes no longer match. Later batches may
be the same. Harmless until "Audit the next shard" is used again; then re-close them, or let the queue accept a
closed batch whose questions are all currently approved.

**48. ✅ DONE 2026-12-23 (v1.98; the owner deployed the rules the same day). "Got it" on a report notice is
remembered on the server.** A player reported a notice that kept coming back; "Got it" was kept only on the device.
Now it is also marked on the flag. Also fixed: a first run with no connection could store an empty seen list, after
which old decisions showed as new. Which of these the player hit is not known.
How it works: DEVELOPMENT.md → "Practice and content"; rules: SECURITY.md.
Confirmed live 2026-12-23: v1.98 marked five decisions itself. The other seven were marked by hand the same day at
the owner's request, so no decision made before then shows again.

**49. Low, no decision needed. `visual_check.py` never removes its output.** Each run leaves a
`disney-visual-out-*` screenshot folder in the PC's temp folder (over 200 by 2026-12-23). Let it delete its own
folders older than a few days.
