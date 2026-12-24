"""Explicit editorial mutations, with preserved evidence and retirement recovery."""
import copy
import json
import re
from pathlib import Path


def inside(root, path):
    root, path = Path(root).resolve(), Path(path).resolve()
    if not path.is_relative_to(root):
        raise ValueError('editorial transaction paths must stay inside the project')
    return path


def transaction_path(root):
    return inside(root, Path(root)/'artifacts/question-audit/retirement-pending.json')


def _replace_text(path, contents):
    path = Path(path)
    temp = path.with_suffix(path.suffix+'.transaction-tmp')
    temp.write_text(contents, encoding='utf-8', newline='')
    temp.replace(path)


def recover_retirement(root):
    """Rollback a process-interrupted transaction before any further audit work."""
    from question_audit import read_json
    journal = transaction_path(root)
    value = read_json(journal)
    if value.get('schema') != 1 or not isinstance(value.get('files'), list) or not value['files']:
        raise ValueError('invalid retirement recovery journal')
    entries = []
    for item in value['files']:
        if not isinstance(item, dict) or not isinstance(item.get('original'), str) \
                or not isinstance(item.get('path'), str):
            raise ValueError('invalid retirement recovery entry')
        path = inside(root, Path(root)/item['path'])
        if path == journal.resolve():
            raise ValueError('recovery journal cannot overwrite itself')
        entries.append((path, item['original']))
    if len({p for p, _ in entries}) != len(entries):
        raise ValueError('duplicate recovery destinations')
    for path, contents in entries:
        _replace_text(path, contents)
    journal.unlink()


def commit_retirement(root, changes):
    """Write-ahead journal plus rollback; filesystem multi-file writes aren't atomic."""
    from question_audit import write_json
    journal = transaction_path(root)
    if journal.exists():
        raise ValueError('pending retirement; run recover-retirement first')
    entries = []
    for path, contents in changes.items():
        path = inside(root, path)
        with path.open(encoding='utf-8', newline='') as stream:
            original = stream.read()
        entries.append({'path': str(path.relative_to(Path(root).resolve())),
                        'original': original,
                        'updated': contents})
    write_json(journal, {'schema': 1, 'files': entries})
    try:
        for item in entries:
            _replace_text(Path(root)/item['path'], item['updated'])
        journal.unlink()
    except OSError:
        # A hard process stop leaves the journal for explicit recovery instead.
        recover_retirement(root)
        raise


def retirement_record(original, replacement, reviewer, reason, reference, as_of):
    """replacement is the active question keeping the fact, or None (no replacement)."""
    from question_audit import digest, nonblank
    if not all(nonblank(v) for v in (reviewer, reason, reference)):
        raise ValueError('retirement needs reviewer, rationale and evidence reference')
    if replacement is not None and original['id'] == replacement['id']:
        raise ValueError('a retired question cannot replace itself')
    return {'retiredId': original['id'], 'retiredHash': digest(original),
            'replacedBy': replacement['id'] if replacement else None,
            'replacementHash': digest(replacement) if replacement else None,
            'replacementSnapshot': copy.deepcopy(replacement), 'reviewer': reviewer.strip(),
            'reason': reason.strip(), 'reference': reference.strip(), 'at': as_of}


