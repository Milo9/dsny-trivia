const APP_VERSION = '1.98';

const _localMemory = new Map();
let _localDurable = true;
const safeLocal = {
  // _localMemory holds only writes that failed to persist (quota, blocked storage);
  // it wins over localStorage, whose copy of that key is older.
  getItem(key) { if(_localMemory.has(key)) return _localMemory.get(key); try { return localStorage.getItem(key); } catch { _localDurable=false; return null; } },
  setItem(key,value) { try { localStorage.setItem(key,value); _localMemory.delete(key); return true; } catch { _localDurable=false; _localMemory.set(key,value); return false; } },
  removeItem(key) { _localMemory.delete(key); try { localStorage.removeItem(key); } catch { _localDurable=false; } },
  keys() {
    const keys=new Set(_localMemory.keys());
    try { for(let i=0;i<localStorage.length;i++) keys.add(localStorage.key(i)); } catch { _localDurable=false; }
    return [...keys].filter(Boolean);
  }
};
function newGameId() { return globalThis.crypto?.randomUUID?.() || `game_${Date.now()}_${Math.random().toString(36).slice(2)}`; }
function saveSettings() { safeLocal.setItem('disney_settings',JSON.stringify(gameSettings)); }
let _navigationEpoch = 0;
let _startInFlight = false;
let _offlinePractice = false;
let _voids = new Map();   // days an admin cancelled (backlog #45): {dateKey: {at}}
// Best effort: when they can't be read, the last known ones stay. The save itself
// checks again (updateStats), so a cancelled day can't score because of this.
async function loadVoids() { try { _voids = await storage.getDailyVoids(); } catch {} }

// =============================================================================
// State
// =============================================================================
let QUESTIONS     = [];
let RETIRED_QUESTIONS = [];
let MOVIES        = [];
let currentUser   = null;
let gameSettings = { difficulty: 'all', categories: ['movies','characters','parks','walt','cruise','music','pixar'], questionCount: 10 };
try {
  const saved = JSON.parse(safeLocal.getItem('disney_settings'));
  if (saved && ['all','easy','medium','hard'].includes(saved.difficulty) && [10,20,30,50].includes(saved.questionCount) && Array.isArray(saved.categories) && saved.categories.length && saved.categories.every(c=>gameSettings.categories.includes(c))) gameSettings=saved;
} catch {}
let gameState     = { questions: [], currentIndex: 0, answers: [], score: 0, currentStreak: 0, isDaily: false, pointsEarned: 0, scoreBreakdown: null };
let shuffledOpts  = [];   // [{text, originalIndex}] for current question display
let homeworkState = null; // { weekKey, movieId, pickedAt, watchedIds[] } — this week's Weekly Homework pick

// =============================================================================
// Utilities
// =============================================================================
// Pure rules (shuffle, dates, scoring, daily selection, checkpoint reconcile)
// live in game-logic.js, loaded before this file and unit-tested by
// test/game-logic.test.js. This file only adds DOM, storage, and globals.

function getSeenIds(userId) {
  try { return JSON.parse(safeLocal.getItem('disney_seen_' + userId)) || []; }
  catch { return []; }
}

// Pure — computes the next capped seen-ids list without writing anything, so
// callers can pass it to storage.updateStats() first and only persist locally
// once that save actually succeeds (mirrors the existing "don't mark seen on
// a failed/offline save" behavior).
function computeSeenIds(userId, newIds) {
  return capSeenIds(getSeenIds(userId), newIds);
}

function saveSeenIds(userId, seen) {
  safeLocal.setItem('disney_seen_' + userId, JSON.stringify(seen));
}

// --- Game log (users/{id}.gameLog — diagnostics only, see game-logic.js) ---

// Random per-device id, so a log entry from a second phone is obvious. Lives
// in localStorage, so clearing site data gives the device a new one.
function deviceTag() {
  try {
    let id = safeLocal.getItem('disney_device_id');
    if (!id) {
      id = Math.random().toString(36).slice(2, 8);
      safeLocal.setItem('disney_device_id', id);
    }
    return id;
  } catch (e) { return null; }
}

// Coarse "what is this" hint, e.g. "iPhone app" / "Windows browser".
function platformTag() {
  const ua = navigator.userAgent || '';
  const os = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Macintosh/.test(ua) ? 'Mac'
    : 'Other';
  const standalone = navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  return os + (standalone ? ' app' : ' browser');
}

// Never throws — a logging bug must not fail the stats save it rides along
// with, so a failure just means no entry.
function gameLogEntry(state, status, points, firstDaily) {
  try {
    return buildGameLogEntry({
      mode:        state.isDaily ? 'daily' : 'regular',
      status,
      questionIds: state.questions.map(q => q.id),
      answers:     state.answers,
      points,
      dateKey:     state.dateKey || todayKey(),
      resumed:     state.resumed,
      firstDaily,
      recovered:   state.recovered,
      device:      deviceTag(),
      platform:    platformTag(),
      version:     APP_VERSION
    });
  } catch (e) { return null; }
}

// Exclusion set for generating a brand new day's daily-challenge pin, oldest
// first: (a) every question pinned as a daily in the last DAILY_HISTORY_DAYS
// days (game-logic.js), whether or not anyone played it, then (b) every
// player's recently-seen IDs (`recentQuestionIds`, any mode, any device), plus
// the surviving question for any of those that were retired as duplicates.
// (a) is required: the first player's pick is saved for everyone and can never
// be replaced, so if past pins can't be read this throws and the player is
// asked to retry instead of saving an unprotected pick. Before 2026-11 it
// failed open, which repeated 6 of 10 questions on 2026-11-03. (b) falls back
// to this player's own lists, since other players' recent IDs are mostly
// daily pins already covered by (a).
async function dailyExclusionSet(date) {
  const since=dayKey(DAILY_HISTORY_DAYS);
  const [past,users]=await Promise.allSettled([storage.getDailyHistory(since,date),storage.getUsers()]);
  if(past.status!=='fulfilled') throw new Error("Couldn't check recent challenges, so today's questions weren't picked yet. Check your connection and try again.");
  const ids=new Set(), append=id=>{ids.delete(id);ids.add(id);};
  dailyHistoryIds(past.value).forEach(append);
  const players=users.status==='fulfilled' ? users.value : [currentUser];
  players.forEach(u=>(u?.recentQuestionIds||[]).forEach(append));
  if(currentUser) getSeenIds(currentUser.id).forEach(append);
  return {ids:withReplacements(ids,RETIRED_QUESTIONS),history:{since,days:past.value}};
}

// Times this player has answered each question (questionStats, kept since
// 2026-10-29; missed IDs count as at least once). Lets regular games serve
// never-answered questions before ones that merely fell out of the recent 300.
function answeredCounts(user) {
  const counts=new Map();
  for(const [id,s] of Object.entries(user?.questionStats||{})) counts.set(Number(id),s?.answered||1);
  for(const id of user?.missedQuestionIds||[]) if(!counts.has(id)) counts.set(id,1);
  return counts;
}

// --- Daily challenge in-progress state (per-device, per-user) ---
// Lets a player exit mid-daily and resume later without losing or re-answering
// already-locked-in questions. Cleared only once that day's daily is actually
// completed and saved (see endGame). Not synced to Firestore — resuming on a
// different device just starts fresh, same as this app's other local-only state.
function dailyProgressKey(userId) { return 'disney_daily_progress_' + userId; }

function pendingDailies(userId) {
  let entries={};
  try { entries=JSON.parse(safeLocal.getItem('disney_daily_archive_'+userId)) || {}; } catch {}
  try {
    const old=JSON.parse(safeLocal.getItem(dailyProgressKey(userId)));
    if(old?.dateKey && !entries[old.dateKey]) entries[old.dateKey]=old;
  } catch {}
  return entries;
}
function getDailyProgress(userId,date=todayKey()) { return pendingDailies(userId)[date] || null; }
function saveDailyProgress(userId,dateKey,answers) {
  const entries=pendingDailies(userId);
  entries[dateKey]={dateKey,answers,questions:gameState.questions,gameId:gameState.gameId,
    resetRevision:gameState.resetRevision || 0,finishedAt:gameState.finishedAt || null};
  safeLocal.setItem('disney_daily_archive_'+userId,JSON.stringify(entries));
  safeLocal.setItem(dailyProgressKey(userId),JSON.stringify(entries[dateKey]));
}
function clearDailyProgress(userId,date=todayKey()) {
  const entries=pendingDailies(userId); delete entries[date];
  safeLocal.setItem('disney_daily_archive_'+userId,JSON.stringify(entries));
  try { const old=JSON.parse(safeLocal.getItem(dailyProgressKey(userId))); if(old?.dateKey===date) safeLocal.removeItem(dailyProgressKey(userId)); } catch {}
}

// --- Regular game checkpoint (per-device, per-user) ---
// Written after every answer so a game survives the app being killed, a
// reload, or the update toast's "Update now". Cleared once the game's answers
// are committed to Firestore (endGame or an Exit); kept on a failed save so
// they can be committed later. See offerGameResume().
function gameCheckpointKey(userId) { return 'disney_game_progress_' + userId; }

function getGameCheckpoint(userId) {
  try { return JSON.parse(safeLocal.getItem(gameCheckpointKey(userId))); }
  catch { return null; }
}

function clearGameCheckpoint(userId,gameId) {
  const cp=getGameCheckpoint(userId);
  if(!gameId || !cp?.gameId || cp.gameId===gameId) safeLocal.removeItem(gameCheckpointKey(userId));
}

// Checkpoints the active game. Called from handleAnswer() right after the
// answer is recorded — not on Next — since the correct answer is revealed on
// tap, and saving later would let a killed app re-answer a revealed question.
function checkpointGame() {
  if (!currentUser || gameState.answers.length === 0 || gameState.isPractice) return;
  try {
    if (gameState.isDaily) {
      saveDailyProgress(currentUser.id, gameState.dateKey || todayKey(), serializeAnswers(gameState.answers));
    } else {
      safeLocal.setItem(gameCheckpointKey(currentUser.id), JSON.stringify({
        gameId: gameState.gameId, dateKey: gameState.dateKey, resetRevision: gameState.resetRevision || 0,
        questions: gameState.questions, questionIds: gameState.questions.map(q => q.id),
        answers:     serializeAnswers(gameState.answers),
        savedAt:     new Date().toISOString()
      }));
    }
  } catch (e) {
    // storage full / blocked — the game still plays, it just can't be resumed
  }
}

// Commits a regular game's answers to stats — the shared path for exiting and
// settling a leftover checkpoint. Perfect bonus only if complete. `status` is
// the game-log status ('exited' / 'abandoned' / 'complete').
async function commitRegularAnswers(state,complete,status) {
  if(state.isPractice) return;
  const userId=state.userId || currentUser.id;
  const answers=state.answers, date=state.dateKey || todayKey();
  state.gameId ||= newGameId();
  const result=await storage.updateStats(userId,answers.length,answers.filter(a=>a.correct).length,0,null,
    buildCatStats(answers),answers.map(a=>a.question.id),date.slice(0,7),gameLogEntry(state,status,0),
    {gameId:state.gameId,resetRevision:state.resetRevision||0,dateKey:date,answers,complete});
  saveSeenIds(userId,result.user.recentQuestionIds || []);
  if(currentUser?.id===userId) currentUser=result.user;
  return result;
}

// If this player has a leftover regular-game checkpoint, offers to resume it
// (or, if every question was answered but the save failed, to save it).
//   mode 'select' — on picking a player. "Not now" and dismiss both leave the
//                   checkpoint for later.
//   mode 'start'  — about to start a different game. Cancel ("Start new")
//                   commits the leftover answers first so they're never
//                   silently dropped; dismiss aborts the new game.
// Returns 'resumed' | 'proceed' | 'abort'.
async function offerGameResume(mode) {
  const cp = getGameCheckpoint(currentUser.id);
  if (!cp) return 'proceed';
  if ((cp.resetRevision || 0)!==(currentUser.resetRevision || 0)) { clearGameCheckpoint(currentUser.id); return 'proceed'; }
  const gs = reconcileRegularCheckpoint(cp, new Map([...QUESTIONS,...RETIRED_QUESTIONS,...(cp.questions || [])].map(q => [q.id, q])));
  if (!gs || gs.answers.length === 0) { clearGameCheckpoint(currentUser.id); return 'proceed'; }
  gs.resumed = true; gs.userId=currentUser.id;

  const n = gs.answers.length, total = gs.questions.length, complete = n >= total;
  const choice = await showConfirm({
    title:       complete ? 'Unsaved game' : 'Resume your game?',
    message:     complete
      ? `Your last ${total}-question game didn't get saved. Save it to your stats now?`
      : `You were ${n} of ${total} questions into a game. Pick up where you left off?`,
    confirmText: complete ? 'Save it' : 'Resume',
    cancelText:  mode === 'start' ? (complete ? 'Save & start new' : 'Start new') : 'Not now'
  });

  if (choice === true) {
    gameState = gs;
    if (complete) endGame(); else renderGameQuestion();
    return 'resumed';
  }
  if (mode === 'select' || choice === null) return mode === 'select' ? 'proceed' : 'abort';

  // mode 'start' + explicit cancel: commit the leftover answers, then go on.
  try {
    await commitRegularAnswers(gs, complete, complete ? 'complete' : 'abandoned');
    clearGameCheckpoint(gs.userId, gs.gameId);   // not currentUser: it may have changed during the save
    return 'proceed';
  } catch (e) {
    await showAlert("Couldn't save", "Your unfinished game couldn't be saved — check your connection. It's still kept on this device.");
    return 'abort';
  }
}

// Rebuilds gameState for the daily challenge, resuming from saved progress
// (see reconcileDailyProgress in game-logic.js for the matching rules).
function buildDailyGameState(questions, today) {
  const progress=getDailyProgress(currentUser.id,today);
  const valid=progress && (progress.resetRevision||0)===(currentUser.resetRevision||0) ? progress : null;
  const gs = reconcileDailyProgress(questions, valid, today);
  gs.gameId='daily_'+today; gs.dateKey=today; gs.userId=currentUser.id; gs.resetRevision=currentUser.resetRevision||0;
  gs.resumed = gs.answers.length > 0;
  gs.finishedAt = valid?.finishedAt || null;
  markIfLateDaily(gs);
  return gs;
}

// Family reveal (backlog #36): the other players for this daily, from the last
// loaded list at once and refreshed once in the background (bounded, errors
// ignored). Kept on the game state, never checkpointed; no fetch per question.
function loadFamilyAnswers(gs) {
  gs.family = _lastUsers.slice();
  Promise.race([storage.getUsers(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))])
    .then(list => { if (Array.isArray(list) && list.length) { gs.family = list; _lastUsers = list; } })
    .catch(() => {});
}
// Shown only once the answer is locked in, so it can't help anyone answer.
function renderFamilyReveal(q) {
  const el = document.getElementById('family-reveal');
  const gs = gameState;
  const rows = gs.isDaily ? familyReveal(gs.family, gs.userId || currentUser?.id, gs.dateKey, q.id) : [];
  el.innerHTML = rows.map(r => `<span class="dr-chip ${r.correct ? 'dr-chip-correct' : 'dr-chip-wrong'}">${disneyAvatar(r.name)} ${esc(r.name)} ${r.correct ? '✓' : '✗ ' + esc(shortAnswer(r.pick))}</span>`).join('');
  el.classList.toggle('hidden', !rows.length);
}

