"""Text size checks (backlog #39) on the isolated LocalStorageAdapter test site.

Normal must leave the app exactly as it was (no zoom at all). Large and Larger
are checked at 375x667: home, a full daily (question, four answers and Next all
reachable, nothing covered or pushed off the side), results and the daily
review. LOOK at the screenshots: clipping and crowding are judged by eye too.
"""
from browser_regressions import pick_player

SETTLE_MS = 400
SIZES = (("1.15", "Large"), ("1.3", "Larger"))

# Each listed element, scrolled to the middle of the screen, is the topmost thing
# at its centre (not under the pinned Next bar or anything else) and fits the width.
_REACHABLE = """sels => sels.flatMap(sel => [...document.querySelectorAll(sel)]).filter(e => e.offsetParent).map(e => {
  e.scrollIntoView({block: 'center'});
  const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return {id: e.id || e.className, top: !!hit && (hit === e || e.contains(hit)),
          fits: r.left >= -1 && r.right <= innerWidth + 1};
})"""
# Text that spills out of a box that hides overflow (clipped), anywhere on the screen.
_CLIPPED = """screen => [...document.querySelectorAll(screen + ' *')].filter(e => {
  if (!e.offsetParent || e.closest('[aria-hidden="true"]') || e.closest('svg')) return false;
  const cs = getComputedStyle(e);
  if (cs.textOverflow === 'ellipsis') return false;
  const hides = v => v === 'hidden' || v === 'clip';
  return (hides(cs.overflowX) && e.scrollWidth > e.clientWidth + 1)
      || (hides(cs.overflowY) && e.scrollHeight > e.clientHeight + 1);
}).map(e => e.id || e.className)"""


def _shot(page, check, name):
    page.wait_for_timeout(SETTLE_MS)
    check.n += 1
    page.screenshot(path=str(check.out / f"{check.n:02d}-ts-{name}.png"))


def _no_side_scroll(page):
    return page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")


def _settle(page):
    # The screen wipe animates clip-path, which also blocks hit-testing; wait
    # for every running animation in the app (not the endless background ones).
    page.wait_for_function("document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('#app, #confirm-overlay')"
                           " && a.effect.getTiming().iterations !== Infinity).length === 0", timeout=5000)


def _game_ok(page, check, tag, q):
    _settle(page)
    before = page.evaluate(_REACHABLE, ["#question-text", "#answers-grid .answer-btn"])
    bad = [r for r in before if not (r["top"] and r["fits"])]
    check.ok(len(before) == 5 and not bad, f"{tag} Q{q}: question and four answers reachable, uncovered ({bad})")
    page.click("#answers-grid .answer-btn >> nth=0")
    _settle(page)
    after = page.evaluate(_REACHABLE, ["#answers-grid .answer-btn", "#feedback-msg"])
    bad = [r for r in after if not (r["top"] and r["fits"])]
    nb = page.evaluate("(() => { const r = document.getElementById('btn-next').getBoundingClientRect(); return [r.top, r.bottom]; })()")
    check.ok(not bad and nb[0] >= 0 and nb[1] <= 667, f"{tag} Q{q}: after answering, Next on screen {nb} and nothing covered ({bad})")


