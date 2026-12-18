# Finish-the-lyric questions (2026-12-18, backlog #37, release F)

Reviewer: Claude. IDs 3196-3235 appended to `questions/q-011.json`. Plan, sources, evidence
notes, reviews and result are the other `2026-12-18-lyrics-*` files;
`2026-12-18-lyrics-author.py` holds every row.

| | Easy | Medium |
| --- | ---: | ---: |
| music | 22 | 14 |
| pixar | 2 | 2 |

Pixar songs are filed as `pixar`, like the one earlier Pixar lyric question (#3083).

## How the lines were chosen

- Read every existing lyric question (15, plus #3156 and #3161, which ask lyric content)
  and every music or song stem in the bank before drafting.
- At most two lyric questions per film, old and new together. Films already at two
  (Frozen 2013, The Little Mermaid, Beauty and the Beast, Mary Poppins, Winnie the Pooh)
  got none. 28 films, 1937 to 2021.
- Each stem gives the film and year. Where a song title gives away another question's
  answer (#1008 Out There, #1247 He's a Tramp, #1600 Show Yourself, #808 White Rabbit),
  the stem starts after it or leaves the name out.
- Options that mean the same as the sung word (cleared, routine, shock, demigod,
  topsy-turvy) and words sung in the next line (sleigh bells, done that) were left out.

## Evidence

Every line was read in the film's subtitle transcript on springfieldspringfield.co.uk,
fetched 2026-12-18. The author script's `verify` step checks the pattern for each row
against those files (40 of 40 found); the transcripts are not kept in the repo.
No film viewing is claimed. Transcripts stay in the ledger only; the questions carry an
explanation but no player-facing `source`, as in round 5.

Cut during drafting because a transcript did not have the song, or did not match what
was remembered: Circle of Life, Reflection, Once Upon a Dream, How Far I'll Go, Prince Ali,
and Cinderella's "So this is love" (the transcript reads "what makes life worthwhile",
not the "divine" that was drafted from memory).

## Checks

- `validate_batch.py` flagged "night" inside "Nightmare" (rule 2); that item was changed
  to "die of fright".
- Nine duplicate findings, all the same short answer (red, cry, day, mine) on a different
  fact; accepted.
- After the first review, #3201's "in love" became "away" (to fit "fast ___") and #3231
  dropped the singer's name; both were reviewed again and classified.
- `simulate_daily_mix.cjs` (read-only), 180 days: the 2/5/3 mix is never short.

## Format rules for future lyric questions

From the build spec (deleted when release F shipped; in git history, commit f7b9f99):
stem `Complete the lyric from <Film> (<year>): '<line with ___>.'`; theatrical films only;
at most 2 lyric questions per film across old and new; quote about 12 words at most and
blank 1-3 words; the blank must not be in the film title, song title or elsewhere in the
stem; chorus lines are easy, later verses medium, no hard ones; wrong options fit the
rhythm and grammar, are no synonym of the lyric, and are not the word in a reprise or
another recorded version; name the year where a remake changed the line.
