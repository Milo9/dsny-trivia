# Fun-fact backfill, round 5 — 2026-12-06

Continues 2026-11-29-fun-fact-backfill-4-notes.md. Owner request unchanged: add fun facts
(the `explanation` shown after answering) where possible, without forcing them.

## What changed from rounds 2-4

- **Source:** English Wikipedia film articles, for the 14 Pixar films whose pixar.com page was
  unreadable, thin or truncated in rounds 3-4 (Brave, WALL-E, Cars, Coco, Ratatouille,
  Monsters, Inc., Monsters University, Finding Dory, Cars 3, Lightyear, Luca, Up, Toy Story,
  Toy Story 4).
- **Full text, not a live fetch:** each article's plain-text prose was downloaded once
  through the MediaWiki extracts API (`action=query&prop=extracts&explaintext=1`) and saved
  locally. The extract is prose only: tables and transcluded sections are missing (Coco's
  Music section came back empty). Four read-only agents read those files in full (every page status: READ FULLY,
  21k-59k characters each, through Accolades). Every quote in the TSV was then machine-checked
  as an exact substring of the saved article (some quotes join verbatim spans with "…").
- **Not the questions' own evidence page:** most of these questions cite pixar.com (or
  another page) in their ledger evidence, not Wikipedia. Because `apply` writes the fact page
  as the player-visible `source`, a fact was kept only when the article itself also states
  the question's correct answer ("answer on page" check). Twelve facts were cut for that alone
  (see below). The prior four-option evidence in the ledger is unchanged.

## Scope and coverage (honest accounting)

Pool: questions with no `explanation`, no `source`, and a schema-2 review (1,800 before this
round). Sent: **127** questions, i.e. every pool question whose evidence cites the film's
pixar.com page or its Wikipedia article, minus four excluded before sending:

- #482 (Soul "which film") was assessed in round 3 on the Soul page.
- #2419 ("According to Disney's Up anniversary article") and #784 ("Pixar's character
  description") name their source in the stem, so a Wikipedia source link would contradict it.
- #174 is a Finding Nemo question whose evidence cites Finding Dory; not sent on another
  film's page.

**65 got a fun fact** (65 of 127): Brave 4, WALL-E 6, Cars 1, Cars 3 1, Coco 9,
Ratatouille 7, Lightyear 3, Monsters, Inc. 5, Monsters University 4, Finding Dory 2, Luca 6,
Up 8, Toy Story 5, Toy Story 4 4.

**Agents found nothing usable (42):** #304, #1032, #1306, #1307, #1308, #1309, #1305, #1554,
#293, #305, #320, #488, #1277, #2366, #2368, #2369, #1037, #2104, #648, #664, #771, #2054,
#2177, #2179, #2287, #2288, #2438, #263, #2315, #1045, #657, #1579, #470, #1036, #1286, #1442,
#2172, #196, #1048, #1040, #2003, #2006. Reasons as reported: only Plot or Cast-list material;
the page does not cover the item (Casa Della Tires #488, frozen foods #2315, Fluke and Rudder
#1286, Germaine Franco #2288: Coco's Music section is empty in the extract); or the only fact
would reveal another answer (Mor'du's song "sung in Scots" -> #214 Scotland; the Cars script
note names Doc -> #1026; Cars 3's "breakout character" names Mater -> #293; marigold bridge ->
"Marigolds"; "alebrije" -> #2054).

**Cut by me (20):**
- Answer not on the page (the article would be a misleading source link): #1026 (never calls
  Doc a mentor), #2367 (body shop owner), #2554 (song style), #1274 (no "camouflage"),
  #2106 (Johnny Worthington absent), #1441 (no Roman tower), #1432 (Muntz's motive only
  implied), #1433 ("Squirrel!"), #2421 (age 78), #498 ("Star Command"), #2005 (stunts), #1271 (Slinky Dog appears only in
  the cast list; nothing about the truck chase).
- Would hint at another answer: #1553 (HAL 9000 homage -> #484's answer, Hal).
- Thin, routine or off-topic: #1349 (animators watched Bernal), #2055 (Ratzenberger cameo,
  unrelated to Frida Kahlo), #1581 and #1582 (same sentence as #185's fact; thin), #1583
  (physical comedy), #497 ("a big effort"), #1563 (Gaffigan's parenting).

42 + 20 + 65 = 127.

## Rewordings from `fun_fact_tool.py check` and manual reads

- #663: the agent's fact quoted Dug's line "I have just met you, and I love you", which is
  #3099's answer; reworded to "Dug's famous greeting line".
- #190: dropped "Monterey Bay Aquarium" (#2328's answer).
- #1043: "giant kraken" -> "giant sea monster" (#3062's answer is The Kraken).
- #1295: "Angus MacLane" -> "The director" (#30's answer is Angus).
- #2105: "Mike and Sulley" -> "Mike meeting his future scare partner" (#477's answer is Sulley).
- #1320: dropped Saverio Raimondo's name (a wrong option in #2443).
- #555: the article says the tartans are for three of the four clans (DunBroch, Dingwall,
  MacGuffin), not the three visiting clans; wording follows the article.
- #1038: dropped "Finding Dory's Hank" (it would tell #1036 that Hank is an octopus); the fact
  now says the tongue was borrowed from another Pixar character.
- Wording the quote did not support was fixed against the surrounding text: #194 (it was
  Stanton who asked Jonathan Ive), #214 (Doyle's research trip), #1431 ("Disney veteran" Joe
  Grant, from the preceding sentence), #185 (Bird "approached to direct"), #181 (the 2013
  trademark request); those quotes join two or three verbatim spans with "…".
- Remaining `check` hits were read and are incidental word matches, e.g. (numbers such as three
  and four, Bird/bird, Michael, Blue, Italian, Fred, Percy, inventor, veterinarian, restaurant,
  Morph, Toy Story 3, The Lion King, College, Remy in #1300 whose stem names Remy, Dante in #1038 whose stem names Dante, Imelda in #73
  whose answer is Imelda).

## Method

Blocks came from `scripts/fun_fact_wiki.py blocks` (added this round; it also does `fetch` and
quote `verify`), a variant of `scripts/fun_fact_pool.py blocks` that targets
questions citing either the Wikipedia article or the film's pixar.com page, matches keywords on
word boundaries, and drops stray or generic words (Up, Red, kind, love, park and cruise
entries) from the off-limits lists. The agent prompt is the strict round 2-4 prompt plus: read
the local file in full, reject Plot/Cast restatements and critic scores, and report whether
the article states the correct answer. Then `check`, `apply`, `validate_corpus.py`, these
notes, `renew`, `question_audit.py check`.

Next candidates: the same full-text approach for Walt Disney Animation films whose d23 pages
were thin (pool: `python scripts/fun_fact_pool.py pool wikipedia`), and the Wikipedia pages
already cited as evidence by pool questions.