def retire_question(root, ledger_path, qid, replacement_id, reviewer, reason, reference, as_of, preserved=False):
    """Retire one active question, or document an already preserved retirement."""
    import question_audit as audit
    root = Path(root).resolve()
    ledger_path = inside(root, ledger_path)
    manifest = audit.read_json(root/'questions/manifest.json')
    shards = [(inside(root, root/name), audit.read_json(inside(root, root/name))) for name in manifest['shards']]
    retired_path = inside(root, root/manifest.get('retired', 'questions/retired.json'))
    retired = audit.read_json(retired_path)
    ledger = audit.read_json(ledger_path)
    corpus = [q for _, qs in shards for q in qs]
    by_id = {q['id']: q for q in corpus}
    if replacement_id is not None and replacement_id not in by_id:
        raise ValueError('replacement must be an active question')
    if preserved:
        if qid in by_id:
            raise ValueError('record-retirement requires an already retired question; use retire')
        snapshot = next((q for q in retired if q['id'] == qid), None)
        if snapshot is None or snapshot.get('replacedBy') != replacement_id:  # both None without replacement
            raise ValueError('preserved snapshot/replacedBy does not match')
        original = {k: v for k, v in snapshot.items() if k != 'replacedBy'}
    else:
        if qid not in by_id or any(q['id'] == qid for q in retired):
            raise ValueError('retire requires an active ID absent from retired snapshots')
        original = by_id[qid]
    replacement = by_id[replacement_id] if replacement_id is not None else None
    record = retirement_record(original, replacement, reviewer, reason, reference, as_of)
    entry = ledger.get('questions', {}).get(str(qid), {})
    expected = entry.get('hash') or audit.read_json(root/'audit/baseline.json').get('questions', {}).get(str(qid))
    if expected and expected != audit.digest(original):
        raise ValueError('retirement snapshot differs from the ledger; run sync and recheck before retiring')
    records = ledger.setdefault('retirements', {})
    previous = records.get(str(qid))
    record['history'] = ([{k: v for k, v in previous.items() if k != 'history'}]+previous.get('history', [])) if previous else []
    records[str(qid)] = record
    audit.sync_ledger(corpus, ledger, as_of)
    serialize = lambda value: json.dumps(value, ensure_ascii=False, indent=2)+'\n'
    changes = {ledger_path: serialize(ledger)}
    if not preserved:
        retired.append(dict(copy.deepcopy(original), **({'replacedBy': replacement_id} if replacement_id is not None else {})))
        changes[retired_path] = serialize(retired)
        path, qs = next((path, qs) for path, qs in shards if any(q['id'] == qid for q in qs))
        remaining = [q for q in qs if q['id'] != qid]
        changes[path] = '[\n'+',\n'.join(json.dumps(q, ensure_ascii=False) for q in remaining)+'\n]\n'
    commit_retirement(root, changes)
    return record


def classify_change(corpus, ledger, qid, kinds, reviewer, reason, reference, as_of):
    from question_audit import CHANGE_TYPES, digest, nonblank
    if not kinds or any(kind not in CHANGE_TYPES for kind in kinds) \
            or not all(nonblank(v) for v in (reviewer, reason, reference)):
        raise ValueError('classification requires supported types, reviewer, reason and reference')
    q = next((q for q in corpus if q['id'] == qid), None)
    if q is None:
        raise ValueError('classify requires an active question')
    updated = copy.deepcopy(ledger)
    records = updated.setdefault('changeClassifications', {})
    previous = records.get(str(qid))
    records[str(qid)] = {'hash': digest(q), 'types': sorted(set(kinds)), 'reason': reason.strip(),
        'reviewer': reviewer.strip(), 'reference': reference.strip(), 'at': as_of,
        'history': ([{k: v for k, v in previous.items() if k != 'history'}]+previous.get('history', [])) if previous else []}
    return updated


def save_completion(path, result):
    from question_audit import digest, read_json, write_json
    path = Path(path)
    # The whole-bank report is about 1.7 MB a file, nothing reads it back, and
    # `question_audit.py report` rebuilds it (backlog #46).
    result = {k: v for k, v in result.items() if k != 'report'}
    if path.exists():
        previous = read_json(path)
        if previous != result:
            archive = path.parent/(path.stem+'-history')/(digest(previous)+'.json')
            if not archive.exists():
                write_json(archive, previous)
    write_json(path, result)


SCHEDULE_TIERS = ('historical', 'stable', 'changeable')


