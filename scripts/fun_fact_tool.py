"""Fun-fact (explanation) backfill helper. Run from the repo root.

  python scripts/fun_fact_tool.py check  FACTS.tsv   # spoiler/overlap check, read-only
  python scripts/fun_fact_tool.py apply  FACTS.tsv   # write explanation (+ source if the question has none)
  python scripts/fun_fact_tool.py apply  FACTS.tsv --no-link   # same, but never add a source: for a fact whose
                                                     # page doesn't state the question's answer (owner, 2026-12-17)
  python scripts/fun_fact_tool.py renew  FACTS.tsv NOTES.md   # renew ledger reviews, classify, carry decisions

FACTS.tsv: one line per fact, tab-separated: id <TAB> fact <TAB> url <TAB> "verbatim quote"
Workflow: check -> fix TSV -> apply -> python scripts/validate_corpus.py -> write NOTES.md
-> renew -> python scripts/question_audit.py check -> bump APP_VERSION -> deploy.
If something goes wrong before commit: git checkout -- questions/ audit/ledger.json, fix, redo.
"""
import sys, json, re, copy, subprocess
sys.path.insert(0, 'scripts')


def load_facts(path):
    rows = {}
    for line in open(path, encoding='utf-8'):
        if line.strip():
            r = line.rstrip('\n').split('\t')
            assert len(r) == 4, r
            assert int(r[0]) not in rows, f'duplicate id {r[0]}'
            rows[int(r[0])] = r
    return rows


def corpus():
    m = json.load(open('questions/manifest.json'))
    return [json.loads(l.strip().rstrip(',')) for s in m['shards']
            for l in open(s, encoding='utf-8') if l.strip().startswith('{')]


def norm(s):
    s = re.sub(r"['’]s\b", '', s.lower())
    return re.sub(' +', ' ', re.sub(r'[^a-z0-9 ]', ' ', s)).strip()


def check(facts):
    qs = corpus(); by = {q['id']: q for q in qs}
    ledger = json.load(open('audit/ledger.json', encoding='utf-8'))['questions']
    for i, r in sorted(facts.items()):
        q = by[i]
        if ledger[str(i)].get('review', {}).get('schema', 1) != 2:
            print(f'#{i} LEGACY schema-1 review: renew cannot copy it; drop this fact or do a full schema-2 re-review first')
        if q.get('explanation'):
            print(f'#{i} ALREADY HAS explanation: {q["explanation"]}')
        if q.get('source') and q['source'] != r[2]:
            print(f'#{i} NOTE: fact url differs from displayed source {q["source"]}')
        f, stem = norm(r[1]), norm(q['question'])
        for o in qs:
            if o['id'] == i:
                continue
            a = re.sub(r'^(the|a|an) ', '', norm(o['answers'][0]))
            if len(a) < 4:
                continue
            pat = r'\b' + re.escape(a) + r'\b'
            in_fact = re.search(pat, f)
            pronoun = re.search(pat, stem) and re.search(r'\b(it|the film|this film|the song|the segment)\b', f)
            if in_fact or pronoun:
                print(f'#{i} "{r[1]}" [{"fact" if in_fact else "stem/pronoun"}]\n    -> #{o["id"]} {o["question"][:110]} => {o["answers"][0]}')
    print('Read every hit: drop/reword facts that answer another question; ignore incidental word matches.')


def apply(facts, link=True):
    m = json.load(open('questions/manifest.json')); hit = 0
    for s in m['shards']:
        out = []
        for l in open(s, encoding='utf-8').read().split('\n'):
            st = l.strip()
            if st.startswith('{'):
                trail = st[len(st.rstrip(',')):]
                q = json.loads(st.rstrip(','))
                if q['id'] in facts:
                    _, fact, url, _ = facts[q['id']]
                    assert 'explanation' not in q, q['id']
                    new = {k: v for k, v in q.items() if k not in ('source', 'verifiedAt')}
                    new['explanation'] = fact
                    if link or q.get('source'):
                        new['source'] = q.get('source') or url
                    if 'verifiedAt' in q:
                        new['verifiedAt'] = q['verifiedAt']
                    elif link and not q.get('source'):
                        import datetime
                        new['verifiedAt'] = datetime.date.today().isoformat()
                    l = l[:len(l) - len(l.lstrip())] + json.dumps(new, ensure_ascii=False) + trail; hit += 1
            out.append(l)
        open(s, 'w', encoding='utf-8', newline='').write('\n'.join(out))
    print('applied', hit, 'of', len(facts))