// A daily whose day has reset plays on as practice (isLateDaily, game-logic.js):
// isPractice brings every no-save guard with it, so it never reaches updateStats,
// and its late answers are never checkpointed (a fully answered archive entry
// would be auto-saved for points).
function markIfLateDaily(state) {
  if(state.isPractice || !isLateDaily(state,todayKey())) return false;
  state.isPractice=true; state.lateDaily=true;
  return true;
}
function renderPracticeIndicator() {
  const el=document.getElementById('practice-indicator');
  el.textContent=gameState.lateDaily ? 'This challenge has closed · practice, no points' : 'Practice · no leaderboard points';
  el.classList.toggle('hidden',!gameState.isPractice);
}
// Owner decision (backlog #23): a correct practice answer takes the question off
// the missed list. Best effort; offline practice has no player to update.
function clearPracticedMiss(questionId) {
  if(_offlinePractice || !currentUser || !(currentUser.missedQuestionIds||[]).includes(questionId)) return;
  currentUser.missedQuestionIds=currentUser.missedQuestionIds.filter(id=>id!==questionId);
  storage.clearMissed(currentUser.id,[questionId]).catch(()=>{});
}

// Escapes user-entered text (player names) before innerHTML interpolation.
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const DISNEY_AVATARS = ['🐭','👸','🦁','🤠','🐠','❄️','🧚','🧞'];

function disneyAvatar(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffff;
  return DISNEY_AVATARS[h % DISNEY_AVATARS.length];
}

function streakStars(streak) {
  const filled = Math.min(streak, 5);
  const empty  = 5 - filled;
  return `<span class="stars-filled">${'★'.repeat(filled)}</span><span class="stars-empty">${'☆'.repeat(empty)}</span>`
    + (empty ? `<span class="stars-note">${empty} more day${empty !== 1 ? 's' : ''} to 5 stars</span>` : '');
}

function slugId(name) {
  return 'player_' + newGameId();
}

const CAT_LABELS = {
  movies: '🎬 Movies', characters: '🐭 Characters', parks: '🏰 Disney Parks',
  walt: '🎩 Walt Disney', cruise: '⛴️ Cruise Line', music: '🎵 Music & Songs', pixar: '💡 Pixar'
};

function catLabel(c) { return CAT_LABELS[c] || c; }

// excludeIds only matters for a brand-new day's pin generation (see the
// btn-daily-challenge handler) — the review screen's regenerate-from-live-pool
// fallback deliberately calls this with no excludeIds, since "what's recently
// seen right now" has no meaning when reconstructing a past day.
function getDailyQuestions(count = 10, daysAgo = 0, excludeIds = new Set()) {
  return pickDailyQuestions(QUESTIONS, dayKey(daysAgo), count, excludeIds);
}

// =============================================================================
// Sound effects (Web Audio API, synthesized — no audio files needed)
// =============================================================================
const sounds = (() => {
  let ctx = null;
  let _muted = safeLocal.getItem('disney_sound_muted') === '1';

  function getCtx() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, type = 'sine', vol = 0.28) {
    try {
      const c  = getCtx();
      const osc = c.createOscillator();
      const g   = c.createGain();
      osc.connect(g); g.connect(c.destination);
      osc.type = type;
      osc.frequency.value = freq;
      const t0 = c.currentTime + start;
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
      g.gain.linearRampToValueAtTime(0,   t0 + dur);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch(e) {}
  }

  // Frequency sweep — used for the wrong-answer slide-whistle-down. exponentialRamp
  // needs both endpoints > 0, which a musical pitch always satisfies.
  function slide(freqStart, freqEnd, start, dur, type = 'sine', vol = 0.28) {
    try {
      const c   = getCtx();
      const osc = c.createOscillator();
      const g   = c.createGain();
      osc.connect(g); g.connect(c.destination);
      osc.type = type;
      const t0 = c.currentTime + start;
      osc.frequency.setValueAtTime(freqStart, t0);
      osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
      g.gain.linearRampToValueAtTime(0,   t0 + dur);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch(e) {}
  }

  return {
    get muted() { return _muted; },
    toggle() {
      _muted = !_muted;
      safeLocal.setItem('disney_sound_muted', _muted ? '1' : '0');
      return _muted;
    },
    correct() {
      if (_muted) return;
      tone(523.25, 0,   0.12); // C5
      tone(659.25, 0.1, 0.20); // E5
    },
    wrong() {
      if (_muted) return;
      slide(520, 140, 0, 0.32, 'triangle', 0.2); // comedic slide-whistle-down
    },
    fanfare() {
      if (_muted) return;
      if (_season === 'christmas') {
        // "Jingle Bells" (James Lord Pierpont, 1857, public domain): E E E, E E E,
        // E G C D E. Bell timbre: a sine with a quieter octave above, short decay.
        const E = 659.25, G = 783.99, C = 523.25, D = 587.33, beat = 0.15;
        let t = 0;
        [[E,1],[E,1],[E,2],[E,1],[E,1],[E,2],[E,1],[G,1],[C,1.5],[D,0.5],[E,3]].forEach(([f, beats]) => {
          const dur = Math.min(0.55, beat * beats + 0.12);
          tone(f, t, dur, 'sine', 0.24);
          tone(f * 2, t, dur * 0.6, 'sine', 0.07);
          t += beat * beats;
        });
        return;
      }
      // "When you wish upon a star" — Leigh Harline's opening phrase (Pinocchio,
      // 1940), transcribed from a beginner letter-note sheet (noobnotes.net) so the
      // synthesized fanfare is actually recognizable instead of a generic arpeggio.
      // One note corrected from that source: "wish" is the leading tone (C#), not
      // the natural C a beginner sheet would simplify to for playability.
      [
        [293.66, 0],     // D4   When
        [587.33, 0.18],  // D5   you
        [554.37, 0.36],  // C#5  wish  (leading tone — do-do'-ti; a beginner
                         //             sheet's un-sharped "C" reads flat-7 here)
        [493.88, 0.54],  // B4   up-
        [415.30, 0.70],  // G#4  on
        [440.00, 0.86],  // A4   a
        [659.25, 1.04]   // E5   star
      ].forEach(([f, t]) => tone(f, t, 0.22));
    }
  };
})();

// =============================================================================
// Pixie-dust sparkle burst — fired from the tapped answer button on a correct
// answer. Appended to document.body with fixed coords from getBoundingClientRect()
// (not appended inside the button) so ancestor transforms/overflow can't clip it.
// Skipped entirely under prefers-reduced-motion rather than relying on the global
// animation-duration override, since that would still churn the DOM for nothing.
function spawnSparkles(originEl) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect  = originEl.getBoundingClientRect();
  const cx    = rect.left + rect.width / 2;
  const cy    = rect.top + rect.height / 2;
  const count = 7;
  for (let i = 0; i < count; i++) {
    const spark = document.createElement('span');
    spark.className   = 'pixie-spark';
    spark.textContent = _season === 'christmas' ? (i % 2 === 0 ? '❄' : '❅') : (i % 2 === 0 ? '✦' : '✧');
    const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.6 - 0.3);
    const dist  = 40 + Math.random() * 30;
    spark.style.left = cx + 'px';
    spark.style.top  = cy + 'px';
    spark.style.setProperty('--dx', (Math.cos(angle) * dist) + 'px');
    spark.style.setProperty('--dy', (Math.sin(angle) * dist) + 'px');
    spark.addEventListener('animationend', () => spark.remove());
    document.body.appendChild(spark);
  }
}

// Text size (backlog #39): CSS `zoom` on #app (and the confirm sheet and update
// toast, which live outside it) from --text-zoom; the background layers stay put.
// bootstrap.js applies the saved size before first paint; this keeps the
// buttons in step. DEVELOPMENT.md -> "Runtime".
const TEXT_SIZE_KEY = 'disney_text_size';
function applyTextSize(v) {
  const size = textSizeValue(v);
  if (size === '1') document.documentElement.style.removeProperty('--text-zoom');
  else document.documentElement.style.setProperty('--text-zoom', size);
  document.querySelectorAll('.ts-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.size === size)));
}
applyTextSize(safeLocal.getItem(TEXT_SIZE_KEY));
document.querySelectorAll('.ts-btn').forEach(b => b.addEventListener('click', () => {
  safeLocal.setItem(TEXT_SIZE_KEY, textSizeValue(b.dataset.size));
  applyTextSize(b.dataset.size);
}));

// =============================================================================
// Seasonal theme (backlog #40). The look is CSS under body.season-<name>;
// bootstrap.js sets the class before first paint, applySeason() re-applies it
// from activeSeason() (game-logic.js). Sparkles, fanfare, boot quotes and the
// countdown read _season. DEVELOPMENT.md → "Seasonal theme".
// =============================================================================
let _season = null;
function applySeason() {
  _season = activeSeason(location.search);
  for (const name of SEASONS) document.body.classList.toggle('season-' + name, _season === name);
  document.body.dataset.screen = _currentScreen;
  if (_season === 'christmas') {
    drawGarland();
    const header = document.querySelector('#screen-home .home-header');
    if (header && 'ResizeObserver' in window) new ResizeObserver(() => drawGarland()).observe(header);
  }
}

function renderSeasonCountdown(name) {
  const el = document.getElementById('season-countdown');
  const text = _season === 'christmas' ? christmasCountdown(new Date(), name) : null;
  el.textContent = text || '';
  el.classList.toggle('hidden', !text);
}

// String lights hung along the hero card's arched top: swags between anchor
// points spaced along the inset border, one bulb at the bottom of each swag.
// Redrawn when the card changes width, so the arch always matches its corners.
const SVG_NS = 'http://www.w3.org/2000/svg';
const BULB_COLORS = ['#fff3d6', '#ffd27a', '#bfe6ff'];
function drawGarland() {
  const header = document.querySelector('#screen-home .home-header');
  if (!header) return;
  const w = header.offsetWidth;
  let svg = header.querySelector('.xmas-garland');
  if (!w) return;   // home is hidden; the observer redraws when it shows
  if (svg && Number(svg.dataset.w) === w) return;
  const radius = parseFloat(getComputedStyle(header).borderTopLeftRadius) || 90;
  const inset = 8, r = Math.max(10, radius - inset);
  // Points along the arch from the left side (angle 200°) over the top to the right.
  const start = 200 * Math.PI / 180, arcLen = r * (270 * Math.PI / 180 - start), flat = Math.max(0, w - 2 * radius);
  const total = 2 * arcLen + flat;
  const at = d => {
    if (d < arcLen) { const a = start + d / r; return [radius + r * Math.cos(a), radius + r * Math.sin(a)]; }
    if (d <= arcLen + flat) return [radius + (d - arcLen), inset];
    const a = 270 * Math.PI / 180 + (d - arcLen - flat) / r;
    return [w - radius + r * Math.cos(a), radius + r * Math.sin(a)];
  };
  const swags = 2 * Math.max(3, Math.round(total / 72));   // even: the bow sits on the centre anchor
  const pts = Array.from({length: swags + 1}, (_, i) => at(total * i / swags));
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'xmas-garland');
    svg.setAttribute('aria-hidden', 'true');
    header.prepend(svg);
  }
  svg.dataset.w = w;
  svg.setAttribute('width', w);
  svg.setAttribute('height', radius + 20);
  svg.setAttribute('viewBox', `0 0 ${w} ${radius + 20}`);
  svg.replaceChildren();
  const el = (tag, attrs, parent = svg) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    parent.appendChild(node);
    return node;
  };
  const sag = 6;
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  const bulbs = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    d += `Q${mx.toFixed(1)} ${(my + 2 * sag).toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
    bulbs.push([mx, my + sag]);
  }
  el('path', {d, fill: 'none', stroke: '#5f8a6e', 'stroke-width': 1.2, 'stroke-linecap': 'round', opacity: 0.9});
  bulbs.forEach(([x, y], i) => {
    const color = BULB_COLORS[i % BULB_COLORS.length];
    const g = el('g', {class: 'bulb', transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`,
                       style: `animation-delay:${(-(i * 0.53) % 3.4).toFixed(2)}s`});
    el('circle', {cy: 6.5, r: 7.5, fill: color, opacity: 0.25}, g);
    el('rect', {x: -1.7, y: -0.5, width: 3.4, height: 2.8, rx: 0.6, fill: '#8a7a55'}, g);
    el('ellipse', {cy: 6, rx: 2.9, ry: 4, fill: color}, g);
  });
  // A cranberry bow where the string is tied at the top of the arch.
  const bow = el('g', {transform: `translate(${(w / 2).toFixed(1)} ${inset + 1})`});
  el('path', {d: 'M-1 4C-4 12-6 16-9 19L-5 18-3 21C-1 16 0 10 1 4ZM1 4C4 12 6 16 9 19L5 18 3 21C1 16 0 10-1 4Z', fill: '#971438'}, bow);
  el('path', {d: 'M0 1C-4-5-12-6-12 0-12 6-4 5 0 1ZM0 1C4-5 12-6 12 0 12 6 4 5 0 1Z', fill: '#b8204c', stroke: '#ef6c89', 'stroke-width': 0.8}, bow);
  el('circle', {cy: 1, r: 2.6, fill: '#d63a62', stroke: '#ef6c89', 'stroke-width': 0.6}, bow);
}

// =============================================================================
// Screen navigation
// =============================================================================
// Moves focus to the new screen's heading (or the screen itself, if it has
// none) so screen-reader/keyboard users get an announcement of where they
// landed instead of focus silently staying on a now-hidden button.
let _currentScreen = 'screen-home';

const WIPE_SETTLE_MS = 700;   // longer than style.css's 0.35s circleWipeIn
function showScreen(id) {
  if(id!==_currentScreen) _navigationEpoch++;
  if(id==='screen-game') document.getElementById('update-toast').classList.add('hidden');
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  const el = document.getElementById(id);
  // The wipe only plays on a real screen change; 'settled' then ends it by timer, so
  // a browser that freezes animations can't leave the screen invisible.
  if(id!==_currentScreen) el.classList.remove('settled');
  el.classList.remove('hidden');
  setTimeout(() => { if(_currentScreen===id) el.classList.add('settled'); }, WIPE_SETTLE_MS);
  _currentScreen = id;
  document.body.dataset.screen = id;   // seasonal snow keeps the game screen calm
  syncHistory(id);
  window.scrollTo(0, 0);
  const target = el.querySelector('h1, h2') || el;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  if (id !== 'screen-game') maybeShowUpdateToast();
}

// =============================================================================
// BACK BUTTON (browser history)
// =============================================================================
// Ported from Offline Trivia. Browser history holds at most two entries for
// this app — home (depth 0) and whichever other screen is showing (depth 1;
// moving between non-home screens replaces it). So the phone's Back button
// means "this screen's own Back" instead of closing the installed app, and
// mid-game it opens the same exit confirm as the Exit button. Route every
// screen change through showScreen(); don't push history entries elsewhere.
// No unconditional replaceState at boot: a reload ("Update now", "Tap to
// retry") from a depth-1 screen keeps that entry, and renderHome()'s
// syncHistory collapses it.
let _ignoreNextPop = false;

function historyDepth() {
  return history.state && typeof history.state.depth === 'number' ? history.state.depth : 0;
}

function syncHistory(id) {
  try {
    if (id === 'screen-home') {
      // back() is asynchronous: until its popstate lands, depth still reads 1, and a
      // second back() (two quick renderHome calls) would walk off the app entirely.
      if (historyDepth() > 0 && !_ignoreNextPop) {
        _ignoreNextPop = true; // the popstate this back() triggers isn't a user Back press
        history.back();
      }
    } else if (historyDepth() > 0) {
      history.replaceState({ depth: 1, screen: id }, '');
    } else {
      history.pushState({ depth: 1, screen: id }, '');
    }
  } catch (e) {
    // history API unavailable — Back just won't be intercepted
  }
}

