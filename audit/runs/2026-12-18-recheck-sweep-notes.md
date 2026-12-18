# Recheck framework: annual sweep, light rechecks, softer gate (2026-12-18, backlog #41)

Reviewer: Claude. Owner approved all four changes on 2026-12-18.

## Why

An audit of the rule 7 framework (v1.55 tiers) found:

1. A recheck could only be cleared by a full four-option review, about 200 a year.
2. 158 of 184 scheduled rechecks were "stable" facts that realistically never change
   (Cinderella Castle's name, the Haunted Mansion stretching room, "Cast Members",
   the stock ticker), while real changes (closures, re-themes, ship moves) are
   announced months ahead and nothing read the announcements.
3. Tiers followed the venue, not the answer: #2222 Rose & Crown was "changeable"
   because of a maintenance closure, which cannot change its name.
4. An overdue recheck blocked every deploy, bug fixes included, though blocking
   does not stop the stale question being served.
5. 58 date-anchored stems ("In November 2026, ...") were never looked at again.

## What changed

- A. **Annual announcement sweep** (`sweep-candidates`, `sweep`): one session reads the
  year's official parks/cruise announcements; touched questions are flagged
  (recheck within 92 days), every other stable question is covered to the next sweep.
  Date-anchored questions are in the candidate list.
- B. **Light recheck** (`recheck`): re-inspected source + "answer still current" and
  "no distractor became right"; keeps the full review evidence.
- C. **Tier by whether the answer can change.** Re-tiered to stable: #2222, #345
  (Fantasmic!), #1211 (Pelican Plunge), #369 (Carousel of Progress), #2509 (Indiana
  Jones subtitle). Still changeable (due 2027-02): #333 and #2224 (film shown), #424
  and #425 (club ages), #430 (Palo meal periods), #916 (Tomorrowland Speedway, future
  uncertain).
- D. **Gate:** overdue rechecks fail `check` only for releases that change questions;
  deploy.ps1 and CI push runs pass `--allow-overdue` otherwise. `check` warns 30 days
  ahead. The monthly workflow stays strict.

## Data change

`reschedule audit/runs/2026-12-18-sweep-alignment-reschedule.json`: 178 stable
rechecks (158 stable, 15 untiered easy-batch facts, the 5 re-tiered above) all set to
2027-09-15, the first sweep. Evidence unchanged, sources not re-inspected; each review
gains a schedule record. Calendar after: 2027-02: 6, 2027-09: 178.
