# Fun-fact backfill, round 4 — 2026-11-29

Continues 2026-11-29-fun-fact-backfill-3-notes.md. Owner request unchanged: add fun facts
(the `explanation` shown after answering) where possible, without forcing them.

## Scope and coverage (honest accounting)

Pool for this phase: questions with no `explanation`, no `source`, and a schema-2 review
(1,807 before this round; the 38 legacy schema-1 questions in q-001 are excluded). This
round sent 61 pool questions across 15 pixar.com pages not tried before: Monsters University,
Finding Dory, Finding Nemo, The Good Dinosaur, Toy Story 2, Toy Story 3, Toy Story 4,
Geri's Game, Incredibles 2, Inside Out, Inside Out 2, Cars 3, Bao, Piper and Elio. That is the
58 questions the pool listed under these pages, plus #173, #193 and #2417, which cite these
pages too but were grouped under another URL.

- **7 got a fun fact** (7 of 61).
- **Sent on a page other than their own film's:** #178 (a Monsters, Inc. question) on the
  Monsters University page, and #1026 (a Cars question) on the Cars 3 page. Neither page
  showed more than an intro, so neither question was really assessed. #1281 (a Toy Story 3 question
  whose evidence cites Toy Story 4) was placed with its own film's page.
- **Excluded:** #482 (a Soul "which film" question) was assessed in round 3 on the Soul page.
- **Unreadable or empty:** Finding Dory (truncated at the logo, with no body text) and
  Cars 3 (truncated after the title image, then only navigation). Their 9 questions (#190,
  #470, #481, #784, #1036, #1286, #1026, #1037, #1287) were not assessed.
- **Truncated after the intro:** Monsters University stopped after its one-paragraph synopsis
  (a follow-up read at an offset returned nothing), so the rest of the page was never seen.
  Its 6 questions (#178, #192, #1033, #1283, #2105, #2106) were not really assessed.
- **Truncated part-way:** Toy Story 4 stopped at the Combat Carl section. The agent reported
  that its 8 questions were answered from sections it read, and all came back "none"
  (character description or restating the answer).
- **Read in full:** Finding Nemo, The Good Dinosaur, Toy Story 2, Toy Story 3, Geri's Game,
  Incredibles 2, Inside Out, Inside Out 2, Bao, Piper and Elio. (Statuses are the agents' own
  per-URL status lines.)
- **Not sent:** the remaining pixar.com pages in the pool: Lightyear (2), Our Story (2) and the
  Incredibles 2 portals PDF (#1571).
- **Read, nothing worth adding:** the rest. The agents rejected lines that restated the answer
  (Bao's dumpling boy, Piper's "sandpiper hatchling", Inside Out's "powered by core
  memories", Ennui's mobile-app line, Crush "and his offspring Squirt") and in-world character
  copy (Nigel, Bruce, Mr. Ray, Darla, Jessie, the Prospector, Bullseye, Gabby Gabby, Duke,
  Benson, Val Ortiz). They also rejected Inside Out 2's embarrassment and envy remark (it names
  Envy, #1047's answer) and Spot's "grunts and growls" line (#2657's answer). Bao's page has no
  "first woman" text for #2460, and the Piper page never mentions the hermit crab (#2327).
  I cut three more of the agents' candidates:
  - #1275 (East Australian Current "template for the art and story teams"): weak, since the
    stem already names the real current, and the full sentence ends at Sydney Harbor, next
    to #173's answer.
  - #471 (Anxiety "part of our story from the beginning", plus the psychologists line): the
    "teenage brain" half points at #1568's answer ("She turns 13 and puberty begins"), and
    the rest is too thin on its own. The speaker is named only as "Nielsen", with no role.
  - #2416 (Communiverse as "our version of the United Nations", from sets supervisor David
    Luoh): the stem already says "cooperative society of alien species", so the fact adds only
    the analogy. The agent itself flagged it as borderline. Elio was read in full, and nothing
    was kept from it.

## Method

- Prompt blocks came from the memory helper `fun_fact_pool.py blocks`, using comma-free
  keywords. The off-limits lists were trimmed by hand: I removed stray park and cruise and
  other-film answers from Finding Nemo and Inside Out, and took Bonnie off the Toy Story 3
  list, where she is a target's answer. One trim went the wrong way. On the Inside Out (2015)
  list I dropped that film's own sibling answers (Hockey Island, Candy, San Francisco, Yellow,
  Blue, Fear, Disgust) and kept the Inside Out 2 answers. Nothing depended on it: that page
  produced no candidates, and `check` covers every active answer.
- Four background web-fetch agents each read three or four pages this session with the
  strict prompt ("most questions should get none"). They returned verbatim quotes and a
  per-URL read status, with the two lines added this round: a film's own title is not a
  spoiler when the stem names it, and a thin or navigation-only page gets "none" throughout.
- I confirmed every kept quote with a follow-up question. I asked for the surrounding
  sentences in verbatim chunks of 125 characters or fewer. The tank line follows "can also
  be viewed as a glass prison" under "The Tank". The Arlo printout is Harley Jessup's quote
  under the page's "Butch" heading. The CGI line is under "Woody's Roundup". Alcatraz ends
  the "Research" paragraph. The Bonnie line is from "Bonnie's Room". The poker-chip sentence
  is under "DevTech". The cafe racer sentence is under "Elasticycle". Long quotes are joined
  from those verbatim chunks, and "..." marks a gap. Nothing was written from memory. The
  agents normalized Pixar's curly quotes.
- Spoiler check: `fun_fact_tool.py check` against all active answers. The only hits are
  incidental: stem names (Woody, Andy, Toy Story 2/3) and the word "major" (#566's
  "Major"). I read each fact against the other questions about the same film (Toy Story 3,
  Incredibles 2, The Good Dinosaur, the Finding Nemo tank). Key phrases were grepped
  against existing explanations, with no duplicates found.
- Only `explanation` changed, plus the read page as the displayed `source` and today's
  `verifiedAt`. Stems and options are unchanged. Reviews were renewed on the new hash with
  the existing four-option evidence.

## Facts and evidence

| ID | Fun fact | Source | Supporting quote |
|---|---|---|---|
| 173 | To make the tank look fun yet like a glass prison, filmmakers filled it with garish kitsch plastic objects. | https://www.pixar.com/finding-nemo | "Intended to amuse children visiting the dentist's office, the fish tank in Finding Nemo can also be viewed as a glass prison for its unlucky inhabitants. Looking to illustrate the odd dichotomy, the filmmakers found inspiration in the world of kitsch aquarium accessories and began filling the tank with garish plastic objects." |
| 1023 | CGI made the vintage TV footage look not only old but also like it had been stored in a garage. | https://www.pixar.com/toy-story-2 | "the crew enlisted various CGI processes to make the vintage television footage look not only old but also like it had been stored in a garage." |
| 1035 | The crew made a life-size printout of Arlo to help imagine his gigantic scale: he is 18 feet tall. | https://www.pixar.com/the-good-dinosaur | "We created a life-size printout of Arlo to help imagine his gigantic scale," ... "Arlo is 18 feet tall and weighs about 6 tons" |
| 1281 | Her room was a major challenge: audiences had to like her right away without the film giving away the ending. | https://www.pixar.com/toy-story-3 | "Bonnie's room presented a major challenge for the Pixar team. They needed the audience to immediately like the new little girl character" ... "And they had to do all this without giving away the ending." |
| 1289 | The DevTech building looks like a stack of poker chips, representing the gamble of re-legalizing Supers. | https://www.pixar.com/incredibles-2 | "The DevTech building was designed to look like a stack of poker chips, which represents the gamble its owner, Winston Deavor, is taking with a campaign to re-legalize Supers." |
| 1530 | Figuring a day care might feel like prison to a toy, the filmmakers took a research outing to Alcatraz. | https://www.pixar.com/toy-story-3 | "Figuring that a day care center might feel like prison to a toy, they also took an outing to Alcatraz." |
| 1575 | Designers had to keep a 60's cafe racer motorcycle's clean styling while the bike splits and extends. | https://www.pixar.com/incredibles-2 | "One of the chief challenges for the Elasticycle designers was how to keep the super clean styling of a 60's era cafe racer motorcycle when the bike splits and extends" |