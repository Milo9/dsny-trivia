"""Backlog #30 follow-up: five more stems that hinted at a film. Run: plan, edit, then notes."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
P = 'audit/runs/2026-12-17-unnamed-films-2'
AT = '2026-12-17'
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
EDITS = {
 548: dict(question='In The Hunchback of Notre Dame (1996), during which song does the crowd crown Quasimodo king?', answers=['Topsy Turvy', 'Out There', 'God Help the Outcasts', "Heaven's Light"]),
 937: dict(question='In Fantasia (1940), which animals blow bubbles in the Dance of the Hours segment?', answers=['Elephants', 'Ostriches', 'Hippos', 'Alligators'], difficulty='medium', category='movies'),
 1337: dict(question='In The Hunchback of Notre Dame (1996), what does Quasimodo make by hand in his tower?', answers=['Figures of the townspeople', 'Masks for the festival', 'Toys for the orphans', 'Candles for the altar'], difficulty='medium'),
 1339: dict(question='In Sleeping Beauty (1959), what do the good fairies give Prince Phillip to fight Maleficent?', answers=['A magic sword and shield', 'A magic bow and arrows', 'A flying horse and lance', 'A magic cloak and dagger']),
 2769: dict(question='In The Adventures of Ichabod and Mr. Toad (1949), on which holiday evening does Ichabod encounter the Headless Horseman?'),
}
def shards(): return sorted((ROOT / 'questions').glob('q-*.json'))
if sys.argv[1] == 'edit':
    led = read('audit/ledger.json')['questions']
    write(P + '-plan.json', dict(schema=1, workflow='release-followup', createdAt=AT, questionIds=sorted(EDITS),
        startingHashes={str(i): led[str(i)]['hash'] for i in sorted(EDITS)},
        reason='Backlog #30 follow-up (tester report relayed by owner 2026-12-16): stems hint at a film without naming it. Name the film; where its title would leak the answer, ask a different fact.'))
    done = 0
    for f in shards():
        lines = f.read_bytes().decode('utf-8').split('\n')
        for k, line in enumerate(lines):
            s = line.strip().rstrip(',')
            if not s.startswith('{"id"'): continue
            q = json.loads(s)
            if q['id'] in EDITS:
                q.update(EDITS[q['id']]); done += 1
                cr = '\r' if line.endswith('\r') else ''
                lines[k] = line[:len(line) - len(line.lstrip())] + json.dumps(q, ensure_ascii=False) + (',' if line.rstrip().endswith(',') else '') + cr
        f.write_bytes('\n'.join(lines).encode('utf-8'))
    assert done == len(EDITS); sys.exit()

CHECKS = ['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope']
lib = read('audit/source-notes.json'); n = read(P + '-template.json')
by = {r['questionId']: r for r in n['reviews']}; used = []
WK = 'https://en.wikipedia.org/wiki/'
def item(i, film, srcs, notes, premise, reasons, challenge):
    ids = []
    for key, url, loc, ev, lim in srcs:
        lib['sources'][key] = dict(url=url, locator=loc, evidence=ev, checkedBy='Claude', checkedAt=AT, timeSensitive=False, nextReviewAt=None, limitations=lim + ' No film playback claimed.', topics=[film])
        ids.append(key)
    used.extend(ids)
    by[i].update(checks=CHECKS, notes=notes, context=film, timeSensitive=False, nextReviewAt=None, premise=dict(reason=premise, sources=ids),
        options=[dict(basis='direct' if k == 0 else 'exclusive-inference', reason=x, sources=ids) for k, x in enumerate(reasons)],
        challenge=dict(reviewer='Claude', at=AT, premiseChecked=True, alternativesExcluded=True, notes=challenge))
H = 'The Hunchback of Notre Dame (1996)'
WQ = 'https://en.wikiquote.org/wiki/The_Hunchback_of_Notre_Dame_(1996_film)'
SS = 'https://www.springfieldspringfield.co.uk/movie_script.php?movie=hunchback-of-notre-dame-the'
item(548, H, [
  ('f548-quote', WQ, 'Topsy Turvy scene, with stage directions', 'Within the Topsy Turvy number, Clopin crowns Quasimodo the King of Fools and the crowd sings about the ugliest wearing a crown on Topsy Turvy Day.', 'User-edited transcription.'),
  ('f548-script', SS, 'Dialogue transcript, festival number', "The number's lyrics seek a King of Fools; after Quasimodo is found the crowd picks its king and the song ends with Topsy-turvy Day and cheers of his name.", 'Unofficial transcript.')],
  "Old answer 'The Bells of Notre Dame' is leaked by the film title. New fact from the same film; all active and retired Hunchback questions read. #828 asks the celebration's name, so the stem does not give it. Stays music, medium.",
  'Quasimodo is crowned during Topsy Turvy.',
  ['The crowning happens inside this number.', 'This is his solo about wishing to go outside, before the festival.', "This is Esmeralda's prayer in the cathedral, after the festival.", "This is Quasimodo's later solo about Esmeralda, not a crowd number."],
  'Clopin physically places the crown while the crowd cheers; "the crowd crown" is fair because the crowd picks him, and no other song contains a crowning. The stem avoids the festival name and Clopin, answers to #828 and #869.')
item(937, 'Fantasia (1940)', [
  ('f937-wiki', WK + 'Fantasia_(1940_film)', 'Program, Dance of the Hours entry', 'The four sections star ostriches, hippos, a bubble-blowing elephant troupe, and alligators.', 'Encyclopedia text.'),
  ('f937-filmsite', 'https://www.filmsite.org/fant3.html', 'Dance of the Hours, Elephant Ballet (Evening)', 'A group of elephants blow large pink bubbles with their trunks in a bubble dance; a sleeping hippo is lifted on the bubbles.', 'Independent film-history synopsis.')],
  "Old stem ('Disney's 1940 concert feature') hid the title because Fantasia leaks Fantasound. All active and retired Fantasia questions read; #1053 asks who wears a tutu in this segment, a different fact. Now a scene question: walt -> movies, hard -> medium.",
  'Elephants blow bubbles in Dance of the Hours.',
  ['The elephants blow bubbles with their trunks.', 'The ostriches have the morning section, with no bubble blowing.', 'A hippo is lifted by the bubbles but does not blow them.', 'The alligators have the night section, with no bubble blowing.'],
  'All four animals dance in the segment, so no option stands out. Hippo is the strongest rival because one floats on the bubbles, but the sources credit the blowing only to the elephants.')
item(1337, H, [
  ('f1337-script', SS, 'Dialogue transcript, Esmeralda visits the tower', 'Quasimodo says he made most of the things in his room and still has to paint some; Esmeralda recognises the blacksmith and the baker.', 'Unofficial transcript.'),
  ('f1337-quote', WQ, 'Tower scenes with Esmeralda and Frollo', "Stage directions describe Quasimodo's figures on his tabletop, an unpainted figure, a wooden doll of Esmeralda, and Frollo destroying the wooden figures.", 'User-edited transcription.')],
  "Old answer 'The bell tower of Notre Dame Cathedral' is leaked by the film title. New fact; all active and retired Hunchback questions read, none uses his handmade figures. Easy -> medium.",
  'Quasimodo makes figures of townspeople such as the blacksmith and the baker.',
  ['He made and paints the figures Esmeralda recognises.', 'Neither source shows him making masks; at the festival his own face is mistaken for one.', 'Neither source shows him making toys for orphans.', 'Neither source shows him making candles.'],
  'He says he made most of the items in the room, so each distractor was checked as something he might also make: masks, orphan toys and altar candles appear nowhere as his work. The figures resemble toys, but they are not made for orphans.')
S = 'Sleeping Beauty (1959)'
item(1339, S, [
  ('f1339-plot', WK + 'Sleeping_Beauty_(1959_film)', 'Plot, rescue of Phillip', "The fairies rescue Phillip and arm him with the magical Sword of Truth and Shield of Virtue.", 'Encyclopedia plot text.'),
('f1339-fairies', WK + 'Flora,_Fauna,_and_Merryweather', 'Sleeping Beauty synopsis', 'The fairies rescue Phillip from the stronghold and give him the Sword of Truth and Shield of Virtue, which he uses to defeat Maleficent.', 'Encyclopedia text, a separate article.')],
  "Old answer ('A sleep broken by true love's kiss') is leaked by the film title. New fact; all active and retired Sleeping Beauty questions read, none asks about the weapons. Medium.",
  'The fairies arm Phillip with an enchanted sword and shield.',
  ['The fairies arm him with the Sword of Truth and Shield of Virtue.', 'He is given a sword and shield, not a bow.', 'He rides his own horse, which does not fly, and has no lance.', 'He is given a sword and shield, not a cloak and dagger.'],
  'A fan transcript of the film, read at http://www.fpx.de/fp/Disney/Scripts/SleepingBeauty/sb.html (no HTTPS copy, so not a library source), has Flora handing over both. Flora hands the weapons over, but all three fairies act together, so "the good fairies" holds. They later enchant the sword in the dragon fight, which agrees with the answer. Every option is a matched pair, so length gives nothing away.')
item(2769, 'The Adventures of Ichabod and Mr. Toad (1949)', [
  ('f2769-plot', WK + 'The_Adventures_of_Ichabod_and_Mr._Toad', 'Plot, The Legend of Sleepy Hollow', "After Van Tassel's annual Halloween frolic, Ichabod rides home that night and the Headless Horseman appears.", 'Encyclopedia plot text.')],
  "Only the stem changed: it said 'Disney's 1949 film' and now names the film, which does not leak the answer. All questions on this film read; none repeats the holiday.",
  "Ichabod meets the Horseman on the ride home from the Halloween party.",
  ['The party and the ride home are on Halloween night.', 'The party is for Halloween, not Christmas.', "The party is for Halloween, not New Year's.", 'The party is for Halloween, not Thanksgiving.'],
  'Checked that the ride is the same night as the party: the plot says so. The pumpkin could suggest Thanksgiving, but it is a jack-o\'-lantern at a Halloween event.')
write('audit/source-notes.json', lib)
n['sourcesChecked'] = used
write(P + '-evidence-notes.json', n)