window.addEventListener('popstate', () => {
  if (_ignoreNextPop) { _ignoreNextPop = false; return; }
  if (_confirmState) {
    // Back while a confirm sheet is open just dismisses it; re-push the entry
    // the Back press consumed so the app stays on this screen.
    history.pushState({ depth: 1, screen: _currentScreen }, '');
    _confirmState.close(null);
    return;
  }
  if (historyDepth() > 0) {
    // Forward navigation onto our depth-1 entry — nothing to restore.
    _ignoreNextPop = true;
    history.back();
    return;
  }
  if (_currentScreen === 'screen-home') return;
  // Re-push first so a cancelled confirm (or a non-home target) leaves the app
  // on a depth-1 entry; going home collapses it again via syncHistory.
  history.pushState({ depth: 1, screen: _currentScreen }, '');
  if (_currentScreen === 'screen-game') { exitGameFlow(); return; }
  const backBtn = document.querySelector(`#${_currentScreen} .btn-back`);
  if (backBtn) backBtn.click();
  else renderHome();
});

// =============================================================================
// CONFIRM SHEET
// =============================================================================
// In-theme replacement for confirm()/alert(). Resolves true (confirm button),
// false (cancel button), or null (dismissed: Escape, tapping the backdrop, or
// the phone's Back button) — callers that need "decide later" treat null
// differently from an explicit cancel. Behaves like a real modal: #app goes
// inert, focus moves in and back out, Tab cycles between the two buttons.
// single: true hides the cancel button (alert-style).
let _confirmState = null;

function showConfirm({ title, message, confirmText = 'OK', cancelText = 'Cancel', danger = false, single = false }) {
  if (_confirmState) return Promise.resolve(null); // never stack two sheets (double-tap, Back while open)
  const overlay = document.getElementById('confirm-overlay');
  const okBtn   = document.getElementById('confirm-ok');
  const noBtn   = document.getElementById('confirm-cancel');
  const app     = document.getElementById('app');
  const previouslyFocused = document.activeElement;

  document.getElementById('confirm-title').textContent   = title;
  document.getElementById('confirm-message').textContent = message;
  okBtn.textContent = confirmText;
  noBtn.textContent = cancelText;
  overlay.querySelector('.confirm-sheet').classList.toggle('danger', danger);
  overlay.querySelector('.confirm-actions').classList.toggle('single', single);

  return new Promise(resolve => {
    function onKeyDown(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      else if (e.key === 'Tab' && !single) {
        e.preventDefault();
        (document.activeElement === noBtn ? okBtn : noBtn).focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
      }
    }
    const onOk  = () => close(true);
    const onNo  = () => close(false);
    const onBackdrop = e => { if (e.target === overlay) close(null); };
    function close(result) {
      overlay.classList.add('hidden');
      app.inert = false;
      okBtn.removeEventListener('click', onOk);
      noBtn.removeEventListener('click', onNo);
      overlay.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKeyDown, true);
      _confirmState = null;
      if (previouslyFocused && document.contains(previouslyFocused) && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus({ preventScroll: true });
      }
      resolve(result);
    }
    _confirmState = { close };
    okBtn.addEventListener('click', onOk);
    noBtn.addEventListener('click', onNo);
    overlay.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKeyDown, true);
    overlay.classList.remove('hidden');
    app.inert = true;
    // Cancel is the safe default focus for two-button sheets.
    (single ? okBtn : noBtn).focus();
  });
}

function showAlert(title, message) {
  return showConfirm({ title, message, confirmText: 'OK', single: true });
}

// =============================================================================
// UPDATE-AVAILABLE TOAST
// =============================================================================
// Update probes bypass the offline cache. Re-fetch index.html and compare
// its bootstrap.js?v=
// against the one this page actually loaded with. Comparing the same string
// from the same file (not APP_VERSION) means a forgotten bump in one place
// can't produce a toast that never goes away.
const UPDATE_CHECK_MIN_GAP_MS = 60 * 1000;
const UPDATE_CHECK_INTERVAL_MS = 20 * 60 * 1000;
let _lastUpdateCheck = 0;
let _pendingUpdateVersion = null;

