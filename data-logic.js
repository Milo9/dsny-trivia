// Shared pure persistence rules. Both adapters and the emulator tests run this code.
function scoreReset(user) {
  return { ...user, totalAnswered: 0, totalCorrect: 0, gamesPlayed: 0, totalPoints: 0,
    dailyStreak: 0, lastDailyDate: null, lastDailyScore: null, lastDailyPoints: 0,
    lastDailyAnswers: null, prevDailyDate: null, prevDailyScore: null,
    prevDailyPoints: 0, prevDailyAnswers: null, categoryStats: {},
    monthlyKey: null, monthlyPoints: 0, prevMonthlyKey: null, prevMonthlyPoints: 0,
    monthlyTotals: {}, completedDailyDates: [], missedQuestionIds: [], questionStats: {},
    recentQuestionIds: [], gameLog: [], resetRevision: (user.resetRevision || 0) + 1 };
}

function validPlayerBackup(u) {
  const count=n=>Number.isSafeInteger(n) && n>=0;
  if(!u || typeof u.id!=='string' || !u.id || u.id.includes('/') || u.id==='__proto__'
    || typeof u.name!=='string' || !u.name.trim() || u.name.length>20) return false;
  if(!['totalAnswered','totalCorrect','gamesPlayed','totalPoints'].every(k=>count(u[k])) || u.totalCorrect>u.totalAnswered) return false;
  if('resetRevision' in u && !count(u.resetRevision)) return false;
  const map=value=>value && typeof value==='object' && !Array.isArray(value);
  for(const key of ['categoryStats','questionStats']) if(key in u) {
    if(!map(u[key]) || !Object.values(u[key]).every(s=>map(s) && count(s.answered) && count(s.correct) && s.correct<=s.answered)) return false;
  }
  if('monthlyTotals' in u && (!map(u.monthlyTotals) || !Object.entries(u.monthlyTotals).every(([k,v])=>/^\d{4}-\d{2}$/.test(k) && count(v)))) return false;
  for(const key of ['monthlyPoints','prevMonthlyPoints','dailyStreak']) if(key in u && !count(u[key])) return false;
  for(const key of ['recentQuestionIds','missedQuestionIds']) if(key in u && (!Array.isArray(u[key]) || !u[key].every(id=>count(id) && id>0))) return false;
  if('completedDailyDates' in u && (!Array.isArray(u.completedDailyDates) || !u.completedDailyDates.every(d=>typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))) return false;
  return true;
}

function effectivePeriodPoints(user, key) {
  if (user.monthlyTotals && Object.hasOwn(user.monthlyTotals, key)) return user.monthlyTotals[key];
  return user.monthlyKey === key ? user.monthlyPoints || 0
    : user.prevMonthlyKey === key ? user.prevMonthlyPoints || 0 : 0;
}

