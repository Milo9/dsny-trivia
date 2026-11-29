# Fun-fact backfill, round 2 — 2026-11-29

Continues 2026-11-29-fun-fact-backfill-notes.md. Owner request unchanged: add fun facts
(the `explanation` shown after answering) where possible, without forcing them.

## Scope and coverage (honest accounting)

Pool for this phase: questions with no `explanation`, no `source`, and a schema-2 review
(1,829 questions; the 38 legacy schema-1 questions in q-001 are excluded). This round
sent 93 pool questions whose ledger evidence cites one of 16 d23.com A-to-Z film
pages that earlier rounds had not mined: Atlantis: The Lost Empire, The Jungle Book,
101 Dalmatians, The Great Mouse Detective, Dumbo, Tarzan, Cinderella, The Hunchback of
Notre Dame, The Fox and the Hound, Beauty and the Beast, Bambi, Aladdin, Pocahontas,
The Aristocats, Treasure Planet and Brother Bear.

- **12 got a fun fact** (12 of 93). The pages are short and mostly made of credits,
  dates and plot facts that other questions already ask about, so most questions had
  nothing usable.
- **Not sent:** #531 and #2618 also cite these pages but were left out of the prompts
  (their stems are about other films), so they were not assessed.
- **Unreadable / truncated:** none. Each agent reported all its pages as read in full
  (this is the agents' own status line).
- **Read, nothing worth adding:** the other 81. The agents rejected candidates that
  answered or named another question's answer: on the Jungle Book page, the
  Oscar-nominated Bare Necessities line; on the 101 Dalmatians page, the Xerox
  first-feature line, the Dodie Smith line and the Twilight Bark, henchmen and
  puppy-count lines; the Aristocats line "first feature completed without Walt" (another
  question's answer), Treasure Planet's John Silver and Oscar nomination lines, and
  Brother Bear's aspect-ratio and Florida-studio lines (#2145/#2148). I cut four more of the agents'
  candidates as routine credits, dates or filler (#1250 George Bruns's jazz background,
  #240 the Native-scholars consultation, #1253 the animation timeline), and #520 below. The Brother Bear Jason Raize
  line was dropped because the quote does not say he is in this film.

## Method

- Four background web-fetch agents each read four pages this session and returned
  verbatim quotes with a per-URL read status. The strict prompt ("most questions should
  get none") was used, and every other answer about the same film was listed as
  off-limits. The context of two quotes was confirmed with a follow-up question: the
  word "Dalmatians" for #226, and the Big Ben climax for #318. Nothing was written from
  memory.
- Spoiler check: `fun_fact_tool.py check` against all active answers. Every hit was
  incidental ("three-dimensional" matched the answer "Three"; film titles already named
  in the question's own stem). The key phrases were also grepped against existing
  explanations, with no duplicates found. The only other question answered "Cinderella"
  (#2205, Frozen Fever) is unrelated to #1188's fact. The #318 gears fact hints at Big Ben, but
  Big Ben is #318's own answer and the fact appears only after answering.
- Only `explanation` changed, plus the read page as the displayed `source` and today's
  `verifiedAt`, since none of these questions had a source. Stems and options are
  unchanged. Reviews were renewed on the new hash with the existing four-option
  evidence.

## Facts and evidence

| ID | Fun fact | Source | Supporting quote |
|---|---|---|---|
| 226 | "Dalmatians" is probably the most-misspelled Disney word; many people write "Dalmations." | https://d23.com/a-to-z/one-hundred-and-one-dalmatians-film/ | "This word is probably the most-misspelled Disney word, with most people misspelling it “Dalmations.”" |
| 249 | The directors based the film's design on the style of cult comic book artist Mike Mignola. | https://d23.com/a-to-z/atlantis-the-lost-empire-film/ | "The directors based the design on the style of cult comic book artist, Mike Mignola" |
| 264 | Maurice Chevalier sang the film's title song. | https://d23.com/a-to-z/aristocats-the-film/ | "Maurice Chevalier, who sang the title tune." |
| 318 | The climax's 54 moving gears, winches, ratchets, beams and pulleys were literally drawn by the computer. | https://d23.com/a-to-z/great-mouse-detective-the-film/ | "The 54 moving gears, winches, ratchets, beams, and pulleys were literally drawn by the computer" |
| 459 | The ballroom's background was a striking three-dimensional creation that allowed dramatic camera moves. | https://d23.com/a-to-z/beauty-and-the-beast-film/ | "a striking three-dimensional ballroom background, allowing dramatic camera moves" |
| 462 | Disney also won a 2003 Academy Award for Deep Canvas, the software behind the film's dimensional effects. | https://d23.com/a-to-z/tarzan-film/ | "Disney also received an Academy Award in 2003 for the Deep Canvas software that enabled dimensional effects." |
| 521 | Treasure Planet was the first animated feature whose backgrounds were all painted in the computer. | https://d23.com/a-to-z/treasure-planet-film/ | "This was the first animated feature where the backgrounds were all painted in the computer." |
| 951 | Before xerography, every animator's drawing had to be hand-traced in ink onto a cel. | https://d23.com/a-to-z/one-hundred-and-one-dalmatians-film/ | "Prior to this, each one of the animators’ drawings had to be hand traced in ink onto a cel." |
| 1074 | Pocahontas was the first Disney animated feature based on historical fact. | https://d23.com/a-to-z/pocahontas-film/ | "The first Disney animated feature based on historical fact" |
| 1188 | Had it failed, the film would probably have sounded the death knell for animation at the Studio. | https://d23.com/a-to-z/cinderella-film/ | "if it had been unsuccessful, it probably would have sounded the death knell for animation at the Studio" |
| 2154 | The film required approximately 360,000 drawings. | https://d23.com/a-to-z/fox-and-the-hound-the-film/ | "would require approximately 360,000 drawings" |
| 2597 | The film's Atlantean language was created by linguist Marc Okrand. | https://d23.com/a-to-z/atlantis-the-lost-empire-film/ | "an original readable, speakable language was created by linguistics expect Marc Okrand." (sic) |
