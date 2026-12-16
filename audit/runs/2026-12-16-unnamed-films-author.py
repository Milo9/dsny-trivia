"""Backlog #30: name the film in five stems, researched and challenged by Claude (2026-12-16 UTC)."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
P = 'audit/runs/2026-12-16-unnamed-films'
def read(p): return json.loads((ROOT / p).read_text(encoding='utf-8-sig'))
def write(p, v): (ROOT / p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
AT = '2026-12-16'
CHECKS = ['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope']
lib = read('audit/source-notes.json')
n = read(P + '-template.json')
by = {r['questionId']: r for r in n['reviews']}
SS = 'https://www.springfieldspringfield.co.uk/movie_script.php?movie='
WK = 'https://en.wikipedia.org/wiki/'
used = []
def item(i, film, wiki, plot, script, line, old, distinct, premise, reasons, challenge):
    ids = [f'f{i}-plot', f'f{i}-script']
    for key, url, loc, ev, lim in [
        (ids[0], WK + wiki, 'Plot section', plot, 'Encyclopedia plot text read in full; no film playback claimed.'),
        (ids[1], SS + script, 'Dialogue transcript, matching scene', line, 'Unofficial transcript of the released film, passages around the search terms read; no film playback claimed.')]:
        lib['sources'][key] = dict(url=url, locator=loc, evidence=ev, checkedBy='Claude', checkedAt=AT, timeSensitive=False, nextReviewAt=None, limitations=lim, topics=[film])
    used.extend(ids)
    by[i].update(checks=CHECKS, notes=f'Backlog #30: the old stem left the film unnamed because its title gave away the answer ("{old}"). Now names the film and asks a different fact. {distinct}',
        context=film, timeSensitive=False, nextReviewAt=None, premise=dict(reason=premise, sources=ids),
        options=[dict(basis='direct' if k == 0 else 'exclusive-inference', reason=x, sources=ids) for k, x in enumerate(reasons)],
        challenge=dict(reviewer='Claude', at=AT, premiseChecked=True, alternativesExcluded=True, notes=challenge))
item(249, 'Atlantis: The Lost Empire (2001)', 'Atlantis:_The_Lost_Empire', 'Milo chooses to stay in Atlantis with Kida, whom he loves; Vinny, Mole, Sweet, Audrey, Packard and Cookie return to the surface. Rourke is eliminated in the volcano.',
  'atlantis-the-lost-empire', "Asked whether he is sure he wants to stay, Milo says the world does not need another hero.", 'Atlantis',
  'All active and retired Atlantis questions read; none asks the ending. Easy -> medium: recalling an ending is harder than naming the lost city.',
  'Milo stays in the city with Kida while his companions leave.',
  ['He chooses to stay with Kida.', 'He turns down the welcome waiting on the surface, so he does not go back to the museum.', 'Vinny leaves without him.', 'Rourke is his defeated enemy, and his crew is gone by the end.'],
  "Tried 'Sail home with Vinny': Vinny does go home, but Milo says goodbye and stays. The museum is his old employer, plausible but not chosen. The answer avoids the word Atlantis, which the title would have given away.")
item(520, 'Brother Bear (2003)', 'Brother_Bear', 'Kenai will escort Koda to an annual salmon run, and Koda will lead him to the mountain nearby.',
  'brother-bear', "Koda makes Kenai pinky swear to go with him to the salmon run, held every year.", 'A bear',
  'All active and retired Brother Bear questions read; none uses the salmon run.',
  'Kenai and Koda agree to travel together to the annual salmon run.',
  ['The deal is for the salmon run.', 'No berry harvest is the destination; the sources name the salmon run.', 'No winter feast is the destination; the sources name the salmon run.', 'Rutt and Tuke are moose, but the agreed destination is the salmon run.'],
  "Checked whether the bears' gathering could be called a feast: it involves eating fish, but it is never a winter feast. Berry harvest and moose race appear in neither source as a destination.")
item(2114, 'Bedknobs and Broomsticks (1971)', 'Bedknobs_and_Broomsticks', "Mr. Browne acts as referee in a soccer match to appease King Leonidas and the animals.",
  'bedknobs-and-broomsticks', "The king is called the world's greatest soccer player, and Mr. Browne becomes the volunteer referee.", 'A bedknob',
  'All Bedknobs questions (#2112, #2113, #2886-#2890) read; none asks the match. The stem leaves out Naboombu and the medallion, which are answers to #2887 and #2888.',
  'Mr. Browne referees a soccer match played by animals.',
  ['The match is soccer.', 'The match is soccer, not cricket.', 'The match is soccer, not rugby.', 'The match is soccer, not polo.'],
  "The players also call it football, the British name for the same sport, and no option says football, so the answer stays unique. The rough play could suggest rugby, but both sources call the match soccer.")
item(2297, 'Tarzan (1999)', 'Tarzan_(1999_film)', 'Clayton explains his plan to capture and sell all the gorillas for profit.',
  'tarzan', "Clayton says the gorillas will be put in cages 'for 300 sterling a head'.", 'Tarzan',
  'All active and retired Tarzan questions read; #583 asks who the hunter is and #1078 what the Porters study; neither asks his plan. Category characters -> movies because it is now a plot question.',
  'Clayton secretly plans to cage the gorillas and sell them.',
  ['He plans to capture and sell them.', 'Studying the gorillas is the Porters\' purpose; Clayton wants money for them.', 'Jane and the Porters teach Tarzan, not the gorillas; Clayton wants to sell them.', 'He intends to cage and sell them, not protect them.'],
  "The strongest rival is studying them, since that is why the expedition came, but it is the Porters' open purpose and not Clayton's secret plan. Nothing supports teaching or relocating them.")
item(2921, 'The Rocketeer (1991)', 'The_Rocketeer_(film)', 'Gangsters steal a prototype rocket pack from aviation magnate Howard Hughes.',
  'rocketeer-the', "Hughes says he designed the Cirrus X-3 rocket pack and that it was stolen from his factory.", 'A rocket pack',
  'All Rocketeer questions (#2922-#2925) read; none asks where the rocket pack came from. New factId; the old explanation only restated the old answer and was removed.',
  "The stolen rocket pack came from Howard Hughes's factory.",
  ['Hughes designed it and it was stolen from his factory.', 'Both sources name Hughes, not Boeing.', 'Both sources name Hughes, not Douglas.', 'Both sources name Hughes, not Northrop.'],
  "All four are real aviation company founders, so the wording alone does not single one out. A German prototype exists in the film, but the stolen pack is Hughes's, and no option is German.")
write('audit/source-notes.json', lib)
n['sourcesChecked'] = used
write(P + '-evidence-notes.json', n)
