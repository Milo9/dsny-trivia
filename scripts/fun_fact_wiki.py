"""Fun-fact backfill from full Wikipedia article text (round 5 method). Run from the repo root.

  python scripts/fun_fact_wiki.py fetch DIR Title_1 Title_2 ...
        # save each article's plain-text prose (MediaWiki extracts API) to DIR/<title>.txt
        # (title minus , ( ) characters). Wikipedia throttles after ~9 quick requests, so this
        # waits 20 s between titles and retries a refused title after 60 s. Prose only:
        # tables and transcluded sections are missing.
  python scripts/fun_fact_wiki.py blocks OUT.txt "URL|alias1;alias2|kw1,kw2|drop1;drop2" ...
        # like fun_fact_pool.py blocks, but targets eligible questions whose evidence cites the
        # article OR any alias slug (e.g. the film's pixar.com slug); keywords match on word
        # boundaries ("in up", "in coco"); an alias "~text" matches anywhere in an evidence URL,
        # for films whose questions cite many sites (round 6); "-123" leaves question 123 out; drop = answers to remove from the off-limits list.
  python scripts/fun_fact_wiki.py verify DIR FACTS.tsv
        # every TSV quote (spans joined by '" … "') must be an exact substring of the saved article.

Rule from round 5: when the fact page is not the question's own evidence page, keep the fact only
if the article also states the correct answer, since `apply` makes it the displayed `source`.
"""
import sys, os, re, json, time, urllib.parse, urllib.request

EXCLUDE = set()  # IDs never to send (add per round)


def fname(title):
    return ''.join(c for c in urllib.parse.unquote(title) if c not in ',()') + '.txt'


def fetch(d, titles):
    os.makedirs(d, exist_ok=True)
    for n, t in enumerate(titles):
        q = urllib.parse.urlencode({'action': 'query', 'prop': 'extracts', 'explaintext': 1, 'format': 'json',
                                    'formatversion': 2, 'redirects': 1, 'titles': urllib.parse.unquote(t)})
        for attempt in range(6):
            if n or attempt:
                time.sleep(20 if not attempt else 60)
            req = urllib.request.Request('https://en.wikipedia.org/w/api.php?' + q,
                                         headers={'User-Agent': 'trivia-research-client/1.0 (educational; non-commercial)'})
            try:
                p = json.load(urllib.request.urlopen(req))['query']['pages'][0]
                break
            except Exception as e:
                print('retry', t, e)
        else:
            print('FAILED', t); continue
        open(os.path.join(d, fname(t)), 'w', encoding='utf-8').write(p['extract'])
        print(p['title'], len(p['extract']), 'chars')


def blocks(out, specs):
    sys.path.insert(0, 'scripts')
    import fun_fact_pool as P
    seen, parts = set(), []
    for spec in specs:
        url, aliases, kws, drops = (spec.split('|') + ['', '', ''])[:4]
        pats = [re.compile(r'(?<!\w)' + re.escape(k.strip().lower()) + r'(?!\w)') for k in kws.split(',') if k.strip()]
        drop = {x.strip() for x in drops.split(';') if x.strip()}
        aliases = [a for a in aliases.split(';') if a]
        subs = [a[1:].lower() for a in aliases if a[0] == '~']
        skip = {int(a[1:]) for a in aliases if a[0] == '-'}
        slugs = [url.rstrip('/').split('/')[-1]] + [a for a in aliases if a[0] not in '~-']
        targets, sibs = [], set()
        for q in P.QS:
            norm = [u.split('?')[0].split('#')[0].rstrip('/') + '/' for u in P.ev(q)[0]]
            on_page = any(('/' + s + '/') in u for s in slugs for u in norm) \
                or any(t in u.lower() for t in subs for u in P.ev(q)[0])
            text = [q['question'].lower()] + [a.lower() for a in q['answers']]
            mentions = any(p.search(t) for p in pats for t in text)
            if on_page and P.eligible(q) and q['id'] not in seen and q['id'] not in EXCLUDE | skip:
                targets.append(q); seen.add(q['id'])
            elif mentions or on_page:
                sibs.add(q['answers'][0])
        sibs = sibs - drop - {q['answers'][0] for q in targets}
        parts.append(f'=== PAGE: {url}\nQUESTIONS:')
        parts += [f"#{q['id']} {q['question']} | correct: {q['answers'][0]} | wrong: {'; '.join(q['answers'][1:])}" for q in targets]
        parts.append('OTHER ANSWERS (must not be revealed): ' + ' ; '.join(sorted(sibs)) + '\n')
        print(url, len(targets), [q['id'] for q in targets])
        print('   OTHER:', ' ; '.join(sorted(sibs)))
    open(out, 'w', encoding='utf-8').write('\n'.join(parts))
    print('total', len(seen))


def verify(d, tsv):
    bad = 0
    for line in open(tsv, encoding='utf-8'):
        if not line.strip():
            continue
        i, fact, url, quote = line.rstrip('\n').split('\t')
        text = open(os.path.join(d, fname(url.rsplit('/', 1)[1])), encoding='utf-8').read()
        q = quote.strip()
        assert q[0] == '"' and q[-1] == '"', i
        for part in q[1:-1].split('" … "'):
            if part not in text:
                bad += 1; print('MISSING', i, repr(part[:90]))
        if len(fact.split()) > 20:
            print('LONG', i, len(fact.split()), 'words')
    print('quotes not found:', bad)


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'fetch':
        fetch(sys.argv[2], sys.argv[3:])
    elif cmd == 'blocks':
        blocks(sys.argv[2], sys.argv[3:])
    else:
        verify(sys.argv[2], sys.argv[3])
