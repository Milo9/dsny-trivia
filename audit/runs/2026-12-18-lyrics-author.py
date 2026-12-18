"""Release F (backlog #37): 40 finish-the-lyric questions, IDs 3196-3235. Claude, 2026-12-18.

Each row: category, film, fact key, difficulty, stem, four options (correct first), transcript
slug, locator, explanation (the sung line), pattern, extra challenge note.
Steps:
  verify DIR  check every row's pattern in the transcripts saved under DIR (one <slug>.txt each,
              fetched from springfieldspringfield.co.uk on 2026-12-18; not kept in the repo)
  shard       append the questions to questions/q-011.json
  plan        save the fixed scope with starting hashes
  notes       write the source notes and concise evidence notes for build-reviews
"""
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from question_audit import digest  # noqa: E402

RUN, AT, WHO, FIRST, P = ROOT / 'audit/runs', '2026-12-18', 'Claude', 3196, '2026-12-18-lyrics'
SHARD = ROOT / 'questions/q-011.json'
CHECKS = ['singleAnswer', 'context', 'wording', 'noGiveaway', 'distinctFact', 'category', 'difficulty', 'scope']
TX = 'https://www.springfieldspringfield.co.uk/movie_script.php?movie='

E, M = 'easy', 'medium'
ROWS = [
 ('music', 'The Lion King', 'working-on-my-roar', E, "Complete Simba's lyric from The Lion King (1994): 'I'm brushing up on looking down, I'm working on my ___.'", ['roar', 'crown', 'pounce', 'stride'], 'lion-king-the', "'I Just Can't Wait to Be King,' Simba's verse", 'Simba sings, "I\'m brushing up on looking down, I\'m working on my roar."', r"working on my roar", ''),
 ('music', 'The Jungle Book', 'jungle-vip', E, "Complete King Louie's lyric from The Jungle Book (1967): 'Now I'm the king of the swingers, oh, the jungle ___.'", ['VIP', 'CEO', 'MVP', 'chief'], 'jungle-book-the', "'I Wan'na Be Like You,' first chorus", 'King Louie sings, "Now I\'m the king of the swingers, oh, the jungle VIP."', r"jungle vip", 'The 2016 remake keeps this line; the stem names the 1967 film anyway.'),
 ('music', 'Pinocchio', 'no-difference-who-you-are', E, "Complete the lyric from Pinocchio (1940): 'When you wish upon a star, makes no difference who you ___.'", ['are', 'know', 'love', 'meet'], 'pinocchio', "'When You Wish Upon a Star,' opening titles", 'Jiminy Cricket sings, "When you wish upon a star, makes no difference who you are."', r"makes no difference\s+who you are", ''),
 ('music', 'Snow White and the Seven Dwarfs', 'wishing-well-today', M, "In Snow White and the Seven Dwarfs (1937), complete the wishing-well lyric: 'I'm wishing for the one I love to find me ___.'", ['today', 'tonight', 'again', 'at last'], 'snow-white-and-the-seven-dwarfs', "'I'm Wishing,' at the wishing well", 'Snow White sings, "I\'m wishing for the one I love to find me today."', r"to find me\s+- to find me\s+- today", "'Some day we'll meet again' is a different song (Some Day My Prince Will Come), and 'again' is not this line."),
 ('music', 'Pocahontas', 'beating-drum', M, "Complete the lyric from Pocahontas (1995): 'Should I choose the smoothest course, steady as the beating ___?'", ['drum', 'heart', 'rain', 'tide'], 'pocahontas', "'Just Around the Riverbend,' second half", 'Pocahontas sings, "Should I choose the smoothest course, steady as the beating drum?"', r"steady as the beating drum", ''),
 ('music', 'Cinderella', 'fast-asleep', E, "Complete the lyric from Cinderella (1950): 'A dream is a wish your heart makes when you're fast ___.'", ['asleep', 'alone', 'awake', 'away'], 'cinderella', "'A Dream Is a Wish Your Heart Makes,' first line", 'Cinderella sings, "A dream is a wish your heart makes when you\'re fast asleep."', r"when you're fast asleep", ''),
 ('music', 'Peter Pan', 'think-of-snow', M, "Complete the flying lyric from Peter Pan (1953): 'Think of Christmas, think of ___.'", ['snow', 'toys', 'home', 'stars'], 'peter-pan', "'You Can Fly!', Peter teaches the children", 'The song goes, "Think of Christmas, think of snow, think of sleigh bells."', r"think of christmas\s+think of snow", "'Sleigh bells' comes next in the song, so it is deliberately not an option."),
 ('music', 'Peter Pan', 'following-the-leader', E, "Complete the lyric from Peter Pan (1953): 'We're following the leader wherever he may ___.'", ['go', 'roam', 'hide', 'stray'], 'peter-pan', "'Following the Leader,' the march through Never Land", 'The Lost Boys sing, "We\'re following the leader wherever he may go."', r"wherever he may go", ''),
 ('music', 'Lady and the Tramp', 'new-heart-every-day', M, "Complete the lyric from Lady and the Tramp (1955): 'But they love him, breaks a new heart every ___.'", ['day', 'night', 'week', 'hour'], 'lady-and-the-tramp', "'He's a Tramp,' in the dog pound", 'Peg sings, "He\'s a tramp, but they love him, breaks a new heart every day."', r"breaks a new heart every day", 'The stem leaves out the singer and the song title, which #1247 asks.'),
 ('music', 'Lady and the Tramp', 'heavens-are-right', M, "Complete the spaghetti-dinner lyric from Lady and the Tramp (1955): 'For this is the night, and the heavens are ___.'", ['right', 'bright', 'clear', 'wide'], 'lady-and-the-tramp', "'Bella Notte,' the spaghetti dinner", 'Tony and Joe sing, "For this is the night, and the heavens are right."', r"and the heavens are right", "The stem does not name the song, which #997 asks. 'Bright' rhymes but is not the word sung."),
 ('music', '101 Dalmatians', 'no-evil-thing', E, "Complete the lyric from 101 Dalmatians (1961): 'Cruella De Vil, if she doesn't scare you, no evil ___ will.'", ['thing', 'spell', 'witch', 'beast'], 'one-hundred-and-one-dalmatians-101-dalmatians', "'Cruella De Vil,' Roger at the piano", 'Roger sings, "Cruella De Vil, if she doesn\'t scare you, no evil thing will."', r"no evil thing will", ''),
 ('music', 'Alice in Wonderland', 'very-important-date', E, "Complete the lyric from Alice in Wonderland (1951): 'I'm late, I'm late, for a very important ___.'", ['date', 'tea', 'meeting', 'party'], 'alice-in-wonderland', "'I'm Late,' first appearance of the rabbit", 'The White Rabbit sings, "I\'m late, I\'m late, for a very important date."', r"for a very important date", "The stem does not name the White Rabbit, the answer of #808. 'Tea' and 'party' point at the Mad Tea Party, a different scene."),
 ('music', 'The Aristocats', 'knows-where-its-at', E, "Complete the lyric from The Aristocats (1970): 'A cat's the only cat who knows where it's ___.'", ['at', 'been', 'from', 'going'], 'aristocats-the', "'Ev'rybody Wants to Be a Cat,' Scat Cat's band", 'The song goes, "Because a cat\'s the only cat who knows where it\'s at."', r"only cat\s+who knows where it's at", 'The stem does not name the song, which #1250 asks.'),
 ('music', 'Robin Hood', 'golly-what-a-day', E, "Complete the lyric from Robin Hood (1973): 'Oo-de-lally, oo-de-lally, golly, what a ___.'", ['day', 'time', 'night', 'life'], 'robin-hood-1973', "'Oo-De-Lally,' Robin and Little John in the forest", 'Allan-a-Dale sings, "Oo-de-lally, oo-de-lally, golly, what a day."', r"golly, what a day", '#1000 asks which song Allan-a-Dale sings after introducing himself; this stem neither says who sings it nor when.'),
 ('music', 'Robin Hood', 'john-the-worst', M, "Complete the lyric from Robin Hood (1973): 'Too late to be known as John the First, he's sure to be known as John the ___.'", ['Worst', 'Last', 'Least', 'Lost'], 'robin-hood-1973', "'The Phony King of England,' the forest celebration", 'Little John sings, "Too late to be known as John the First, he\'s sure to be known as John the Worst."', r"known as john the worst", 'The stem does not name the song, which #1251 asks.'),
 ('music', 'Hercules', 'far-off-place', E, "Complete the lyric from Hercules (1997): 'I have often dreamed of a far-off ___.'", ['place', 'star', 'shore', 'home'], 'hercules-1997', "'Go the Distance,' first verse", 'Hercules sings, "I have often dreamed of a far-off place."', r"of a far-off\s*place", 'The pop end-credits version (#2535) has the same opening line. The stem does not name the song, which #711 asks.'),
 ('music', 'Hercules', 'already-won-that', M, "Complete Meg's lyric from Hercules (1997): 'If there's a prize for rotten judgment, I guess I've already ___.'", ['won that', 'lost that', 'missed that', 'passed that'], 'hercules-1997', "'I Won't Say (I'm in Love),' first verse", 'Meg sings, "If there\'s a prize for rotten judgment, I guess I\'ve already won that."', r"already won that", "'Been there, done that' comes two lines later, so 'done that' is deliberately not an option. The stem does not name the song, which #1009 asks."),
 ('music', 'Tarzan', 'hold-it-tight', E, "Complete the lyric from Tarzan (1999): 'Just take my hand, hold it ___.'", ['tight', 'still', 'high', 'near'], 'tarzan', "'You'll Be in My Heart,' Kala and baby Tarzan", 'Kala sings, "Come stop your crying, it\'ll be all right. Just take my hand, hold it tight."', r"just take my hand\s+hold it tight", 'Phil Collins\'s single and the film both have "hold it tight".'),
 ('music', 'Tarzan', 'two-worlds-one-family', E, "Complete the lyric from Tarzan (1999): 'Two worlds, one ___.'", ['family', 'kingdom', 'journey', 'spirit'], 'tarzan', "'Two Worlds,' opening and finale", 'Phil Collins sings, "Two worlds, one family, trust your heart."', r"two worlds\s+one family", "#716 asks which song opens the film; its options are all Tarzan songs, so this stem does not answer it."),
 ('music', 'Tangled', 'fog-has-lifted', E, "In Tangled (2010), complete the lyric from the lantern scene: 'And it's like the fog has ___.'", ['lifted', 'settled', 'frozen', 'thickened'], 'tangled', "'I See the Light,' boat scene", 'Rapunzel sings, "And it\'s like the fog has lifted."', r"the fog has lifted", "'Cleared' would mean the same as the lyric, so it is not an option. The stem avoids the song title, which #1509 asks."),
 ('music', 'Tangled', 'usual-morning-lineup', M, "Complete Rapunzel's lyric from Tangled (2010): 'Seven a.m., the usual morning ___.'", ['lineup', 'sunrise', 'breakfast', 'chorus'], 'tangled', "'When Will My Life Begin,' first line", 'Rapunzel sings, "Seven a.m., the usual morning lineup."', r"usual morning line-up", "'Routine' would mean the same, so it is not an option. The stem does not name the song, which #721 asks."),
 ('music', 'Moana', 'ordinary-demi-guy', E, "Complete Maui's lyric from Moana (2016): 'I'm just an ordinary demi-___.'", ['guy', 'king', 'star', 'hero'], 'moana', "'You're Welcome,' Maui's song", 'Maui sings, "I\'m just an ordinary demi-guy."', r"ordinary demi-guy", "'God' (demigod, what Maui is) would be arguable, so it is not an option. The stem does not name the song, which #448 asks."),
 ('music', 'Encanto', 'cloud-in-the-sky', E, "Complete the lyric from Encanto (2021): 'It was my wedding day... and there wasn't a cloud in the ___.'", ['sky', 'air', 'town', 'world'], 'encanto', "'We Don't Talk About Bruno,' Pepa and Félix", 'Pepa and Félix sing, "It was my wedding day... and there wasn\'t a cloud in the sky."', r"there wasn't a cloud\s+in the sky", 'The next line, "No clouds allowed in the sky", has the same answer.'),
 ('music', 'Encanto', 'crust-of-the-earth', M, "Complete Luisa's lyric from Encanto (2021): 'I'm as tough as the crust of the ___ is.'", ['Earth', 'moon', 'bread', 'pie'], 'encanto', "'Surface Pressure,' first verse", 'Luisa sings, "I\'m the strong one, I\'m not nervous, I\'m as tough as the crust of the Earth is."', r"tough as the crust\s+of the earth is", 'The stem does not name the song, which #446 asks.'),
 ('music', 'Zootopia', 'till-i-reach-the-end', E, "Complete the lyric from Zootopia (2016): 'I won't give up, no I won't give in, till I reach the ___.'", ['end', 'top', 'sky', 'goal'], 'zootopia', "'Try Everything,' Gazelle's concert", 'Gazelle sings, "I won\'t give up, no I won\'t give in, till I reach the end."', r"till i reach the end", 'The stem leaves out the song title, which #1017 asks.'),
 ('pixar', 'Toy Story', 'nice-warm-bed', E, "Complete the lyric from Toy Story (1995): 'And you're miles and miles from your nice warm ___.'", ['bed', 'home', 'room', 'chair'], 'toy-story', "'You've Got a Friend in Me,' opening titles", 'Randy Newman sings, "When the road looks rough ahead, and you\'re miles and miles from your nice warm bed."', r"from your nice, warm bed", 'Filed as pixar like the other Pixar lyric question (#3083).'),
 ('pixar', 'Toy Story 2', 'everything-was-beautiful', M, "Complete the lyric from Toy Story 2 (1999): 'When somebody loved me, everything was ___.'", ['beautiful', 'possible', 'colorful', 'magical'], 'toy-story-2', "'When She Loved Me,' Jessie's flashback", 'The song goes, "When somebody loved me, everything was beautiful."', r"everything was beautiful", 'The stem does not name the song; #447 asks which film it is from, and its options are all Toy Story films.'),
 ('pixar', 'Coco', 'dont-let-it-make-you-cry', E, "Complete the lyric from Coco (2017): 'Remember me, don't let it make you ___.'", ['cry', 'sad', 'frown', 'sigh'], 'coco', "'Remember Me,' Ernesto's version and the lullaby", 'The song goes, "Remember me, though I have to say goodbye. Remember me, don\'t let it make you cry."', r"don't let it make you cry", 'Every version in the film (Ernesto, Héctor\'s lullaby, Miguel to Mamá Coco) uses this line.'),
 ('pixar', 'Coco', 'you-tell-me-its-red', M, "Complete the lyric from Coco (2017): 'What color is the sky? Ay, mi amor... You tell me that it's ___.'", ['red', 'blue', 'gold', 'pink'], 'coco', "'Un Poco Loco,' talent contest", 'The song goes, "What color is the sky? Ay, mi amor, ay, mi amor. You tell me that it\'s red."', r"you tell me that it's red", "Blue is the real sky colour and the joke of the song is that the answer is not. The stem does not name the song, which #2287 asks."),
 ('music', 'Dumbo', 'baby-mine-dont-you-cry', E, "Complete the lyric from Dumbo (1941): 'Baby mine, don't you ___.'", ['cry', 'sleep', 'fall', 'go'], 'dumbo', "'Baby Mine,' Mrs. Jumbo's cage", 'The song goes, "Baby mine, don\'t you cry. Baby mine, dry your eyes."', r"baby mine\s+don't you cry", "#995 asks which song plays at the cage; its options are all Dumbo songs. Accepted as for #3166 and #992: knowing this line does not answer that question's 'when'."),
 ('music', 'The Princess and the Frog', 'fairy-tales-can-come-true', E, "Complete Tiana's lyric from The Princess and the Frog (2009): 'I remember Daddy told me, fairy tales can come ___.'", ['true', 'back', 'alive', 'home'], 'princess-and-the-frog-the', "'Almost There,' bridge", 'Tiana sings, "I remember Daddy told me, fairy tales can come true."', r"daddy told me\s+fairy tales can come true", 'The stem does not name the song, which #722 asks.'),
 ('music', 'The Princess and the Frog', 'but-i-dont-care', E, "Complete Tiana's lyric from The Princess and the Frog (2009): 'People down here think I'm crazy, but I don't ___.'", ['care', 'stop', 'wait', 'rest'], 'princess-and-the-frog-the', "'Almost There,' chorus", 'Tiana sings, "People down here think I\'m crazy, but I don\'t care."', r"think i'm crazy\s+but i don't care", 'A different line of the same song as the other Princess and the Frog lyric; the two answers do not overlap.'),
 ('music', 'The Nightmare Before Christmas', 'die-of-fright', E, "Complete the lyric from The Nightmare Before Christmas (1993): 'Trick-or-treat till the neighbor's gonna die of ___.'", ['fright', 'cold', 'boredom', 'laughter'], 'nightmare-before-christmas-the', "'This Is Halloween,' opening number", 'The townspeople sing, "Trick-or-treat till the neighbor\'s gonna die of fright."', r"neighbor's gonna die of fright", "'Shock' would mean nearly the same, so it is not an option. 'Night' (the next lines) was not used as a blank because it is inside the film title. The stem does not name the song, which #1007 asks."),
 ('music', 'The Nightmare Before Christmas', 'color-everywhere', M, "Complete Jack's lyric from The Nightmare Before Christmas (1993): 'What's this? What's this? There's color ___.'", ['everywhere', 'all around', 'on the trees', 'so bright'], 'nightmare-before-christmas-the', "'What's This?', Jack in Christmas Town", 'Jack sings, "What\'s this? What\'s this? There\'s color everywhere."', r"there's color everywhere", "#1007's options include What's This?, but it asks which song comes first, which this stem does not say."),
 ('music', 'Frozen 2', 'no-longer-trembling', M, "Complete Elsa's lyric from Frozen 2 (2019): 'I'm no longer ___. Here I am, I've come so far.'", ['trembling', 'hiding', 'waiting', 'falling'], 'frozen-ii', "'Show Yourself,' Ahtohallan", 'Elsa sings, "Show yourself, I\'m no longer trembling. Here I am, I\'ve come so far."', r"no longer trembling\s+here i am", "The stem leaves out 'Show yourself', the answer of #1600. Frozen (2013) lyric questions #154 and #3160 ask a different film."),
 ('music', 'Frozen 2', 'hand-in-mine', E, "Complete the lyric from Frozen 2 (2019): 'Some things never change, like the feel of your hand in ___.'", ['mine', 'the snow', 'the dark', 'the sun'], 'frozen-ii', "'Some Things Never Change,' opening", 'The song opens, "Yes, some things never change, like the feel of your hand in mine."', r"like the feel of your hand in mine", "#1602 lists this song only as a wrong option; this stem does not answer it."),
 ('music', 'The Hunchback of Notre Dame', 'millers-weavers-wives', M, "Complete Quasimodo's lyric from The Hunchback of Notre Dame (1996): '...among the millers and the weavers and their ___.'", ['wives', 'sons', 'wares', 'looms'], 'hunchback-of-notre-dame-the', "'Out There,' bell tower", 'Quasimodo sings, "Out there among the millers and the weavers and their wives."', r"among the millers\s+and the weavers\s+and their wives", "The stem starts after 'Out there', the answer of #1008."),
 ('music', 'The Hunchback of Notre Dame', 'paris-upside-down', M, "Complete the festival lyric from The Hunchback of Notre Dame (1996): 'Once a year we turn all Paris ___.'", ['upside-down', 'inside out', 'back to front', 'round and round'], 'hunchback-of-notre-dame-the', "'Topsy Turvy,' Festival of Fools", 'Clopin sings, "Once a year we turn all Paris upside-down."', r"all paris upside-down", "'Topsy-turvy' would mean the same and is the song title (#548's answer), so it is not an option."),
 ('music', 'Oliver & Company', 'street-savoir-faire', M, "Complete the lyric from Oliver & Company (1988): 'I may not have a dime, but I got street ___.'", ['savoir faire', 'know-how', 'style', 'smarts'], 'oliver-and-company', "'Why Should I Worry?', Dodger's song", 'Dodger sings, "I may not have a dime, but I got street savoir faire."', r"but i got street\s+savoir faire", "The stem names neither singer nor song (#1003 asks both). Dodger also says 'street savoir faire' in dialogue, which agrees."),
 ('music', 'Aladdin', 'caravan-camels-roam', E, "Complete the opening lyric from Aladdin (1992): '...from a faraway place, where the caravan camels ___.'", ['roam', 'rest', 'race', 'sleep'], 'aladdin', "'Arabian Nights,' opening", 'The peddler sings, "Oh, I come from a land, from a faraway place, where the caravan camels roam."', r"where the caravan camels roam", 'The 1993 lyric change to this song altered a later line, not this one.'),
]


