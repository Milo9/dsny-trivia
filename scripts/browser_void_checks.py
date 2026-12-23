"""A day an admin voided (backlog #45), on the isolated LocalStorageAdapter site."""
from browser_regressions import confirm_player

SEED = """({streak, voided}) => {
  const d = JSON.parse(localStorage.getItem('disney_trivia_v1'));
  Object.assign(d.users.kristen, {dailyStreak: streak, lastDailyDate: streak ? dayKey(1) : null,
    completedDailyDates: streak ? [dayKey(1)] : []});
  d.dailyVoids = voided ? {[todayKey()]: {at: new Date().toISOString(), reason: 'Bad set.'}} : {};
  localStorage.setItem('disney_trivia_v1', JSON.stringify(d));
}"""
TOTAL = "JSON.parse(localStorage.getItem('disney_trivia_v1')).users.kristen.totalPoints || 0"


def run_void_checks(browser, base, check):
    ctx = browser.new_context(viewport={"width": 375, "height": 667}, service_workers="block")
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    home = lambda: page.wait_for_selector("#screen-home:not(.hidden) .user-card")
    cancelled = "Today's challenge was cancelled"

    def answer(n):
        for _ in range(n):
            page.click("#answers-grid .answer-btn:not(:disabled) >> nth=0")
            page.click("#btn-next")

    page.goto(base)
    home()
    page.locator(".user-card", has_text="Kristen").first.click()
    confirm_player(page)
    page.evaluate(SEED, {"streak": 4, "voided": False})
    page.reload()
    home()

    # Voided after home was drawn: the tap finds out, and never starts the game.
    page.evaluate(SEED, {"streak": 4, "voided": True})
    page.click("#btn-home-daily")
    page.wait_for_function("document.getElementById('btn-home-daily').textContent.includes('cancelled')")
    page.wait_for_timeout(300)
    check.ok(page.is_visible("#screen-home") and page.is_disabled("#btn-home-daily"),
             "a day voided after home loaded does not start, and the button turns off")
    page.reload()
    home()
    check.ok(page.inner_text("#btn-home-daily") == cancelled and page.is_disabled("#btn-home-daily")
             and "4 day streak is safe" in page.inner_text("#home-daily-streak"),
             "home says today's challenge was cancelled and the streak is safe")
    page.wait_for_timeout(700)
    page.screenshot(path=str(check.out / "void-home.png"))
    page.click(".user-card")
    page.wait_for_selector("#screen-settings:not(.hidden)")
    check.ok(page.inner_text("#btn-daily-challenge") == cancelled and page.is_disabled("#btn-daily-challenge")
             and "4 day streak is safe" in page.inner_text("#daily-status"), "the setup screen says the same")
    page.locator("#btn-daily-challenge").scroll_into_view_if_needed()
    page.wait_for_timeout(700)
    page.screenshot(path=str(check.out / "void-settings.png"))

    # Voided in the middle of a game: finishing it scores nothing and says why.
    page.evaluate(SEED, {"streak": 4, "voided": False})
    page.reload()
    home()
    page.click("#btn-home-daily")
    page.wait_for_selector("#screen-game:not(.hidden)")
    answer(9)
    before = page.evaluate(TOTAL)
    page.evaluate(SEED, {"streak": 4, "voided": True})
    answer(1)
    page.wait_for_function("document.getElementById('save-status').textContent.includes('cancelled')")
    check.ok(page.evaluate(TOTAL) == before and "+0 pts" in page.inner_text("#results-points-display")
             and not page.is_visible("#btn-retry-save"), "a game finished after the void earns nothing and explains itself")
    page.wait_for_timeout(700)
    page.screenshot(path=str(check.out / "void-results.png"))

    # Finished before the void but not saved yet (no signal): it still counts.
    page.evaluate(SEED, {"streak": 4, "voided": False})
    page.goto(base)
    home()
    page.click("#btn-home-daily")
    page.wait_for_selector("#screen-game:not(.hidden)")
    page.evaluate("() => { storage.updateStats = async () => { throw new Error('No signal.'); }; }")
    answer(10)
    page.wait_for_function("document.getElementById('save-status').textContent.includes('Not saved yet')")
    page.wait_for_timeout(20)   # the void is strictly later than the last answer
    page.evaluate(SEED, {"streak": 4, "voided": True})
    page.goto(base)
    home()
    page.wait_for_function(f"({TOTAL}) > {before}")
    check.ok(page.evaluate("JSON.parse(localStorage.getItem('disney_trivia_v1')).users.kristen.dailyStreak") == 2,
             "a game finished before the void still saves its points and streak afterwards")
    page.reload()
    home()
    check.ok("Played today" in page.inner_text("#btn-home-daily"), "a player who finished keeps the review button")
    check.ok(not errors, f"voided-day checks raise no page errors ({errors})")
    ctx.close()