def _size_pass(browser, base, check, size, label, home_clipped_normal):
    tag = label.lower()
    ctx = browser.new_context(viewport={"width": 375, "height": 667})
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        page.goto(base)
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        page.locator(f'.ts-btn[data-size="{size}"]').click()
        page.reload()
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        zoom = page.evaluate("getComputedStyle(document.getElementById('app')).zoom")
        pressed = page.get_attribute(f'.ts-btn[data-size="{size}"]', "aria-pressed")
        check.ok(zoom == size and pressed == "true", f"{label}: survives a reload (zoom {zoom}, pressed {pressed})")
        check.ok(page.evaluate("getComputedStyle(document.getElementById('stars')).zoom") == "1",
                 f"{label}: the starry background does not zoom")
        check.ok(_no_side_scroll(page), f"{label}: home has no sideways scroll")
        page.mouse.move(0, 0)
        _shot(page, check, f"home-{tag}")
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        _shot(page, check, f"home-bottom-{tag}")
        # Some clipping is by design (the ticket stub on player cards), so only
        # what Normal does not already clip counts.
        new = [e for e in page.evaluate(_CLIPPED, "#screen-home") if e not in home_clipped_normal]
        check.ok(not new, f"{label}: no newly clipped text on home {new}")

        pick_player(page, "Kristen")
        page.click("#btn-daily-challenge")
        page.wait_for_selector("#screen-game:not(.hidden)")
        for q in range(1, 11):
            _game_ok(page, check, label, q) if q in (1, 2, 10) else page.click("#answers-grid .answer-btn >> nth=0")
            if q == 2:
                page.evaluate("window.scrollTo(0, 0)")
                _shot(page, check, f"game-answered-{tag}")
            page.click("#btn-next")
        page.wait_for_selector("#screen-results:not(.hidden)")
        page.wait_for_timeout(600)
        check.ok(_no_side_scroll(page) and not page.evaluate(_CLIPPED, "#screen-results"),
                 f"{label}: results have no sideways scroll or clipped text {page.evaluate(_CLIPPED, '#screen-results')}")
        _shot(page, check, f"results-{tag}")
        page.locator("#results-placement").scroll_into_view_if_needed()
        _shot(page, check, f"results-placement-{tag}")
        page.click("#btn-review-daily")
        page.wait_for_selector("#screen-daily-review:not(.hidden)")
        page.wait_for_timeout(500)
        check.ok(_no_side_scroll(page) and not page.evaluate(_CLIPPED, "#screen-daily-review"),
                 f"{label}: daily review has no sideways scroll or clipped text {page.evaluate(_CLIPPED, '#screen-daily-review')}")
        _shot(page, check, f"daily-review-{tag}")
        page.click("#btn-daily-review-back")
        page.wait_for_selector("#screen-results:not(.hidden)")
        page.click("#btn-results-home")
        page.wait_for_selector("#screen-home:not(.hidden) .user-card")
        page.click("#btn-logout")
        page.wait_for_selector("#confirm-overlay:not(.hidden)")
        _settle(page)
        r = page.evaluate("(() => { const r = document.querySelector('.confirm-sheet').getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom]; })()")
        check.ok(r[0] >= 0 and r[1] <= 375 and r[2] >= 0 and r[3] <= 667, f"{label}: the confirm sheet fits the screen {r}")
        _shot(page, check, f"confirm-{tag}")
        page.click("#confirm-cancel")
        check.ok(not errors, f"{label}: no page errors {errors[:3]}")
    finally:
        ctx.close()


def run_text_size_checks(browser, base, check):
    """base is the index.html URL with ?season=none."""
    print("Text size")
    ctx = browser.new_context(viewport={"width": 375, "height": 667})
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    try:
        page.goto(base)
        page.wait_for_selector("#screen-home:not(.hidden) .user-card", timeout=20000)
        check.ok(page.evaluate("getComputedStyle(document.getElementById('app')).zoom") == "1"
                 and page.evaluate("document.documentElement.style.getPropertyValue('--text-zoom')") == "",
                 "Normal by default: no zoom set at all")
        labels = page.eval_on_selector_all(".ts-btn", "bs => bs.map(b => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])")
        check.ok(labels == [["Normal", "true"], ["Large", "false"], ["Larger", "false"]],
                 f"three buttons labelled Normal/Large/Larger, Normal pressed ({labels})")
        order = page.evaluate("document.querySelector('.text-size').getBoundingClientRect().bottom <= document.getElementById('app-version').getBoundingClientRect().top")
        check.ok(order, "text size sits just above the version line")
        page.locator(".text-size").scroll_into_view_if_needed()
        _shot(page, check, "control-normal")
        page.evaluate("window.scrollTo(0, 0)")
        home_clipped_normal = page.evaluate(_CLIPPED, "#screen-home")
        page.click('.ts-btn[data-size="1.3"]')
        page.click('.ts-btn[data-size="1"]')
        check.ok(page.evaluate("getComputedStyle(document.getElementById('app')).zoom") == "1"
                 and page.evaluate("localStorage.getItem('disney_text_size')") == "1",
                 "choosing Normal again removes the zoom and is saved")
    finally:
        ctx.close()
    for size, label in SIZES:
        _size_pass(browser, base, check, size, label, home_clipped_normal)