def reschedule_reviews(corpus, ledger, request, as_of):
    """Re-tier recheck dates of current reviews under rule 7, without touching evidence.

    Only timeSensitive/nextReviewAt change. The prior review moves to history and the
    new one carries a 'schedule' record stating the tier, reason, actor and that no
    source was re-inspected. Due rechecks must be performed, not rescheduled; the new
    date is bounded by the tier interval from the recorded evidence date. Validates
    every item before returning a changed copy (no partial writes).
    """
    from datetime import date, timedelta
    from question_audit import (RECHECK_TIERS, current_review, evidence_date, nonblank,
                                valid_date, validate_review)
    if not isinstance(request, dict) or request.get('schema') != 1 or not nonblank(request.get('reviewer')) \
            or not isinstance(request.get('items'), list) or not request['items']:
        raise ValueError('reschedule file needs schema 1, a reviewer and a nonempty items array')
    by_id = {q['id']: q for q in corpus}
    updated = copy.deepcopy(ledger)
    seen = set()
    for item in request['items']:
        qid = item.get('questionId') if isinstance(item, dict) else None
        if type(qid) is not int or qid not in by_id:
            raise ValueError(f'#{qid}: not an active question')
        if qid in seen:
            raise ValueError(f'#{qid}: listed twice')
        seen.add(qid)
        tier, due = item.get('tier'), item.get('nextReviewAt')
        if tier not in SCHEDULE_TIERS:
            raise ValueError(f'#{qid}: tier must be one of {", ".join(SCHEDULE_TIERS)}')
        if not nonblank(item.get('reason')):
            raise ValueError(f'#{qid}: a volatility reason is required')
        entry = updated['questions'].get(str(qid), {})
        review = current_review(entry, by_id[qid], as_of)
        if not review or not review.get('verification'):
            raise ValueError(f'#{qid}: needs a current source-verified review to reschedule')
        # An open manual concern must be settled by a renewed review; rescheduling would
        # change the review digest that `decide` uses to detect that renewal.
        if any(qid in issue.get('questionIds', []) and updated['decisions'].get(key, {}).get('status') == 'unresolved'
               for key, issue in updated.get('issues', {}).items()):
            raise ValueError(f'#{qid}: has an unresolved manual concern; settle it before rescheduling')
        previous = {k: review['verification'].get(k) for k in ('timeSensitive', 'nextReviewAt')}
        if previous['nextReviewAt'] and previous['nextReviewAt'] <= as_of:
            raise ValueError(f'#{qid}: recheck is already due; perform it instead of rescheduling')
        if tier == 'historical':
            if due is not None:
                raise ValueError(f'#{qid}: historical facts take no recheck date')
        else:
            if not valid_date(due) or due <= as_of:
                raise ValueError(f'#{qid}: {tier} needs a future nextReviewAt')
            limit = date.fromisoformat(evidence_date(review)) + timedelta(days=RECHECK_TIERS[tier])
            if date.fromisoformat(due) > limit:
                raise ValueError(f'#{qid}: {tier} recheck must fall by {limit.isoformat()} '
                                 f'({RECHECK_TIERS[tier]} days after the evidence date)')
        new = copy.deepcopy(review)
        new['verification'].update(timeSensitive=tier != 'historical', nextReviewAt=due)
        new['schedule'] = {'tier': tier, 'reason': item['reason'].strip(), 'reviewer': request['reviewer'].strip(),
                           'at': as_of, 'evidenceDate': evidence_date(review), 'sourcesReinspected': False,
                           'previous': previous}
        errors = validate_review(new, as_of)
        if errors:
            raise ValueError(f'#{qid}: ' + '; '.join(errors))
        entry['history'].append({'hash': entry['hash'], 'review': entry['review']})
        entry['review'] = new
    return updated


ANCHORED_STEM = re.compile(r'\b(?:As of|In) (?:January|February|March|April|May|June|July|August|September|'
                           r'October|November|December) \d{4}\b')


def _recheck_context(corpus, ledger, qid, as_of):
    """Shared guard for light rechecks and sweeps: current review, no open manual concern."""
    from question_audit import current_review
    by_id = {q['id']: q for q in corpus}
    if type(qid) is not int or qid not in by_id:
        raise ValueError(f'#{qid}: not an active question')
    entry = ledger['questions'].get(str(qid), {})
    review = current_review(entry, by_id[qid], as_of)
    if not review or not review.get('verification'):
        raise ValueError(f'#{qid}: needs a current source-verified review; do a full review instead')
    if any(qid in issue.get('questionIds', []) and ledger['decisions'].get(key, {}).get('status') == 'unresolved'
           for key, issue in ledger.get('issues', {}).items()):
        raise ValueError(f'#{qid}: has an unresolved manual concern; settle it with a full review')
    return entry, review


def _apply(entry, review, as_of, tier, due, record):
    new = copy.deepcopy(review)
    record['previous'] = {k: review['verification'].get(k) for k in ('timeSensitive', 'nextReviewAt')}
    new['verification'].update(timeSensitive=tier != 'historical', nextReviewAt=due)
    new.setdefault('rechecks', []).append(record)
    entry['history'].append({'hash': entry['hash'], 'review': entry['review']})
    entry['review'] = new
    return new


