"""End-to-end smoke test of the app in headless Chromium — WITHOUT touching
live Firestore.

Copies every git-tracked file into a temp directory, switches that copy's
storage.js to LocalStorageAdapter (and asserts the switch took), serves it on
a free localhost port, and drives it with Playwright at a 375x667 (iPhone SE)
viewport. Any request to Firestore is aborted and fails the run, as does any
uncaught page error or console error. The working tree is never modified.

Scenarios: full regular game -> results -> all three leaderboard modes; kill
(reload) mid-game and resume; the phone Back button mid-game opening the exit
sheet; "Start new" committing a leftover checkpoint; kill and resume a daily,
finish it, and open the daily review; the remembered player ("Play as"
confirm, logged-in home, monthly standings, log out); the update-available toast;
the Christmas theme on every screen (browser_season_checks.py; the other passes
run with ?season=none); Large and Larger text sizes (browser_text_size_checks.py);
a day an admin voided (browser_void_checks.py).

Screenshots land in --out (default: a fresh temp dir, printed at the end).
LOOK at them (Read tool) — a clean exit code doesn't prove the layout is right.

Usage (from project root):
    python scripts/visual_check.py [--out DIR] [--headed]
Requires: pip install playwright && python -m playwright install chromium
"""
import argparse
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path

from playwright.sync_api import sync_playwright
from browser_regressions import run_regressions, pick_player as pick_player_on, log_out
from browser_admin_checks import run_admin_checks
from browser_season_checks import run_season_checks
from browser_text_size_checks import run_text_size_checks
from browser_void_checks import run_void_checks

sys.stdout.reconfigure(encoding="utf-8")  # labels can include ✓ etc.; Windows' cp1252 console can't encode them
ROOT = Path(__file__).resolve().parent.parent
FIREBASE_LINE = "const storage = new FirebaseAdapter();"
LOCAL_LINE = "const storage = new LocalStorageAdapter();"
SETTLE_MS = 450  # circle-wipe screen transition is 0.35s
# A hung browser step (e.g. a context close waiting on a stalled request; Playwright
# has no close timeout) must fail the run, not freeze deploy.ps1/CI indefinitely.
# A full run takes a few minutes; this bound is generous for slow CI runners.
WATCHDOG_S = int(os.environ.get("VISUAL_CHECK_WATCHDOG_S", "1200"))
LAST_LABEL = ["(none yet)"]


def ci_error(text: str) -> None:
    """On GitHub, publish a failure as an annotation: anyone can read those, while
    the step log needs a signed-in account. Prints nothing elsewhere."""
    if os.environ.get("GITHUB_ACTIONS") == "true":
        text = text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
        print(f"::error title=visual_check::{text}", flush=True)


