"""Seasonal theme checks (backlog #40) on the isolated LocalStorageAdapter test site.

The other passes run with ?season=none so their screenshots are the same all
year. This pass forces ?season=christmas and visits every screen at 375x667 and
390x844, then once more under prefers-reduced-motion. LOOK at the screenshots:
the theme is judged by eye (DEVELOPMENT.md -> "Seasonal theme").
"""
from browser_regressions import pick_player

SETTLE_MS = 450

# Animations that would visibly move, judged by their length and not by whether
# they are running at this instant: reduced motion cuts them to 0.01 ms, but on a
# slow machine even those stay "running" until the next frame (CI, 2026-12-22).
MOVING_JS = """document.getAnimations().filter(a => a.effect.getComputedTiming().activeDuration > 1)
  .map(a => a.animationName || a.transitionProperty || 'script')"""


def _shot(page, check, name):
    page.wait_for_timeout(SETTLE_MS)
    check.n += 1
    page.screenshot(path=str(check.out / f"{check.n:02d}-xmas-{name}.png"))


def _answer_right(page):
    idx = page.evaluate("shuffledOpts.findIndex(o => o.originalIndex === 0)")
    page.click(f'#answers-grid .answer-btn[data-idx="{idx}"]')


def _shown(page, sel):
    return page.evaluate(f"(() => {{ const e = document.querySelector('{sel}'); return !!e && getComputedStyle(e).display !== 'none'; }})()")


def _season_pass(browser, root, check, width, height):
    tag = f"{width}x{height}"
    ctx = browser.new_context(viewport={"width": width, "height": height})
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        page.goto(root + "?season=christmas")
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        check.ok(page.evaluate("document.body.classList.contains('season-christmas')"), f"{tag}: ?season=christmas themes the app")
        check.ok(_shown(page, "#snow") and not _shown(page, "#stars"), f"{tag}: snowfall replaces the stars")
        check.ok("merry christmas" in page.inner_text(".magic-kicker").lower(), f"{tag}: kicker reads 'Merry Christmas'")
        check.ok(page.locator(".xmas-garland .bulb").count() >= 6, f"{tag}: string lights drawn on the hero card")
        bottoms = page.evaluate("[...document.querySelectorAll('.user-card')].map(u => u.getBoundingClientRect().bottom)")
        if height == 667:
            check.ok(len(bottoms) > 1 and bottoms[1] <= height, f"{tag}: first two players above the fold in Christmas mode ({bottoms[:2]})")
        moving = page.evaluate(MOVING_JS)
        check.ok(len(moving) > 5, f"{tag}: snow and lights move without reduced motion ({len(moving)} moving)")
        page.mouse.move(0, 0)
        _shot(page, check, f"home-{tag}")
        # Hero card only, larger, for judging the art.
        page.locator(".home-header").screenshot(path=str(check.out / f"{check.n:02d}-xmas-hero-{tag}.png"))
        page.click(".chip-secret summary")
        page.locator(".chip-secret").scroll_into_view_if_needed()
        check.ok("Merry Christmas" in page.inner_text(".chip-secret p"), f"{tag}: Chip wishes a Merry Christmas")
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        _shot(page, check, f"home-bottom-{tag}")
        page.evaluate("window.scrollTo(0, 0)")

        pick_player(page, "Kristen")
        _shot(page, check, f"settings-{tag}")
        page.click("#btn-settings-back")
        page.wait_for_selector("#screen-home:not(.hidden) .user-card")
        page.wait_for_selector("#btn-home-daily:not([disabled])")
        want = page.evaluate("christmasCountdown(new Date(), 'Kristen')")
        got = page.inner_text("#season-countdown") if page.is_visible("#season-countdown") else None
        check.ok(got == want, f"{tag}: countdown under the greeting ({got!r}, want {want!r})")
        if height == 667:
            r = page.evaluate("(() => { const b = document.querySelector('#btn-home-daily').getBoundingClientRect();"
                              " const c = document.querySelector('.user-card').getBoundingClientRect(); return [b.bottom, c.top, c.bottom]; })()")
            check.ok(r[0] <= r[1] and r[2] <= height, f"{tag}: daily button and player card above the fold in Christmas mode ({r})")
        page.mouse.move(0, 0)
        _shot(page, check, f"home-logged-in-{tag}")

        page.click("#btn-home-daily")
        page.wait_for_selector("#screen-game:not(.hidden)")
        check.ok(_shown(page, ".snow-sway-back") and not _shown(page, ".snow-sway-mid") and not _shown(page, ".snow-sway-front"),
                 f"{tag}: game screen keeps only the faint back snow layer")
        _shot(page, check, f"game-{tag}")
        _answer_right(page)
        sparks = page.evaluate("[...document.querySelectorAll('.pixie-spark')].map(s => s.textContent).join('')")
        check.ok(bool(sparks) and set(sparks) <= {"❄", "❅"}, f"{tag}: right-answer sparkle throws snowflakes ({sparks!r})")
        _shot(page, check, f"game-answered-{tag}")
        for _ in range(9):
            page.click("#btn-next")
            _answer_right(page)
        page.click("#btn-next")
        page.wait_for_selector("#screen-results:not(.hidden)")
        check.ok(page.inner_text("#results-pct") == "100%" and _shown(page, ".xmas-burst"), f"{tag}: perfect score adds the snowflake burst")
        _shot(page, check, f"results-{tag}")
        if height == 667:
            page.wait_for_timeout(1900)   # the snowflake burst starts 1.6 s in
            page.screenshot(path=str(check.out / f"{check.n:02d}-xmas-results-burst-{tag}.png"))
        page.locator(".storybook-end").scroll_into_view_if_needed()
        check.ok("Merry Christmas" in page.inner_text(".storybook-end"), f"{tag}: '~ Merry Christmas ~' ends the results page")
        _shot(page, check, f"results-end-{tag}")
        page.click("#btn-review-daily")
        page.wait_for_selector("#screen-daily-review:not(.hidden)")
        _shot(page, check, f"daily-review-{tag}")
        page.click("#btn-daily-review-back")
        page.wait_for_selector("#screen-results:not(.hidden)")
        page.click("#btn-results-leaderboard")
        page.wait_for_selector("#screen-leaderboard:not(.hidden)")
        _shot(page, check, f"leaderboard-{tag}")
        check.ok(not errors, f"{tag}: no page errors in Christmas mode {errors[:3]}")
    finally:
        ctx.close()