function prepareStatsUpdate(user, args, op) {
  const [answered, correct, points, daily, cats, recent, period, log] = args;
  if (op && (op.resetRevision || 0) !== (user.resetRevision || 0)) {
    const error = new Error('Scores were reset. This old game can no longer be saved.');
    error.code = 'reset-game';
    throw error;
  }
  const u = JSON.parse(JSON.stringify(user));
  const date = op?.dateKey || daily?.dateKey;
  const dates = new Set(u.completedDailyDates || []);
  if (u.lastDailyDate) dates.add(u.lastDailyDate);
  if (u.prevDailyDate) dates.add(u.prevDailyDate);
  const firstDaily = !!daily && !dates.has(date);
  const streak = daily ? dailyRun(dates, date, op?.voids) : 0;
  const breakdown = op ? scoreBreakdown(op.answers, firstDaily, streak, op.complete) : null;
  const earned = op?.earned ?? (breakdown ? breakdown.total : points);
  u.totalAnswered = (u.totalAnswered || 0) + answered;
  u.totalCorrect = (u.totalCorrect || 0) + correct;
  u.gamesPlayed = (u.gamesPlayed || 0) + 1;
  u.totalPoints = (u.totalPoints || 0) + earned;
  if (period) {
    const totals = { ...(u.monthlyTotals || {}) };
    if (u.monthlyKey && !Object.hasOwn(totals, u.monthlyKey)) totals[u.monthlyKey] = u.monthlyPoints || 0;
    if (u.prevMonthlyKey && !Object.hasOwn(totals, u.prevMonthlyKey)) totals[u.prevMonthlyKey] = u.prevMonthlyPoints || 0;
    totals[period] = (totals[period] || 0) + earned;
    u.monthlyTotals = totals;
    const keys = Object.keys(totals).sort().reverse();
    u.monthlyKey = keys[0]; u.monthlyPoints = totals[keys[0]];
    u.prevMonthlyKey = keys[1] || null; u.prevMonthlyPoints = totals[keys[1]] || 0;
  }
  u.categoryStats = { ...(u.categoryStats || {}) };
  for (const [cat, counts] of Object.entries(cats || {})) {
    const old = u.categoryStats[cat] || { answered: 0, correct: 0 };
    u.categoryStats[cat] = { answered: old.answered + counts.answered, correct: old.correct + counts.correct };
  }
  u.recentQuestionIds = capSeenIds(u.recentQuestionIds || [], recent || []);
  if (op) {
    const missed = new Set(u.missedQuestionIds || []);
    u.questionStats = { ...(u.questionStats || {}) };
    for (const a of op.answers) {
      const id = a.question.id;
      if (a.correct) missed.delete(id); else missed.add(id);
      const old = u.questionStats[id] || { answered: 0, correct: 0 };
      u.questionStats[id] = { answered: old.answered + 1, correct: old.correct + Number(a.correct) };
    }
    u.missedQuestionIds = [...missed];
  }
  if (daily) {
    dates.add(date);
    u.completedDailyDates = [...dates].sort();
    const summaries = [
      u.lastDailyDate && { date: u.lastDailyDate, score: u.lastDailyScore, points: u.lastDailyPoints, answers: u.lastDailyAnswers },
      u.prevDailyDate && { date: u.prevDailyDate, score: u.prevDailyScore, points: u.prevDailyPoints, answers: u.prevDailyAnswers },
      { date, score: correct, points: earned, answers: daily.answers }
    ].filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    const unique = summaries.filter((v, i) => summaries.findIndex(x => x.date === v.date) === i);
    const latest = unique[0], prev = unique[1];
    u.lastDailyDate = latest.date; u.lastDailyScore = latest.score ?? 0; u.lastDailyPoints = latest.points ?? 0;
    u.lastDailyAnswers = latest.answers || null;
    if (prev) {
      u.prevDailyDate = prev.date; u.prevDailyScore = prev.score ?? 0; u.prevDailyPoints = prev.points ?? 0;
      u.prevDailyAnswers = prev.answers || null;
    }
    u.dailyStreak = dailyRun(dates, latest.date, op?.voids);
  }
  if (log) u.gameLog = appendGameLog(u.gameLog, { ...log, points: earned, ...(daily ? { firstDaily } : {}) });
  return { user: u, breakdown, firstDaily, points: earned, score: correct,
    answers: op ? serializeAnswers(op.answers) : null };
}

// A voided day (backlog #45) scores only for games finished before it was voided.
// A game without finishedAt was finished on an app version older than voiding.
function rejectVoided(daily, op, voids) {
  const at = daily && voids.get(daily.dateKey)?.at;
  if (at && op?.finishedAt && op.finishedAt >= at) {
    throw Object.assign(new Error("This challenge was cancelled, so it doesn't count. Your streak is safe."), { code: 'void-day' });
  }
}

