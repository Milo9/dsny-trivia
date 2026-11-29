# Fun-fact backfill, round 3 — 2026-11-29

Continues 2026-11-29-fun-fact-backfill-2-notes.md. Owner request unchanged: add fun facts
(the `explanation` shown after answering) where possible, without forcing them.

## Scope and coverage (honest accounting)

Pool for this phase: questions with no `explanation`, no `source`, and a schema-2 review
(1,817 before this round; the 38 legacy schema-1 questions in q-001 are excluded). This
round sent 161 pool questions whose ledger evidence cites one of 16 pixar.com film pages:
Luca, Soul, Coco, Ratatouille, Up, Onward, Elemental, The Incredibles, Toy Story, WALL-E,
Cars, A Bug's Life, Brave, Monsters, Inc., Turning Red and Cars 2. That is more than the
usual 40–90 per round because the pixar.com pages carry many questions each.

- **10 got a fun fact** (10 of 161).
- **Unreadable (navigation and footer only, no film text):** Brave, WALL-E and Cars. Their
  26 questions were not assessed.
- **Thin (only a short synopsis came back):** Coco, Ratatouille and Monsters, Inc. Their
  37 questions got nothing.
- **Truncated part-way:** Luca (stopped at the Uncle Ugo section), Up (stopped at the Dug
  section) and Toy Story (stopped after Hamm). Questions whose topic sat in the unread
  part (e.g. Luca #1293/#1441/#2172, Up #645/#1432/#1433, Toy Story #1021/#1271/#1298)
  were not really assessed.
- **Read in full:** Soul, Onward, Elemental, The Incredibles, A Bug's Life, Turning Red,
  Cars 2. (Statuses are the agents' own per-URL status lines.)
- **Not sent:** the other pixar.com pages in the pool (Monsters University, Finding Nemo,
  Finding Dory, Toy Story 2/3/4, Incredibles 2, Inside Out 1/2, The Good Dinosaur, Cars 3,
  Lightyear, Bao, Piper, Our Story, Geri's Game, Elio, and the Incredibles 2 portals PDF).
- **Read, nothing worth adding:** the rest. Agents rejected lines that restated answers
  (e.g. Soul's "all known as Jerry", Onward's "the bottom half", Cars 2's "telescoping
  utility arm"), or named another answer (Cars 2's Singapore line names Formula One,
  #2305's answer; Elemental's Bernie line names Cinder, #2587's answer; Bug's Life's
  Hopper's Hideout line names grasshoppers, #650's answer). I cut twelve more of the agents'
  candidates: #497 (generic "ripple through the body"), #1438 (the kinetic-sand terrain is
  the Astral Plane, not the Zone), #1044 (filler), #1401 (names Domee Shi, the answer to
  #2460, and Toronto is #2211's answer), #2304 (Porto Corsa influences, weak tie, names
  Portofino), #2305 (character backstory), #1557 and #2583 (character bios), #558 (van
  lore), #1296 (about graphics in general, not the shop), #1435 (Manticore age, in-universe
  character copy like #558), and #659 (E's house and Greek mythology: "Greek mythology" is
  #2427's answer, and without it the quoted tail had no referent).

## Method

- Prompt blocks came from the memory helper `fun_fact_pool.py blocks`. Its page matcher
  required a trailing slash, so pixar.com evidence URLs (no slash) matched almost nothing;
  it was patched this round to match with or without one. #472 (a Luca question that cites
  the Soul page for a distractor) was placed with Luca, and the Monsters, Inc. off-limits
  list was rebuilt with comma-free keywords.
- Four background web-fetch agents each read four pages this session with the strict
  prompt ("most questions should get none"), returning verbatim quotes and a per-URL read
  status. Every other answer about the same film was listed as off-limits. The context of
  each kept quote was confirmed with a follow-up question (Soul's "this unique world" is
  The Great Before, the Bug's Life crowd line is under Ant Island, the motorcycle line is
  the grasshoppers taking to the sky, the crème brûlée line is under Firetown, the canal
  line is Don Shank on Element City, the island line is under Nomanisan). The long quotes were
  also confirmed character-for-character; the table trims some to the needed span ("..."). Nothing was written from memory. Pixar's curly quotes and
  dashes were normalized by the agents.
- Spoiler check: `fun_fact_tool.py check` against all active answers; the final hits are
  incidental ("world", "time", "trash"). Key phrases were grepped against existing
  explanations, with no duplicates found.
- Only `explanation` changed, plus the read page as the displayed `source` and today's
  `verifiedAt`. Stems and options are unchanged. Reviews were renewed on the new hash with
  the existing four-option evidence.

## Facts and evidence

| ID | Fun fact | Source | Supporting quote |
|---|---|---|---|
| 198 | The lair had to look like an island paradise at first, then slowly reveal its sinister side. | https://www.pixar.com/the-incredibles | "At first glance it had to be an island paradise, then little by little reveal its sinister aspects." |
| 499 | In a first for animated crowds, every ant in the film's 400 crowd scenes is unique and fully animated. | https://www.pixar.com/a-bugs-life | "400 crowd scenes, ranging from 25 to 1000 ants in each shot. In a first for animated film crowds, each character is unique, fully animated" |
| 500 | Pete Docter says the idea for this world was 23 years in the making: his son had a personality from birth. | https://www.pixar.com/soul | "the idea for this unique world was 23 years in the making. "It started with my son ... the instant he was born, he already had a personality,"" |
| 650 | When they take to the sky, the sound design mixes motorcycle engines in with their flapping wings. | https://www.pixar.com/a-bugs-life | "When the grasshoppers take to the sky ... the sound design included motorcycle engines mixed in with the flapping wings." |
| 1022 | Artists built the bug-sized circus from trash: stacked egg cartons became a grandstand. | https://www.pixar.com/a-bugs-life | "By rifling through trash, the artists transformed everyday objects into a miniature scaled version of a recognizable circus. Egg cartons stacked together looked like a grandstand." |
| 1411 | Firetown's textures were meant to look torched like a crème brûlée, without charring the whole thing. | https://www.pixar.com/elemental | "We didn't want to char the whole thing. But we liked textures that might come from torching it like a crème brûlée." |
| 1558 | Co-director Andrew Stanton said the flea circus idea "was the first thing that really felt like us, felt like Pixar." | https://www.pixar.com/a-bugs-life | "According to Co-Director Andrew Stanton, the inspiration for a multinational flea circus "was the first thing that really felt like us, felt like Pixar."" |
| 2166 | Filmmakers took inspiration from the Los Angeles region for the fantasy suburb. | https://www.pixar.com/onward | "Filmmakers were inspired by the Los Angeles region, ultimately deciding to locate their fantasy suburb in a fictional location" |
| 2171 | A family member sent Dan Scanlon a tape of his father saying just two words: "hello" and "goodbye." | https://www.pixar.com/onward | "A family member sent us a tape recording of him saying just two words: 'hello' and 'goodbye.'" (Scanlon speaking) |
| 2589 | Designing the city, Don Shank's team studied canal cities like Venice and Amsterdam. | https://www.pixar.com/elemental | "We were looking at big cities all over the world—in particular those based on canal systems like Venice and Amsterdam." |