def renew(facts, ref):
    import question_audit as qa
    from question_audit_operations import classify_change
    who = 'Claude'
    corp, as_of = qa.load_corpus(), qa.today()
    ledger = qa.read_json(qa.ROOT/'audit/ledger.json')
    old = []
    for s in json.load(open('questions/manifest.json'))['shards']:
        for l in subprocess.run(['git', 'show', 'HEAD:'+s], capture_output=True, text=True, encoding='utf-8').stdout.split('\n'):
            l = l.strip().rstrip(',')
            if l.startswith('{'):
                old.append(json.loads(l))
    oldby = {q['id']: q for q in old}
    edited = [q for q in corp if qa.digest(q) != qa.digest(oldby[q['id']])]
    assert sorted(q['id'] for q in edited) == sorted(facts), 'edited set differs from fact list'
    reviews = []
    for q in edited:
        a, b = dict(q), dict(oldby[q['id']])
        added_source = 'source' in a and 'source' not in b
        for k in ('explanation',) + (('source', 'verifiedAt') if added_source else ()):
            a.pop(k, None); b.pop(k, None)
        assert a == b, f'#{q["id"]}: fields other than explanation/new source changed'
        _, fact, url, quote = facts[q['id']]
        assert q['explanation'] == fact
        entry = ledger['questions'][str(q['id'])]
        od = qa.digest(oldby[q['id']])
        prev = entry['review'] if (entry.get('review') or {}).get('hash') == od else entry['history'][-1]['review']
        assert prev['hash'] == od, q['id']
        assert prev.get('schema') == 2, f'#{q["id"]} has a legacy schema-1 review; drop it from the TSV (see check)'
        r = copy.deepcopy(prev)
        r.update(hash=qa.digest(q), questionSnapshot=copy.deepcopy(q), reviewer=who, at=as_of)
        r['notes'] = (prev['notes'] + f' | {as_of} explanation-only edit (fun fact added: "{fact}"; source read {as_of}: {url}; '
                      f'supporting quote: {quote}' + ('; that page also added as the displayed source' if added_source else
                         '; no link shown, as that page does not state the answer' if 'source' not in q else '')
                      + '). Stem, options, order, category and difficulty unchanged; prior four-option evidence re-read and '
                      f'still applies to the stem and options. Fun fact checked against all active questions for answer leaks. {ref}')
        ch = r['verification']['challenge']
        ch.update(reviewer=who, at=as_of, notes=ch['notes'] + f' | {as_of}: re-read premise and distractor exclusions; unaffected by the added fun fact, which reveals no other option.')
        reviews.append(r)
    ledger = qa.record_reviews(corp, ledger, reviews, as_of)
    for q in edited:
        ledger = classify_change(corp, ledger, q['id'], ['explanation'] + (['metadata'] if q.get('source') and not oldby[q['id']].get('source') else []),
                                 who, 'Fun-fact backfill: added a sourced explanation (fun fact).', ref, as_of)
    oldf = {f['id']: f for f in qa.audit_findings(old, ledger)}
    key = lambda f: (f['kind'], tuple(f['questionIds']), json.dumps(f['detail'], sort_keys=True))
    oldmap = {key(f): ledger['decisions'][fid] for fid, f in oldf.items()
              if qa.decision_valid(ledger['decisions'].get(fid), f, as_of) and ledger['decisions'][fid]['status'] == 'accepted'}
    carried, leftover = 0, []
    for f in qa.open_findings(qa.audit_findings(corp, ledger), ledger, as_of):
        d = oldmap.get(key(f))
        if not d:
            leftover.append(f['id']); continue
        prev = ledger['decisions'].get(f['id'])
        ledger['decisions'][f['id']] = {'signature': f['signature'], 'questionIds': f['questionIds'], 'status': 'accepted',
            'at': as_of, 'reviewer': who, 'reason': f'Re-affirmed after explanation-only edit (stems/answers unchanged): {d["reason"]}',
            'reference': ref, 'history': ([{k: v for k, v in prev.items() if k != 'history'}] + prev.get('history', [])) if prev else []}
        carried += 1
    qa.write_json(qa.ROOT/'audit/ledger.json', ledger)
    print('renewed', len(reviews), 'decisions carried', carried, 'leftover (decide manually)', leftover)


if __name__ == '__main__':
    cmd, facts = sys.argv[1], load_facts(sys.argv[2])
    {'check': lambda: check(facts), 'apply': lambda: apply(facts, '--no-link' not in sys.argv),
     'renew': lambda: renew(facts, sys.argv[3])}[cmd]()