def _tier_date(qid, tier, due, as_of):
    from datetime import date, timedelta
    from question_audit import RECHECK_TIERS, valid_date
    if tier not in SCHEDULE_TIERS:
        raise ValueError(f'#{qid}: tier must be one of {", ".join(SCHEDULE_TIERS)}')
    if tier == 'historical':
        if due is not None:
            raise ValueError(f'#{qid}: historical facts take no recheck date')
        return
    if not valid_date(due) or due <= as_of:
        raise ValueError(f'#{qid}: {tier} needs a future nextReviewAt')
    limit = date.fromisoformat(as_of) + timedelta(days=RECHECK_TIERS[tier])
    if date.fromisoformat(due) > limit:
        raise ValueError(f'#{qid}: {tier} recheck must fall by {limit.isoformat()}')


def recheck_reviews(corpus, ledger, request, as_of):
    """Light recheck (rule 7): re-inspect a current source, confirm nothing changed.

    Keeps the full review's evidence and adds a dated recheck record. If the answer
    is no longer current or a distractor may now be right, this refuses: edit or
    retire the question and record a full review. All items validate before any write.
    """
    from question_audit import nonblank, valid_sources, validate_review
    if not isinstance(request, dict) or request.get('schema') != 1 or not nonblank(request.get('reviewer')) \
            or not isinstance(request.get('items'), list) or not request['items']:
        raise ValueError('recheck file needs schema 1, a reviewer and a nonempty items array')
    updated, seen = copy.deepcopy(ledger), set()
    for item in request['items']:
        qid = item.get('questionId') if isinstance(item, dict) else None
        if qid in seen:
            raise ValueError(f'#{qid}: listed twice')
        seen.add(qid)
        entry, review = _recheck_context(corpus, updated, qid, as_of)
        _tier_date(qid, item.get('tier'), item.get('nextReviewAt'), as_of)
        if item.get('answerCurrent') is not True or item.get('distractorsStillWrong') is not True:
            raise ValueError(f'#{qid}: something changed; edit or retire it and record a full review')
        if not valid_sources(item.get('sources')) or not nonblank(item.get('notes')):
            raise ValueError(f'#{qid}: needs re-inspected HTTPS sources with locators, and notes')
        sources = [dict(s, checkedAt=as_of) for s in item['sources']]
        new = _apply(entry, review, as_of, item['tier'], item.get('nextReviewAt'),
                     {'kind': 'light', 'at': as_of, 'reviewer': request['reviewer'].strip(), 'tier': item['tier'],
                      'sources': sources, 'notes': item['notes'].strip(),
                      'answerCurrent': True, 'distractorsStillWrong': True})
        errors = validate_review(new, as_of)
        if errors:
            raise ValueError(f'#{qid}: ' + '; '.join(errors))
    return updated


def sweep_candidates(corpus, ledger, as_of):
    """Questions an announcement sweep must read: every time-sensitive fact plus
    date-anchored stems (their fact can change even though the wording stays true)."""
    from question_audit import current_review, effective_tier
    rows = []
    for q in corpus:
        review = current_review(ledger['questions'].get(str(q['id']), {}), q, as_of)
        verified = (review or {}).get('verification') or {}
        anchored = bool(ANCHORED_STEM.search(q['question']))
        if verified.get('timeSensitive') or anchored:
            rows.append({'id': q['id'], 'category': q['category'],
                         'tier': effective_tier(review) if review else None,
                         'nextReviewAt': verified.get('nextReviewAt'), 'anchored': anchored,
                         'question': q['question'], 'answer': q['answers'][0]})
    return rows


