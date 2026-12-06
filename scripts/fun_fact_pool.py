"""Fun-fact backfill: find candidate pages and build web-fetch agent prompt blocks. Read-only. Run from repo root.

  python scripts/fun_fact_pool.py pool [substring]        # eligible questions grouped by the best evidence URL
                                        # (d23 a-to-z > pixar.com > first); optional URL filter
  python scripts/fun_fact_pool.py blocks OUT.txt "URL|kw1,kw2" ...
        # per page: eligible questions citing that page (full stem + options) and the
        # correct answers of every OTHER question about the film (stem/answer mentions a keyword
        # or cites the page) as an off-limits list. Paste OUT.txt sections into agent prompts.

Eligible = no explanation, no source, schema-2 review. Each ID is emitted once (first page wins),
so overlaps (e.g. a Phil Harris question citing two pages) aren't sent twice.
Image-attachment URLs (".../brother-bear-film/brother-bear-1180w-600h/") are matched by the
parent slug; always give the parent film page URL, because apply writes it as `source`.
"""
import json, sys, collections

m = json.load(open('questions/manifest.json'))
QS = [json.loads(l.strip().rstrip(',')) for s in m['shards'] for l in open(s, encoding='utf-8') if l.strip().startswith('{')]
LED = json.load(open('audit/ledger.json', encoding='utf-8'))['questions']


def ev(q):
    rv = LED[str(q['id'])].get('review') or {}
    urls = []
    for o in rv.get('verification', {}).get('options') or []:
        for s in o.get('sources', []):
            u = s.get('url')
            if u and u not in urls:
                urls.append(u)
    return urls, rv.get('schema', 1)


def eligible(q):
    return not q.get('explanation') and not q.get('source') and ev(q)[1] == 2


def pool(filt=''):
    by = collections.defaultdict(list); n = 0
    for q in QS:
        if not eligible(q):
            continue
        n += 1; urls = ev(q)[0]
        pick = next((u for u in urls if 'd23.com/a-to-z' in u), None) or next((u for u in urls if 'pixar.com' in u), None) or (urls[0] if urls else 'NONE')
        by[pick].append(q['id'])
    print('eligible', n)
    for u, ids in sorted(by.items(), key=lambda x: -len(x[1])):
        if filt in u:
            print(len(ids), u, ids)


def blocks(out, specs):
    seen, parts = set(), []
    for spec in specs:
        url, _, kws = spec.partition('|')
        keys = [k.strip().lower() for k in kws.split(',') if k.strip()]
        slug = url.rstrip('/').split('/')[-1]
        targets, sibs = [], set()
        for q in QS:
            urls = ev(q)[0]
            # match with or without a trailing slash (pixar.com evidence URLs have none)
            on_page = any('/' + slug + '/' in u.split('?')[0].split('#')[0] + '/' for u in urls)
            mentions = any(k in q['question'].lower() or any(k in a.lower() for a in q['answers']) for k in keys)
            if on_page and eligible(q) and q['id'] not in seen and (mentions or not keys):
                targets.append(q); seen.add(q['id'])
            elif mentions or on_page:
                sibs.add(q['answers'][0])
        parts.append(f'=== PAGE: {url}\nQUESTIONS:')
        parts += [f"#{q['id']} {q['question']} | correct: {q['answers'][0]} | wrong: {'; '.join(q['answers'][1:])}" for q in targets]
        parts.append('OTHER ANSWERS (must not be revealed): ' + ' ; '.join(sorted(sibs)) + '\n')
        print(url, len(targets), [q['id'] for q in targets])
    open(out, 'w', encoding='utf-8').write('\n'.join(parts))
    print('total questions', len(seen), '->', out)


if __name__ == '__main__':
    if sys.argv[1] == 'pool':
        pool(sys.argv[2] if len(sys.argv) > 2 else '')
    else:
        blocks(sys.argv[2], sys.argv[3:])