function loadedAppVersion() {
  const s = document.querySelector('script[src*="bootstrap.js"]') || document.querySelector('script[src*="app.js"]');
  const m = s && s.getAttribute('src').match(/(?:app|bootstrap)\.js\?v=([^"'&]+)/);
  return m ? m[1] : null;
}

async function checkForUpdate() {
  if (Date.now() - _lastUpdateCheck < UPDATE_CHECK_MIN_GAP_MS) return;
  _lastUpdateCheck = Date.now();
  const current = loadedAppVersion();
  if (!current) return;
  try {
    // The ?t= buster gets past GitHub Pages' ~10 min CDN max-age; no-store only bypasses the browser cache.
    const res = await fetchWithTimeout('index.html?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const m = (await res.text()).match(/(?:app|bootstrap)\.js\?v=([^"'&]+)/);
    if (m && m[1] !== current) {
      _pendingUpdateVersion = m[1];
      maybeShowUpdateToast();
    }
  } catch (e) {
    // Offline / flaky wifi — silently try again next time.
  }
}

// Never shown mid-game: answers are checkpointed, but an update should not
// interrupt play. The pending
// version is surfaced by showScreen() once the player lands anywhere else.
function maybeShowUpdateToast() {
  if (!_pendingUpdateVersion) return;
  if (!document.getElementById('screen-game').classList.contains('hidden')) return;
  let dismissed = null;
  try { dismissed = sessionStorage.getItem('disney_update_dismissed'); } catch (e) {}
  if (dismissed === _pendingUpdateVersion) return;
  document.getElementById('update-toast').classList.remove('hidden');
}

document.getElementById('btn-update-reload').addEventListener('click', () => location.reload());
document.getElementById('btn-update-dismiss').addEventListener('click', () => {
  try { sessionStorage.setItem('disney_update_dismissed', _pendingUpdateVersion); } catch (e) {}
  document.getElementById('update-toast').classList.add('hidden');
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { checkForUpdate(); refreshDayState(); syncUnsavedGames(); }
});
window.addEventListener('online', () => { syncUnsavedGames(); if (_currentScreen === 'screen-home') renderHome(); });
setInterval(() => {
  if (document.visibilityState === 'visible') checkForUpdate();
}, UPDATE_CHECK_INTERVAL_MS);

// =============================================================================
// HOME SCREEN
// =============================================================================
let _homeRetryTimer = null;
// `known`: an already-loaded player list to show instead of fetching again.
// Also bound directly to click events, so any argument's fields may be undefined.
async function renderHome({known, note}={}) {
  showScreen('screen-home');
  document.getElementById('player-added').textContent = note || '';
  updateResetClock();
  document.getElementById('app-version').textContent = 'v' + APP_VERSION;

  document.getElementById('add-user-form').classList.add('hidden');
  document.getElementById('btn-show-add-user').classList.remove('hidden');
  document.getElementById('new-user-input').value = '';
  document.getElementById('add-user-error').classList.add('hidden');

  // Decide the mode from the stored player before loading, so a logged-in player
  // is greeted at once and never sees "Who's playing?" while the list loads.
  const stored = storedDevicePlayer();
  const rememberedId = stored?.id || null;
  setHomeMode(stored);
  const list = document.getElementById('user-list');
  list.innerHTML = '<p class="load-status">Loading…</p>';
  const epoch=_navigationEpoch;

  let users;
  clearTimeout(_homeRetryTimer);
  try {
    [users] = known ? [known] : await Promise.all([storage.getUsers(), loadVoids()]);
  } catch (e) {
    if(epoch!==_navigationEpoch || _currentScreen!=='screen-home') return;
    list.innerHTML = `<p class="load-error">Couldn't load players. Trying again automatically…<br><small>${esc(e.message || e)}</small><br><a href="" onclick="location.reload()">Tap to retry now</a></p>`;
    _homeRetryTimer = setTimeout(() => { if (_currentScreen === 'screen-home' && document.visibilityState === 'visible') renderHome(); }, 10000);
    return;
  }
  if(epoch!==_navigationEpoch || _currentScreen!=='screen-home') return;
  _lastUsers = users;
  list.innerHTML = '';

  // Logged in (a confirmed player for this device): greeting plus only their own
  // card. Logged out, or a stale id (player removed): the name-only picker.
  const remembered = users.find(u => u.id === rememberedId) || null;
  if (remembered) safeLocal.setItem(DEVICE_USER_NAME_KEY, remembered.name);   // follows a rename
  setHomeMode(remembered);
  const today  = todayKey();
  const curMonth = monthKey();

  (remembered ? [remembered] : users).forEach(user => {
    const card       = document.createElement('button');
    card.type='button';
    card.className   = remembered ? 'user-card user-card-me' : 'user-card';
    card.innerHTML = remembered ? `
      <div class="user-avatar">${disneyAvatar(user.name)}</div>
      <div class="user-info">
        <div class="user-name">More games &amp; practice</div>
        <div class="user-stats">Custom games, missed questions, weakest category</div>
      </div>
      <span class="user-arrow">›</span>
    ` : `
      <div class="user-avatar">${disneyAvatar(user.name)}</div>
      <div class="user-info"><div class="user-name">${esc(user.name)}</div></div>
      <span class="user-arrow">›</span>
    `;
    if (remembered) card.setAttribute('aria-label', `More games and practice for ${user.name}`);
    card.addEventListener('click', () => pickPlayer(user, remembered));
    list.appendChild(card);
  });

  renderHomeDaily(remembered);
  renderStandings(users, remembered, curMonth);

  // Dated, so a card rolling over at the daily reset never looks like a lost score.
  document.getElementById('daily-card-date').textContent = friendlyDate(today);
  document.getElementById('yesterday-card-date').textContent = friendlyDate(dayKey(1));

  // Daily challenge comparison card
  const dailyCard = document.getElementById('daily-card');
  const dailyBody = document.getElementById('daily-card-body');
  dailyBody.innerHTML = '';
  const getTodayData = u => u.lastDailyDate === today ? { score: u.lastDailyScore, points: u.lastDailyPoints } : null;
  dailyStandings(users, getTodayData).forEach(({ user, result: played }) => {
    const row    = document.createElement('div');
    row.className = 'daily-cmp-row';
    if (played) {
      row.innerHTML = `
        <span class="dcmp-name">${disneyAvatar(user.name)} ${esc(user.name)}</span>
        <span class="dcmp-score">${esc(played.score ?? 0)}/10 · <strong>${(Number(played.points)||0).toLocaleString()} pts</strong> ✓</span>
      `;
    } else {
      row.innerHTML = `
        <span class="dcmp-name">${disneyAvatar(user.name)} ${esc(user.name)}</span>
        <span class="dcmp-not-played">—</span>
      `;
    }
    dailyBody.appendChild(row);
  });
  dailyCard.classList.toggle('hidden', users.length === 0);

  // Yesterday's challenge — checks lastDailyDate (haven't played today yet) and
  // prevDailyDate (already played today, yesterday's data shifted to prev slot)
  const yesterday     = dayKey(1);
  const yesterdayCard = document.getElementById('yesterday-card');
  const yesterdayBody = document.getElementById('yesterday-card-body');
  yesterdayBody.innerHTML = '';
  const getYesterdayData = u => {
    if (u.lastDailyDate === yesterday) return { score: u.lastDailyScore, points: u.lastDailyPoints };
    if (u.prevDailyDate === yesterday) return { score: u.prevDailyScore, points: u.prevDailyPoints };
    return null;
  };
  const anyYesterday = users.some(u => getYesterdayData(u));
  if (anyYesterday) {
    dailyStandings(users, getYesterdayData).forEach(({ user, result: yd }) => {
      const row = document.createElement('div');
      row.className = 'daily-cmp-row';
      if (yd) {
        row.innerHTML = `
          <span class="dcmp-name">${disneyAvatar(user.name)} ${esc(user.name)}</span>
          <span class="dcmp-score">${esc(yd.score ?? 0)}/10 · <strong>${(Number(yd.points)||0).toLocaleString()} pts</strong> ✓</span>
        `;
      } else {
        row.innerHTML = `
          <span class="dcmp-name">${disneyAvatar(user.name)} ${esc(user.name)}</span>
          <span class="dcmp-not-played">—</span>
        `;
      }
      yesterdayBody.appendChild(row);
    });
  }
  yesterdayCard.classList.toggle('hidden', !anyYesterday);

  renderHomeworkCard();
  renderSyncStatus(_syncTimer ? 1 : 0);
  renderFlagNotices(remembered);   // last and not awaited: never delays the list
}

// "Your report was fixed" (backlog #38): one card per newly resolved report of the
// logged-in player, newest first, at most three (flagNotices). "Got it" is kept on
// this device and sent to the server (backlog #48), so it holds on every device even if
// this one forgets. A send that fails is repeated on a later launch. A failed or slow
// fetch just shows nothing.
const FLAG_SEEN_PREFIX = 'disney_flag_seen_';
let _flagNoticeToken = 0;
const _flagSeenSent = new Set();   // one try per decision per launch
function sendFlagSeen(flagId, resolutionId) {
  if (!flagId || _flagSeenSent.has(resolutionId)) return;
  _flagSeenSent.add(resolutionId);
  storage.markFlagSeen(flagId, resolutionId).catch(() => {});
}
function flagSeenList(userId) {
  try { const v = JSON.parse(safeLocal.getItem(FLAG_SEEN_PREFIX + userId)); return Array.isArray(v) ? v : null; }
  catch { return null; }
}
async function renderFlagNotices(user) {
  const box = document.getElementById('flag-notices');
  const token = ++_flagNoticeToken;
  const clear = () => { box.innerHTML = ''; box.classList.add('hidden'); };
  if (!user) { clear(); return; }
  let flags;
  try { flags = await storage.getResolvedFlags(user.name); } catch { flags = null; }
  if (token !== _flagNoticeToken || _currentScreen !== 'screen-home') return;
  if (!flags) { clear(); return; }
  const {show, seen, unsent} = flagNotices(flags, flagSeenList(user.id));
  if (seen) safeLocal.setItem(FLAG_SEEN_PREFIX + user.id, JSON.stringify(seen));
  unsent.forEach(n => sendFlagSeen(n.id, n.resolutionId));
  box.innerHTML = show.map(n => `
    <div class="flag-notice" data-flag="${esc(n.id)}" data-resolution="${esc(n.resolutionId)}">
      <p class="flag-notice-title">${n.outcome === 'fixed'
        ? `✓ Thanks, ${esc(user.name)}! We fixed the question you reported:`
        : `🔍 Thanks, ${esc(user.name)}! We checked the question you reported and it stands:`}</p>
      <p class="flag-notice-q">“${esc(n.questionText)}”</p>
      ${n.reason ? `<p class="flag-notice-reason"><span>Why:</span> ${esc(n.reason)}</p>` : ''}
      <button type="button" class="flag-notice-ok">Got it</button>
    </div>`).join('');
  box.classList.toggle('hidden', !show.length);
  box.querySelectorAll('.flag-notice-ok').forEach(btn => btn.addEventListener('click', () => {
    const card = btn.closest('.flag-notice'), id = card.dataset.resolution;
    const list = (flagSeenList(user.id) || []).filter(x => x !== id).concat(id).slice(-200);
    safeLocal.setItem(FLAG_SEEN_PREFIX + user.id, JSON.stringify(list));
    sendFlagSeen(card.dataset.flag, id);
    card.remove();
    if (!box.querySelector('.flag-notice')) box.classList.add('hidden');
  }));
}

// Remembered player (owner request 2026-11-28): the first pick on a device asks
// "Play as X?"; once confirmed, the device is "logged in" as X: home greets them
// and shows only their card until they log out. This prevents mis-taps; it is not
// access control (anyone can log out), in keeping with the no-accounts choice
// (SECURITY.md).
const DEVICE_USER_KEY = 'disney_device_user';
const DEVICE_USER_NAME_KEY = 'disney_device_user_name';   // greeting before the list loads
safeLocal.removeItem('disney_last_user'); // superseded: was set on every tap, unconfirmed
function storedDevicePlayer() {
  const id = safeLocal.getItem(DEVICE_USER_KEY);
  return id ? {id, name: safeLocal.getItem(DEVICE_USER_NAME_KEY) || ''} : null;
}

async function pickPlayer(user, remembered) {
  if (remembered) { selectUser(user); return; }   // logged in: only their own card is shown
  const ok = await showConfirm({
    title: `Play as ${user.name}?`,
    message: `This device will remember you and say hello next time. Not ${user.name}? Tap Cancel and pick your own name.`,
    confirmText: "Yes, that's me", cancelText: 'Cancel'
  });
  if (ok !== true || _currentScreen !== 'screen-home') return;
  safeLocal.setItem(DEVICE_USER_KEY, user.id);
  safeLocal.setItem(DEVICE_USER_NAME_KEY, user.name);
  selectUser(user);
}

// Home's two states. Logged in: greeting, own card, "Not X? Log out"; no picker
// label and no Add Player. Logged out: "Who's playing?" picker with Add Player.
// A remembered player whose name isn't loaded yet keeps the greeting hidden.
function setHomeMode(player) {
  const name = player?.name || '';
  document.getElementById('players-label').classList.toggle('hidden', !!player);
  document.getElementById('add-user-section').classList.toggle('hidden', !!player);
  document.getElementById('home-greeting').classList.toggle('hidden', !name);
  document.getElementById('btn-logout').classList.toggle('hidden', !name);
  document.getElementById('greeting-name').textContent = name;
  document.getElementById('logout-name').textContent = name;
  renderSeasonCountdown(name);
  // Remembered player: the one-tap daily shows at once, disabled until the
  // list arrives (renderHomeDaily), so the layout never jumps.
  renderHomeDaily(null, !!player);
}

// One-tap daily on logged-in home (backlog #33): the same three states as the
// setup screen's button (dailyButtonState), plus the streak line under it.
let _homeDailyUser = null;
function renderHomeDaily(user, loading = false) {
  const wrap = document.getElementById('home-daily');
  const btn = document.getElementById('btn-home-daily');
  const line = document.getElementById('home-daily-streak');
  _homeDailyUser = user;
  wrap.classList.toggle('hidden', !user && !loading);
  btn.classList.remove('done');
  if (!user) { btn.disabled = true; btn.textContent = 'Loading…'; line.innerHTML = ''; return; }
  const today = todayKey();
  const {state, resumeCount} = dailyButtonState(user, getDailyProgress(user.id), today, _voids);
  const streak = liveDailyStreak(user, today, _voids);
  btn.disabled = state === 'void';
  if (state === 'void') {
    btn.textContent = "Today's challenge was cancelled";
    line.textContent = voidLine(streak);
    return;
  }
  btn.textContent = state === 'played' ? '✓ Played today · Review answers'
    : state === 'resume' ? `▶️ Resume today's challenge (${Number(resumeCount)}/10)`
    : "⭐ Play today's challenge";
  btn.classList.toggle('done', state === 'played');
  line.innerHTML = streak > 0
    ? `🔥 ${Number(streak)} day streak${state === 'played' ? '' : ' · keep it going'}<span class="streak-stars" aria-hidden="true">${streakStars(streak)}</span>`
    : 'Same 10 questions for everyone today. Start your streak!';
}

function voidLine(streak) {
  return streak > 0 ? `🔥 Your ${Number(streak)} day streak is safe. A new challenge starts at the next reset.`
    : 'A new challenge starts at the next reset.';
}

document.getElementById('btn-home-daily').addEventListener('click', async () => {
  const user = _homeDailyUser, btn = document.getElementById('btn-home-daily');
  if (!user || btn.disabled || _startInFlight) return;
  currentUser = user; _offlinePractice = false;
  const today = todayKey();
  if (dailyButtonState(user, getDailyProgress(user.id), today).state === 'played') { renderDailyReview('home', today); return; }
  // selectUser's prompts: an unfinished earlier daily here; a saved regular game
  // inside startDaily (offerGameResume('start')).
  const pending = oldestPendingDaily(user.id);
  if (pending && pending.dateKey < today) {
    btn.disabled = true;   // no second prompt from a double tap
    const r = await offerUnfinishedDaily(user, 'screen-home');
    btn.disabled = false;
    if (r === 'navigated') return;
  }
  if (currentUser?.id !== user.id || _currentScreen !== 'screen-home') return;
  startDaily(today, null, {button: btn, back: 'home'});
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  const name = document.getElementById('logout-name').textContent;
  const ok = await showConfirm({
    title: `Log out ${name}?`,
    message: 'This device will forget you and show the player list. Your scores, streak and any unfinished games stay saved.',
    confirmText: 'Log out', cancelText: 'Stay'
  });
  if (ok !== true || _currentScreen !== 'screen-home') return;
  safeLocal.removeItem(DEVICE_USER_KEY);
  safeLocal.removeItem(DEVICE_USER_NAME_KEY);
  currentUser = null;   // a real logout: session-gated extras (homework shuffle) go too
  setHomeMode(null);    // now, in case the reload below can't reach the server
  renderHomeworkCard();
  renderHome();
});

// Monthly standings: the rivalry numbers that used to sit on every player card.
// Same points as the leaderboard's "This Month" view (effectivePeriodPoints).
function renderStandings(users, me, curMonth) {
  const card = document.getElementById('standings-card');
  const body = document.getElementById('standings-body');
  body.innerHTML = '';
  card.classList.toggle('hidden', users.length === 0);
  // Named from curMonth (08:00 UTC rollover), not the local clock, so the label
  // always matches the points.
  document.getElementById('standings-month').textContent =
    new Date(curMonth + '-15T12:00:00Z').toLocaleDateString('en-US', {month: 'long', timeZone: 'UTC'});
  const medals = ['🥇', '🥈', '🥉'];
  users.map(u => ({u, pts: Number(effectivePeriodPoints(u, curMonth)) || 0}))
    .sort((a, b) => b.pts - a.pts || a.u.name.localeCompare(b.u.name))
    .forEach(({u, pts}, i) => {
      const streak = liveDailyStreak(u, todayKey(), _voids);
      const row = document.createElement('div');
      row.className = 'daily-cmp-row' + (me && u.id === me.id ? ' standings-me' : '');
      row.innerHTML = `
        <span class="dcmp-name">${pts > 0 ? (medals[i] || `${i + 1}.`) : '·'} ${disneyAvatar(u.name)} ${esc(u.name)}</span>
        <span class="standings-stat">${streak > 0 ? `🔥 ${streak} · ` : ''}<strong>${pts.toLocaleString()} pts</strong></span>
      `;
      body.appendChild(row);
    });
}
document.getElementById('btn-standings-leaderboard').addEventListener('click', () => renderLeaderboard('month'));

async function selectUser(user) {
  currentUser = user; _offlinePractice=false;
  renderSettings();
  const hadCheckpoint = !!getGameCheckpoint(user.id);
  await offerGameResume('select');
  if (!hadCheckpoint) offerUnfinishedDaily(user);
}

// An earlier day's challenge that was started but not finished on this phone.
// Asked as soon as the player is picked, so nobody has to remember the button,
// and before home's one-tap daily (screen 'screen-home'). Returns 'navigated'
// when it started the earlier challenge, else 'proceed'.
async function offerUnfinishedDaily(user, screen='screen-settings') {
  const pending=oldestPendingDaily(user.id);
  if(!pending || currentUser?.id!==user.id || _currentScreen!==screen) return 'proceed';
  const left=pending.questions?.length ? pending.questions.length-pending.answers.length : null;
  if(left===0) return 'proceed';   // fully answered: syncUnsavedGames saves it without asking
  // Its day has reset, so it can only be finished as practice (backlog #22).
  // Discard ends the question for good; dismissing just asks again next time.
  const ok=await showConfirm({
    title:'Finish your challenge?',
    message:`You started the Daily Challenge from ${friendlyDate(pending.dateKey)}${left ? ` and have ${left} question${left!==1?'s':''} left` : ''}. That day has ended, so it won't count toward scores, but you can still finish it for practice.`,
    confirmText:'Finish for practice', cancelText:'Discard'
  });
  if(currentUser?.id!==user.id || _currentScreen!==screen) return 'navigated';   // moved on meanwhile
  if(ok===true) { startDaily(pending.dateKey,pending); return 'navigated'; }
  if(ok===false) { clearDailyProgress(user.id,pending.dateKey); if(screen==='screen-settings') renderSettings(); }
  return 'proceed';
}
function oldestPendingDaily(userId) {
  return unfinishedDailies(pendingDailies(userId),currentUser,todayKey(),_voids)[0] || null;
}

// Add player
document.getElementById('btn-show-add-user').addEventListener('click', () => {
  document.getElementById('add-user-form').classList.remove('hidden');
  document.getElementById('btn-show-add-user').classList.add('hidden');
  document.getElementById('new-user-input').focus();
});

document.getElementById('btn-cancel-add-user').addEventListener('click', () => {
  document.getElementById('add-user-form').classList.add('hidden');
  document.getElementById('btn-show-add-user').classList.remove('hidden');
  document.getElementById('new-user-input').value = '';
});

document.getElementById('btn-add-user').addEventListener('click', addUser);
document.getElementById('new-user-input').addEventListener('keydown', e => { if (e.key === 'Enter') addUser(); });
document.getElementById('new-user-input').addEventListener('input', () => {
  document.getElementById('add-user-error').classList.add('hidden');
});

async function addUser() {
  const input = document.getElementById('new-user-input');
  const errEl = document.getElementById('add-user-error');
  const btn   = document.getElementById('btn-add-user');
  const name  = input.value.trim();
  if (btn.disabled) return;
  if (!name) {
    errEl.textContent = 'Type a name first.';
    errEl.classList.remove('hidden');
    input.focus();
    return;
  }
  btn.disabled = true;
  errEl.classList.add('hidden');
  try {
    const users = await storage.getUsers();
    if (users.some(u => u.name.trim().toLowerCase() === name.toLowerCase())) {
      errEl.textContent = `There's already a player named ${name}.`;
      errEl.classList.remove('hidden');
      return;
    }
    const user = await storage.saveUser({ id: slugId(name), name, totalAnswered: 0, totalCorrect: 0, gamesPlayed: 0, totalPoints: 0 });
    // Shown from the list just read: a slow second read made a successful add look failed.
    renderHome({ known: [...users, user], note: `✓ ${name} added. Tap the name below to play.` });
  } catch (e) {
    errEl.textContent = "Couldn't add player — check your connection.";
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
  }
}

// Leaderboard links
// Bound via an arrow wrapper, not passed directly — a direct listener would
// forward the click Event as renderLeaderboard's `mode` arg, corrupting _lbMode.
document.getElementById('btn-go-leaderboard').addEventListener('click', () => renderLeaderboard());
document.getElementById('btn-leaderboard-back').addEventListener('click', () => renderHome());
document.getElementById('btn-results-leaderboard').addEventListener('click', () => renderLeaderboard());

// =============================================================================
// LEADERBOARD
// =============================================================================
// Lifetime totalPoints never resets, so once one player pulls ahead the
// trailing player has nothing left to play for. "This Month" gives a
// regularly-resetting board (see monthKey()) so there's always a fresh race;
// "Last Month" (prevMonthKey()) lets that race be looked back on once it ends.
let _lbRequest=0;
let _lbMode = 'lifetime'; // 'lifetime' | 'month' | 'lastmonth'

const LB_PERIOD_KEY = { month: monthKey, lastmonth: prevMonthKey };

async function renderLeaderboard(mode) {
  if (mode) _lbMode = mode;
  const request=++_lbRequest, requestedMode=_lbMode;
  showScreen('screen-leaderboard');
  document.querySelectorAll('#lb-mode-group .pill').forEach(p => (p.classList.toggle('active', p.dataset.mode === _lbMode),p.setAttribute('aria-pressed',String(p.dataset.mode===_lbMode))));

  const isPeriod   = _lbMode !== 'lifetime';
  const periodKey  = isPeriod ? LB_PERIOD_KEY[_lbMode]() : null;
  const list       = document.getElementById('leaderboard-list');
  const empty      = document.getElementById('leaderboard-empty');
  empty.classList.add('hidden');
  list.innerHTML = '<p class="load-status">Loading leaderboard…</p>';

  let users;
  try {
    users = await storage.getLeaderboard(periodKey);
    if(request!==_lbRequest || _currentScreen!=='screen-leaderboard') return;
  } catch (e) {
    if(request!==_lbRequest || _currentScreen!=='screen-leaderboard') return;
    list.innerHTML = `<p class="load-error">Couldn't load the leaderboard.<br><small>${esc(e.message || e)}</small><br><a href="" onclick="location.reload()">Tap to retry</a></p>`;
    return;
  }
  list.innerHTML = '';

  const medals = ['🥇', '🥈', '🥉'];

  if (!users.length) { empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');

  const periodLabel = requestedMode === 'month' ? 'this month' : 'last month';

  users.forEach((u, i) => {
    const entry      = document.createElement('div');
    entry.className  = `lb-entry${i < 3 ? ' rank-' + (i + 1) : ''}`;
    const percentage = !isPeriod && u.totalAnswered ? Math.round((u.totalCorrect / u.totalAnswered) * 100) : null;
    const detail      = isPeriod
      ? `🗓️ Points ${periodLabel}`
      : (u.totalAnswered ? `${u.totalAnswered} q · ${u.gamesPlayed} game${u.gamesPlayed !== 1 ? 's' : ''}` : 'No games yet');
    const pts = (Number(isPeriod ? u.effectivePeriodPoints : u.totalPoints) || 0).toLocaleString();
    entry.innerHTML = `
      <div class="lb-rank">${medals[i] || (i + 1)}</div>
      <div class="lb-avatar">${disneyAvatar(u.name)}</div>
      <div class="lb-info">
        <div class="lb-name">${esc(u.name)}</div>
        <div class="lb-detail">${detail}</div>
      </div>
      <div class="lb-score-block">
        <div class="lb-pts">${pts}</div>
        ${isPeriod ? '' : `<div class="lb-pct">${percentage !== null ? percentage + '%' : '—'}</div>`}
      </div>
    `;
    list.appendChild(entry);
  });
}

document.getElementById('lb-mode-group').addEventListener('click', e => {
  const pill = e.target.closest('.pill');
  if (!pill) return;
  renderLeaderboard(pill.dataset.mode);
});

// =============================================================================
// WEEKLY HOMEWORK — a new movie assigned every Thursday for family movie night
// =============================================================================

// Older saved states used a bare watchedIds:[id,...] array with no per-movie date.
// Upgrades those in place to watched:[{id, watchedAt}, ...] so date-sorting always works.
function normalizeHomeworkState(state) {
  if (state.watched) return state;
  const fallbackDate = state.pickedAt || new Date(0).toISOString();
  const watched = (state.watchedIds || []).map(id => ({ id, watchedAt: fallbackDate }));
  const { watchedIds, ...rest } = state;
  return { ...rest, watched };
}

// Homework actions are applied by storage.updateHomework() via data-logic.js.
// 'refresh' (boot/foreground) rolls a past week to a new pick; the outgoing movie
// is NOT assumed watched — only an explicit 'watch' marks it. 'shuffle' re-draws
// this week's pick; 'unwatch' returns a movie to the pool.
let _homeworkRequest=0;
async function changeHomework(action) {
  const request=++_homeworkRequest;
  const next=await storage.updateHomework(action,MOVIES,homeworkWeekKey(),new Date().toISOString());
  if(request===_homeworkRequest) homeworkState=normalizeHomeworkState(next);
}
async function rollHomeworkIfStale() { await changeHomework({type:'refresh'}); }
async function shuffleHomework() { await changeHomework({type:'shuffle'}); }
async function removeFromWatched(movieId) { await changeHomework({type:'unwatch',movieId}); }

function renderHomeworkCard() {
  const card = document.getElementById('homework-card');
  if (!homeworkState || !MOVIES.length) { card.classList.add('hidden'); return; }
  const movie = MOVIES.find(m => m.id === homeworkState.movieId);
  if (!movie) { card.classList.add('hidden'); return; }

  card.classList.remove('hidden');
  document.getElementById('homework-movie-title').textContent = `${movie.title} (${movie.year})`;

  // Gated on currentUser (this session's actual login), not the remembered
  // device player (disney_device_user) — that persists across sessions on a
  // shared device, so anyone opening the app after Kristen last used it would
  // see the button before ever selecting a player. Requiring a real selectUser()
  // call this session means the button only appears once Kristen has tapped in.
  const isKristen = currentUser && currentUser.id === 'kristen';
  document.getElementById('btn-shuffle-homework').classList.toggle('hidden', !isKristen);

  const watched=homeworkState.watched.some(w=>w.id===homeworkState.movieId);
  document.getElementById('btn-mark-watched').disabled=watched;
  document.getElementById('btn-mark-watched').textContent=watched ? '✓ Watched' : '✓ Mark watched';
  renderWatchedList();
}

const HW_DATE_FMT = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// Renders the full movie pool as two groups: Watched (newest watch date first, with an
// ✕ to un-watch) and everything not yet assigned (alphabetical, read-only). The current
// week's pick is shown separately up top already, so it's excluded from both groups here.
function renderWatchedList() {
  const toggleBtn = document.getElementById('btn-toggle-watched');
  const listEl     = document.getElementById('homework-watched-list');
  if (!MOVIES.length || !homeworkState) { toggleBtn.classList.add('hidden'); return; }

  toggleBtn.classList.remove('hidden');
  const isOpen = !listEl.classList.contains('hidden');
  toggleBtn.textContent = isOpen ? 'Hide Movie List' : '🎬 View Full Movie List';

  const watchedIdSet = new Set(homeworkState.watched.map(w => w.id));

  const watchedMovies = homeworkState.watched
    .slice()
    .sort((a, b) => new Date(b.watchedAt) - new Date(a.watchedAt))
    .map(w => { const m = MOVIES.find(mv => mv.id === w.id); return m ? { ...m, watchedAt: w.watchedAt } : null; })
    .filter(Boolean);

  const unwatchedMovies = MOVIES
    .filter(m => !watchedIdSet.has(m.id) && m.id !== homeworkState.movieId)
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title));

  const watchedHtml = watchedMovies.length
    ? `<div class="watched-section-label">✅ Watched (${watchedMovies.length})</div>` +
      watchedMovies.map(m => `
        <div class="watched-row">
          <span class="watched-title">${esc(m.title)} <span class="watched-year">(${m.year})</span></span>
          <span class="watched-date">${HW_DATE_FMT(m.watchedAt)}</span>
          <button class="watched-remove" data-id="${m.id}" title="Put back in the pool" aria-label="Mark ${esc(m.title)} unwatched">✕</button>
        </div>
      `).join('')
    : '';

  const unwatchedHtml = unwatchedMovies.length
    ? `<div class="watched-section-label">🍿 Not Yet Assigned (${unwatchedMovies.length})</div>` +
      unwatchedMovies.map(m => `
        <div class="watched-row">
          <span class="watched-title">${esc(m.title)} <span class="watched-year">(${m.year})</span></span>
        </div>
      `).join('')
    : '';

  listEl.innerHTML = watchedHtml + unwatchedHtml;
}