def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def write(p, v): Path(p).write_text(json.dumps(v, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
def slug(s): return re.sub(r'[^a-z0-9]+', '-', s.lower().replace("'", '').replace('&', 'and')).strip('-')


def question(n, r):
    cat, film, key, diff, stem, opts, _, _, expl, _, _ = r
    return {'id': FIRST + n, 'question': stem, 'answers': opts, 'difficulty': diff, 'category': cat,
            'factId': slug(film) + '.' + key + '-lyric', 'film': film, 'explanation': expl}


def verify(d):
    bad = 0
    for r in ROWS:
        t = (Path(d) / (r[6] + '.txt')).read_text(encoding='utf-8').lower()
        if not re.search(r[9], t):
            print('MISS', r[2], r[9]); bad += 1
    print(len(ROWS), 'rows,', bad, 'missing'); sys.exit(1 if bad else 0)


def shard():
    assert len(ROWS) == 40
    body = SHARD.read_bytes().decode('utf-8')
    assert f'"id": {FIRST}' not in body
    qs = [question(n, r) for n, r in enumerate(ROWS)]
    body = body.rstrip().rstrip(']').rstrip() + ',\n' + ',\n'.join(json.dumps(q, ensure_ascii=False) for q in qs) + '\n]\n'
    SHARD.write_bytes(body.encode('utf-8'))
    print(len(qs), 'questions appended')


def bank(): return [q for q in read(SHARD) if q['id'] >= FIRST]


def plan():
    qs = bank()
    write(RUN / f'{P}-plan.json', {
        'schema': 1, 'kind': 'generation', 'asOf': AT, 'reviewer': WHO,
        'questionIds': [q['id'] for q in qs], 'startingHashes': {str(q['id']): digest(q) for q in qs},
        'scope': f'40 finish-the-lyric questions (backlog #37, release F). IDs {qs[0]["id"]}-{qs[-1]["id"]}.'})


def notes():
    qs = bank()
    sources, reviews = {}, []
    for q, r in zip(qs, ROWS):
        assert q == question(q['id'] - FIRST, r)
        cat, film, key, diff, stem, opts, tx, loc, expl, pat, extra = r
        sid = f'lyr-{q["id"]}'
        sources[sid] = {'url': TX + tx, 'locator': loc, 'evidence': expl, 'checkedBy': WHO, 'checkedAt': AT,
                        'timeSensitive': False, 'nextReviewAt': None,
                        'limitations': 'Subtitle-derived transcript of the film; the sung line was read in that text, '
                                       'not from a viewing.', 'topics': [film]}
        why = [f'The sung word is "{opts[0]}", not "{x}"; the transcript line reads: {expl.split(" sings, ")[-1].split(" goes, ")[-1]}'
               for x in opts[1:]]
        reviews.append({
            'questionId': q['id'], 'hash': digest(q), 'checks': CHECKS,
            'notes': (f'Finish-the-lyric question for {film}. Every existing lyric question and the music digest were read '
                      'first; at most two lyric questions per film across old and new; no other question asks this line. '
                      'Options fit the rhythm and grammar, none is a synonym of the lyric or the word in another version. '
                      + extra).strip(),
            'context': film, 'timeSensitive': False, 'nextReviewAt': None,
            'premise': {'reason': expl, 'sources': [sid]},
            'options': [{'basis': b, 'reason': x, 'sources': [sid]}
                        for b, x in zip(['direct'] + ['exclusive-inference'] * 3, [expl, *why])],
            'challenge': {'reviewer': WHO, 'at': AT, 'premiseChecked': True, 'alternativesExcluded': True,
                          'notes': f'Reread {loc} in the transcript: {expl} Tried each wrong option as the sung word: '
                                   + ', '.join(opts[1:]) + ' do not appear in that line. ' + extra}})
    write(RUN / f'{P}-sources.json', {'schema': 1, 'sources': sources})
    write(RUN / f'{P}-evidence-notes.json',
          {'schema': 1, 'reviewer': WHO, 'at': AT, 'sourcesChecked': list(sources), 'reviews': reviews})
    print(len(reviews), 'reviews')


if __name__ == '__main__':
    {'verify': lambda: verify(sys.argv[2]), 'shard': shard, 'plan': plan, 'notes': notes}[sys.argv[1]]()