def copy_site(dest: Path) -> None:
    files = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    for rel in filter(None, files.decode("utf-8").split("\0")):
        src = ROOT / rel
        if not src.is_file():
            continue  # deleted in the working tree but not yet committed
        (dest / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest / rel)
    # Pick up new, not-yet-committed files too (e.g. a new script the page loads).
    untracked = subprocess.run(["git", "ls-files", "-z", "--others", "--exclude-standard"],
                               cwd=ROOT, capture_output=True, check=True).stdout
    for rel in filter(None, untracked.decode("utf-8").split("\0")):
        if (ROOT / rel).is_file():
            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / rel, dest / rel)
    storage = dest / "storage.js"
    text = storage.read_text(encoding="utf-8")
    text = text.replace(FIREBASE_LINE, LOCAL_LINE)
    if FIREBASE_LINE in text or "new FirebaseAdapter()" in text or LOCAL_LINE not in text:
        sys.exit("ABORT: could not switch the test copy of storage.js to LocalStorageAdapter")
    storage.write_text(text, encoding="utf-8")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Check:
    def __init__(self, page, out: Path):
        self.page, self.out, self.failures, self.n = page, out, [], 0

    def ok(self, cond, label):
        LAST_LABEL[0] = label
        print(("  PASS  " if cond else "  FAIL  ") + label, flush=True)
        if not cond:
            self.failures.append(label)
            ci_error(f"FAIL {label}")

    def shot(self, name):
        self.page.wait_for_timeout(SETTLE_MS)
        self.n += 1
        self.page.screenshot(path=str(self.out / f"{self.n:02d}-{name}.png"))

    def visible(self, sel):
        return self.page.is_visible(sel)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--admin-only", action="store_true", help="Check only the isolated flag-review UI")
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--browser", choices=["chromium","webkit"], default="chromium")
    ap.add_argument("--regressions-only", action="store_true")
    ap.add_argument("--season-only", action="store_true", help="Run only the Christmas theme pass")
    ap.add_argument("--text-size-only", action="store_true", help="Run only the text size pass")
    ap.add_argument("--void-only", action="store_true", help="Run only the voided-day pass")
    args = ap.parse_args()

    site = Path(tempfile.mkdtemp(prefix="disney-visual-site-"))
    out = args.out or Path(tempfile.mkdtemp(prefix="disney-visual-out-"))
    out.mkdir(parents=True, exist_ok=True)
    copy_site(site)
    port = free_port()
    root = f"http://127.0.0.1:{port}/index.html"
    # Every pass but the seasonal one pins the theme off, so screenshots are the
    # same all year (backlog #40); run_season_checks forces it on.
    base = root + "?season=none"
    # Stall flag lives outside the served copy; while it exists the server accepts
    # requests but never answers (simulated stalled wifi, backlog #12).
    stall_flag = site.parent / (site.name + ".stall")
    set_stall = lambda on: stall_flag.touch() if on else stall_flag.unlink(missing_ok=True)
    server = subprocess.Popen([sys.executable, str(Path(__file__).resolve().parent / "stall_server.py"), str(port), str(stall_flag)],
                              cwd=site, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def watchdog():
        print(f"ABORT: browser checks hung for {WATCHDOG_S}s; last completed check: {LAST_LABEL[0]}", flush=True)
        ci_error(f"Hung for {WATCHDOG_S}s; last completed check: {LAST_LABEL[0]}")
        try:
            server.terminate()
        except Exception:
            pass
        os._exit(3)
    timer = threading.Timer(WATCHDOG_S, watchdog)
    timer.daemon = True
    timer.start()
    firestore_hits, errors = [], []
    try:
        time.sleep(1.0)
        with sync_playwright() as p:
            browser = getattr(p,args.browser).launch(headless=not args.headed)
            if args.season_only or args.text_size_only or args.void_only:
                c = Check(None, out)
                if args.season_only:
                    run_season_checks(browser, root, c)
                elif args.void_only:
                    run_void_checks(browser, base, c)
                else:
                    run_text_size_checks(browser, base, c)
                browser.close()
                print(f"Screenshots: {out}")
                return 1 if c.failures else 0
            if args.regressions_only or args.admin_only:
                c = Check(None, out)
                run_admin_checks(browser, base, c)
                if not args.admin_only:
                    run_regressions(browser, base, c, lambda: (server.terminate(), server.wait(timeout=5)), set_stall)
                browser.close()
                print(f"Screenshots: {out}")
                return 1 if c.failures else 0
            ctx = browser.new_context(viewport={"width": 375, "height": 667})

            def guard(route):
                firestore_hits.append(route.request.url)
                route.abort()
            ctx.route("**/firestore.googleapis.com/**", guard)
            page = ctx.new_page()
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on("console", lambda m: m.type == "error" and "fonts.g" not in (m.location or {}).get("url", "")
                    and errors.append(f"console: {m.text}"))
            c = Check(page, out)

            def boot():
                page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
                page.wait_for_timeout(SETTLE_MS)
                # Firestore rejects undefined field values but LocalStorageAdapter's
                # JSON.stringify silently drops them, so check game-log entries the
                # way Firestore would. Hits survive reloads via sessionStorage.
                page.evaluate("""() => {
                  const bad = msg => { const l = JSON.parse(sessionStorage.getItem('vc_badlog') || '[]');
                    l.push(msg); sessionStorage.setItem('vc_badlog', JSON.stringify(l)); };
                  const chk = (e, where) => {
                    if (e == null) { bad(where + ': no entry'); return; }
                    for (const [k, v] of Object.entries(e)) if (v === undefined) bad(where + '.' + k);
                  };
                  const u = storage.updateStats.bind(storage);
                  storage.updateStats = (...a) => { chk(a[8], 'updateStats'); return u(...a); };
                  const r = storage.saveRecentQuestionIds.bind(storage);
                  storage.saveRecentQuestionIds = (...a) => { chk(a[2], 'saveRecentQuestionIds'); return r(...a); };
                }""")

            def pick_player(name):
                pick_player_on(page, name)

            def answer(n):
                for _ in range(n):
                    page.click("#answers-grid .answer-btn >> nth=0")
                    page.click("#btn-next")

            def progress_text():
                return page.inner_text("#game-progress")

            def answered(user):  # LocalStorageAdapter's committed totalAnswered
                return page.evaluate(f"JSON.parse(localStorage.getItem('disney_trivia_v1')).users.{user}.totalAnswered || 0")

            def game_log(user):
                return page.evaluate(f"JSON.parse(localStorage.getItem('disney_trivia_v1')).users.{user}.gameLog || []")

            def checkpoint(user):
                return page.evaluate(f"localStorage.getItem('disney_game_progress_{user}')")

            print("Regular game")
            page.goto(base)
            boot()
            c.shot("home")
            # Backlog #14: at 375x667 the first two players must be fully visible
            # without scrolling (the hero card used to push them below the fold).
            bottom = page.evaluate("() => { const u = document.querySelectorAll('.user-card'); "
                                   "return u.length > 1 ? u[1].getBoundingClientRect().bottom : 1e9; }")
            c.ok(bottom <= 667, f"first two players visible above the fold at 375x667 (bottom {bottom:.0f}px)")
            # Informational: Safari's toolbars leave ~548px on a 667px-tall phone.
            for h in (647, 548):
                page.set_viewport_size({"width": 375, "height": h})
                page.wait_for_timeout(200)
                b = page.evaluate("() => [...document.querySelectorAll('.user-card')].map(u => Math.round(u.getBoundingClientRect().bottom))")
                print(f"  INFO  375x{h}: player card bottoms {b[:2]}")
            page.set_viewport_size({"width": 375, "height": 667})

            print("Remembered player")
            device_user = lambda: page.evaluate("localStorage.getItem('disney_device_user')")
            back_home = lambda: (page.click("#btn-settings-back"), page.wait_for_selector("#screen-home:not(.hidden) .user-card"))
            cards = lambda: page.locator(".user-card").count()
            standings = lambda: page.locator("#standings-body .daily-cmp-row").count()
            players = page.evaluate("Object.keys(JSON.parse(localStorage.getItem('disney_trivia_v1')).users).length")
            c.ok(not c.visible("#home-greeting") and c.visible("#players-label") and c.visible("#btn-show-add-user")
                 and not c.visible("#btn-logout") and cards() == players,
                 f"new device: 'Who's playing?' picker with all {players} players and Add Player")
            c.ok(c.visible("#standings-card") and standings() == players, "monthly standings list every player")
            c.ok("pts" not in page.locator(".user-card").first.inner_text(), "picker cards are name-only (stats moved to standings)")
            page.locator(".user-card", has_text="Kristen").first.click()
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            c.ok(page.inner_text("#confirm-title") == "Play as Kristen?", "first pick asks 'Play as Kristen?'")
            c.shot("play-as-confirm")
            page.click("#confirm-cancel")
            page.wait_for_timeout(200)
            c.ok(c.visible("#screen-home") and device_user() is None, "Cancel stays home and remembers nobody")
            page.locator(".user-card", has_text="Kristen").first.click()
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-settings:not(.hidden)")
            c.ok(device_user() == "kristen", "confirming remembers Kristen on this device")
            page.reload()
            boot()
            c.ok(c.visible("#home-greeting") and page.inner_text("#greeting-name") == "Kristen",
                 "reopening greets Kristen")
            c.ok(cards() == 1 and not c.visible("#players-label") and not c.visible("#btn-show-add-user")
                 and c.visible("#btn-logout"), "logged in: only Kristen's card, a Log out link, no picker or Add Player")
            c.ok(standings() == players and page.locator("#standings-body .standings-me").count() == 1,
                 "standings still show everyone, Kristen highlighted")
            c.ok("hidden" in (page.get_attribute("#btn-shuffle-homework", "class") or ""),
                 "being remembered does not unlock Kristen's shuffle before she taps in")
            bottom = page.evaluate("document.querySelector('.user-card').getBoundingClientRect().bottom")
            c.ok(bottom <= 667, f"logged-in card visible above the fold at 375x667 (bottom {bottom:.0f}px)")
            # Backlog #33: one-tap daily under the greeting, above the card.
            dtop, dbottom = page.evaluate("(() => { const r = document.querySelector('#btn-home-daily').getBoundingClientRect(); return [r.top, r.bottom]; })()")
            ctop = page.evaluate("document.querySelector('.user-card').getBoundingClientRect().top")
            c.ok(c.visible("#btn-home-daily") and "Play today's challenge" in page.inner_text("#btn-home-daily")
                 and dbottom <= ctop and dbottom <= 667,
                 f"logged-in home: 'Play today's challenge' above the card and the fold (bottom {dbottom:.0f}px)")
            c.ok("More games" in page.inner_text(".user-card"), "the card is relabelled 'More games & practice'")
            page.mouse.move(0, 0)  # no :hover border on a card in the screenshot
            c.shot("home-logged-in")
            # Backlog #38: Kristen's newly resolved reports show once on home. First
            # run (no seen key): the 30-day-old one counts as seen; reopened and
            # Cara's never show.
            page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('disney_trivia_v1'));
              const base = {questionId: 1, correctAnswer: 'A', allAnswers: ['A', 'B', 'C', 'D'],
                difficulty: 'easy', category: 'movies', comment: null, timestamp: 't'};
              const ev = (outcome, reason, daysAgo) => ({at: new Date(Date.now() - daysAgo * 864e5).toISOString(),
                reviewer: 'Milo', outcome, reason, reference: ''});
              const flag = (id, who, q, resolved, event) => ({...base, _id: id, reportedBy: who, questionText: q,
                _resolved: resolved, _resolutionId: 'e-' + id, resolutions: {['e-' + id]: event}});
              d.flags = [
                flag('fix', 'Kristen', 'In which year did <b>Fantasia</b> premiere?', true,
                     ev('fixed', 'The year was wrong in the answer; corrected to 1940.', 1)),
                flag('ok', 'Kristen', 'Who voices the Genie in Aladdin (1992)?', true,
                     ev('accepted', 'Robin Williams is right; the sequel recast does not change it.', 2)),
                flag('old', 'Kristen', 'An old report?', true, ev('fixed', 'Old fix.', 30)),
                flag('re', 'Kristen', 'A reopened report?', false, ev('reopened', 'Again.', 1)),
                flag('cara', 'Cara', "Cara's report?", true, ev('fixed', 'Fixed.', 1))];
              localStorage.setItem('disney_trivia_v1', JSON.stringify(d));
              localStorage.removeItem('disney_flag_seen_kristen'); }""")
            notices = lambda: page.locator("#flag-notices .flag-notice").all_inner_texts()
            page.reload()
            boot()
            page.wait_for_selector("#flag-notices .flag-notice")
            n = notices()
            c.ok(len(n) == 2 and "Thanks, Kristen! We fixed the question you reported" in n[0]
                 and "<b>Fantasia</b>" in n[0] and "corrected to 1940" in n[0]
                 and "checked the question you reported and it stands" in n[1] and "Robin Williams" in n[1],
                 f"home shows Kristen's two new decisions, newest first, fixed then 'it stands' ({len(n)} cards)")
            c.ok(page.locator("#flag-notices b").count() == 0, "reported question text is escaped, not markup")
            c.ok(page.evaluate("JSON.parse(localStorage.getItem('disney_flag_seen_kristen'))") == ["e-old"],
                 "first run marks only the 30-day-old decision as seen")
            dbottom = page.evaluate("document.querySelector('#btn-home-daily').getBoundingClientRect().bottom")
            cbottom = page.evaluate("document.querySelector('.user-card').getBoundingClientRect().bottom")
            c.ok(dbottom <= 667 and cbottom <= 667, f"notices sit below; daily button and card stay above the fold ({cbottom:.0f}px)")
            page.locator("#flag-notices").scroll_into_view_if_needed()
            page.mouse.move(0, 0)
            c.shot("home-flag-notices")
            page.click("#flag-notices .flag-notice-ok >> nth=0")
            c.ok(len(notices()) == 1 and "it stands" in notices()[0], "'Got it' removes that card only")
            page.reload()
            boot()
            page.wait_for_selector("#flag-notices .flag-notice")
            c.ok(len(notices()) == 1 and "it stands" in notices()[0], "the dismissed card stays gone after reload")
            page.click("#flag-notices .flag-notice-ok")
            c.ok(not c.visible("#flag-notices"), "dismissing the last card hides the notice area")
            page.reload()
            boot()
            page.wait_for_timeout(400)
            c.ok(len(notices()) == 0 and not c.visible("#flag-notices"), "no notices after both are dismissed and reloaded")
            # Backlog #48: "Got it" is also on the server, so a device that lost its list stays quiet.
            page.evaluate("localStorage.removeItem('disney_flag_seen_kristen')")
            page.reload()
            boot()
            page.wait_for_timeout(400)
            c.ok(len(notices()) == 0, "dismissed notices stay gone when the device forgets its seen list")
            sent = page.evaluate("JSON.parse(localStorage.getItem('disney_trivia_v1')).flags.filter(f => f._seenResolutionId).map(f => f._id).sort()")
            c.ok(sent == ["fix", "ok", "old"], f"only Kristen's seen decisions are marked on the server ({sent})")
            page.evaluate("() => { storage._realUsers = storage.getUsers; storage.getUsers = () => new Promise(() => {}); }")
            page.evaluate("() => { renderHome(); }")
            page.wait_for_timeout(200)
            c.ok(c.visible("#btn-home-daily") and page.is_disabled("#btn-home-daily")
                 and "Loading" in page.inner_text("#btn-home-daily"),
                 "while the list loads the daily button shows, disabled, 'Loading…'")
            page.evaluate("() => { storage.getUsers = storage._realUsers; }")
            page.evaluate("() => { renderHome(); }")
            page.wait_for_selector("#btn-home-daily:not([disabled])")
            page.click("#btn-home-daily")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(progress_text().startswith("Q 1 of 10") and c.visible("#practice-indicator") is False,
                 "one tap on home starts today's daily at Q1")
            page.click("#btn-exit-game")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-home:not(.hidden) .user-card")
            page.locator("#standings-card").scroll_into_view_if_needed()
            c.shot("home-standings")
            page.click("#btn-standings-leaderboard")
            page.wait_for_selector("#screen-leaderboard:not(.hidden)")
            c.ok(page.get_attribute('#lb-mode-group .pill[data-mode="month"]', "aria-pressed") == "true",
                 "'Full leaderboard' opens the This Month view")
            page.click("#btn-leaderboard-back")
            page.wait_for_selector("#screen-home:not(.hidden) .user-card")
            page.click(".user-card")
            page.wait_for_selector("#screen-settings:not(.hidden)")
            c.ok(not c.visible("#confirm-overlay"), "logged-in player goes straight in (no confirm)")
            back_home()
            if c.visible("#homework-card"):
                c.ok(c.visible("#btn-shuffle-homework"), "Kristen's shuffle shows once she has tapped in")
            page.click("#btn-logout")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            c.ok(page.inner_text("#confirm-title") == "Log out Kristen?", "Log out asks 'Log out Kristen?'")
            c.shot("logout-confirm")
            page.click("#confirm-cancel")  # "Stay"
            page.wait_for_timeout(200)
            c.ok(device_user() == "kristen" and c.visible("#btn-logout"), "'Stay' keeps Kristen logged in")
            log_out(page)
            c.ok(device_user() is None and cards() == players and not c.visible("#home-greeting")
                 and c.visible("#btn-show-add-user"), "logging out forgets Kristen and shows the full picker")
            c.ok(not c.visible("#btn-shuffle-homework"), "logging out hides Kristen's shuffle")
            page.evaluate("localStorage.setItem('disney_device_user', 'no-such-player')")
            page.reload()
            boot()
            c.ok(not c.visible("#home-greeting") and c.visible("#players-label") and cards() == players,
                 "a remembered id that is no longer a player falls back to the picker")

            pick_player("Kristen")
            c.ok(not c.visible("#confirm-overlay"), "no resume prompt with no checkpoint")
            c.shot("settings")
            page.click("#btn-start-game")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.shot("game")
            page.click("#answers-grid .answer-btn >> nth=0")
            c.shot("game-answered")
            page.click("#btn-next")
            answer(9)
            page.wait_for_selector("#screen-results:not(.hidden)")
            c.ok(True, "finished a 10-question game")
            c.shot("results")
            c.ok(checkpoint("kristen") is None, "checkpoint cleared after a saved game")
            c.ok(answered("kristen") == 10, "finished game committed exactly 10 answers")

            print("Leaderboard")
            page.click("#btn-results-leaderboard")
            page.wait_for_selector("#screen-leaderboard:not(.hidden)")
            for mode in ["lifetime", "month", "lastmonth"]:
                page.click(f'#lb-mode-group .pill[data-mode="{mode}"]')
                page.wait_for_timeout(200)
                c.ok(page.locator("#leaderboard-list > *").count() > 0 or c.visible("#leaderboard-empty"),
                     f"leaderboard renders ({mode})")
                c.shot(f"leaderboard-{mode}")
            page.go_back()
            page.wait_for_selector("#screen-home:not(.hidden)")
            c.ok(True, "Back from leaderboard returns home")

            print("Kill mid-game and resume")
            pick_player("Kristen")
            page.click("#btn-start-game")
            page.wait_for_selector("#screen-game:not(.hidden)")
            answer(2)
            c.ok(progress_text().startswith("Q 3 "), "on Q3 before reload")
            score_before = page.inner_text("#game-score-display")
            page.reload()
            boot()
            page.wait_for_timeout(300)
            c.ok(page.evaluate("(history.state && history.state.depth) || 0") == 0,
                 "reload from a depth-1 screen collapses history back to home")
            pick_player("Kristen")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            c.ok("2 of 10" in page.inner_text("#confirm-message"), "resume prompt shows 2 of 10")
            c.shot("resume-prompt")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(progress_text().startswith("Q 3 "), "resumed at Q3")
            c.ok(page.inner_text("#game-score-display") == score_before, f"score restored ({score_before})")

            print("Back button mid-game")
            page.go_back()
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            c.ok("Leave this game" in page.inner_text("#confirm-title"), "Back mid-game opens the exit sheet")
            c.shot("exit-sheet")
            page.click("#confirm-cancel")
            page.wait_for_timeout(200)
            c.ok(c.visible("#screen-game") and not c.visible("#confirm-overlay"), "Keep playing stays in the game")
            page.go_back()
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            c.ok(c.visible("#screen-game"), "Escape dismisses the exit sheet")
            before = answered("kristen")
            page.click("#btn-exit-game")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-home:not(.hidden)")
            c.ok(checkpoint("kristen") is None, "Exit commits and clears the checkpoint")
            c.ok(answered("kristen") == before + 2, "Exit after 2 answers commits exactly 2")

            print("Start new with a leftover checkpoint")
            pick_player("Kristen")
            page.click("#btn-start-game")
            page.wait_for_selector("#screen-game:not(.hidden)")
            answer(1)
            page.reload()
            boot()
            pick_player("Kristen")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-cancel")  # "Not now"
            page.wait_for_timeout(200)
            c.ok(checkpoint("kristen") is not None, "'Not now' keeps the checkpoint")
            before = answered("kristen")
            page.click("#btn-start-game")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            c.ok(page.inner_text("#confirm-cancel") == "Start new", "starting a game offers 'Start new'")
            page.click("#confirm-cancel")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(progress_text().startswith("Q 1 "), "'Start new' starts a fresh game")
            c.ok(answered("kristen") == before + 1, "'Start new' commits the 1 leftover answer exactly once")
            page.click("#btn-exit-game")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-home:not(.hidden)")
            c.ok(answered("kristen") == before + 1, "exiting with 0 answers commits nothing")

            print("Failed save is kept and offered again")
            pick_player("Kristen")
            page.click("#btn-start-game")
            page.wait_for_selector("#screen-game:not(.hidden)")
            answer(9)
            before = answered("kristen")
            page.evaluate("() => { storage.updateStats = () => Promise.reject(new Error('offline')); }")
            answer(1)
            page.wait_for_selector("#screen-results:not(.hidden)")
            c.ok(c.visible("#save-warning"), "results show the save warning")
            c.shot("results-save-failed")
            c.ok(checkpoint("kristen") is not None, "failed save keeps the checkpoint")
            c.ok(answered("kristen") == before, "failed save committed nothing")
            page.reload()  # restores the real updateStats
            boot()
            page.wait_for_function("document.getElementById('sync-status').textContent.includes('Saved Kristen')")
            c.ok(answered("kristen") == before + 10, "reopening the app saves the finished game by itself (no taps)")
            c.ok(checkpoint("kristen") is None, "checkpoint cleared after the automatic save")
            c.shot("auto-saved-note")
            pick_player("Kristen")
            page.wait_for_timeout(300)
            c.ok(not c.visible("#confirm-overlay:not(.hidden)"), "no unsaved-game prompt once it saved itself")
            page.click("#btn-settings-back")
            page.wait_for_selector("#screen-home:not(.hidden)")

            print("Daily: exit, kill, resume, finish, review")
            pick_player("Cara")
            page.click("#btn-daily-challenge")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(not c.visible("#family-reveal"), "no family row on Q1 before answering")
            answer(2)
            page.click("#btn-exit-game")
            page.wait_for_selector("#confirm-overlay:not(.hidden)")
            page.click("#confirm-ok")
            page.wait_for_selector("#screen-home:not(.hidden)")
            page.wait_for_timeout(300)  # best-effort log write is fire-and-forget
            pick_player("Cara")
            page.click("#btn-daily-challenge")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(progress_text().startswith("Q 3 of 10"), "daily resumed at Q3 after Exit")
            answer(1)
            # Backlog #34: Kristen has already played today (seeded); Cara's results
            # rank her against that, from the list loaded on home. Backlog #36: her
            # answers are seeded too, right on Q4 and a long wrong pick on Q5.
            page.evaluate("""() => { const d = JSON.parse(localStorage.getItem('disney_trivia_v1'));
              const qs = d.dailies[todayKey()].questions;
              const ans = qs.map((q, i) => ({questionId: q.id, correct: i !== 4,
                selectedText: i === 4 ? 'A very long wrong answer for the chip' : q.answers[0]}));
              Object.assign(d.users.kristen, {lastDailyDate: todayKey(), lastDailyScore: 9, lastDailyPoints: 5000,
                lastDailyAnswers: ans});
              localStorage.setItem('disney_trivia_v1', JSON.stringify(d)); }""")
            page.reload()
            boot()
            c.ok("Resume today's challenge (3/10)" in page.inner_text("#btn-home-daily"),
                 "home's daily button shows Resume (3/10)")
            c.shot("home-daily-resume")
            pick_player("Cara")
            c.ok("3/10" in page.inner_text("#btn-daily-challenge"), "settings shows Resume Daily (3/10)")
            c.shot("daily-resume-button")
            page.click("#btn-daily-challenge")
            page.wait_for_selector("#screen-game:not(.hidden)")
            c.ok(progress_text().startswith("Q 4 of 10"), "daily resumed at Q4")
            c.ok(not c.visible("#family-reveal"), "family row hidden before answering")
            page.click("#answers-grid .answer-btn >> nth=0")
            chips = page.locator("#family-reveal .dr-chip").all_inner_texts()
            c.ok(c.visible("#family-reveal") and len(chips) == 1 and "Kristen ✓" in chips[0],
                 f"family row shows Kristen's ✓ after answering ({chips})")
            page.click("#btn-next")
            page.click("#answers-grid .answer-btn >> nth=0")
            chips = page.locator("#family-reveal .dr-chip").all_inner_texts()
            c.ok(len(chips) == 1 and chips[0].endswith("Kristen ✗ A very long wrong answe…"),
                 f"family row shows Kristen's truncated wrong pick ({chips})")
            nb = page.evaluate("document.getElementById('btn-next').getBoundingClientRect().bottom")
            c.ok(nb <= 667, f"Next stays inside the viewport with the family row shown (bottom {nb:.0f}px)")
            c.shot("daily-family-reveal")
            page.click("#btn-next")
            answer(4)
            # The post-save refresh failing (flaky wifi) must not report a failed
            # save, and must not leave the finished daily replayable.
            page.evaluate("() => { window._realGetUsers = storage.getUsers; storage.getUsers = () => Promise.reject(new Error('timeout')); }")
            answer(1)
            page.wait_for_selector("#screen-results:not(.hidden)")
            c.ok(not c.visible("#save-warning"), "refresh timeout after a landed save shows no warning")
            c.ok(answered("cara") == 10, "daily committed exactly 10")
            c.shot("daily-results")
            pts = page.evaluate("gameState.pointsEarned")
            others = page.evaluate("_lastUsers.filter(u => u.id !== 'cara' && u.id !== 'kristen').length")
            head = page.inner_text("#results-placement-headline")
            want = f"🥈 2nd {'so far ' if others else ''}today · {5000 - pts:,} pts behind Kristen"
            c.ok(c.visible("#results-placement") and head == want, f"results headline '{head}' (want '{want}')")
            rows = page.locator("#results-placement-body .daily-cmp-row").all_inner_texts()
            c.ok(len(rows) == 2 and "Kristen" in rows[0] and "(you)" not in rows[0] and "Cara (you)" in rows[1]
                 and page.locator("#results-placement-body .standings-me").count() == 1,
                 f"Kristen first, Cara second marked '(you)' ({rows})")
            title = page.inner_text("#results-title")
            c.ok(title not in ("Keep Practicing!", "Keep Trying!") and title, f"kinder results title ({title})")
            page.locator("#results-placement").scroll_into_view_if_needed()
            c.shot("daily-results-placement")
            page.click("#btn-play-again")
            page.wait_for_selector("#screen-settings:not(.hidden)")
            c.ok("Review" in page.inner_text("#btn-daily-challenge"), "finished daily is replay-blocked despite the refresh timeout")
            page.evaluate("() => { storage.getUsers = window._realGetUsers; }")
            page.click("#btn-daily-challenge")
            page.wait_for_selector("#screen-daily-review:not(.hidden)")
            page.wait_for_timeout(500)
            c.ok(page.locator("#daily-review-list > *").count() >= 10, "daily review lists the 10 questions")
            c.shot("daily-review")
            page.go_back()
            page.wait_for_selector("#screen-settings:not(.hidden)")
            c.ok(True, "Back from daily review returns to settings")

            print("Game log")
            kl = [(e["mode"], e["status"], e["answered"], e["resumed"]) for e in game_log("kristen")]
            c.ok(kl == [("regular", "complete", 10, True), ("regular", "abandoned", 1, True),
                        ("regular", "exited", 2, True), ("regular", "complete", 10, False)],
                 f"Kristen's log, newest first: Save it / Start new / Exit / finished (got {kl})")
            cl = game_log("cara")
            c.ok([(e["mode"], e["status"], e["answered"]) for e in cl] == [("daily", "complete", 10), ("daily", "exited", 2)],
                 f"Cara's log: daily complete, then the earlier daily exit (got {[(e['mode'], e['status'], e['answered']) for e in cl]})")
            c.ok(bool(cl) and cl[0].get("firstDaily") is True and cl[0]["resumed"] is True
                 and len(cl[0]["questionIds"]) == 10 and cl[0]["correct"] <= 10,
                 "daily entry: firstDaily, resumed, 10 question ids")
            c.ok(all(e["device"] and e["platform"] and e["v"] and e["day"] for e in game_log("kristen") + cl),
                 "every entry has device, platform, version and day")
            c.ok(len({e["device"] for e in game_log("kristen") + cl}) == 1, "one device tag across the session")
            badlog = page.evaluate("JSON.parse(sessionStorage.getItem('vc_badlog') || '[]')")
            c.ok(not badlog, f"no undefined/missing game-log fields (Firestore-safe) {badlog}")

            print("Update toast")
            page.click("#btn-settings-back")
            page.wait_for_selector("#screen-home:not(.hidden)")
            page.wait_for_selector("#btn-home-daily:not([disabled])")
            c.ok("Played today" in page.inner_text("#btn-home-daily"),
                 "after finishing, home shows 'Played today · Review answers' without a reload")
            c.shot("home-daily-played")
            page.click("#btn-home-daily")
            page.wait_for_selector("#screen-daily-review:not(.hidden)")
            page.click("#btn-daily-review-back")
            page.wait_for_selector("#screen-home:not(.hidden) .user-card")
            c.ok(True, "home's 'Review answers' opens the review and Back returns home")
            idx = site / "index.html"
            orig = idx.read_text(encoding="utf-8")
            try:
                idx.write_text(orig.replace("bootstrap.js?v=", "bootstrap.js?v=999-"), encoding="utf-8")
                page.evaluate("_lastUpdateCheck = 0; checkForUpdate()")
                page.wait_for_selector("#update-toast:not(.hidden)", timeout=5000)
                c.ok(True, "update toast appears for a new build")
                c.shot("update-toast")
            finally:
                idx.write_text(orig, encoding="utf-8")

            run_admin_checks(browser, base, c)
            run_void_checks(browser, base, c)
            run_season_checks(browser, root, c)
            run_text_size_checks(browser, base, c)
            run_regressions(browser, base, c, lambda: (server.terminate(), server.wait(timeout=5)), set_stall)
            browser.close()
    finally:
        timer.cancel()
        server.terminate()
        shutil.rmtree(site, ignore_errors=True)

    print()
    c.ok(not firestore_hits, f"no Firestore requests ({len(firestore_hits)} blocked)")
    c.ok(not errors, "no page/console errors" + ("".join("\n        " + e for e in errors[:10]) if errors else ""))
    print(f"\nScreenshots: {out}")
    if c.failures:
        print(f"{len(c.failures)} check(s) FAILED")
        return 1
    print("All checks passed")
    return 0


if __name__ == "__main__":
    try:
        code = main()
    except Exception:
        ci_error(f"Crashed after check: {LAST_LABEL[0]}\n{traceback.format_exc()[-2500:]}")
        raise
    sys.exit(code)