document.getElementById('btn-shuffle-homework').addEventListener('click', async () => {
  const btn = document.getElementById('btn-shuffle-homework');
  btn.disabled = true;
  try { await shuffleHomework(); renderHomeworkCard(); }
  catch { await showAlert("Couldn't save homework",'The previous pick is unchanged. Check your connection and try again.'); }
  finally { btn.disabled=false; }
});

document.getElementById('btn-toggle-watched').addEventListener('click', () => {
  document.getElementById('homework-watched-list').classList.toggle('hidden');
  renderWatchedList();
});

document.getElementById('homework-watched-list').addEventListener('click', async e => {
  const btn = e.target.closest('.watched-remove');
  if (!btn) return;
  btn.disabled = true;
  try { await removeFromWatched(parseInt(btn.dataset.id,10)); renderHomeworkCard(); }
  catch { await showAlert("Couldn't save homework",'The watch history is unchanged. Please try again.'); }
  finally {btn.disabled=false;}
});

// =============================================================================
// SETTINGS SCREEN
// =============================================================================
const CAT_ORDER = ['movies', 'characters', 'parks', 'walt', 'cruise', 'music', 'pixar'];

function renderCatStats(user) {
  const section = document.getElementById('cat-stats-section');
  const body    = document.getElementById('cat-stats-body');
  const stats   = user.categoryStats || {};
  const played  = CAT_ORDER.filter(c => stats[c] && stats[c].answered > 0);
  if (played.length === 0) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  body.innerHTML = played.map(c => {
    const { answered, correct } = stats[c];
    const p = Math.round(correct / answered * 100);
    return `<div class="cstat-row">
      <span class="cstat-label">${esc(catLabel(c))}</span>
      <div class="cstat-bar-wrap"><div class="cstat-bar cstat-${c}" style="width:${p}%"></div></div>
      <span class="cstat-pct">${p}%</span>
      <span class="cstat-count">${answered}q</span>
    </div>`;
  }).join('');
}

function renderSettings() {
  showScreen('screen-settings');
  for(const [group,value] of [['difficulty-group',gameSettings.difficulty],['count-group',String(gameSettings.questionCount)]]) {
    document.querySelectorAll('#'+group+' .pill').forEach(p=>{const active=p.dataset.value===value;p.classList.toggle('active',active);p.setAttribute('aria-pressed',String(active));});
  }
  document.querySelectorAll('#category-grid input').forEach(i=>i.checked=gameSettings.categories.includes(i.value));
  document.getElementById('btn-practice-missed').disabled=!(currentUser.missedQuestionIds || []).some(id=>QUESTIONS.some(q=>q.id===id));
  document.getElementById('btn-practice-weakest').disabled=!Object.values(currentUser.categoryStats || {}).some(s=>s.answered>0);
  document.querySelector('.practice-actions').classList.toggle('hidden',document.getElementById('btn-practice-missed').disabled && document.getElementById('btn-practice-weakest').disabled);
  const pending=oldestPendingDaily(currentUser.id);   // the one the button opens
  document.getElementById('btn-pending-daily').classList.toggle('hidden',!pending);
  // Fully answered: a real unsaved game that still counts. Otherwise: practice only.
  const pendingDone=pending && pending.questions?.length && pending.answers.length>=pending.questions.length;
  document.getElementById('btn-pending-daily').textContent=!pending ? ''
    : pendingDone ? 'Save your challenge from '+friendlyDate(pending.dateKey)
    : 'Finish the challenge from '+friendlyDate(pending.dateKey)+' · practice';
  updateResetClock();
  document.getElementById('settings-user-name').textContent = currentUser.name;
  renderCatStats(currentUser);
  updateAvailableHint();

  const today    = todayKey();
  const streak   = liveDailyStreak(currentUser, today, _voids);
  const statusEl = document.getElementById('daily-status');
  const btn      = document.getElementById('btn-daily-challenge');
  // Same decision as home's one-tap button (backlog #33).
  const {state, resumeCount} = dailyButtonState(currentUser, getDailyProgress(currentUser.id), today, _voids);
  const played = state === 'played';
  btn.disabled = _offlinePractice || state === 'void';

  if (played) {
    statusEl.textContent = `✓ Played today · 🔥 ${streak} day streak`;
    statusEl.className   = 'daily-status daily-done';
    btn.textContent      = '📋 Review Today\'s Questions';
    btn.classList.add('done');
  } else if (state === 'void') {
    statusEl.textContent = voidLine(streak);
    statusEl.className   = 'daily-status';
    btn.textContent      = "Today's challenge was cancelled";
    btn.classList.remove('done');
  } else if (resumeCount > 0) {
    statusEl.textContent = `▶️ ${resumeCount} of 10 answered — pick up where you left off`;
    statusEl.className   = 'daily-status daily-active';
    btn.textContent      = `▶️ Resume Daily Challenge (${resumeCount}/10)`;
    btn.classList.remove('done');
  } else if (streak > 0) {
    statusEl.textContent = `🔥 ${streak} day streak — keep it going!`;
    statusEl.className   = 'daily-status daily-active';
    btn.textContent      = '⭐ Daily Challenge';
    btn.classList.remove('done');
  } else {
    statusEl.textContent = 'Same 10 questions for everyone today. Start your streak!';
    statusEl.className   = 'daily-status';
    btn.textContent      = '⭐ Daily Challenge';
    btn.classList.remove('done');
  }
  if(_offlinePractice) statusEl.textContent='Practice games do not save scores. Select a player online to play the daily.';
}

document.getElementById('btn-settings-back').addEventListener('click', renderHome);

// button: the one that launched it (disabled meanwhile); back: where Back from an
// already-played day's review goes ('settings' | 'home').
async function startDaily(date=todayKey(),pending=null,{button=null,back='settings'}={}) {
  if(_startInFlight || _offlinePractice) return;
  _startInFlight=true;
  try { if(!await waitForOwnSave()) return; } finally { _startInFlight=false; }
  if(!pending && currentUser.lastDailyDate===date) { renderDailyReview(back,date); return; }
  _startInFlight=true;
  const owner=currentUser, epoch=_navigationEpoch;
  const btn=button || document.getElementById('btn-daily-challenge'); btn.disabled=true;
  try {
    if(Object.keys(pendingDailies(owner.id)).some(d=>d<date)) {
      await Promise.race([syncUnsavedGames(),new Promise(r=>setTimeout(r,5000))]);
      if(epoch!==_navigationEpoch || currentUser?.id!==owner.id) return;
    }
    if(await offerGameResume('start')!=='proceed') return;
    let questions=pending?.questions;
    if(!questions?.length) {
      [questions]=await Promise.all([storage.getDailyQuestions(date),loadVoids()]);
      if(dailyButtonState(owner,null,date,_voids).state==='void') {   // cancelled since the button was drawn
        if(epoch!==_navigationEpoch || currentUser?.id!==owner.id) return;
        if(back==='home') renderHomeDaily(owner); else renderSettings();
        return;
      }
      if(!questions?.length) {
        const {ids,history}=await dailyExclusionSet(date);
        const candidates=pickDailyQuestions(QUESTIONS,date,10,ids);
        questions=await storage.claimDailyQuestions(date,candidates,QUESTIONS.concat(RETIRED_QUESTIONS),history);
      }
    }
    if(!questions.length || !questions.every(validQuestion) || new Set(questions.map(q=>q.id)).size!==questions.length) throw new Error('This challenge could not be verified. Please try again.');
    if(epoch!==_navigationEpoch || currentUser?.id!==owner.id) return;
    gameState=buildDailyGameState(questions,date);
    loadFamilyAnswers(gameState);
    if(gameState.currentIndex>=questions.length) endGame(); else renderGameQuestion();
  } catch(e) {
    if(epoch===_navigationEpoch) await showAlert("Couldn't load the challenge",e.message || 'Check your connection and try again.');
  } finally {_startInFlight=false;btn.disabled=dailyButtonState(owner,null,todayKey(),_voids).state==='void';}
}
document.getElementById('btn-daily-challenge').addEventListener('click',()=>startDaily());
document.getElementById('btn-pending-daily').addEventListener('click',()=>{
  const pending=oldestPendingDaily(currentUser.id);
  if(pending) startDaily(pending.dateKey,pending);
});

// Difficulty pills
document.getElementById('difficulty-group').addEventListener('click', e => {
  const pill = e.target.closest('.pill');
  if (!pill) return;
  document.querySelectorAll('#difficulty-group .pill').forEach(p => p.classList.remove('active'));
  pill.classList.add('active');
  pill.parentElement.querySelectorAll('.pill').forEach(p=>p.setAttribute('aria-pressed',String(p===pill)));
  gameSettings.difficulty = pill.dataset.value;
  saveSettings(); updateAvailableHint();
});

// Count pills
document.getElementById('count-group').addEventListener('click', e => {
  const pill = e.target.closest('.pill');
  if (!pill) return;
  document.querySelectorAll('#count-group .pill').forEach(p => p.classList.remove('active'));
  pill.classList.add('active');
  pill.parentElement.querySelectorAll('.pill').forEach(p=>p.setAttribute('aria-pressed',String(p===pill)));
  gameSettings.questionCount = parseInt(pill.dataset.value, 10);
  saveSettings(); updateAvailableHint();
});

// Category checkboxes
document.getElementById('category-grid').addEventListener('change', () => {
  gameSettings.categories = [...document.querySelectorAll('#category-grid input:checked')].map(i => i.value);
  saveSettings(); updateAvailableHint();
});

document.getElementById('btn-select-all').addEventListener('click', () => {
  const boxes = [...document.querySelectorAll('#category-grid input')];
  boxes.forEach(i => { i.checked = true; });
  gameSettings.categories = boxes.map(i => i.value);
  saveSettings(); updateAvailableHint();
  boxes[0].focus({ preventScroll: true });   // the button just hid itself
});

function filteredPool() {
  return QUESTIONS.filter(q => {
    const diffOk = gameSettings.difficulty === 'all' || q.difficulty === gameSettings.difficulty;
    return diffOk && gameSettings.categories.includes(q.category);
  });
}

function updateAvailableHint() {
  const pool    = filteredPool();
  const desired = gameSettings.questionCount;
  const hint    = document.getElementById('available-hint');
  const noCats  = gameSettings.categories.length === 0;
  document.getElementById('cat-error').classList.toggle('hidden', !noCats);
  document.getElementById('btn-start-game').disabled = noCats;
  document.getElementById('btn-select-all').classList.toggle('hidden',
    !document.querySelector('#category-grid input:not(:checked)'));
  if (pool.length === 0) {
    hint.textContent = 'No questions match these filters.';
  } else if (pool.length < desired) {
    hint.textContent = `Only ${pool.length.toLocaleString()} question${pool.length !== 1 ? 's' : ''} match — the game will use all of them.`;
  } else {
    hint.textContent = `${pool.length.toLocaleString()} questions available.`;
  }
}