def run_season_checks(browser, root, check):
    """root is the plain index.html URL (no query string)."""
    print("Seasonal theme (Christmas)")
    for width, height in ((375, 667), (390, 844)):
        _season_pass(browser, root, check, width, height)

    ctx = browser.new_context(viewport={"width": 375, "height": 667}, reduced_motion="reduce")
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    try:
        page.goto(root + "?season=christmas")
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        page.wait_for_timeout(800)
        moving = page.evaluate(MOVING_JS)
        check.ok(not moving, f"reduced motion: nothing moves in Christmas mode ({len(moving)} moving: {sorted(set(moving))[:5]})")
        check.ok(_shown(page, "#snow") and page.locator(".xmas-garland .bulb").count() >= 6
                 and _shown(page, ".jar-flake"), "reduced motion: snow, lights and jar flakes still shown")
        _shot(page, check, "home-reduced-motion")

        page.goto(root + "?season=none")
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        check.ok(not page.evaluate("document.body.classList.contains('season-christmas')") and not _shown(page, "#snow")
                 and _shown(page, "#stars") and "be our guest" in page.inner_text(".magic-kicker").lower(),
                 "?season=none shows the usual app whatever the date")
        page.goto(root)
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        on = page.evaluate("document.body.classList.contains('season-christmas')")
        want = page.evaluate("activeSeason('') === 'christmas'")
        check.ok(on == want, f"no override: theme follows the device date (on={on})")
    finally:
        ctx.close()
