"""Flag follow-up for #2038 and #2898, researched and challenged by Claude on 2026-12-15."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
P = 'audit/runs/2026-12-15-flags-2038-2898'
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
AT = '2026-12-16'  # UTC, as question_audit.py dates reviews
CHECKS = ['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope']
lib = read('audit/source-notes.json')
def note(key, url, locator, evidence, topic, lim):
    lib['sources'][key] = dict(url=url, locator=locator, evidence=evidence, checkedBy='Claude', checkedAt=AT,
        timeSensitive=False, nextReviewAt=None, limitations=lim, topics=[topic])
XMAS, NT = 'Beauty and the Beast: The Enchanted Christmas', 'National Treasure'
note('f2038-d23', 'https://d23.com/a-to-z/beauty-and-the-beast-the-enchanted-christmas-film/', 'Film entry, synopsis and voice cast',
    "The malevolent Forte, a pipe organ, plots to prevent Beast from falling in love with Belle; Forte is voiced by Tim Curry.", XMAS, 'Page text read; no film playback claimed.')
note('f2038-maestro', 'https://www.indiewire.com/features/best-of/beauty-and-the-beast-enchanted-christmas-toxic-midnight-movie-1234938317/', 'Discussion of the film\'s new enchanted objects',
    "The article calls the character both 'Forte' and 'the organ Maestro Forte'.", XMAS, 'Secondary article, used only to show that the Maestro title is attached to this character.')
note('f2898-disney', 'https://movies.disney.com/national-treasure', 'Official film page, synopsis, opening sentence',
    "Ever since he was a boy, Gates has been obsessed with finding the legendary Knights Templar Treasure.", NT, 'Page text read; no film playback claimed.')
note('f2898-plot', 'https://en.wikipedia.org/wiki/National_Treasure_(film)', 'Lead and Plot section',
    "The treasure was passed down from ancient times to the Knights Templar, Founding Fathers and Freemasons; Ben hears of it as a child in 1974.", NT, 'Encyclopedia text, read through a page-reading helper that quoted the passages.')
write('audit/source-notes.json', lib)
n = read(P + '-template.json')
by = {r['questionId']: r for r in n['reviews']}
def fill(i, notes, context, premise, src, reasons, challenge):
    by[i].update(checks=CHECKS, notes=notes, context=context, timeSensitive=False, nextReviewAt=None,
        premise=dict(reason=premise, sources=src),
        options=[dict(basis='direct' if k == 0 else 'exclusive-inference', reason=x, sources=src) for k, x in enumerate(reasons)],
        challenge=dict(reviewer='Claude', at=AT, premiseChecked=True, alternativesExcluded=True, notes=challenge))
fill(2038,
  "Player flag (Kristen, 2026-12-10): 'actually both are correct his name is maestro forte'. Valid: the character is also called Maestro Forte, so the option 'Maestro' was defensible. Replaced with 'Vivace', another musical term. The film's other questions (#2039 motive, #2040 Christmas ban) and #2065 (Cadenza, 2017 film) read; none asks his name.",
  XMAS + ' (1997).', 'The pipe organ who plots against the romance is Forte, also styled Maestro Forte.', ['f2038-d23', 'f2038-maestro'],
  ['Forte is the pipe organ villain.', 'Vivace is a musical tempo term; the villain is named Forte.',
   'Cadenza is a character in the 2017 live-action film; the 1997 villain is Forte.', 'Crescendo is a musical term; the villain is named Forte.'],
  "Tried each option as part of his name or title. 'Maestro' failed that test and was removed. Neither source attaches Vivace, Cadenza or Crescendo to him; Maestro Cadenza shares the title but is excluded by the named film. Only Forte fits.")
fill(2898,
  "Player flag (Kristen, 2026-12-11): 'Who and what are thy talking about ??'. Valid: the stem never named the film. It now names National Treasure. Because the title contains 'treasure', the old answer 'The Knights Templar treasure' would have leaked, so every option is now just a group. All National Treasure questions (#2896-#2900) read; none asks this.",
  'National Treasure (2004).', 'Since boyhood Ben Gates has sought the legendary Knights Templar treasure.', ['f2898-disney', 'f2898-plot'],
  ['Disney names it the legendary Knights Templar Treasure, sought since he was a boy.', 'The sources tie the treasure to the Knights Templar and later Freemasons and Founding Fathers, not the Incas.',
   'The sources tie the treasure to the Knights Templar and later Freemasons and Founding Fathers, not the Romanovs.', 'The sources tie the treasure to the Knights Templar and later Freemasons and Founding Fathers, not the Medici.'],
  "Looked for other defensible holders: the plot summary also credits the Freemasons and Founding Fathers, so neither may be an option, and neither is. Incas, Romanovs and Medici appear in no account read. The stem says treasure but no option does, so the wording does not point to the answer.")
n['sourcesChecked'] = ['f2038-d23', 'f2038-maestro', 'f2898-disney', 'f2898-plot']
write(P + '-evidence-notes.json', n)
