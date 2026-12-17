# Fun-fact backfill, round 6 - 2026-12-17

Continues 2026-12-06-fun-fact-backfill-5-notes.md, same method: full Wikipedia article text
(MediaWiki extracts), four read-only agents, every quote machine-checked as an exact substring,
every kept fact read against its quote by Claude.

**Films (16):** Snow White, The Little Mermaid, Beauty and the Beast, Aladdin, The Lion King,
Hercules, Mulan, The Emperor's New Groove, Lilo & Stitch, The Princess and the Frog, Tangled,
Wreck-It Ralph, Frozen, Zootopia, Moana, Encanto. All articles READ FULLY.

**Scope.** These films' questions cite many sites (D23, scripts, Wikipedia), so
`fun_fact_wiki.py blocks` gained `~text` (match anywhere in an evidence URL) and `-id` (leave out).
Questions about sequels, shorts, remakes, park rides and other films were left out by hand.

**236 sent: 129 added.**

- 54 had nothing usable (agents): plot or cast only, not covered, or would reveal another answer
  (#69 -> #2150, #243 -> #575).
- 44 had a good fact, but the article does not state the question's answer, so it would be a
  misleading source link (round 5 rule): #711, #1259, #1428, #2151, #2152, #2153, #2426, #992, #1051,
  #1241, #1390, #3156, #1497, #1498, #1499, #2364, #2549, #2553, #301, #1426, #154, #2074, #3160, #451,
  #1391, #2551, #220, #713, #2301, #3152, #3153, #1091, #2063, #1073, #1256, #2067, #2068, #3157, #448,
  #699, #1018, #219, #541, #712.
- 9 cut by Claude: #2542 (dropped lawsuit), #1419 (ambiguous), #1420, #1122 (loose link), #885,
  #1099, #1135, #519 (thin), #159 (about Ashman's project; overlaps #468).

Kept on judgment: #792 (agent said the answer is not on the page; the article does name the song as
young Simba's number), #1423 (article says "lavish summer home", not the pool).

**Reworded after the spoiler check:** #755 (spelled out Walt's birthdate, #926's answer), #2374 (named
Jasper and Horace, #274's answer). Also #206, #577, #2062, #2425, #3158 for clarity or to match the quote.
Remaining hits were read: incidental words, or a character/film its own question already names.

Not done: The other Walt Disney Animation films (Pinocchio to Sleeping Beauty, 101 Dalmatians to
Oliver & Company, Pocahontas, Hunchback, Tarzan, Atlantis, Treasure Planet, Brother Bear, Chicken
Little, Meet the Robinsons, Bolt, Big Hero 6, Frozen 2, Raya).
