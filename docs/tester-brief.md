# Outside play-testers

Owner's AI testers (Muse and others) play the live app and the owner pastes their reports
into a Claude session. History of past reports: IMPROVEMENT_BACKLOG.md #28-#32, #42.

## When a report is pasted (Claude)

1. **Save it first**, verbatim, before any checking: `private/testers/<YYYY-MM-DD>-<app version>-report.md`
   (name the tester at the top). A `/clear` must never lose it (2026-12-11 it did, and he had to paste it again).
   `private/` is git-ignored: this repo is public, and a report can hold names, devices or remarks about
   people. Only the checked findings go into tracked files (backlog, audit/runs notes), without those.
2. Check every claim against code, the bank or live data (read-only) before acting. Scoring
   claims: decode the player's `gameLog` question IDs against the bank first.
3. Fix what's real and deploy, as usual.
4. **End with the reply note**, without being asked: save it as
   `private/testers/<YYYY-MM-DD>-<app version>-reply.md` and show it to him to paste back.
   Say per point what was fixed, what was wrong and why, and which brief rule below
   would have prevented each wrong point. Add a rule below if a new kind of mistake shows up.

## The brief (he gives this to the tester before each run)

> You're play-testing a Disney trivia web app: https://milo9.github.io/dsny-trivia/
> Report format, every time:
> - Start with the app version (bottom of the home screen), browser, viewport size and time zone.
> - Quote screen text exactly, in quotes. If you're paraphrasing or inferring, say so.
> - For any question you comment on, paste the full stored line from the app's
>   `questions/q-0NN.json` file, with the file name. Do this even for "looks fine" results.
> - For any scoring claim ("points don't add up"), attach a screenshot of the results screen
>   and list each question's difficulty badge as shown. Easy, Medium and Hard score differently.
> - Set your browser to a real local time zone; the daily question changes at local midnight.
> - Don't suggest adding a film title to a question if the answer is a character or detail
>   from that film's name: it gives the answer away.
> - Category rules are deliberate: Pixar films are `pixar`; a character question is
>   `characters`; changeable park/cruise facts carry a date. Check before reporting a category as wrong.
> - Mark each point: bug, wrong fact, or opinion.

Known past mistakes the brief covers: invented scores and questions (v1.75), a UTC browser
read as a "reset clock" bug, misread difficulty badges (v1.85, again 12-19), invented option
text (v1.80 re-check), title-adding fixes that leak answers (v1.80).
