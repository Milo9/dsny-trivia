"""Flag follow-up for #3019 (locket distractor), researched and challenged by Claude on 2026-12-07."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
AT = '2026-12-07'
LIM = 'Encyclopedia text read verbatim around the cited passages; no film playback claimed.'
lib = read('audit/source-notes.json')
lib['sources']['f3019-plot'] = dict(url='https://en.wikipedia.org/wiki/The_Little_Mermaid_(1989_film)', locator='Plot section: Ursula\'s deal and the wedding-barge climax',
    evidence="Ursula takes Ariel's voice, which she puts in a nautilus shell; when Ursula's shell is destroyed, Ariel's voice is restored.",
    checkedBy='Claude', checkedAt=AT, timeSensitive=False, nextReviewAt=None, limitations=LIM, topics=['The Little Mermaid'])
lib['sources']['f3019-necklace'] = dict(url='https://en.wikipedia.org/wiki/Ursula_(The_Little_Mermaid)', locator='Notes, footnote 1 (1989 film voice casting)',
    evidence="When Ursula's necklace is broken by Scuttle, Ariel's voice is returned to her, i.e. the voice shell is worn on a necklace.",
    checkedBy='Claude', checkedAt=AT, timeSensitive=False, nextReviewAt=None, limitations=LIM + ' The Toys section also names merchandise "Nautilus shell necklace".', topics=['The Little Mermaid'])
write('audit/source-notes.json', lib)
B = ['f3019-plot', 'f3019-necklace']
n = read('audit/runs/2026-12-07-flag-3019-template.json')
r = n['reviews'][0]
r.update(checks=['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope'],
  notes="Player flag (Kristen, 2026-12-07): 'It was kind of a locket seashell'. Valid: the shell hangs on Ursula's necklace, so 'A locket' was defensible. Replaced with 'A treasure chest'; explanation now mentions the necklace. Little Mermaid digest read: #24 asks what Ariel trades (her voice), #2320 has the sequel locket as answer; no other question asks the container.",
  context='The Little Mermaid (1989) animated film.', timeSensitive=False, nextReviewAt=None)
r['premise'] = dict(reason="Ursula puts Ariel's voice in a nautilus shell, worn on her necklace; breaking it restores the voice.", sources=B)
r['options'] = [
  dict(basis='direct', reason='The voice is kept in a nautilus shell.', sources=B),
  dict(basis='exclusive-inference', reason='The voice is in the nautilus shell, not one of the potion bottles in her lair; breaking the shell, not a bottle, frees it.', sources=B),
  dict(basis='exclusive-inference', reason='The voice is in the shell; Ursula watches Ariel through magic, but no crystal ball holds the voice.', sources=B),
  dict(basis='exclusive-inference', reason='The voice is in the shell she wears; no chest is involved.', sources=B)]
r['challenge'] = dict(reviewer='Claude', at=AT, premiseChecked=True, alternativesExcluded=True,
  notes="Re-tested the literal wording after the flag: the old 'A locket' could describe a shell worn on a necklace, so it was removed. 'A bottle' (potion bottles in the lair) and 'A crystal ball' checked: the cited passages tie the voice only to the shell. 'A treasure chest' is unrelated to Ursula and not jewellery or shell-like. Exactly one option fits.")
n['sourcesChecked'] = B
write('audit/runs/2026-12-07-flag-3019-evidence-notes.json', n)
print('ok')
