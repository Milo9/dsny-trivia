"""Adversarial UI checks on the same isolated LocalStorageAdapter test site."""
import time

from playwright.sync_api import TimeoutError as PlaywrightTimeout


def confirm_player(page):
    """After a player-card tap: on the logged-out picker, the pick asks "Play as X?".
    Accept it, then wait for settings (a resume prompt may follow; it's left alone)."""
    page.wait_for_selector('#screen-settings:not(.hidden), #confirm-overlay:not(.hidden)')
    if page.is_visible('#confirm-overlay') and page.inner_text('#confirm-title').startswith('Play as'):
        page.click('#confirm-ok')
    page.wait_for_selector('#screen-settings:not(.hidden)')


def log_out(page):
    """Home, logged in: "Not X? Log out", confirm, back to the picker."""
    page.click('#btn-logout')
    page.wait_for_selector('#confirm-overlay:not(.hidden)')
    page.click('#confirm-ok')
    page.wait_for_selector('#players-label:not(.hidden)')
    page.wait_for_selector('#screen-home:not(.hidden) .user-card')


def pick_player(page, name):
    """From home, open `name`'s settings the way a player would. Logged in as them:
    tap their card. Logged in as someone else: log out first. On the picker: tap
    the name and accept "Play as X?"."""
    page.wait_for_selector('#screen-home:not(.hidden) .user-card')
    if page.is_visible('#btn-logout'):
        if page.inner_text('#greeting-name') == name:
            page.click('.user-card')
            page.wait_for_selector('#screen-settings:not(.hidden)')
            return
        log_out(page)
    page.locator('.user-card', has_text=name).first.click()
    confirm_player(page)