def sweep_reviews(corpus, ledger, request, as_of):
    """Annual announcement sweep (rule 7).

    The reviewer reads official park/cruise announcements published since `since`
    and lists every question they affect under `flagged`. Each flagged question
    moves to the changeable tier with a recheck within 92 days (even a date-anchored
    one). Every other stable question gets a 'sweep' recheck record and the sweep's
    nextReviewAt. `since` must reach back to the oldest covered check, so no
    announcement window is skipped. Validates everything before returning a copy.
    """
    from datetime import date, timedelta
    from question_audit import (RECHECK_TIERS, current_review, effective_tier, last_activity,
                                nonblank, valid_date, valid_sources, validate_review)
    if not isinstance(request, dict) or request.get('schema') != 1 or not nonblank(request.get('reviewer')) \
            or not nonblank(request.get('notes')) or not valid_sources(request.get('sources')) \
            or not isinstance(request.get('flagged', []), list):
        raise ValueError('sweep file needs schema 1, reviewer, notes, announcement sources and a flagged list')
    if as_of in ledger.get('sweeps', {}):
        raise ValueError(f'a sweep is already recorded for {as_of}')
    since, due = request.get('since'), request.get('nextReviewAt')
    if not valid_date(since) or since > as_of:
        raise ValueError('since must be a past date: the start of the announcement window read')
    if not valid_date(due) or due <= as_of or \
            date.fromisoformat(due) > date.fromisoformat(as_of) + timedelta(days=RECHECK_TIERS['stable']):
        raise ValueError('nextReviewAt (next sweep) must fall within 12 months')
    reviewer = request['reviewer'].strip()
    updated = copy.deepcopy(ledger)
    by_id = {q['id']: q for q in corpus}
    flagged = {}
    for item in request.get('flagged', []):
        qid = item.get('questionId') if isinstance(item, dict) else None
        if qid in flagged:
            raise ValueError(f'#{qid}: flagged twice')
        if type(qid) is not int or qid not in by_id or not nonblank(item.get('reason')):
            raise ValueError(f'#{qid}: flagged items need an active questionId and the announcement it matches')
        _tier_date(qid, 'changeable', item.get('nextReviewAt'), as_of)
        flagged[qid] = item
    covered = []
    for q in corpus:
        review = current_review(updated['questions'].get(str(q['id']), {}), q, as_of)
        if q['id'] in flagged or not review or not (review.get('verification') or {}).get('timeSensitive') \
                or effective_tier(review) != 'stable':
            continue
        covered.append(q['id'])
    oldest = min((last_activity(current_review(updated['questions'][str(i)], by_id[i], as_of)) for i in covered),
                 default=as_of)
    if since > oldest:
        raise ValueError(f'since must reach back to {oldest}, the oldest check among covered questions')
    for qid in covered:
        entry, review = _recheck_context(corpus, updated, qid, as_of)
        new = _apply(entry, review, as_of, 'stable', due,
                     {'kind': 'sweep', 'at': as_of, 'reviewer': reviewer, 'tier': 'stable', 'sweep': as_of,
                      'notes': 'No announcement since ' + since + ' affects this fact.'})
        errors = validate_review(new, as_of)
        if errors:
            raise ValueError(f'#{qid}: ' + '; '.join(errors))
    for qid, item in flagged.items():
        entry, review = _recheck_context(corpus, updated, qid, as_of)
        new = copy.deepcopy(review)
        new['verification'].update(timeSensitive=True, nextReviewAt=item['nextReviewAt'])
        new['schedule'] = {'tier': 'changeable', 'reason': f"Sweep {as_of}: {item['reason'].strip()}",
                           'reviewer': reviewer, 'at': as_of, 'evidenceDate': review['at'],
                           'sourcesReinspected': False,
                           'previous': {k: review['verification'].get(k) for k in ('timeSensitive', 'nextReviewAt')}}
        new.setdefault('rechecks', []).append({'kind': 'sweep', 'at': as_of, 'reviewer': reviewer,
                                               'tier': 'changeable', 'sweep': as_of,
                                               'notes': 'Flagged: ' + item['reason'].strip()})
        errors = validate_review(new, as_of)
        if errors:
            raise ValueError(f'#{qid}: ' + '; '.join(errors))
        entry['history'].append({'hash': entry['hash'], 'review': entry['review']})
        entry['review'] = new
    updated.setdefault('sweeps', {})[as_of] = {
        'reviewer': reviewer, 'since': since, 'nextReviewAt': due, 'notes': request['notes'].strip(),
        'sources': request['sources'], 'covered': covered,
        'flagged': [{'questionId': q, 'reason': i['reason'].strip(), 'nextReviewAt': i['nextReviewAt']}
                    for q, i in flagged.items()]}
    return updated