// Starts a fresh regular game from the current settings. Settles any leftover
// checkpoint first (resume it, or commit it and start new).
// The game just finished may still be saving (slow wifi). Starting another one
// waits for that save, so the finished game is neither offered again as
// "unsaved" nor replayed as a second copy; if the save fails, the usual unsaved-game
// prompt follows. Callers hold _startInFlight. False if the player navigated away.
async function waitForOwnSave() {
  if(!gameState?.saving || gameState.userId!==currentUser?.id) return true;
  const epoch=_navigationEpoch, owner=currentUser.id;
  await saveGame(gameState);
  return epoch===_navigationEpoch && currentUser?.id===owner;
}

async function startRegularGame(practicePool=null) {
  if(_startInFlight) return;
  const pool=practicePool || filteredPool();
  if(!pool.length) return;
  _startInFlight=true;
  try {
    if(!_offlinePractice && !await waitForOwnSave()) return;
    const owner=currentUser, epoch=_navigationEpoch;   // after the wait: the save refreshes currentUser
    if(!_offlinePractice && await offerGameResume('start')!=='proceed') return;
    if(epoch!==_navigationEpoch || currentUser?.id!==owner.id) return;
    const count=Math.min(gameSettings.questionCount,pool.length);
    gameState={gameId:newGameId(),userId:owner.id,resetRevision:owner.resetRevision||0,dateKey:todayKey(),
      questions:pickRegularQuestions(pool,capSeenIds(owner.recentQuestionIds||[],getSeenIds(owner.id)),count,Math.random,answeredCounts(owner)),
      currentIndex:0,answers:[],score:0,currentStreak:0,isDaily:false,isPractice:!!practicePool || _offlinePractice,pointsEarned:0,scoreBreakdown:null};
    renderGameQuestion();
  } finally {_startInFlight=false;}
}

document.getElementById('btn-start-game').addEventListener('click', () => {
  startRegularGame();   // disabled with no categories (updateAvailableHint)
});

// =============================================================================
// GAME SCREEN
// =============================================================================
function markDot(dot, correct) {
  dot.classList.add(correct ? 'correct' : 'wrong');
  dot.textContent = correct ? '✓' : '✗';   // not colour alone (colorblind players)
}

function renderMuteButton() {
  const btn = document.getElementById('btn-mute-sound');
  btn.textContent = sounds.muted ? '🔇' : '🔊';
  btn.setAttribute('aria-label', sounds.muted ? 'Unmute sound' : 'Mute sound');
  btn.classList.toggle('muted', sounds.muted);
}

function renderGameQuestion() {
  showScreen('screen-game');
  const q     = gameState.questions[gameState.currentIndex];
  const total = gameState.questions.length;
  const cur   = gameState.currentIndex + 1;

  document.getElementById('game-progress').textContent      = `Q ${cur} of ${total}`;
  document.getElementById('progress-fill').style.width      = `${((cur - 1) / total) * 100}%`;
  document.getElementById('game-score-display').textContent = `${gameState.score} ✓`;

  const dotsWrap = document.getElementById('progress-dots');
  dotsWrap.classList.toggle('hidden', total > 12);
  if (total <= 12) {
    dotsWrap.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const dot = document.createElement('span');
      dot.className = 'progress-dot';
      if (i < gameState.answers.length) {
        markDot(dot, gameState.answers[i].correct);
      } else if (i === gameState.currentIndex) {
        dot.classList.add('current');
      }
      dotsWrap.appendChild(dot);
    }
  }
  const catBadge = document.getElementById('game-cat-badge');
  catBadge.textContent = catLabel(q.category);
  catBadge.className   = `cat-badge cat-${q.category}`;

  const diffEl = document.getElementById('question-diff');
  diffEl.textContent = q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1);
  diffEl.className   = `diff-badge diff-${q.difficulty}`;

  document.getElementById('question-text').textContent = q.question;

  const indices = shuffle([0, 1, 2, 3]);
  shuffledOpts  = indices.map(i => ({ text: q.answers[i], originalIndex: i }));

  const grid   = document.getElementById('answers-grid');
  grid.innerHTML = '';
  const letters = ['A', 'B', 'C', 'D'];

  shuffledOpts.forEach((opt, i) => {
    const btn = document.createElement('button');
    btn.className = 'answer-btn';
    btn.dataset.idx = i;
    btn.innerHTML = `<span class="answer-letter">${letters[i]}</span><span>${esc(opt.text)}</span>`;
    btn.addEventListener('click', () => handleAnswer(i));
    grid.appendChild(btn);
  });

  const banner = document.getElementById('streak-banner');
  if (gameState.currentStreak >= 2) {
    document.getElementById('streak-count').textContent = gameState.currentStreak;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  renderMuteButton();

  document.getElementById('answer-explanation').classList.add('hidden');
  document.getElementById('family-reveal').classList.add('hidden');
  renderPracticeIndicator();
  document.getElementById('feedback-area').classList.add('hidden');
  document.getElementById('flag-form').classList.add('hidden');
  document.getElementById('flag-thanks').classList.add('hidden');
  document.getElementById('flag-comment').value = '';
  document.getElementById('btn-flag').classList.remove('active');
  document.getElementById('btn-flag').disabled = false; // re-enable after a flag on a previous question

  // showScreen() only fires once per game (screen-game has no h1/h2 to land on
  // anyway); each new question is effectively its own "screen" for a screen
  // reader, so move focus to the question text every time one renders.
  document.getElementById('question-text').focus({ preventScroll: true });
}

function handleAnswer(selectedIdx) {
  if(_exitInFlight || gameState.answers.length>gameState.currentIndex || gameState.ended) return;
  if(markIfLateDaily(gameState)) renderPracticeIndicator();   // the reset passed while this game was open
  const q         = gameState.questions[gameState.currentIndex];
  const chosen    = shuffledOpts[selectedIdx];
  const isCorrect = chosen.originalIndex === 0;

  document.querySelectorAll('.answer-btn').forEach(b => b.disabled = true);

  document.querySelectorAll('.answer-btn').forEach((b, i) => {
    if (shuffledOpts[i].originalIndex === 0) {
      b.classList.add(i === selectedIdx ? 'correct' : 'reveal');
    } else if (i === selectedIdx && !isCorrect) {
      b.classList.add('wrong');
    }
  });

  if (isCorrect) {
    gameState.score++;
    gameState.currentStreak++;
    sounds.correct();
    const selectedBtn = document.querySelector(`.answer-btn[data-idx="${selectedIdx}"]`);
    if (selectedBtn) spawnSparkles(selectedBtn);
  } else {
    gameState.currentStreak = 0;
    sounds.wrong();
    if (navigator.vibrate) navigator.vibrate(80);
  }

  // React the current dot immediately on tap rather than waiting for the next
  // renderGameQuestion() call, so the dot row feels tied to the answer itself.
  const curDot = document.getElementById('progress-dots').children[gameState.currentIndex];
  if (curDot) {
    curDot.classList.remove('current');
    markDot(curDot, isCorrect);
  }

  const banner = document.getElementById('streak-banner');
  if (gameState.currentStreak >= 2) {
    document.getElementById('streak-count').textContent = gameState.currentStreak;
    banner.classList.remove('hidden');
    // Re-trigger pop animation
    banner.style.animation = 'none';
    banner.offsetHeight;
    banner.style.animation = '';
  } else {
    banner.classList.add('hidden');
  }

  gameState.answers.push({ question: q, selectedText: chosen.text, correct: isCorrect });
  if (isCorrect && gameState.isPractice) clearPracticedMiss(q.id);
  // A late daily, now finished, is done with: drop its archived answers so it
  // isn't offered again (Exit on a finished practice game skips endGame).
  if (gameState.lateDaily && gameState.answers.length === gameState.questions.length) clearDailyProgress(gameState.userId || currentUser.id, gameState.dateKey);
  if (gameState.answers.length === gameState.questions.length) gameState.finishedAt = new Date().toISOString();
  checkpointGame();
  // Save the moment the last answer is in, not on "See Results": closing the app
  // on the final answer must not lose the game.
  if (!gameState.isPractice && gameState.answers.length === gameState.questions.length) saveGame(gameState);
  document.getElementById('game-score-display').textContent = `${gameState.score} ✓`;

  renderExplanation(q);
  renderFamilyReveal(q);
  const isLast = gameState.currentIndex === gameState.questions.length - 1;
  document.getElementById('btn-next').textContent = isLast ? 'See Results ✨' : 'Next →';
  document.getElementById('feedback-area').classList.remove('hidden');

  // Set the live-region text after unhiding, not before — a screen reader won't
  // reliably announce a change to a node's content while it's still display:none.
  const feedbackMsg = document.getElementById('feedback-msg');
  if (isCorrect) {
    const pts = gameState.isPractice ? null : answerPoints(gameState.answers);
    feedbackMsg.textContent = '✓ Correct!' + (pts ? ` +${pts.base}${pts.streak ? ` · 🔥 +${pts.streak} streak` : ''}` : '');
    feedbackMsg.className   = 'feedback-msg fb-correct';
  } else {
    feedbackMsg.textContent = `✗ The correct answer was: ${q.answers[0]}`;
    feedbackMsg.className   = 'feedback-msg fb-wrong';
  }
  // Next is pinned at the bottom; bring whatever is above it into view (no-op if it fits).
  const lastShown = ['answer-explanation', 'family-reveal'].map(id => document.getElementById(id))
    .find(el => !el.classList.contains('hidden')) || feedbackMsg;
  lastShown.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  });
}

document.getElementById('btn-next').addEventListener('click', () => {
  if(_exitInFlight || gameState.ended || gameState.answers.length<=gameState.currentIndex) return;
  gameState.currentIndex++;
  if (gameState.currentIndex >= gameState.questions.length) {
    endGame();
  } else {
    renderGameQuestion();
  }
});

