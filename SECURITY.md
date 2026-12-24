# Password-free access

The owner explicitly chose to keep player selection without accounts or passwords.
The versioned Firestore rules validate documents, deny unknown collections, protect
published daily snapshots and game receipts from replacement, and prevent deleting
players or reset backups. They do not authenticate players or administrators.
Someone with the public app configuration can still submit valid-looking scores,
read player data, reset stats, and manage flags. A hidden review URL is not access control.
The remembered player per device (DEVELOPMENT.md), its "Play as" confirm and the
logged-in home only guard against tapping the wrong name; anyone can log out.

Rules in this checkout have no effect until deployed. Check the Firebase console's
Rules tab for the currently deployed policy. No authenticated Firebase session was
used during this work; production deployment is separate:

```
npm ci
npx firebase login
npx firebase deploy --only firestore:rules --project disneytrivia-38ac6
```

Deploy the updated app together with these rules. Old app versions cannot create
new ID-only daily pins under this policy; existing ID-only pins can be upgraded
once, preserving their IDs. Published snapshots remain immutable.

`meta/dailyHistory` (`{days: {date: [ids]}}`, at most 400 days) caches recent daily
pins for picking new days. Days can be added or pruned, never rewritten. It is
only a cache: the app writes it best effort and rebuilds missing days from
`dailies/*`, so the app keeps working, just more slowly, if these rules are not
yet deployed.

`dailyVoids/{date}` (`{at, reason}`, backlog #45) cancels a broken day; the set itself
stays unchanged. The rules accept only today's date (08:00 UTC rollover), only once that
day's set exists, stamped with the server's time, and never an edit or delete. Without
accounts they can't tell an admin from anyone else: someone using the public app
configuration could void today too. That can't change scores, questions or any other day.
Deployed 2026-12-23. Under older rules the app reads "no voided days" and the admin page
says voiding is not available.

Run emulator checks against a demo project, never the production project:

```
npm run test:emulator
```

The admin page downloads a data backup, and each score reset keeps an immutable
pre-reset snapshot. Undo reset restores the latest reset's snapshot, once, and increments the player's
reset revision, invalidating unfinished games from before the restore. Downloaded
backup restore intentionally restores player stats only; daily pins and flags stay
unchanged. Full exports include daily snapshots, flags, homework and game receipts
for archival use. Keep backups private.

Question-flag decisions now use immutable `flags/{id}/resolutions/{event}` records
with reviewer, reason, outcome, timestamp and evidence/fix link. Parent flags cannot
be deleted, and resolving/reopening requires an atomic event plus pointer update.
Legacy resolutions remain readable. Deploy review.html and these rules together;
the old resolve/delete buttons are incompatible with the new retention policy.
Full backups include resolution events. Reviewer names remain self-reported.
The player app's home also reads flags and their resolution events (a player's own
resolved reports, by name, backlog #38) under the same public-read rules; reasons are
shown to players, so write them for the family to read.

`flags/{id}._seenResolutionId` (backlog #48) records "Got it" on a decision. The rules let
anyone set it, but only to the flag's current decision and only while it is resolved; it
hides that notice and nothing else. The owner deployed this rule 2026-12-23. Under older
rules the write is refused and "Got it" holds on that device only.

## GitHub repository settings

The repo is public. Secret scanning ("Secret Protection") and push protection are
**on**, as the owner saw them on the repo's Settings → Code security page on
2026-12-18. His account-level "Push protection for yourself" is on too. That rests on
his look: an agent cannot read it, because the anonymous REST record carries no
`security_and_analysis` block and the secret-scanning endpoints answer 401.
