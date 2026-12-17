"""Backlog #31 follow-up: two questions that leaned on one named article. Run: edit, then notes."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
P = 'audit/runs/2026-12-17-niche-questions'
AT = '2026-12-17'
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
EDITS = {
 2419: dict(question="In Up, about how many balloons did Pixar use for the scenes of Carl's house floating through the sky?", answers=['10,000', '1,000', '100,000', '1 million'],
   explanation='For the moment the house lifts off, the animators used even more: 20,622 balloons.', source='https://www.disney.sg/article-10-things-you-may-have-missed-about-disney-and-pixars-up', verifiedAt=AT),
 2478: dict(question='When it was released in 1985, which record did The Black Cauldron set among animated films?', answers=['Most expensive', 'Highest-grossing', 'Longest', 'Shortest']),
}
if sys.argv[1] == 'edit':
    led = read('audit/ledger.json')['questions']
    write(P + '-plan.json', dict(schema=1, workflow='release-followup', createdAt=AT, questionIds=sorted(EDITS),
        startingHashes={str(i): led[str(i)]['hash'] for i in sorted(EDITS)},
        reason='Backlog #31 follow-up: #2419 and #2478 named one article or report in the stem.'))
    done = 0
    for f in sorted((ROOT / 'questions').glob('q-*.json')):
        lines = f.read_bytes().decode('utf-8').split('\n')
        hit = False
        for k, line in enumerate(lines):
            s = line.strip().rstrip(',')
            if not s.startswith('{"id"'): continue
            q = json.loads(s)
            if q['id'] in EDITS:
                q.update(EDITS[q['id']]); done += 1; hit = True
                cr = '\r' if line.endswith('\r') else ''
                lines[k] = line[:len(line) - len(line.lstrip())] + json.dumps(q, ensure_ascii=False) + (',' if line.rstrip().endswith(',') else '') + cr
        if hit: f.write_bytes('\n'.join(lines).encode('utf-8'))
    assert done == len(EDITS); sys.exit()

CHECKS = ['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope']
lib = read('audit/source-notes.json'); n = read(P + '-template.json')
by = {r['questionId']: r for r in n['reviews']}; used = []
WK = 'https://en.wikipedia.org/wiki/'
def item(i, topic, srcs, notes, premise, reasons, challenge):
    ids = []
    for key, url, loc, ev, lim in srcs:
        lib['sources'][key] = dict(url=url, locator=loc, evidence=ev, checkedBy='Claude', checkedAt=AT, timeSensitive=False, nextReviewAt=None, limitations=lim + ' No film playback claimed.', topics=[topic])
        ids.append(key)
    used.extend(ids)
    by[i].update(checks=CHECKS, notes=notes, context=topic, timeSensitive=False, nextReviewAt=None, premise=dict(reason=premise, sources=ids),
        options=[dict(basis='direct' if k == 0 else 'exclusive-inference', reason=x, sources=ids) for k, x in enumerate(reasons)],
        challenge=dict(reviewer='Claude', at=AT, premiseChecked=True, alternativesExcluded=True, notes=challenge))
DS = 'https://www.disney.sg/article-10-things-you-may-have-missed-about-disney-and-pixars-up'
item(2419, 'Up (2009)', [
  ('niche-2419-disney', DS, 'Item 5, balloon canopy', '10,297 balloons for the floating scenes and 20,622 when the house lifted off.', 'Disney article, reopened 2026-12-17.'),
  ('niche-2419-wiki', WK + 'Up_(2009_film)', 'Animation, balloon canopy paragraph', '10,297 balloons for shots of the house just flying, 20,622 for the lift-off sequence, a varying number in other scenes.', 'Encyclopedia text.')],
  "Old stem leaned on 'Disney's Up anniversary article' and an exact count. Same fact, now a rounded number a player can reason about. No other question asks a balloon count; the fun fact gives the liftoff count.",
  'Two sources give 10,297 balloons for the floating scenes, which is about 10,000.',
  ['10,297 rounds to 10,000.', 'Ten times too few.', 'Ten times too many; even the liftoff used only 20,622.', 'About a hundred times too many.'],
  'The liftoff count (20,622) and the 23 million a real house would need are both excluded: the stem says floating scenes and the number Pixar used, and neither is an option. "Varying number in other scenes" does not bring any other option close.')
item(2478, 'The Black Cauldron (1985)', [
  ('niche-2478-wiki', WK + 'The_Black_Cauldron_(film)', 'Lead and Box office', 'The most expensive animated film ever made at the time; it grossed $21.3 million domestically.', 'Encyclopedia text. The cost itself is disputed ($25 million or $44 million); the question does not ask it.'),
  ('niche-2478-afi', 'https://catalog.afi.com/Film/55771-THE-BLACKCAULDRON', 'History, 26 July 1985 Backstage item (note b39-budget, read 2026-11-09)', 'A trade report at release called it the most expensive animated feature yet.', 'Carried over from the November review; not reopened.'),
  ('niche-2478-d23', 'https://d23.com/a-to-z/black-cauldron-the-film/', 'Credits and production paragraphs', 'Runs 80 minutes; cost over $25 million.', 'Official encyclopedia.'),
  ('niche-2478-fantasia', 'https://d23.com/a-to-z/fantasia-film/', 'Credits', 'Fantasia (1940) runs 125 minutes.', 'Official encyclopedia.'),
  ('niche-2478-dumbo', 'https://d23.com/a-to-z/dumbo-film/', 'Credits', 'Dumbo (1941) runs 64 minutes.', 'Official encyclopedia.'),
  ('niche-2478-snow', WK + 'Snow_White_and_the_Seven_Dwarfs_(1937_film)', 'Lead', 'Snow White was the highest-grossing animated film for 55 years, so still in 1985.', 'Encyclopedia text.')],
  "Old stem cited 'the AFI Catalog's cited 1985 trade report' and its wrong options were not real alternatives. Same fact, plain wording, four parallel records. All Black Cauldron questions read; #2475 asks its PG rating, a different first.",
  'It was the most expensive animated film made up to 1985.',
  ['Wikipedia, and a 1985 trade report cited by AFI, say so.', 'Snow White held that record in 1985; this film grossed about $21 million.', 'At 80 minutes it is much shorter than Fantasia at 125.', 'At 80 minutes it is longer than Dumbo at 64.'],
  'At $25 million or $44 million the cost record stands in the sources. The other three records each belong to or are beaten by an earlier Disney film.')
write('audit/source-notes.json', lib)
n['sourcesChecked'] = used
write(P + '-evidence-notes.json', n)