// Keyboard: A-D answers, Enter goes on. A focused button or link keeps its own
// Enter, typing a flag comment is left alone, and an open confirm sheet blocks both.
document.addEventListener('keydown', e => {
  if (_currentScreen !== 'screen-game' || _confirmState || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea')) return;
  const answered = gameState.answers.length > gameState.currentIndex;
  const letter = 'abcd'.indexOf(e.key.toLowerCase());
  if (letter >= 0 && e.key.length === 1 && !answered) {
    e.preventDefault();
    handleAnswer(letter);
  } else if (e.key === 'Enter' && answered && !e.target.closest?.('button, a')) {
    e.preventDefault();
    document.getElementById('btn-next').click();
  }
});

// Exit game — shared by the Exit button and the phone's Back button.
let _exitInFlight = false;

async function exitGameFlow() {
  if (gameState.ended || _exitInFlight) return;
  markIfLateDaily(gameState);   // closed while open: leave it like any practice game
  // Every question answered: the save is already under way (handleAnswer), so
  // leaving just shows the results instead of a "come back later" prompt.
  if (!gameState.isPractice && gameState.answers.length >= gameState.questions.length) { endGame(); return; }
  _exitInFlight = true;
  try {
    if(gameState.isPractice) {renderSettings();return;}
    const answered = gameState.answers.length;
    const plural   = answered !== 1 ? 's' : '';

    // Daily challenge: nothing is committed to stats until the full 10 are done.
    // Answers are already checkpointed locally after every tap (checkpointGame),
    // so re-opening the Daily Challenge resumes at the next question.
    if (gameState.isDaily) {
      const ok = await showConfirm({
        title:       'Leave the Daily Challenge?',
        message:     answered > 0
          ? `Your ${answered} answered question${plural} are locked in — come back later to finish.`
          : "You haven't answered any questions yet.",
        confirmText: 'Exit',
        cancelText:  'Keep playing'
      });
      if (ok !== true) return;
      if (answered > 0) {
        // Local marking always happens (nothing's committed to Firestore until
        // the daily is fully finished). The cross-player Firestore sync is
        // best-effort: swallow a failure so an offline exit still works.
        const newSeen = computeSeenIds(currentUser.id, gameState.answers.map(a => a.question.id));
        saveSeenIds(currentUser.id, newSeen);
        // Only this game's IDs: the whole local list would push stale IDs to the
        // "most recent" end of the shared server list.
        storage.saveRecentQuestionIds(currentUser.id, gameState.answers.map(a => a.question.id), gameLogEntry(gameState, 'exited', 0, false)).catch(() => {});
      }
      renderHome();
      return;
    }

    const ok = await showConfirm({
      title:       'Leave this game?',
      message:     answered > 0
        ? `Your ${answered} answered question${plural} will be saved to your stats.`
        : "You haven't answered any questions yet.",
      confirmText: 'Exit',
      cancelText:  'Keep playing'
    });
    if (ok !== true) return;
    if (answered > 0) {
      try {
        await commitRegularAnswers(gameState, false, 'exited');
        clearGameCheckpoint(currentUser.id);
      } catch (e) {
        // Checkpoint stays — offerGameResume() offers it again next time.
        await showAlert("Couldn't save", "Your answers couldn't be saved — check your connection. They're kept on this device, and you'll be offered them next time you pick your player.");
      }
    }
    renderHome();
  } finally {
    _exitInFlight = false;
  }
}

document.getElementById('btn-exit-game').addEventListener('click', exitGameFlow);

// Mute toggle
document.getElementById('btn-mute-sound').addEventListener('click', () => {
  sounds.toggle();
  renderMuteButton();
});

// Flag / thumbs-down
document.getElementById('btn-flag').addEventListener('click', () => {
  const form   = document.getElementById('flag-form');
  const thanks = document.getElementById('flag-thanks');
  const btn    = document.getElementById('btn-flag');
  if (thanks.classList.contains('hidden')) {
    const opening = form.classList.toggle('hidden');
    btn.classList.toggle('active', !opening);
    if (!opening) document.getElementById('flag-comment').focus();
  }
});

document.getElementById('btn-flag-cancel').addEventListener('click', () => {
  document.getElementById('flag-form').classList.add('hidden');
  document.getElementById('btn-flag').classList.remove('active');
});

document.getElementById('btn-flag-submit').addEventListener('click', submitFlag);
document.getElementById('flag-comment').addEventListener('keydown', e => { if (e.key === 'Enter') submitFlag(); });

async function submitFlag() {
  const submitBtn = document.getElementById('btn-flag-submit');
  if (submitBtn.disabled) return; // guard against double-click / rapid Enter
  submitBtn.disabled = true;

  const owner=currentUser, state=gameState, index=gameState.currentIndex;
  const q       = state.questions[index];
  const comment = document.getElementById('flag-comment').value.trim();
  try {
    await storage.flagReport({
      questionId:    q.id,
      questionText:  q.question,
      correctAnswer: q.answers[0],
      allAnswers:    q.answers,
      difficulty:    q.difficulty,
      category:      q.category,
      reportedBy:    owner.name,
      comment:       comment || null,
      timestamp:     new Date().toISOString()
    });
    if(gameState!==state || gameState.currentIndex!==index || _currentScreen!=='screen-game') return;
    document.getElementById('flag-form').classList.add('hidden');
    document.getElementById('flag-thanks').classList.remove('hidden');
    document.getElementById('btn-flag').classList.remove('active');
    document.getElementById('btn-flag').disabled = true;
  } catch (e) {
    if(gameState!==state || gameState.currentIndex!==index || _currentScreen!=='screen-game') return;
    showAlert("Couldn't send", "Your report couldn't be sent — check your connection and try again."); // form stays open for retry
  } finally {
    submitBtn.disabled = false;
  }
}

// =============================================================================
// RESULTS SCREEN
// =============================================================================
async function endGame() {
  const state=gameState;
  if(state.ended && (state.saving || !state.saveFailed)) return;   // again only to retry a failure
  if(!state.ended) {
    state.ended=true;
    state.dateKey ||= todayKey();
    state.gameId ||= state.isDaily ? 'daily_'+state.dateKey : newGameId();
    // Lifetime accuracy before this game (backlog #35); saveGame swaps currentUser
    // for the updated doc, so it is captured here, once.
    if(state.usualPct===undefined) state.usualPct=_offlinePractice ? null : usualAccuracy(currentUser);
    // Provisional points while saving; the server's breakdown replaces them.
    if(!state.saved && !state.resetInvalid) {   // a refused save (reset, voided day) earned nothing
      const owner=currentUser;
      state.scoreBreakdown=state.isPractice ? {base:0,streakBonus:0,perfectBonus:0,dailyBonus:0,total:0}
        : scoreBreakdown(state.answers,state.isDaily && owner.lastDailyDate!==state.dateKey,nextDailyStreak(owner.lastDailyDate,owner.dailyStreak,state.dateKey,_voids));
      state.pointsEarned=state.scoreBreakdown.total;
    }
  }
  renderResults();
  if(!state.isPractice) await saveGame(state);
}

// =============================================================================
// SAVING - one path for the results screen and automatic background recovery
// =============================================================================
// Commits a fully answered game. Idempotent: the server receipt (users/{id}/games)
// means a repeat for the same gameId returns "already saved" and never awards
// twice, so retrying automatically is always safe. The local copy (daily archive
// or regular checkpoint) is removed only once the server has the game.
function saveGame(state) {
  if(state.isPractice || state.saved || state.resetInvalid) return Promise.resolve(state);
  if(state._savePromise) return state._savePromise;
  const attempt=(async()=>{
    const userId=state.userId || currentUser.id;
    state.userId=userId; state.saving=true; state.saveFailed=false;
    state.dateKey ||= todayKey();
    state.gameId ||= state.isDaily ? 'daily_'+state.dateKey : newGameId();
    const date=state.dateKey, score=state.answers.filter(a=>a.correct).length;
    const daily=state.isDaily ? {score,points:0,dateKey:date,streak:null,answers:serializeAnswers(state.answers)} : null;
    try {
      const result=await storage.updateStats(userId,state.answers.length,score,0,daily,buildCatStats(state.answers),
        state.answers.map(a=>a.question.id),date.slice(0,7),gameLogEntry(state,'complete',0,false),
        {gameId:state.gameId,resetRevision:state.resetRevision||0,dateKey:date,answers:state.answers,complete:true,finishedAt:state.finishedAt||null});
      state.saved=true;
      state.alreadySaved=!!result.alreadySaved;
      state.scoreBreakdown=result.breakdown || state.scoreBreakdown;
      state.pointsEarned=result.points;
      if(result.answers?.length) {
        const map=new Map(state.questions.map(q=>[q.id,q]));
        state.answers=result.answers.map(a=>({question:map.get(a.questionId),correct:a.correct,selectedText:a.selectedText})).filter(a=>a.question);
        state.score=result.score;
      }
      // Background saves refresh the player list through refreshVisibleData().
      if(currentUser?.id===userId && gameState===state) currentUser=result.user;
      try { saveSeenIds(userId,result.user.recentQuestionIds||[]); } catch {}
      if(state.isDaily) clearDailyProgress(userId,date); else clearGameCheckpoint(userId,state.gameId);
    } catch(e) {
      state.saveFailed=true; state.saveError=e.message;
      if(e.code==='reset-game' || e.code==='void-day') {
        state.resetInvalid=true;
        if(e.code==='void-day') { state.scoreBreakdown=scoreBreakdown([],false,0); state.pointsEarned=0; loadVoids(); }
        if(state.isDaily) clearDailyProgress(userId,date); else clearGameCheckpoint(userId,state.gameId);
      } else scheduleSync();
    } finally {
      state.saving=false;
      if(gameState===state && _currentScreen==='screen-results') renderResults({refresh:true});
    }
    return state;
  })();
  return singleFlight(attempt,()=>state._savePromise,p=>{state._savePromise=p;});
}

// Holds `promise` in a slot until it settles. Cleared afterwards, never before it
// is stored: an async body that finishes without awaiting would otherwise clear
// the slot first and leave a settled promise in it for good.
function singleFlight(promise,get,set) {
  set(promise);
  promise.finally(()=>{ if(get()===promise) set(null); }).catch(()=>{});
  return promise;
}

// Finds every fully answered game on this device that the server doesn't have
// yet (any player: the phone may be shared) and saves it, oldest first. Runs at
// start-up, when the app returns to the foreground, when the connection comes
// back, and on a backoff timer while anything is still waiting - the player
// never has to do anything.
let _syncPromise=null, _syncTimer=null, _syncDelayMs=0;
const SYNC_RETRY_MIN_MS=15000, SYNC_RETRY_MAX_MS=5*60000;

function localUnsavedGames() {
  const archives={}, checkpoints={};
  for(const key of safeLocal.keys()) {
    const m=key.match(/^disney_(daily_archive|daily_progress|game_progress)_(.+)$/);
    if(!m || m[2]==='offline') continue;
    if(m[1]==='game_progress') { const cp=getGameCheckpoint(m[2]); if(cp) checkpoints[m[2]]=cp; }
    else archives[m[2]] ||= pendingDailies(m[2]);
  }
  const byId=new Map([...QUESTIONS,...RETIRED_QUESTIONS].map(q=>[q.id,q]));
  return completedUnsavedGames(archives,checkpoints,byId);
}

function syncUnsavedGames() {
  if(!QUESTIONS.length) return Promise.resolve({saved:[],waiting:0});
  if(_syncPromise) return _syncPromise;
  const run=(async()=>{
    const saved=[], blocked=new Set(); let waiting=0;
    try {
      for(const found of localUnsavedGames()) {
        if(blocked.has(found.userId)) { waiting++; continue; }   // keep each player's dates in order
        // The game on screen is saved through its own state so its results
        // screen updates; an unfinished one is never touched.
        const live=gameState.userId===found.userId && gameState.gameId===found.gameId;
        if(live && gameState.answers.length<gameState.questions.length) continue;
        const state=live ? gameState : found;
        if(state.saved) continue;
        await saveGame(state);
        if(state.saved && !live) saved.push(state);
        else if(state.saveFailed && !state.resetInvalid) { waiting++; blocked.add(found.userId); }   // try again later
      }
    } catch {}
    if(waiting) scheduleSync(); else { _syncDelayMs=0; clearTimeout(_syncTimer); _syncTimer=null; }
    if(saved.length) announceRecoveredGames(saved);
    renderSyncStatus(waiting);
    return {saved,waiting};
  })();
  return singleFlight(run,()=>_syncPromise,p=>{_syncPromise=p;});
}

function scheduleSync() {
  if(_syncTimer) return;
  _syncDelayMs=Math.min(SYNC_RETRY_MAX_MS,Math.max(SYNC_RETRY_MIN_MS,_syncDelayMs*2));
  _syncTimer=setTimeout(()=>{ _syncTimer=null; if(document.visibilityState==='visible') syncUnsavedGames(); else scheduleSync(); },_syncDelayMs);
}

function friendlyDate(dateKey) {
  return new Date(dateKey+'T12:00:00Z').toLocaleDateString([],{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
}

let _recovered=[], _lastUsers=[];
function possessive(name) { return /s$/i.test(name) ? name+"'" : name+"'s"; }   // "The Oldies'", "Cara's"
function announceRecoveredGames(states) {
  _recovered=states;
  refreshVisibleData();
}
// Built when shown, not when saved: a save at launch can finish before the player
// list has loaded, and home draws this again once the names are there.
function recoveredNote() {
  if(!_recovered.length) return '';
  const names=new Map(_lastUsers.map(u=>[u.id,u.name]));
  return '✓ Saved '+_recovered.map(st=>`${possessive(names.get(st.userId) || 'a player')} ${st.isDaily ? 'challenge from '+friendlyDate(st.dateKey) : 'game'}`).join(', ')+'.';
}

function renderSyncStatus(waiting) {
  const el=document.getElementById('sync-status');
  if(el) el.textContent=waiting ? 'A finished game is waiting for a connection. It will save by itself.' : recoveredNote();
}

// Re-reads players for whichever screen is showing (never mid-game).
async function refreshVisibleData() {
  if(_currentScreen==='screen-game' || gameState.saving) return;
  if(_currentScreen==='screen-home') renderHome();
  else if(_currentScreen==='screen-settings' && currentUser && !_offlinePractice) {
    const owner=currentUser.id,epoch=_navigationEpoch;
    try {const [users]=await Promise.all([storage.getUsers(),loadVoids()]);if(epoch!==_navigationEpoch||currentUser?.id!==owner)return;currentUser=users.find(u=>u.id===owner)||currentUser;renderSettings();}catch{}
  }
}

// refresh: a save finished while the results are showing. Update in place, keeping
// the scroll position, focus and an open missed-question list.
function renderResults({refresh=false}={}) {
  const keepMissedOpen = refresh && !document.getElementById('missed-list').classList.contains('hidden');
  if (!refresh) showScreen('screen-results');
  if(!gameState.fanfarePlayed) {sounds.fanfare();gameState.fanfarePlayed=true;}

  const status=document.getElementById('save-status');
  status.textContent=gameState.lateDaily ? 'Finished after its day ended · practice, nothing saved'
    : gameState.isPractice ? 'Practice complete · leaderboard unchanged' : gameState.saving ? 'Saving…' : gameState.resetInvalid ? (gameState.saveError || 'Scores were reset. Start a new game.') : gameState.saveFailed ? 'Not saved yet · it will save by itself when the connection is back' : gameState.alreadySaved ? 'Already saved · counted once' : 'Saved ✓';
  document.getElementById('btn-retry-save').classList.toggle('hidden',!gameState.saveFailed || !!gameState.resetInvalid);
  document.getElementById('btn-retry-save').disabled=!!gameState.saving;
  const total      = gameState.questions.length;
  const score      = gameState.score;
  const percentage = Math.round((score / total) * 100);

  const {emoji, title, note} = resultsHeadline(percentage, gameState.usualPct ?? null);
  document.getElementById('results-emoji').textContent    = emoji;
  document.getElementById('results-title').textContent    = title;
  document.getElementById('results-note').textContent     = note;
  document.getElementById('results-fireworks').classList.toggle('perfect', percentage === 100);
  document.getElementById('save-warning').classList.toggle('hidden', !gameState.saveFailed || !!gameState.resetInvalid);
  document.getElementById('results-fraction').textContent = `${score} out of ${total} correct`;
  document.getElementById('results-pct').textContent      = percentage + '%';

  // Points breakdown
  // A receipt's breakdown comes from Firestore, where only `is map` is enforced:
  // coerce every field to a number before it reaches innerHTML.
  const rawBd = gameState.scoreBreakdown;
  const bd   = rawBd && Object.fromEntries(['base','streakBonus','perfectBonus','dailyBonus','total']
    .map(k => [k, Math.max(0, Number(rawBd[k]) || 0)]));
  const ptEl = document.getElementById('results-points-display');
  if (bd) {
    const lines = [];
    if (bd.base > 0)         lines.push(`Base: ${bd.base.toLocaleString()}`);
    if (bd.streakBonus > 0)  lines.push(`🔥 Streak: +${bd.streakBonus.toLocaleString()}`);
    if (bd.perfectBonus > 0) lines.push(`⭐ Perfect: +${bd.perfectBonus.toLocaleString()}`);
    if (bd.dailyBonus > 0)   lines.push(`📅 Daily: +${bd.dailyBonus.toLocaleString()}`);
    ptEl.innerHTML = `<div class="pts-total">+${bd.total.toLocaleString()} pts</div>` +
      (lines.length > 1 ? `<div class="pts-breakdown">${lines.join(' · ')}</div>` : '');
  } else {
    ptEl.innerHTML = '';
  }

  renderResultsPlacement();

  // Category breakdown
  const breakdown = {};
  gameState.answers.forEach(a => {
    const c = a.question.category;
    if (!breakdown[c]) breakdown[c] = { correct: 0, total: 0 };
    breakdown[c].total++;
    if (a.correct) breakdown[c].correct++;
  });

  const breakdownEl = document.getElementById('results-breakdown');
  breakdownEl.innerHTML = '';
  Object.entries(breakdown).forEach(([cat, data]) => {
    const row = document.createElement('div');
    row.className = `breakdown-row cat-${cat}`;
    row.innerHTML = `
      <span class="breakdown-cat">${esc(catLabel(cat))}</span>
      <span class="breakdown-score">${data.correct}/${data.total} (${Math.round(data.correct / data.total * 100)}%)</span>
    `;
    breakdownEl.appendChild(row);
  });

  // Rematch / review daily
  document.getElementById('btn-rematch').classList.toggle('hidden', gameState.isDaily);
  document.getElementById('btn-review-daily').classList.toggle('hidden', !gameState.isDaily);

  // Missed questions
  const missed    = gameState.answers.filter(a => !a.correct);
  const missedSec = document.getElementById('missed-section');
  const reviewBtn = document.getElementById('btn-review-missed');
  const missedList = document.getElementById('missed-list');

  if (missed.length === 0) {
    missedSec.classList.add('hidden');
  } else {
    missedSec.classList.remove('hidden');
    reviewBtn.textContent = keepMissedOpen ? 'Hide Missed Questions'
      : `Review ${missed.length} Missed Question${missed.length !== 1 ? 's' : ''}`;
    missedList.classList.toggle('hidden', !keepMissedOpen);
    missedList.innerHTML = '';
    missed.forEach(a => {
      const item = document.createElement('div');
      item.className = 'missed-item';
      item.innerHTML = `
        <div class="missed-q">${esc(a.question.question)}</div>
        <div class="missed-ca">✓ ${esc(a.question.answers[0])}</div>
        <div class="missed-ua">✗ You said: ${esc(a.selectedText)}</div>
      `;
      missedList.appendChild(item);
    });
  }
}

// "Today's Challenge" on the results of a scored daily (backlog #34): where you
// landed among everyone home's daily card shows. Your row comes from the game
// (right while saving or offline); the others from the last loaded player list,
// refreshed once in the background. No list (offline cold start): no block.
function renderResultsPlacement() {
  const box = document.getElementById('results-placement');
  const gs = gameState, me = currentUser;
  const scored = gs.isDaily && !gs.isPractice && !gs.lateDaily && !gs.resetInvalid && me;
  if (!scored || !_lastUsers.length) { box.classList.add('hidden'); return; }
  const date = gs.dateKey || todayKey(), isToday = date === todayKey();
  const mine = {score: gs.score, points: gs.pointsEarned};
  const users = _lastUsers.filter(u => u.id !== me.id).concat([{...me, id: me.id, name: me.name}]);
  const resultFor = u => u.id === me.id ? mine
    : u.lastDailyDate === date ? {score: u.lastDailyScore, points: u.lastDailyPoints}
    : u.prevDailyDate === date ? {score: u.prevDailyScore, points: u.prevDailyPoints} : null;
  const standings = dailyStandings(users, resultFor);
  const place = dailyPlacement(standings, me.id);
  if (!place) { box.classList.add('hidden'); return; }
  document.getElementById('results-placement-title').textContent = isToday ? "Today's Challenge" : 'Challenge · ' + friendlyDate(date);
  document.getElementById('results-placement-headline').textContent = placementHeadline(place, isToday);
  document.getElementById('results-placement-body').innerHTML = standings.filter(s => s.result).map(({user, result}) => {
    const you = user.id === me.id;
    return `<div class="daily-cmp-row${you ? ' standings-me' : ''}">
      <span class="dcmp-name">${disneyAvatar(user.name)} ${esc(user.name)}${you ? ' (you)' : ''}</span>
      <span class="dcmp-score">${Number(result.score) || 0}/10 · <strong>${(Number(result.points) || 0).toLocaleString()} pts</strong></span>
    </div>`;
  }).join('');
  document.getElementById('results-placement-waiting').textContent = place.waiting.length ? 'Still to play: ' + place.waiting.join(', ') : '';
  box.classList.remove('hidden');
  // One bounded background refresh per game, so others who finished meanwhile count.
  if (!gs.placementRefreshed) {
    gs.placementRefreshed = true;
    Promise.race([storage.getUsers(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))])
      .then(list => {
        if (!Array.isArray(list) || !list.length) return;
        _lastUsers = list;
        if (gameState === gs && _currentScreen === 'screen-results') renderResults({refresh: true});
      }).catch(() => {});
  }
}

document.getElementById('btn-review-missed').addEventListener('click', () => {
  const list   = document.getElementById('missed-list');
  const btn    = document.getElementById('btn-review-missed');
  const hidden = list.classList.toggle('hidden');
  const count  = gameState.answers.filter(a => !a.correct).length;
  btn.textContent = hidden
    ? `Review ${count} Missed Question${count !== 1 ? 's' : ''}`
    : 'Hide Missed Questions';
});

// The challenge just played. It is not today's when an earlier day was finished
// late or the daily reset passed mid-game, and reviewing today's set instead would
// show its answers before the player has played it.
document.getElementById('btn-review-daily').addEventListener('click', () => renderDailyReview('results', gameState.dateKey || todayKey()));
document.getElementById('btn-view-yesterday').addEventListener('click', () => renderDailyReview('home', dayKey(1)));
document.getElementById('btn-daily-review-back').addEventListener('click', () => {
  if (_dailyReviewBack === 'results') renderResults();
  else if (_dailyReviewBack === 'home') renderHome();
  else renderSettings();
});

let _dailyReviewBack = 'settings';

// backTarget: 'results' | 'settings' | 'home'
// targetDate: the challenge's "YYYY-MM-DD"
async function renderDailyReview(backTarget = 'settings', targetDate = todayKey()) {
  _dailyReviewBack = backTarget;
  showScreen('screen-daily-review');
  const today = todayKey();
  document.getElementById('daily-review-title').textContent =
    targetDate === today ? '📅 Today\'s Review'
      : targetDate === addDays(today, -1) ? '📅 Yesterday\'s Review'
      : `📅 ${friendlyDate(targetDate)} Review`;

  const reviewEpoch=_navigationEpoch;
  const list = document.getElementById('daily-review-list');
  list.innerHTML = '<p class="dr-loading">Loading…</p>';

  let users;
  try {
    users = await storage.getUsers();
  } catch(e) {
    if(reviewEpoch===_navigationEpoch && _currentScreen==='screen-daily-review')
      list.innerHTML = `<p class="load-error">Couldn't load player data.<br><a href="" onclick="location.reload()">Tap to retry</a></p>`;
    return;
  }

  const getUserAnswers = u => dailyAnswersFor(u, targetDate);

  const qMap = new Map(QUESTIONS.concat(RETIRED_QUESTIONS).map(q => [q.id, q]));

  // 1. Canonical pinned list — written by the first player who played that day.
  //    Immune to any pool changes before or after play.
  let questions = null;
  try {
    const snapshots=await storage.getDailyQuestions(targetDate);
    if(snapshots?.length && snapshots.every(validQuestion)) questions=snapshots;
    const pinnedIds = questions ? null : await storage.getDailyPins(targetDate);
    if (pinnedIds && pinnedIds.length > 0) {
      const qs = pinnedIds.map(id => qMap.get(id)).filter(Boolean);
      if (qs.length > 0) questions = qs;
    }
  } catch(e) {}

  // 2. Stored answer questionIds — stable for the player who has them, may
  //    differ from other players if the pool changed during that day.
  if (!questions) {
    const currentUserFresh = users.find(u => u.id === currentUser?.id);
    const orderedSources = [
      ...(currentUserFresh ? [currentUserFresh] : []),
      ...users.filter(u => u.id !== currentUser?.id)
    ];
    for (const u of orderedSources) {
      const ans = getUserAnswers(u);
      if (ans && ans.length > 0) {
        const qs = ans.map(a => qMap.get(a.questionId)).filter(Boolean);
        if (qs.length > 0) { questions = qs; break; }
      }
    }
  }

  // Never invent a historical question set from today's edited pool.
  if (!questions) {
    if(reviewEpoch===_navigationEpoch && _currentScreen==='screen-daily-review') list.textContent="This challenge's questions are unavailable. Check your connection and try again.";
    return;
  }

  // Classify players for the footer of each question card.
  // "played — details unavailable": lastDailyDate matches but no stored answers.
  const hasPlayedDate = u => completedDailySet(u).has(targetDate);
  const playedNoDetailUsers = users.filter(u => !getUserAnswers(u) && hasPlayedDate(u));
  const notPlayedUsers      = users.filter(u => !getUserAnswers(u) && !hasPlayedDate(u));

  if(reviewEpoch!==_navigationEpoch || _currentScreen!=='screen-daily-review') return;
  list.innerHTML = '';
  const letters = ['A', 'B', 'C', 'D'];
  questions.forEach((q, idx) => {
    const item = document.createElement('div');
    item.className = 'dr-item';

    // Shuffle answer order consistently per question so correct isn't always first
    const answerOrder = seededShuffle([0, 1, 2, 3], q.id);

    let choicesHtml = '';
    answerOrder.forEach((origIdx, displayPos) => {
      const text      = q.answers[origIdx];
      const isCorrect = origIdx === 0;

      // Which players chose this answer?
      const choosers = [];
      users.forEach(u => {
        const uAnswers = getUserAnswers(u);
        if (!uAnswers) return;
        const ans = uAnswers.find(a => a.questionId === q.id);
        if (ans && ans.selectedText === text) choosers.push({ user: u, correct: ans.correct });
      });

      const cls = 'dr-choice' + (isCorrect ? ' dr-choice-correct' : choosers.length ? ' dr-choice-wrong-picked' : '');

      const chipsHtml = choosers.length
        ? `<div class="dr-chips">${choosers.map(c =>
            `<span class="dr-chip ${c.correct ? 'dr-chip-correct' : 'dr-chip-wrong'}">${disneyAvatar(c.user.name)} ${esc(c.user.name)} ${c.correct ? '✓' : '✗'}</span>`
          ).join('')}</div>`
        : '';

      choicesHtml += `<div class="${cls}">
        <span class="dr-choice-letter">${letters[displayPos]}</span>
        <div class="dr-choice-body">
          <span class="dr-choice-text">${esc(text)}${isCorrect ? ' <span class="dr-tick">✓</span>' : ''}</span>
          ${chipsHtml}
        </div>
      </div>`;
    });

    const footerHtml = [
      ...playedNoDetailUsers.map(u =>
        `<div class="dr-player-ans dr-not-played">${disneyAvatar(u.name)} ${esc(u.name)}: played — details unavailable</div>`),
      ...notPlayedUsers.map(u =>
        `<div class="dr-player-ans dr-not-played">${disneyAvatar(u.name)} ${esc(u.name)}: —</div>`)
    ].join('');

    item.innerHTML = `
      <div class="dr-header">
        <span class="dr-qnum">Q${idx + 1}</span>
        <span class="dr-cat">${esc(catLabel(q.category))}</span>
      </div>
      <div class="dr-question">${esc(q.question)}</div>
      <div class="dr-choices">${choicesHtml}</div>
      ${footerHtml ? `<div class="dr-players">${footerHtml}</div>` : ''}
    `;
    list.appendChild(item);
  });
}

document.getElementById('btn-rematch').addEventListener('click', () => {
  if (gameState.isDaily) return;
  startRegularGame(gameState.isPractice ? gameState.questions : null);
});

document.getElementById('btn-play-again').addEventListener('click', renderSettings);
document.getElementById('btn-results-home').addEventListener('click', renderHome);

// =============================================================================
// Boot
// =============================================================================
// A stalled (not failed) fetch never rejects on its own, so a flaky connection
// would otherwise hang boot behind the quote rotation forever with no error
// shown. AbortController turns that stall into a real rejection the existing
// try/catch + "Tap to retry" UI can handle.
function fetchWithTimeout(url, opts = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...opts, signal: controller.signal }).finally(() => clearTimeout(timer));
}