// A correct practice answer takes a question off the missed list (owner decision
// 2026-11-29, backlog #23). Touches nothing else: practice never scores. Returns
// the new list, or null when none of `ids` was on it (no write needed).
function withoutMissed(user, ids) {
  const drop = new Set(ids), missed = user?.missedQuestionIds || [];
  return missed.some(id => drop.has(id)) ? missed.filter(id => !drop.has(id)) : null;
}

// An exit save can time out on the phone yet still land. The game is then resumed and
// finished, and its receipt covers only the first answers. Receipts are immutable, so
// the rest goes under a follow-up key holding the whole game so far. Returns that key,
// or null when `receipt` already settles this save (a retry, a daily, or a receipt
// that isn't the start of this game). `prior`: the receipt before it in the chain; each
// must cover more answers than the last, so a malformed chain can't loop.
function continuationKey(key, receipt, op, daily, prior = null) {
  const saved = receipt.answers, all = op?.answers;
  if (daily || !Array.isArray(saved) || !Array.isArray(all)) return null;
  if (saved.length <= (prior ? prior.answers.length : 0) || saved.length >= all.length) return null;
  if (!saved.every((a, i) => a?.questionId === all[i].question.id && a.correct === all[i].correct)) return null;
  return `${key}_after${saved.length}`;
}

// Credits only what `prior` (see continuationKey) doesn't cover. Points are the whole
// game's minus those already awarded, so a streak across the exit and the perfect bonus
// count. The result describes the whole game; the player's counters gain the rest.
function prepareContinuation(user, args, op, prior) {
  const period = args[6], log = args[7];
  const rest = op.answers.slice(prior.answers.length);
  const breakdown = scoreBreakdown(op.answers, false, 0, op.complete);
  const earned = Math.max(0, breakdown.total - (Number(prior.points) || 0));
  const result = prepareStatsUpdate(user, [rest.length, rest.filter(a => a.correct).length, 0, null,
    buildCatStats(rest), rest.map(a => a.question.id), period, log], { ...op, answers: rest, earned });
  result.user.gamesPlayed = user.gamesPlayed || 1;   // the first save counted this game
  return { ...result, breakdown, points: breakdown.total,
    score: op.answers.filter(a => a.correct).length, answers: serializeAnswers(op.answers) };
}

function mutateHomework(current, action, movies, week, at, rng = Math.random) {
  let state = current ? JSON.parse(JSON.stringify(current)) : null;
  if (state && !state.watched) {
    state.watched = (state.watchedIds || []).map(id => ({ id, watchedAt: state.pickedAt || at }));
    delete state.watchedIds;
  }
  if (!state || state.weekKey !== week) {
    // Unconfirmed assignments remain unwatched and eligible for a future week.
    const watched = state?.watched || [];
    const { movie } = pickMovie(movies, [...watched.map(w => w.id), ...(state ? [state.movieId] : [])], rng);
    if (!movie) throw new Error('No movies available.');
    state = { weekKey: week, movieId: movie.id, pickedAt: at, watched };
  }
  if (action.type === 'shuffle') {
    const { movie } = pickMovie(movies, [...state.watched.map(w => w.id), state.movieId], rng);
    if (movie) { state.movieId = movie.id; state.pickedAt = at; }
  } else if (action.type === 'unwatch') {
    state.watched = state.watched.filter(w => w.id !== action.movieId);
  } else if (action.type === 'watch') {
    // The device may be showing an older pick (shuffled elsewhere, or the week
    // rolled over in this same call): never mark a movie the player didn't see.
    if (action.movieId != null && action.movieId !== state.movieId) return state;
    state.watched = state.watched.filter(w => w.id !== state.movieId)
      .concat({ id: state.movieId, watchedAt: at });
  }
  return state;
}

if (typeof module !== 'undefined' && module.exports) {
  Object.assign(globalThis, require('./game-logic.js'));
  module.exports = { prepareStatsUpdate, continuationKey, prepareContinuation, scoreReset, effectivePeriodPoints, mutateHomework, validPlayerBackup, withoutMissed };
}
