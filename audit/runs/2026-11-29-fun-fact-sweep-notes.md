# Fun-fact (explanation) sweep — 2026-11-29

Owner request: sweep all 547 active `explanation` fields for pointless or awkwardly
worded fun facts, and confirm accuracy where possible.

## Decision (owner)

About two thirds of the fun facts only restated the answer ("Judi Dench voices
Mrs. Caloway.", "Gary Nelson directed the original film."). Owner chose to delete
these; the answer box still shows the source link where one exists. Real fun facts
can be backfilled later (IMPROVEMENT_BACKLOG #11).

## Changes

- **366 deleted**: explanation added nothing beyond the stem and correct answer, or
  was audit-speak ("Disney records…", "the cited songs", "is explicitly described
  as…", "Pixar identifies…"), or a duplicate quote of a fill-in-the-blank answer.
- **4 rewritten** (wording/accuracy):
  - #2666 dropped the unverified "S.C.0.1" ship designation.
  - #2670 replaced the list-of-distractors wording ("Splat is the blob; Legend is the
    dog; Pando is the crop; Ethan is human.") with a descriptive fact.
  - #2775 made precise: Rabbit is the one lost in the mist and Tigger finds him
    (D23 Tigger Too synopsis; Wikiquote transcript of the 1977 feature).
  - #3074 "Sergeant" → "Sarge", the character's name.
- **177 kept unchanged**: they add a genuine extra detail.

Only the `explanation` field changed. Stems, answers, order, difficulty, category,
sources and recheck schedules are unchanged, so each question's existing four-option
evidence still applies; reviews were renewed on the new content hash with that
evidence, and prior duplicate-finding decisions were carried to the new hashes with
their original reasons. Every edit is classified `explanation`.

## Accuracy spot checks on kept facts

Checked against web sources on 2026-11-29 (beyond the original review evidence):

- #2659 Ramsey older sister / Nash younger brother — Pixar character bio ("his big
  sister Ramsey"); Wikipedia. Correct.
- #3113 Sir Hiss "a very loud thumb" — IMDb character quotes; AFI notes the
  thumb-sucking running gag. Consistent.
- #3005 Smee: crocodile swallowed an alarm clock — TCM synopsis; IMDb quotes. Correct.
- #3116 Narrator "had lost his tail again" — Wikiquote transcript of the 1977 film.
  Consistent.
- #3176 Abominable Snowman added 1978, #3170 pin trading October 1999, #3186 castle
  logo 1985, #3188 Griffith Park carousel, #3189 Fire Station light — consistent with
  long-standing Disney history.

No factual errors were found in the kept fun facts.
