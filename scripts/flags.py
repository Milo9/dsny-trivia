"""Player flags in production: list the open ones, or close one.

  python scripts/flags.py list
  python scripts/flags.py close <flagId> accepted "<reason>"
  python scripts/flags.py close <flagId> fixed "<reason>" <https link to the change>

`list` only reads. `close` is the one production write this script can make: it adds a
resolution event and points the flag at it, in one commit, the same write review.html
makes (rules: firestore.rules, flags). It refuses a flag that is already resolved or
that changed since it was read. Run `close` only with the owner's OK (CLAUDE.md,
"Diagnosing player reports"). Reviewer is recorded as "Claude".
"""
import json
import re
import secrets
import string
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

ROOT = "projects/disneytrivia-38ac6/databases/(default)/documents"
API = "https://firestore.googleapis.com/v1/"
OUTCOMES = ("accepted", "fixed")
HTTPS = re.compile(r"^https://[^/@ \t\r\n]+(/[^ \t\r\n]*)?$")


def call(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Firestore {e.code}: {e.read().decode(errors='replace')}")


def value(field):
    return next(iter(field.values())) if field else None


def open_flags(docs):
    rows = []
    for d in docs:
        f = d.get("fields", {})
        if value(f.get("_resolved")) is True:
            continue
        rows.append({"id": d["name"].rsplit("/", 1)[1], "questionId": int(value(f.get("questionId")) or 0),
                     "by": value(f.get("reportedBy")) or "", "at": d.get("createTime", ""),
                     "question": value(f.get("questionText")) or "", "comment": value(f.get("comment")) or ""})
    return sorted(rows, key=lambda r: r["at"])


def check_close(outcome, reason, reference):
    """Same limits as firestore.rules, so a bad close fails here, not at the server."""
    if outcome not in OUTCOMES:
        return f"outcome must be one of {OUTCOMES}"
    if not reason.strip() or len(reason) > 2000:
        return "reason is required (at most 2000 characters)"
    if len(reference) > 1000 or (reference and not HTTPS.match(reference)):
        return "reference must be an https:// link"
    if outcome == "fixed" and not reference:
        return "a fix needs a link to the change"
    return None


def close_commit(flag_id, update_time, outcome, reason, reference, event_id, at):
    flag = f"{ROOT}/flags/{flag_id}"
    event = {"at": at, "reviewer": "Claude", "outcome": outcome, "reason": reason.strip(), "reference": reference}
    return {"writes": [
        {"update": {"name": f"{flag}/resolutions/{event_id}",
                    "fields": {k: {"stringValue": v} for k, v in event.items()}},
         "currentDocument": {"exists": False}},
        {"update": {"name": flag, "fields": {"_resolved": {"booleanValue": True},
                                             "_resolutionId": {"stringValue": event_id}}},
         "updateMask": {"fieldPaths": ["_resolved", "_resolutionId"]},
         "currentDocument": {"updateTime": update_time}},
    ]}


def all_flags():
    docs, token = [], ""
    while True:
        page = call(f"{ROOT}/flags?pageSize=300" + (f"&pageToken={token}" if token else ""))
        docs += page.get("documents", [])
        token = page.get("nextPageToken")
        if not token:
            return docs


def main(argv):
    if argv[:1] == ["list"]:
        docs = all_flags()
        rows = open_flags(docs)
        print(f"{len(docs)} reports, {len(rows)} open")
        for r in rows:
            print(f"- {r['id']}  #{r['questionId']}  {r['by']}  {r['at'][:10]}\n    Q: {r['question']}\n    \"{r['comment']}\"")
        return 0
    if argv[:1] == ["close"] and len(argv) in (4, 5):
        flag_id, outcome, reason = argv[1:4]
        reference = argv[4] if len(argv) == 5 else ""
        problem = check_close(outcome, reason, reference)
        if problem or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", flag_id):
            raise SystemExit(problem or "bad flag id")
        doc = call(f"{ROOT}/flags/{flag_id}")
        if value(doc.get("fields", {}).get("_resolved")) is True:
            raise SystemExit("already resolved; nothing written")
        event_id = "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(20))
        at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        call(f"{ROOT}:commit", close_commit(flag_id, doc["updateTime"], outcome, reason, reference, event_id, at))
        after = call(f"{ROOT}/flags/{flag_id}")["fields"]
        ok = value(after.get("_resolved")) is True and value(after.get("_resolutionId")) == event_id
        print(f"{'closed' if ok else 'NOT CONFIRMED'}: {flag_id} ({outcome}) event {event_id}")
        return 0 if ok else 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