def run_play_checks(browser, base, check):
    """Next stays on screen, per-answer points, Add Player, empty category filter,
    and a screen that stays visible when its wipe animation freezes (backlog #28)."""
    for height in (844, 667, 548):
        ctx = browser.new_context(viewport={"width": 375, "height": height}, service_workers="block")
        ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
        ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
        page = ctx.new_page()
        page.set_default_timeout(10000)
        page.goto(base)
        pick_player(page, "Kristen")
        page.click('#btn-start-game')
        hidden = []
        for i in range(10):
            page.wait_for_selector('#screen-game:not(.hidden) .answer-btn:not(:disabled)')
            right = page.evaluate("shuffledOpts.findIndex(o => o.originalIndex === 0)")
            page.click(f'#answers-grid .answer-btn >> nth={right}')
            if i == 2:
                text = page.inner_text('#feedback-msg')
                pts = page.evaluate("(() => { return answerPoints(gameState.answers).base; })()")
                if height == 667:
                    check.ok(f'+{pts}' in text and '+25 streak' in text, f'a third correct answer in a row shows its points ({text})')
            page.wait_for_timeout(600)  # smooth scroll; a slow CI machine gets up to 5 s more
            try:
                page.wait_for_function("""() => {
              const next = document.getElementById('btn-next').getBoundingClientRect();
              const bar = document.querySelector('.feedback-actions').getBoundingClientRect();
              const ex = document.getElementById('answer-explanation');
              const last = (ex.classList.contains('hidden') ? document.getElementById('feedback-msg') : ex).getBoundingClientRect();
              return next.bottom <= innerHeight && last.bottom <= bar.top + 14 && last.top >= 0;
            }""", timeout=5000)
            except PlaywrightTimeout:
                hidden.append(i + 1)
            page.click('#btn-next')
        check.ok(not hidden, f'375x{height}: Next and the feedback are on screen after every answer (missed: {hidden})')
        if height != 667:
            ctx.close()
            continue

        page.click('#btn-results-leaderboard')
        page.evaluate("document.getElementById('screen-leaderboard').getAnimations().forEach(a => a.pause())")
        page.wait_for_timeout(1000)
        check.ok(page.evaluate("getComputedStyle(document.getElementById('screen-leaderboard')).clipPath") == 'none',
                 'a frozen screen-change animation cannot leave the screen blank')

        page.click('#btn-leaderboard-back')
        pick_player(page, "Kristen")
        page.evaluate("document.querySelectorAll('#category-grid input').forEach(i => i.click())")
        check.ok(page.is_disabled('#btn-start-game') and page.is_visible('#cat-error'), "no categories disables Let's Play and says why")
        page.locator('#category-grid input').first.evaluate("i => i.click()")
        check.ok(page.is_enabled('#btn-start-game') and not page.is_visible('#cat-error'), "choosing a category re-enables Let's Play")

        page.click('#btn-select-all')
        check.ok(page.evaluate("document.querySelectorAll('#category-grid input:checked').length") == 7
                 and not page.is_visible('#btn-select-all'), 'Select all ticks every category, then hides')

        page.click('#btn-start-game')
        page.wait_for_selector('#screen-game:not(.hidden) .answer-btn:not(:disabled)')
        page.keyboard.press('Enter')
        check.ok(page.evaluate("gameState.answers.length") == 0, 'Enter does nothing before an answer')
        wrong = page.evaluate("shuffledOpts.findIndex(o => o.originalIndex !== 0)")
        page.keyboard.press('abcd'[wrong])
        marks = page.evaluate("""() => ['wrong', 'reveal'].map(c => getComputedStyle(document.querySelector('.answer-btn.' + c), '::after').content)
          .concat(document.getElementById('progress-dots').children[0].textContent)""")
        check.ok(marks == ['"✗"', '"✓"', '✗'], f'a letter key answers; buttons and dot carry marks, not just colour ({marks})')
        page.click('#btn-flag')
        page.fill('#flag-comment', '')
        page.locator('#flag-comment').press_sequentially('bad')
        check.ok(page.input_value('#flag-comment') == 'bad' and page.evaluate("gameState.answers.length") == 1, 'typing a flag comment is not a shortcut')
        page.click('#btn-flag-cancel')
        page.evaluate("document.activeElement.blur()")
        page.keyboard.press('Enter')
        check.ok(page.evaluate("gameState.currentIndex") == 1, 'Enter moves to the next question')
        right = page.evaluate("shuffledOpts.findIndex(o => o.originalIndex === 0)")
        page.keyboard.press('abcd'[right])
        page.wait_for_timeout(700)
        page.evaluate('scrollTo(0, 0)')
        page.screenshot(path=str(check.out / 'game-answer-marks.png'))
        page.click('#btn-exit-game')
        page.click('#confirm-ok')
        page.wait_for_selector('#screen-home:not(.hidden)')

        log_out(page)
        page.click('#btn-show-add-user')
        page.click('#btn-add-user')
        check.ok(page.inner_text('#add-user-error') == 'Type a name first.', 'Add Player with no name explains itself')
        page.fill('#new-user-input', 'Newbie')
        # The read before the write succeeds; any later one stalls. The add must still show.
        page.evaluate("""() => { const real = storage.getUsers.bind(storage); let first = true;
          storage.getUsers = () => { if (first) { first = false; return real(); } return new Promise(() => {}); }; }""")
        page.click('#btn-add-user')
        page.wait_for_selector('.user-card:has-text("Newbie")')
        check.ok('Newbie added' in page.inner_text('#player-added'), 'Add Player confirms and lists the player even if the list reload stalls')
        ctx.close()


