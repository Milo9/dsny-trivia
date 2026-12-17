"""Backlog #31: five question fixes from the v1.80 play-test. Run: edit, then notes."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
P = 'audit/runs/2026-12-17-tester-v180'
AT = '2026-12-17'
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
EDITS = {
 1068: dict(question="In The Black Cauldron, which princess joins Taran's quest?", answers=['Eilonwy', 'Orwen', 'Orgoch', 'Hen Wen']),
 1146: dict(answers=['Festival of the Lion King', 'Finding Nemo: The Big Blue... and Beyond!', 'Feathered Friends in Flight!', 'Zootopia: Better Zoogether!']),
 1252: dict(question='In The Rescuers (1977), which country does Miss Bianca represent at the Rescue Aid Society?', answers=['Hungary', 'France', 'Austria', 'Poland'], category='characters'),
 2281: dict(answers=['Jennifer Hudson', 'Mariah Carey', 'Beyoncé', 'Whitney Houston']),
 2442: dict(question="In Luca, which pasta dish does Giulia's father serve Luca and Alberto at dinner?", answers=['Trenette al pesto', 'Spaghetti carbonara', 'Lasagna alla Bolognese', "Bucatini all'amatriciana"]),
}
if sys.argv[1] == 'edit':
    led = read('audit/ledger.json')['questions']
    write(P + '-plan.json', dict(schema=1, workflow='release-followup', createdAt=AT, questionIds=sorted(EDITS),
        startingHashes={str(i): led[str(i)]['hash'] for i in sorted(EDITS)},
        reason='Backlog #31 (v1.80 play-test relayed by owner 2026-12-16): leaked answers, options that give the answer away, a renamed show listed twice, and a missing accent.'))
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
item(1068, 'The Black Cauldron (1985)', [
  ('t180-1068', WK + 'The_Black_Cauldron_(film)', 'Plot and Voice cast', 'Princess Eilonwy accompanies Taran in his travels; Orwen and Orgoch are two of the three Witches of Morva; Hen Wen is the oracular pig.', 'Encyclopedia text.')],
  "Old wrong options (Atta, Kida, Calla) came from other titles, so the answer could be picked without knowing the film. All options are now female characters of this film. All Black Cauldron questions read; #1593 asks the witches' names, a different fact.",
  "Eilonwy is the princess who travels with Taran.",
  ["She is the princess in Taran's party.", 'Orwen is a witch of Morva who holds the cauldron, not a princess.', 'Orgoch is a witch of Morva, not a princess.', "Hen Wen is Taran's pig, not a princess."],
  'Hen Wen does matter to the quest, but she is a pig, so "princess" excludes her. The film has no other princess in the cited cast list.')
item(1146, "Disney's Animal Kingdom, November 2026", [
  ('t180-1146-fotlk', 'https://disneyworld.disney.go.com/entertainment/animal-kingdom/festival-of-the-lion-king/', 'Description and Know Before You Go', 'A show of songs, pageantry and puppetry celebrating The Lion King, at Harambe Theatre.', 'Official page, undated.'),
  ('t180-1146-nemo', 'https://disneyworld.disney.go.com/entertainment/animal-kingdom/finding-nemo-big-blue-and-beyond/', 'Location and description', 'A Nemo stage show at Theater in the Wild.', 'Official page, undated.'),
  ('t180-1146-wiki', WK + "Disney%27s_Animal_Kingdom", 'Discovery Island and Asia sections', 'Zootopia: Better Zoogether! is a 4D film in the Tree of Life theater (from November 2025); Feathered Friends in Flight is a live bird show in the Anandapur Theatre.', 'Encyclopedia text, revision reviewed 27 November 2026.')],
  'One option was the former version of another option (Finding Nemo: The Musical), which closed. It is now a show running on the stem date. The dated stem is kept (rule 7, historical). #2231 asks what opened in the Tree of Life Theater, a different fact.',
  'Festival of the Lion King plays at Harambe Theatre.',
  ['Official page: this show, this theatre, songs and puppetry.', 'A Nemo show at Theater in the Wild.', 'A live bird show at the Anandapur Theatre.', 'A Zootopia film in the Tree of Life theater.'],
  'Each wrong option runs in a different named theatre and is not about Simba. The Nemo show has songs and puppets, but both the venue and Simba exclude it.')
item(1252, 'The Rescuers (1977)', [
  ('t180-1252', WK + 'The_Rescuers', 'Plot; Voice cast, Miss Bianca', "Miss Bianca is the Hungarian representative of the Rescue Aid Society, her nationality derived from that of her voice actress, Eva Gabor.", 'Encyclopedia text.')],
  "Old answer 'Rescue Aid Society' is hinted at by the film title. New fact; all active and retired Rescuers questions read, none asks her country. Retired #248 points here as its replacement; its fact (the organization) is now in the stem. Music -> characters, stays hard.",
  'Miss Bianca is the Hungarian representative.',
  ['Plot and cast sections both call her the Hungarian representative.', 'She represents Hungary, not France.', 'She represents Hungary, not Austria.', 'She represents Hungary, not Poland.'],
  'Each delegate represents one country, so naming Hungary excludes the rest. Austria is the closest rival because of Austria-Hungary, but the film is set in 1977 and the source says Hungarian.')
item(2281, 'Disney Dream christening, 2011', [
  ('t180-2281-dream', WK + 'Disney_Dream', 'Infobox and History', 'Christened on January 19, 2011, by Jennifer Hudson.', 'Encyclopedia text.'),
  ('t180-2281-hudson', 'https://www.travelweekly.com/Cruise-Travel/Jennifer-Hudson-named-Disney-Dream-s-godmother', 'January 18, 2011 report (note b35-hudson, read 2026-11-09)', 'Disney named Jennifer Hudson godmother of Dream and said she performed on Wonder in 2003.', 'Carried over from the November review; not reopened.'),
  ('t180-2281-fantasy', WK + 'Disney_Fantasy', 'Infobox and History', 'The godmother of Disney Fantasy is Mariah Carey (2012).', 'Encyclopedia text.')],
  "Spelling only: 'Beyonce' is now 'Beyoncé'. The fact and the other options are unchanged.",
  'Jennifer Hudson christened Disney Dream in January 2011.',
  ['She christened Dream and had performed on Wonder.', 'She is the godmother of Disney Fantasy.', 'A ship has one named godmother here, and it was Hudson.', 'A ship has one named godmother here, and it was Hudson.'],
  'Carey is the strongest rival as another Disney ship godmother, but for a different ship and year.')
item(2442, 'Luca (2021)', [
  ('t180-2442-salon', 'https://www.salon.com/2021/09/01/how-animators-brought-a-classic-italian-pasta-dish-to-life-on-screen-in-disney-and-pixars-luca', 'Opening paragraphs and interview with the shading artist', 'Luca and Alberto, disguised as humans, inhale a green pasta dish called trenette al pesto, with potatoes and green beans.', 'Press article with a Pixar artist.'),
  ('t180-2442-uproxx', 'https://uproxx.com/life/luca-pasta-recipe', 'Opening paragraphs', "About 38 minutes in, the two sit down to dinner in a friend's kitchen and plates of pesto pasta slide under their noses; the dish is trenette al pesto.", 'Press article.'),
  ('t180-2442-script', 'https://www.thinkmovies.it/wp-content/uploads/2025/07/Luca-Read-The-Screenplay.pdf', 'Printed p.53 (note b38-lucascript, read 2026-11-09)', 'Massimo serves trenette al pesto to the boys at dinner.', 'Carried over from the November review; the link returned 404 on 2026-12-17.'),
  ('t180-2442-bucatini', WK + 'Bucatini', 'Composition', "Bucatini all'amatriciana is bucatini pasta with amatriciana sauce.", 'Encyclopedia text.')],
  "'Genoese' pointed to pesto, and one option was a risotto, not a pasta. The stem drops the clue and all four options are pasta dishes. 'Giulia's father' avoids giving away #1442 (Massimo). All Luca questions read.",
  "Giulia's father serves the boys trenette al pesto.",
  ['The dish served is named as trenette al pesto.', 'The dish on the plates is a green pesto pasta, not carbonara.', 'The dish is long pasta in pesto, not baked lasagna.', 'The dish is green pesto pasta, not a tomato sauce.'],
  'The dish is served in one scene and described the same way by three sources; none mentions a second pasta at that dinner.')
write('audit/source-notes.json', lib)
n['sourcesChecked'] = used
write(P + '-evidence-notes.json', n)