// fetch() resolves on the headers, so the body gets its own bound: a connection
// that stalls mid-file would otherwise hang boot on .json() forever. The body
// bound is generous so slow (not stalled) ship wifi still loads.
async function fetchJson(url, headerMs = 10000, bodyMs = 30000) {
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), headerMs);
  try {
    const res = await fetch(url, { cache: 'no-cache', signal: controller.signal });
    if (!res.ok) throw new Error(`${url} returned ${res.status}`);
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), bodyMs);
    return await res.json();
  } finally { clearTimeout(timer); }
}

async function loadQuestions() {
  const manifest = await fetchJson('questions/manifest.json');
  const shards = await Promise.all(manifest.shards.map(s => fetchJson(s)));
  const active = shards.flat();
  if(!active.length || !active.every(validQuestion)) throw new Error('Question data could not be verified.');
  if(manifest.retired) RETIRED_QUESTIONS=await fetchJson(manifest.retired);
  // Publish only once loading is complete: the static "Practice without saving"
  // button checks QUESTIONS.length, and on slow wifi a tap during the retired.json
  // fetch would open settings only for init()'s renderHome() to send it back home.
  QUESTIONS = active;
}

async function loadMovies() {
  const data = await fetchJson('movies.json');
  MOVIES = data.movies;
}

// Boot-screen quote rotation ("Wishing on a star…") — real Walt Disney quotes,
// cycled while questions/movies load. Most sessions load fast enough that only
// the first quote is ever seen; the rotation is for the rare slow-connection case.
const BOOT_QUOTES = [
  'All our dreams can come true, if we have the courage to pursue them.',
  "It's kind of fun to do the impossible.",
  'The way to get started is to quit talking and begin doing.',
  'If you can dream it, you can do it.'
];
// December's set (seasonal theme, backlog #40); index.html shows the first one.
const CHRISTMAS_BOOT_QUOTES = ['Hanging the stockings…', 'Checking it twice…', 'Warming up the cocoa…'];
let _bootQuoteTimer = null;

function startBootQuotes() {
  const quotes = _season === 'christmas' ? CHRISTMAS_BOOT_QUOTES : BOOT_QUOTES;
  let i = 0;
  _bootQuoteTimer = setInterval(() => {
    const el = document.getElementById('boot-quote');
    if (!el || !document.body.contains(el)) { stopBootQuotes(); return; }
    i = (i + 1) % quotes.length;
    el.classList.add('fading');
    setTimeout(() => {
      const target = document.getElementById('boot-quote');
      if (target) target.textContent = quotes[i];
      if (target) target.classList.remove('fading');
    }, 250);
  }, 2600);
}

function stopBootQuotes() {
  if (_bootQuoteTimer) { clearInterval(_bootQuoteTimer); _bootQuoteTimer = null; }
}

async function init() {
  applySeason();
  setHomeMode(storedDevicePlayer());   // greeting or picker label, before questions load
  startBootQuotes();
  try {
    await loadQuestions();
  } catch (e) {
    stopBootQuotes();
    document.getElementById('app').innerHTML =
      `<p style="padding:2rem;color:var(--red)">Failed to load questions: ${esc(e.message)}.<br><a href="" onclick="location.reload()">Tap to retry</a></p>`;
    return;
  }
  stopBootQuotes();
  renderHome();
  syncUnsavedGames();
  loadOptionalHomework();
  checkForUpdate();
  if('serviceWorker' in navigator && location.protocol!=='file:') navigator.serviceWorker.register('sw.js').catch(()=>{});
}
async function loadOptionalHomework() {
  try { await loadMovies(); await rollHomeworkIfStale(); document.getElementById('homework-load-status').textContent=''; renderHomeworkCard(); }
  catch { document.getElementById('homework-load-status').textContent='Homework unavailable. Tap to retry.'; }
}
function renderExplanation(q) {
  const el=document.getElementById('answer-explanation'); el.replaceChildren();
  if(!q.explanation) return;   // a source link alone is not a fun fact (owner, 2026-12-17)
  const p=document.createElement('p');p.textContent=q.explanation;el.appendChild(p);
  if(q.source) {
    try {const url=new URL(q.source);if(url.protocol==='https:') {const a=document.createElement('a');a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Learn more ↗';el.appendChild(a);}}catch{}
  }
  el.classList.remove('hidden');
}
function updateResetClock() {
  if(!document.getElementById('daily-reset-clock')) return;
  const next=new Date(Date.now()-8*3600000);next.setUTCHours(0,0,0,0);next.setUTCDate(next.getUTCDate()+1);
  const reset=new Date(next.getTime()+8*3600000), remaining=Math.max(0,Math.ceil((reset-Date.now())/60000));
  document.getElementById('daily-reset-clock').textContent=`Resets in ${Math.floor(remaining/60)}h ${remaining%60}m · ${reset.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})} your time`;
  document.getElementById('local-storage-warning').classList.toggle('hidden',_localDurable);
}
let _lastDay=todayKey();
async function refreshDayState() {
  _lastDay=todayKey();updateResetClock();
  // Shared homework can change on another device within the same week too.
  // Refresh independently; it must never interrupt or block an active game.
  loadOptionalHomework();
  await refreshVisibleData();
}
setInterval(()=>{if(document.visibilityState==='visible'){updateResetClock();if(_lastDay!==todayKey())refreshDayState();}},30000);
document.getElementById('btn-retry-save').addEventListener('click',()=>endGame());
document.getElementById('homework-load-status').addEventListener('click',()=>loadOptionalHomework());
document.getElementById('btn-mark-watched').addEventListener('click',async()=>{
  const btn=document.getElementById('btn-mark-watched');btn.disabled=true;
  const shown=homeworkState?.movieId;
  try {
    await changeHomework({type:'watch',movieId:shown});
    if(homeworkState && homeworkState.movieId!==shown) await showAlert('Homework changed',"This week's movie was changed on another device. Nothing was marked watched; check the new pick.");
  }
  catch {await showAlert("Couldn't save homework",'The watch history is unchanged. Please try again.');}
  finally {btn.disabled=false;renderHomeworkCard();}   // stays disabled once this week's pick is watched
});
document.getElementById('btn-practice-missed').addEventListener('click',()=>{
  const ids=new Set(currentUser.missedQuestionIds||[]);startRegularGame(QUESTIONS.filter(q=>ids.has(q.id)));
});
document.getElementById('btn-practice-weakest').addEventListener('click',()=>{
  const weakest=Object.entries(currentUser.categoryStats||{}).filter(([,s])=>s.answered>0).sort(([,a],[,b])=>a.correct/a.answered-b.correct/b.answered)[0];
  if(weakest) startRegularGame(QUESTIONS.filter(q=>q.category===weakest[0]));
});
document.getElementById('btn-offline-practice').addEventListener('click',()=>{
  if(!QUESTIONS.length) return;
  currentUser={id:'offline',name:'Practice',totalAnswered:0,totalCorrect:0};_offlinePractice=true;renderSettings();
});
init();