def run_regressions(browser, base, check, stop_origin, set_stall=None):
    run_play_checks(browser, base, check)
    ctx = browser.new_context(viewport={"width": 375, "height": 667}, service_workers="block")
    ctx.route("**/firestore.googleapis.com/**", lambda r: r.abort())
    ctx.route("https://www.gstatic.com/firebasejs/**", lambda r: r.fulfill(status=200, body=""))
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    page.set_default_timeout(10000)

    def boot():
        page.goto(base)
        page.wait_for_selector('.user-card')

    def select(name="Kristen"):
        pick_player(page, name)

    def play(n):
        for _ in range(n):
            page.locator('.answer-btn').first.click()
            page.click('#btn-next')

    def answered():
        return page.evaluate("storage._load().users.kristen.totalAnswered")

    print("Audit regression checks")
    boot()
    page.locator('.user-card').first.focus()
    page.keyboard.press('Enter')
    page.wait_for_selector('#confirm-overlay:not(.hidden)')
    page.keyboard.press('Tab')  # Cancel has focus; Tab moves to "Yes, that's me"
    page.keyboard.press('Enter')
    page.wait_for_selector('#screen-settings:not(.hidden)')
    check.ok(page.is_visible('#screen-settings'), 'keyboard activates a player (including the "Play as" confirm)')
    checkbox = page.locator('#category-grid input').first
    checkbox.focus()
    page.keyboard.press('Space')
    check.ok(not checkbox.is_checked(), 'keyboard toggles category checkbox')
    page.click('#difficulty-group [data-value="hard"]')
    page.click('#count-group [data-value="20"]')
    page.reload()
    page.wait_for_selector('.user-card')
    select()
    check.ok(page.get_attribute('#difficulty-group [data-value="hard"]', 'aria-pressed') == 'true'
             and page.get_attribute('#count-group [data-value="20"]', 'aria-pressed') == 'true'
             and not page.locator('#category-grid input').first.is_checked(), 'settings persist and expose selected state')
    page.click('#difficulty-group [data-value="all"]')
    page.click('#count-group [data-value="10"]')
    checkbox.focus()
    page.keyboard.press('Space')

    page.evaluate("""() => {
      const real=storage.updateStats.bind(storage);let first=true;
      storage.updateStats=async(...args)=>{const result=await real(...args);if(first){first=false;throw Error('Lost response');}return result;};
    }""")
    page.click('#btn-start-game')
    play(10)
    # The save starts on the last answer; its response is lost. "See Results"
    # retries by itself, and the receipt makes the retry count the game once.
    page.wait_for_function("document.getElementById('save-status').textContent.includes('Already saved')")
    check.ok(answered() == 10, 'lost response is retried automatically and counts a game once')

    # Restore the real adapter by reloading. Block only incidental local writes,
    # leaving the test adapter's database available as a stand-in for Firestore.
    page.add_init_script("""(() => {
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){if(k.startsWith('disney_seen_'))throw Error('Quota exceeded');return original.call(this,k,v);};
    })();""")
    boot()
    select()
    page.click('#btn-start-game')
    play(10)
    page.wait_for_function("document.getElementById('save-status').textContent==='Saved ✓'")
    check.ok(not page.is_visible('#save-warning') and answered() == 20, 'local bookkeeping failure does not report a failed server save')

    page.click('#btn-play-again')
    page.evaluate("() => {storage._realDaily=storage.getDailyQuestions; storage.getDailyQuestions=()=>new Promise(r=>window.resolveDaily=r);}")
    page.click('#btn-daily-challenge')
    page.wait_for_function('typeof window.resolveDaily === "function"')
    page.click('#btn-settings-back')
    page.wait_for_selector('#screen-home:not(.hidden)')
    page.evaluate('window.resolveDaily(QUESTIONS.slice(0,10))')
    page.wait_for_timeout(150)
    check.ok(page.is_visible('#screen-home'), 'late daily load does not reopen a game after Back')

    page.evaluate("storage.getLeaderboard=key=>new Promise(r=>setTimeout(()=>r([{id:key,name:key===prevMonthKey()?'LATEST':'STALE',totalPoints:0,effectivePeriodPoints:7}]),key===prevMonthKey()?10:250));renderLeaderboard('month');renderLeaderboard('lastmonth')")
    page.wait_for_timeout(350)
    check.ok('LATEST' in page.inner_text('#leaderboard-list') and 'STALE' not in page.inner_text('#leaderboard-list'), 'late leaderboard response cannot replace the selected period')
    boot()
    select()
    page.click('#btn-start-game')
    page.locator('.answer-btn').first.click()
    page.click('#btn-flag')
    page.evaluate('() => {storage.flagReport=()=>new Promise(r=>window.resolveFlag=r);}')
    page.click('#btn-flag-submit')
    page.click('#btn-next')
    page.evaluate('window.resolveFlag()')
    page.wait_for_timeout(100)
    check.ok(not page.is_disabled('#btn-flag') and not page.is_visible('#flag-thanks'), 'late report completion does not mark the next question reported')

    page.evaluate("clearGameCheckpoint('kristen')")

    # An exit save that times out but lands must not swallow the answers given
    # after resuming (backlog #27c).
    boot()
    select()
    before = answered()
    page.evaluate("""() => {
      const real=storage.updateStats.bind(storage);
      storage.updateStats=async(...args)=>{await real(...args);storage.updateStats=real;throw Error('Lost response');};
    }""")
    page.click('#btn-start-game')
    play(3)
    page.click('#btn-exit-game')
    page.click('#confirm-ok')
    page.wait_for_function("document.getElementById('confirm-overlay').textContent.includes(\"Couldn't save\")")
    page.click('#confirm-ok')
    page.wait_for_selector('#screen-home:not(.hidden)')
    check.ok(answered() == before + 3, 'the exit save landed although the app saw it fail')
    page.click('.user-card')   # logged in: their own card
    page.wait_for_function("document.getElementById('confirm-overlay').textContent.includes('3 of 10')")
    page.click('#confirm-ok')
    page.wait_for_selector('.answer-btn')
    play(7)
    page.wait_for_function("document.getElementById('save-status').textContent==='Saved ✓'")
    check.ok(answered() == before + 10 and 'out of 10' in page.inner_text('#results-fraction'),
             'answers after resuming are saved once when the exit save had landed')

    # Unreadable past pins block a new daily instead of saving an unprotected
    # pick for everyone (2026-11-03 repeated 6 of 10). Once readable, the pick is
    # balanced and avoids recent pins.
    boot()
    page.evaluate("todayKey=()=> '2026-10-15'")
    page.evaluate("""() => {const d=storage._load();d.dailies=d.dailies||{};
      d.dailies['2026-10-14']={questionIds:QUESTIONS.slice(0,10).map(q=>q.id),questions:QUESTIONS.slice(0,10)};storage._save(d);
      storage._realHistory=storage.getDailyHistory;storage.getDailyHistory=()=>Promise.reject(Error('timed out'));}""")
    select('Cara')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('#confirm-overlay:not(.hidden)')
    check.ok("weren't picked" in page.inner_text('#confirm-overlay')
             and page.evaluate("!storage._load().dailies['2026-10-15']"), 'unreadable past pins block the daily instead of pinning without them')
    page.click('#confirm-ok')
    page.evaluate("() => { storage.getDailyHistory=storage._realHistory; }")
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    mix = page.evaluate("""(() => {const qs=storage._load().dailies['2026-10-15'].questions, old=new Set(QUESTIONS.slice(0,10).map(q=>q.id));
      const d={easy:0,medium:0,hard:0},c={};qs.forEach(q=>{d[q.difficulty]++;c[q.category]=(c[q.category]||0)+1;});
      return {d, maxCat:Math.max(...Object.values(c)), cats:Object.keys(c).length, repeats:qs.filter(q=>old.has(q.id)).length};})()""")
    check.ok(mix['d'] == {'easy': 2, 'medium': 5, 'hard': 3} and mix['maxCat'] <= 3 and mix['cats'] >= 5
             and mix['repeats'] == 0, f'new daily is balanced and avoids recent pins: {mix}')
    page.evaluate("clearDailyProgress('cara')")

    # A failed daily remains available after rollover and credits its own month.
    boot()
    page.evaluate("todayKey=()=> '2026-10-31'")
    select('Cara')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    page.evaluate("() => {storage._realSave=storage.updateStats;storage.updateStats=()=>Promise.reject(Error('offline'));}")
    play(10)
    page.wait_for_selector('#btn-retry-save:not(.hidden)')
    page.evaluate("() => {todayKey=()=> '2026-11-01';storage.updateStats=storage._realSave;}")
    page.click('#btn-play-again')
    check.ok(page.is_visible('#btn-pending-daily'), 'unsaved daily remains visible after date rollover')
    page.click('#btn-pending-daily')
    page.wait_for_function("document.getElementById('save-status').textContent==='Saved ✓'")
    check.ok(page.evaluate("storage._load().users.cara.lastDailyDate") == '2026-10-31'
             and page.evaluate("storage._load().users.cara.monthlyKey") == '2026-10', 'past daily saves under its challenge date and month')
    # Its review must be that day's set: today's would reveal answers not yet played.
    page.click('#btn-review-daily')
    page.wait_for_selector('#daily-review-list .dr-question')
    check.ok(page.locator('#daily-review-list .dr-question').first.inner_text() == page.evaluate('gameState.questions[0].question')
             and 'Yesterday' in page.inner_text('#daily-review-title'), "reviewing a late-finished challenge shows that day, not today's")
    page.click('#btn-daily-review-back')
    page.wait_for_selector('#screen-results:not(.hidden)')
    page.click('#btn-play-again')
    check.ok('Review' not in page.inner_text('#btn-daily-challenge'), 'saving yesterday does not block the new daily')

    # An unsaved finished day N is saved before day N+1 starts, so the N+1 daily
    # bonus counts the full streak (Oct 31 + Nov 1 + Nov 2 = 3), not a broken one.
    page.evaluate("() => {storage.updateStats=()=>Promise.reject(Error('offline'));}")
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    play(10)
    page.wait_for_selector('#btn-retry-save:not(.hidden)')
    check.ok('by itself' in page.inner_text('#save-status'), 'failed save tells the player it will save by itself')
    page.evaluate("() => {todayKey=()=> '2026-11-02';storage.updateStats=storage._realSave;}")
    page.click('#btn-play-again')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    play(10)
    page.wait_for_function("document.getElementById('save-status').textContent==='Saved ✓'")
    streak = page.evaluate("""(() => {const d=storage._load();return {streak:d.users.cara.dailyStreak,
      dates:d.users.cara.completedDailyDates,bonus:d.receipts['cara/0_daily_2026-11-02'].breakdown.dailyBonus,
      want:SCORING.dailyFlat+3*SCORING.dailyPerDay};})()""")
    check.ok('2026-11-01' in streak['dates'] and streak['streak'] == 3 and streak['bonus'] == streak['want'],
             'unsaved earlier daily saves first, so the next daily earns the full streak bonus')

    # A paused daily finished after its day reset plays as practice and saves nothing (#22).
    page.evaluate("todayKey=()=> '2026-11-03'")
    page.click('#btn-play-again')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    play(3)
    page.click('#btn-exit-game')
    page.click('#confirm-ok')
    page.wait_for_selector('#screen-home:not(.hidden)')
    page.wait_for_function("storage._load().users.cara.gameLog[0].status==='exited'")
    page.evaluate("todayKey=()=> '2026-11-04'")
    cara_json = "(({missedQuestionIds, ...u}) => JSON.stringify(u))(storage._load().users.cara)"
    cara_saved = page.evaluate(cara_json)
    page.evaluate("() => { selectUser(currentUser); }")
    page.wait_for_selector('#confirm-overlay:not(.hidden)')
    check.ok("won't count" in page.inner_text('#confirm-message'), 'a paused daily from a closed day is offered as practice only')
    page.click('#confirm-ok')
    page.wait_for_selector('.answer-btn')
    check.ok(page.is_visible('#practice-indicator') and page.inner_text('#game-progress') == 'Q 4 of 10',
             'it resumes where it was paused, labelled practice')
    play(7)
    page.wait_for_selector('#screen-results:not(.hidden)')
    check.ok(page.evaluate(cara_json) == cara_saved and 'nothing saved' in page.inner_text('#save-status'),
             'finishing a closed daily changes no scores, streak or stats')
    check.ok('2026-11-03' not in page.evaluate("pendingDailies('cara')"), 'a finished closed daily is not offered again')

    # Left open on the game screen across the reset: the next answer turns it to practice.
    page.evaluate("todayKey=()=> '2026-11-05'")
    page.click('#btn-play-again')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    play(3)
    cara_saved = page.evaluate(cara_json)
    page.evaluate("todayKey=()=> '2026-11-06'")
    page.locator('.answer-btn').first.click()
    check.ok(page.is_visible('#practice-indicator'), 'a daily left open across the reset turns to practice at the next answer')
    page.click('#btn-next')
    play(6)
    page.wait_for_selector('#screen-results:not(.hidden)')
    check.ok(page.evaluate(cara_json) == cara_saved and 'nothing saved' in page.inner_text('#save-status')
             and '2026-11-05' not in page.evaluate("pendingDailies('cara')"),
             'finishing it after the reset saves nothing and leaves nothing to resume')

    # Closing the app on the final answer, offline, never tapping "See Results":
    # reopening saves it with no taps, under its own challenge date.
    boot()
    select('Kristen')
    page.click('#btn-daily-challenge')
    page.wait_for_selector('.answer-btn')
    page.evaluate("() => {storage.updateStats=()=>Promise.reject(Error('offline'));}")
    for i in range(10):
        page.locator('.answer-btn').first.click()
        if i < 9:
            page.click('#btn-next')
    before = answered()
    day = page.evaluate('todayKey()')
    boot()  # reopening restores the real adapter
    page.wait_for_function("document.getElementById('sync-status').textContent.includes('Saved Kristen')")
    check.ok(answered() == before + 10 and page.evaluate("storage._load().users.kristen.lastDailyDate") == day,
             'daily closed on its last answer while offline saves itself on reopen')
    check.ok(page.evaluate("Object.keys(pendingDailies('kristen')).length") == 0, 'recovered daily is cleared from the phone')
    check.ok(page.evaluate("storage._load().users.kristen.gameLog[0].recovered") is True, 'automatic save is marked recovered in the game log')

    # Online, closing on the last answer is already enough: the save starts there.
    select('Cara')
    page.click('#btn-start-game')
    page.wait_for_selector('.answer-btn')
    cara_before = page.evaluate("storage._load().users.cara.totalAnswered")
    for i in range(10):
        page.locator('.answer-btn').first.click()
        if i < 9:
            page.click('#btn-next')
    page.wait_for_function(f"storage._load().users.cara.totalAnswered === {cara_before} + 10")
    check.ok(True, 'last answer saves the game before "See Results" is tapped')
    boot()
    check.ok(page.evaluate("storage._load().users.cara.totalAnswered") == cara_before + 10, 'reopening does not count it twice')

    # Homework failures retain the confirmed state; successful watches are explicit.
    boot()
    page.wait_for_selector('#homework-card:not(.hidden)')
    old = page.evaluate('JSON.stringify(homeworkState)')
    page.evaluate("() => {storage._realHomework=storage.updateHomework;storage.updateHomework=()=>Promise.reject(Error('offline'));}")
    page.click('#btn-mark-watched')
    page.wait_for_selector('#confirm-overlay:not(.hidden)')
    check.ok(page.evaluate('JSON.stringify(homeworkState)') == old, 'failed homework write retains confirmed state')
    page.click('#confirm-ok')
    page.evaluate('() => {storage.updateHomework=storage._realHomework;}')
    page.click('#btn-mark-watched')
    page.wait_for_function("document.getElementById('btn-mark-watched').textContent.includes('Watched')")
    check.ok(page.evaluate('homeworkState.watched.some(w=>w.id===homeworkState.movieId)'), 'watching a movie is explicitly confirmed and saved')
    check.ok(page.is_disabled('#btn-mark-watched'), 'a watched pick stays marked instead of re-enabling')
    page.evaluate("() => {const d=storage._load();d.weeklyHomework.watched=[];storage._save(d);refreshDayState();}")
    page.wait_for_function('homeworkState.watched.length===0')
    check.ok(not page.is_disabled('#btn-mark-watched'), 'foreground refresh picks up same-week homework changes from another device')

    # Slow save: hold updateStats until released.
    if page.is_visible('#btn-results-home'):
        page.click('#btn-results-home')
    select()
    page.evaluate("""() => {const real=storage.updateStats.bind(storage);
      storage.updateStats=(...a)=>new Promise(r=>{window._releaseSave=()=>{storage.updateStats=real;r(real(...a));};});}""")
    before = answered()
    page.click('#btn-start-game')
    play(10)
    page.wait_for_function("document.getElementById('save-status').textContent==='Saving…'")
    page.click('#btn-review-missed')
    page.evaluate("_releaseSave()")
    page.wait_for_function("document.getElementById('save-status').textContent==='Saved ✓'")
    check.ok(page.is_visible('#missed-list') and page.inner_text('#btn-review-missed') == 'Hide Missed Questions',
             'a save finishing keeps the open missed-question list open')
    page.evaluate("""() => {const real=storage.updateStats.bind(storage);
      storage.updateStats=(...a)=>new Promise(r=>{window._releaseSave=()=>{storage.updateStats=real;r(real(...a));};});}""")
    page.click('#btn-rematch')
    play(10)
    page.wait_for_function("document.getElementById('save-status').textContent==='Saving…'")
    page.click('#btn-rematch')
    page.wait_for_timeout(300)
    check.ok(not page.is_visible('#confirm-overlay'), 'Rematch during a save does not offer that game as unsaved')
    page.evaluate("_releaseSave()")
    page.wait_for_selector('#screen-game:not(.hidden) .answer-btn')
    check.ok(answered() == before + 20 and not page.is_visible('#confirm-overlay'),
             'Rematch waits for the save, then starts a fresh game; both games counted once')
    page.evaluate("renderHome()")

    select()
    # Explicitly seed one missed item, then ensure practice never reaches score writes.
    page.evaluate("""() => {const id=QUESTIONS[0].id, d=storage._load();d.users.kristen.missedQuestionIds=[id];storage._save(d);
      currentUser.missedQuestionIds=[id];renderSettings();storage.updateStats=()=>{throw Error('Practice attempted a score write');};}""")
    before = answered()
    page.click('#btn-practice-missed')
    page.wait_for_selector('.answer-btn')
    correct_idx = page.evaluate('shuffledOpts.findIndex(o => o.originalIndex === 0)')
    page.click(f".answer-btn[data-idx='{correct_idx}']")
    page.wait_for_function("(storage._load().users.kristen.missedQuestionIds || []).length === 0")
    check.ok(True, 'a correct practice answer takes the question off the missed list')
    page.click('#btn-next')
    page.wait_for_selector('#screen-results:not(.hidden)')
    check.ok(answered() == before and 'Practice complete' in page.inner_text('#save-status'), 'missed-question practice does not change competitive scores')
    page.click('#btn-results-home')
    page.wait_for_selector('.user-card')
    page.click('#btn-offline-practice')
    page.evaluate("""() => {
      const question = QUESTIONS.find(q => q.explanation && q.source);
      if (!question) throw Error('The active bank must contain an explanation/source fixture');
      const {explanation, ...linkOnly} = {...question, id: 999999};
      QUESTIONS = [question, linkOnly];
    }""")
    page.click('#btn-start-game')
    for _ in range(2):
        page.locator('.answer-btn').first.click()
        if page.evaluate("!!gameState.questions[gameState.currentIndex].explanation"):
            check.ok(page.is_visible('#answer-explanation') and page.locator('#answer-explanation a').get_attribute('href').startswith('https://'), 'answer explanation includes a safe source link')
        else:
            check.ok(not page.is_visible('#answer-explanation'), 'a question with only a source link shows no fun-fact box')
        page.click('#btn-next')
    check.ok('Practice complete' in page.inner_text('#save-status'), 'offline practice is clearly labeled and never submits scores')
    check.ok(not errors, 'no uncaught errors during adversarial UI checks: '+str(errors))
    page.wait_for_timeout(450)
    page.screenshot(path=str(check.out / '17-audit-regressions.png'))
    ctx.close()

    # Exercise the real adapter's startup failure, without giving it a Firebase
    # SDK or permitting any request to the production database.
    fallback = browser.new_context(service_workers='block')
    fallback.route('https://www.gstatic.com/firebasejs/**', lambda r: r.fulfill(status=200, body=''))
    hits = []
    def block_database(route):
        hits.append(route.request.url)
        route.abort()
    fallback.route('**/firestore.googleapis.com/**', block_database)
    def use_real_adapter(route):
        try:
            response = route.fetch()
            source = response.text().replace('const storage = new LocalStorageAdapter();', 'const storage = new FirebaseAdapter();')
            route.fulfill(response=response, body=source)
        except Exception as error:  # context closed while a stalled fetch was pending
            if 'closed' not in str(error):
                raise
    fallback.route('**/storage.js*', use_real_adapter)
    page = fallback.new_page()
    page.goto(base)
    page.wait_for_selector('#user-list .load-error')
    page.click('#btn-offline-practice')
    page.click('#btn-start-game')
    page.wait_for_selector('.answer-btn')
    check.ok(page.is_visible('#practice-indicator') and not hits, 'blocked Firebase CDN leaves practice usable without database traffic')
    fallback.close()

    # Stalled wifi (connected, but requests never answer) must fall back to the
    # cache quickly instead of hanging until the app's own 10 s fetch timeouts.
    if set_stall:
        stalled = browser.new_context(viewport={"width": 375, "height": 667})
        stalled.route('https://www.gstatic.com/firebasejs/**', lambda r: r.fulfill(status=200, body=''))
        stalled.route('**/firestore.googleapis.com/**', lambda r: r.abort())
        page = stalled.new_page()
        page.goto(base)
        page.wait_for_selector('.user-card')
        page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=20000)
        set_stall(True)
        try:
            started = time.monotonic()
            response = page.reload(wait_until='domcontentloaded', timeout=30000)
            page.wait_for_selector('.user-card', timeout=30000)
            page.wait_for_function('typeof QUESTIONS !== "undefined" && QUESTIONS.length > 0', timeout=30000)
            elapsed = time.monotonic() - started
            check.ok(response.from_service_worker and elapsed < 15,
                     f'stalled-wifi reload boots from the cache ({elapsed:.1f}s, limit 15s)')
            page.click('.user-card >> nth=0')
            confirm_player(page)
            page.click('#btn-start-game')
            page.wait_for_selector('.answer-btn', timeout=15000)
            check.ok(True, 'stalled-wifi boot can start a game from cached questions')
        finally:
            set_stall(False)
        stalled.close()

        # Same stall with the real FirebaseAdapter: the CDN and Firestore are
        # cross-origin (not served by the worker), so they hang too. Handlers that
        # never fulfil/continue keep every database request pending; nothing
        # reaches production. Practice must start and survive the CDN timeouts.
        hung = browser.new_context(viewport={"width": 375, "height": 667})
        real_storage = {}
        def serve_real_adapter(route):
            # Fetch once while online; during the stall answer from memory so no
            # Playwright-side fetch is left hanging at teardown.
            if 'body' not in real_storage:
                response = route.fetch()
                real_storage['body'] = response.text().replace('const storage = new LocalStorageAdapter();', 'const storage = new FirebaseAdapter();')
            route.fulfill(status=200, content_type='application/javascript', body=real_storage['body'])
        hung.route('**/storage.js*', serve_real_adapter)
        # Install pass: CDN stubbed empty, database aborted (never production).
        hung.route('https://www.gstatic.com/firebasejs/**', lambda r: r.fulfill(status=200, body=''))
        hung.route('**/firestore.googleapis.com/**', lambda r: r.abort())
        page = hung.new_page()
        page.goto(base)
        page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=30000)
        pending = []  # never answered while stalled; aborted before teardown
        hung.route('https://www.gstatic.com/firebasejs/**', lambda r: pending.append(r))
        hung.route('**/firestore.googleapis.com/**', lambda r: pending.append(r))
        set_stall(True)
        try:
            page.reload(wait_until='domcontentloaded', timeout=30000)
            page.wait_for_function('typeof QUESTIONS !== "undefined" && QUESTIONS.length > 0', timeout=30000)
            page.click('#btn-offline-practice')
            page.click('#btn-start-game')
            page.wait_for_selector('.answer-btn', timeout=15000)
            page.wait_for_timeout(12000)  # past bootstrap's 5 s + 5 s CDN limits
            check.ok(page.is_visible('#screen-game .answer-btn') and page.is_visible('#practice-indicator'),
                     'stalled wifi with hung Firebase CDN: practice starts and stays in the game')
        finally:
            set_stall(False)
        for route in pending:
            try:
                route.abort()
            except Exception:
                pass
        hung.unroute_all(behavior='ignoreErrors')  # pending route.fetch from the stall
        hung.close()

    # The installed shell must genuinely reload without a network connection.
    offline = browser.new_context(viewport={"width": 375, "height": 667})
    offline.route('https://www.gstatic.com/firebasejs/**', lambda r: r.fulfill(status=200, body=''))
    offline.route('**/firestore.googleapis.com/**', lambda r: r.abort())
    page = offline.new_page()
    page.goto(base)
    page.wait_for_selector('.user-card')
    page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=20000)
    if browser.browser_type.name == 'webkit':
        # Playwright <=1.63 kills service-worker requests before the worker can
        # respond when set_offline(True) is used (upstream issue #42775).
        # Stop the isolated origin instead: this verifies real cache fallback,
        # without claiming to emulate the entire device's network being off.
        stop_origin()
    else:
        offline.set_offline(True)
    response = page.reload(wait_until='domcontentloaded')
    check.ok(response.from_service_worker, 'unavailable-origin reload is served by the installed service worker')
    page.wait_for_selector('#btn-offline-practice', timeout=20000)
    page.wait_for_function('typeof QUESTIONS !== "undefined" && QUESTIONS.length > 0')
    page.click('#btn-offline-practice')
    page.click('#btn-start-game')
    page.wait_for_selector('.answer-btn')
    check.ok(page.is_visible('#practice-indicator'), 'cached shell and questions support offline practice after reload')
    offline.close()
