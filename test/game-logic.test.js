// Unit tests for game-logic.js. Run from the project root:
//   node --test test/game-logic.test.js
// No package.json / npm — node:test and node:assert are built in.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../game-logic.js');

// Deterministic rng for shuffle-based helpers.
function seqRng(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
const utc = (...a) => Date.UTC(...a);
const q = (id, difficulty = 'easy', category = 'movies') => ({ id, difficulty, category, question: `Q${id}`, answers: ['a', 'b', 'c', 'd'] });

// --- Dates -------------------------------------------------------------------

test('dayKey rolls over at 08:00 UTC, not midnight', () => {
  assert.equal(L.dayKey(0, utc(2026, 9, 5, 7, 59)), '2026-10-04');
  assert.equal(L.dayKey(0, utc(2026, 9, 5, 8, 0)), '2026-10-05');
  assert.equal(L.dayKey(1, utc(2026, 9, 5, 8, 0)), '2026-10-04');
  assert.equal(L.todayKey(utc(2026, 9, 5, 12)), '2026-10-05');
});

test('dayKey crosses month and year boundaries', () => {
  assert.equal(L.dayKey(0, utc(2027, 0, 1, 7, 0)), '2026-12-31');
  assert.equal(L.dayKey(1, utc(2026, 2, 1, 9, 0)), '2026-02-28');
});

test('monthKey uses the same 8h-shifted boundary', () => {
  assert.equal(L.monthKey(utc(2026, 10, 1, 7, 59)), '2026-10');
  assert.equal(L.monthKey(utc(2026, 10, 1, 8, 0)), '2026-11');
});

test('prevMonthKey rolls the year back in January', () => {
  assert.equal(L.prevMonthKey(utc(2027, 0, 15, 12)), '2026-12');
  assert.equal(L.prevMonthKey(utc(2026, 9, 15, 12)), '2026-09');
});

test('computeDaysDiff handles month ends, leap years, DST, and missing prev', () => {
  assert.equal(L.computeDaysDiff('2026-01-31', '2026-02-01'), 1);
  assert.equal(L.computeDaysDiff('2028-02-28', '2028-03-01'), 2);
  assert.equal(L.computeDaysDiff('2026-03-07', '2026-03-08'), 1); // US DST start
  assert.equal(L.computeDaysDiff('2026-10-31', '2026-11-01'), 1); // US DST end
  assert.equal(L.computeDaysDiff(null, '2026-10-05'), Infinity);
});

test('nextDailyStreak continues only from yesterday', () => {
  assert.equal(L.nextDailyStreak('2026-10-04', 6, '2026-10-05'), 7);
  assert.equal(L.nextDailyStreak('2026-10-03', 6, '2026-10-05'), 1);
  assert.equal(L.nextDailyStreak(undefined, 0, '2026-10-05'), 1);
});

test('liveDailyStreak shows a stored streak only while it is unbroken', () => {
  const u = { dailyStreak: 6, lastDailyDate: '2026-10-04' };
  assert.equal(L.liveDailyStreak(u, '2026-10-04'), 6);   // played today
  assert.equal(L.liveDailyStreak(u, '2026-10-05'), 6);   // today's can still extend it
  assert.equal(L.liveDailyStreak(u, '2026-10-06'), 0);   // a day was missed
  assert.equal(L.liveDailyStreak({ dailyStreak: 3 }, '2026-10-06'), 0);
  assert.equal(L.liveDailyStreak({ dailyStreak: '<b>', lastDailyDate: '2026-10-06' }, '2026-10-06'), 0);
  assert.equal(L.liveDailyStreak(null, '2026-10-06'), 0);
  assert.equal(L.liveDailyStreak({ dailyStreak: 4, lastDailyDate: 20261006 }, '2026-10-06'), 0);
});

test('isLateDaily: an unfinished daily past its day is late; a fully answered one still saves', () => {
  const d = (dateKey, answered, extra = {}) => ({ isDaily: true, dateKey, questions: Array(10).fill({}), answers: Array(answered).fill({}), ...extra });
  assert.equal(L.isLateDaily(d('2026-10-04', 3), '2026-10-05'), true);
  assert.equal(L.isLateDaily(d('2026-10-04', 0), '2026-10-05'), true);    // opened before, first tap after the reset
  assert.equal(L.isLateDaily(d('2026-10-04', 10), '2026-10-05'), false);  // finished on its day; a failed save still counts
  assert.equal(L.isLateDaily(d('2026-10-05', 3), '2026-10-05'), false);
  assert.equal(L.isLateDaily(d('2026-10-04', 3, { isDaily: false }), '2026-10-05'), false);
  assert.equal(L.isLateDaily(null, '2026-10-05'), false);
});

test('unfinishedDailies skips today, empty, reset and already-completed days, oldest first', () => {
  const p = (dateKey, n = 3, resetRevision = 0) => ({ dateKey, answers: Array(n).fill({}), resetRevision });
  const entries = { a: p('2026-10-03'), b: p('2026-10-01'), c: p('2026-10-05'), d: p('2026-10-02', 0),
    e: p('2026-09-30', 3, 1), f: p('2026-09-29'), g: p('2026-09-28') };
  const user = { completedDailyDates: ['2026-09-29'], lastDailyDate: '2026-10-04', prevDailyDate: '2026-09-28' };
  assert.deepEqual(L.unfinishedDailies(entries, user, '2026-10-05').map(x => x.dateKey), ['2026-10-01', '2026-10-03']);
  assert.deepEqual(L.unfinishedDailies(entries, { ...user, resetRevision: 1 }, '2026-10-05').map(x => x.dateKey), ['2026-09-30']);
  assert.deepEqual(L.unfinishedDailies({}, null, '2026-10-05'), []);
});

test('homeworkWeekKey returns the most recent Thursday, rolling at 08:00 UTC', () => {
  // 2026-10-08 is a Thursday.
  assert.equal(L.homeworkWeekKey(utc(2026, 9, 8, 7, 59)), '2026-10-01');
  assert.equal(L.homeworkWeekKey(utc(2026, 9, 8, 8, 0)), '2026-10-08');
  assert.equal(L.homeworkWeekKey(utc(2026, 9, 14, 12)), '2026-10-08');
});

// --- Selection ---------------------------------------------------------------

test('seededShuffle is deterministic and a permutation', () => {
  const arr = Array.from({ length: 50 }, (_, i) => i);
  const a = L.seededShuffle(arr, 12345);
  assert.deepEqual(a, L.seededShuffle(arr, 12345));
  assert.notDeepEqual(a, L.seededShuffle(arr, 54321));
  assert.deepEqual([...a].sort((x, y) => x - y), arr);
});

test('pickDailyQuestions ignores pool order and honors exclusions', () => {
  const pool = Array.from({ length: 40 }, (_, i) => q(i + 1));
  const a = L.pickDailyQuestions(pool, '2026-10-05', 10);
  const b = L.pickDailyQuestions([...pool].reverse(), '2026-10-05', 10);
  assert.deepEqual(a.map(x => x.id), b.map(x => x.id));
  const excl = new Set(a.map(x => x.id));
  const c = L.pickDailyQuestions(pool, '2026-10-05', 10, excl);
  assert.equal(c.length, 10);
  assert.ok(c.every(x => !excl.has(x.id)));
});

const ids = list => list.map(x => x.id).sort((a, b) => a - b);

test('pickDailyQuestions preserves fresh questions and relaxes oldest exclusions first', () => {
  const pool = Array.from({ length: 12 }, (_, i) => q(i + 1));
  const excl = new Set([1, 2, 3, 4, 5]);
  const picked = L.pickDailyQuestions(pool, '2026-10-05', 10, excl);
  assert.equal(picked.length, 10);
  assert.deepEqual(ids(picked), [1, 2, 3, 6, 7, 8, 9, 10, 11, 12]);
});

// 7 categories x 3 difficulties, 10 of each combination (210 questions).
const CATS = ['movies','characters','parks','walt','cruise','music','pixar'];
const mixedPool = () => CATS.flatMap((c, ci) => ['easy','medium','hard'].flatMap((d, di) =>
  Array.from({ length: 10 }, (_, i) => q(ci * 100 + di * 10 + i + 1, d, c))));
const tally = (list, key) => list.reduce((m, x) => (m[x[key]] = (m[x[key]] || 0) + 1, m), {});

test('difficultyTargets splits rounds 20/50/30', () => {
  assert.deepEqual(L.difficultyTargets(10), { easy: 2, medium: 5, hard: 3 });
  assert.deepEqual(L.difficultyTargets(20), { easy: 4, medium: 10, hard: 6 });
  assert.deepEqual(L.difficultyTargets(30), { easy: 6, medium: 15, hard: 9 });
  assert.deepEqual(L.difficultyTargets(50), { easy: 10, medium: 25, hard: 15 });
});

test('daily rounds are 2/5/3 with at most 3 per category and at least 5 categories', () => {
  const pool = mixedPool();
  for (const date of ['2026-11-19', '2026-11-20', '2026-12-25', '2027-03-01']) {
    const picked = L.pickDailyQuestions(pool, date, 10);
    assert.deepEqual(tally(picked, 'difficulty'), { easy: 2, medium: 5, hard: 3 });
    const cats = tally(picked, 'category');
    assert.ok(Math.max(...Object.values(cats)) <= 3, JSON.stringify(cats));
    assert.ok(Object.keys(cats).length >= 5, JSON.stringify(cats));
    assert.deepEqual(ids(picked), ids(L.pickDailyQuestions([...pool].reverse(), date, 10)));
  }
});

test('a daily takes at most one new question, unless fresh questions run out', () => {
  const base = mixedPool(), from = L.NEW_QUESTION_MIN_ID, to = L.NEW_QUESTION_MAX_ID;
  const recent = CATS.flatMap((c, ci) => ['easy','medium','hard'].flatMap((d, di) =>
    Array.from({ length: 14 }, (_, i) => q(from + ci * 42 + di * 14 + i, d, c))));
  assert.ok(recent.every(x => x.id >= from && x.id <= to));
  const newIn = list => list.filter(x => x.id >= from && x.id <= to).length;
  let used = 0;
  for (let i = 0, date = '2026-11-25'; i < 60; i++, date = L.addDays(date, 1)) {
    const picked = L.pickDailyQuestions(base.concat(recent), date, 10);
    assert.ok(newIn(picked) <= L.MAX_NEW_PER_DAILY, date);
    used += newIn(picked);
    assert.deepEqual(tally(picked, 'difficulty'), { easy: 2, medium: 5, hard: 3 });
  }
  assert.ok(used > 0);
  // Every older question was used recently: fresh new ones beat repeats.
  const spent = L.pickDailyQuestions(base.concat(recent), '2026-11-25', 10, new Set(base.map(x => x.id)));
  assert.equal(newIn(spent), 10);
  // Regular games are not capped.
  assert.equal(newIn(L.pickRegularQuestions(recent, [], 10, seqRng(2))), 10);
});

test('the new-question cap has an upper bound: later rounds are not paced', () => {
  const to = L.NEW_QUESTION_MAX_ID;
  const pool = first => CATS.flatMap((c, ci) => ['easy','medium','hard'].flatMap((d, di) =>
    Array.from({ length: 5 }, (_, i) => q(first + ci * 15 + di * 5 + i, d, c))));
  const opts = { newFromId: L.NEW_QUESTION_MIN_ID, newToId: to, maxNew: 1, categoryCount: 7 };
  const later = L.pickBalanced([pool(to + 1)], 10, opts);
  assert.deepEqual(tally(later, 'difficulty'), { easy: 2, medium: 5, hard: 3 });
  // One paced question, then later ones fill the round, with the boundary id still paced.
  const paced = [q(to, 'easy', 'walt'), q(to - 1, 'easy', 'parks')];
  const mixed = L.pickBalanced([[...paced, ...pool(to + 1)]], 10, opts);
  assert.deepEqual(ids(mixed).filter(id => id <= to), [to]);
});

test('a retired duplicate also excludes the question that replaced it', () => {
  const retired = [{ id: 1, replacedBy: 2 }, { id: 2, replacedBy: 3 }, { id: 4 },
    { id: 8, replacedBy: 9 }, { id: 9, replacedBy: 8 }];
  assert.deepEqual([...L.withReplacements([1, 5], retired)], [1, 2, 3, 5]);
  assert.deepEqual([...L.withReplacements(new Set([3, 5, 2]), retired)], [5, 2, 3]);
  assert.deepEqual([...L.withReplacements([4, 8], retired)], [4, 8, 9]);
  assert.deepEqual([...L.withReplacements([7], undefined)], [7]);
});

test('only settled gaps count as unplayed, so a fast clock cannot blank a live day', () => {
  const days = { '2026-11-01': [1], '2026-11-20': [2], '2026-11-24': [3] };
  const empties = L.unplayedDays(days, '2026-10-31', '2026-11-26');
  assert.equal(empties[0], '2026-10-31');
  assert.equal(empties.at(-1), '2026-11-16');
  // A clock a year ahead still can't blank the days after the newest real pin.
  assert.equal(L.unplayedDays(days, '2026-11-01', '2027-11-25').at(-1), '2026-11-16');
  assert.deepEqual(L.unplayedDays({}, '2026-11-01', '2026-11-25'), []);
  assert.deepEqual(L.unplayedDays({ '2026-11-02': [] }, '2026-11-01', '2026-11-25'), []);
});

test('freshness beats mix: excluded questions are only used once fresh ones run out', () => {
  const pool = mixedPool();
  const excl = new Set(pool.filter(x => x.difficulty !== 'hard').map(x => x.id));
  const picked = L.pickDailyQuestions(pool, '2026-11-19', 10, excl);
  assert.ok(picked.every(x => x.difficulty === 'hard'));
  assert.ok(Math.max(...Object.values(tally(picked, 'category'))) <= 3);
});

test('a medium stands in when easy questions run dry', () => {
  const pool = mixedPool().filter(x => x.difficulty !== 'easy' || x.id === 1);
  const picked = L.pickBalanced([L.seededShuffle(pool, 7)], 10, L.roundMix(pool));
  assert.deepEqual(tally(picked, 'difficulty'), { easy: 1, medium: 6, hard: 3 });
});

test('player filters win over balancing', () => {
  const easyOnly = mixedPool().filter(x => x.difficulty === 'easy');
  assert.ok(L.pickRegularQuestions(easyOnly, [], 10, seqRng(2)).every(x => x.difficulty === 'easy'));
  const twoCats = mixedPool().filter(x => x.category === 'walt' || x.category === 'cruise');
  const cats = tally(L.pickRegularQuestions(twoCats, [], 10, seqRng(2)), 'category');
  assert.deepEqual(cats, { walt: 5, cruise: 5 });
  const oneCat = mixedPool().filter(x => x.category === 'walt');
  assert.equal(L.pickRegularQuestions(oneCat, [], 20, seqRng(2)).length, 20);
});

test('pickRegularQuestions preserves unseen questions and tops up with oldest repeats', () => {
  const pool = Array.from({ length: 20 }, (_, i) => q(i + 1));
  const seen = Array.from({ length: 8 }, (_, i) => i + 1);
  const fresh = L.pickRegularQuestions(pool, seen, 10, seqRng(3));
  assert.equal(fresh.length, 10);
  assert.ok(fresh.every(x => x.id > 8));
  const seen15 = Array.from({ length: 15 }, (_, i) => i + 1);
  const mixed = L.pickRegularQuestions(pool, seen15, 10, seqRng(3));
  assert.deepEqual(ids(mixed), [1, 2, 3, 4, 5, 16, 17, 18, 19, 20]);
});

test('pickRegularQuestions serves never-answered before long-ago, fewest answers first', () => {
  const pool = Array.from({ length: 30 }, (_, i) => q(i + 1));
  const recent = [1, 2, 3, 4, 5];
  // 6-20 answered before (fell out of the recent window); 21-30 never answered.
  const answered = new Map(Array.from({ length: 15 }, (_, i) => [i + 6, i < 5 ? 1 : 3]));
  const first = L.pickRegularQuestions(pool, recent, 10, seqRng(4), answered);
  assert.deepEqual(ids(first), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  const more = L.pickRegularQuestions(pool, recent, 15, seqRng(4), answered);
  assert.deepEqual(ids(more), [6, 7, 8, 9, 10, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
  const all = L.pickRegularQuestions(pool, recent, 27, seqRng(4), answered);
  assert.deepEqual(ids(all).slice(0, 2), [1, 2]);
  assert.ok(!all.some(x => x.id === 4 || x.id === 5));
});

test('daily history merges without rewriting days and finds gaps', () => {
  const merged = L.mergeDailyHistory('2026-11-02', { '2026-11-03': [1], '2026-11-01': [9] },
    { '2026-11-03': [2], '2026-11-02': [3] });
  assert.deepEqual(merged, { '2026-11-02': [3], '2026-11-03': [1] });
  assert.deepEqual(Object.keys(merged), ['2026-11-02', '2026-11-03']);
  assert.deepEqual(L.missingHistoryDates({ '2026-11-02': [], '2026-11-04': [5] }, '2026-11-01', '2026-11-05'),
    ['2026-11-01', '2026-11-03']);
  assert.deepEqual(L.dailyHistoryIds({ '2026-11-04': [5, 6], '2026-11-02': [], '2026-11-01': [7] }), [7, 5, 6]);
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.addDays('2026-03-08', -180), '2025-09-09');
});

test('capSeenIds keeps only the most recent entries', () => {
  assert.deepEqual(L.capSeenIds([1, 2, 3], [4, 5], 4), [2, 3, 4, 5]);
  assert.deepEqual(L.capSeenIds([], [1], 4), [1]);
  assert.equal(L.capSeenIds(Array.from({length:299},(_,i)=>i), [299,300,301]).length, L.SEEN_MAX);
  assert.deepEqual(L.capSeenIds([1,2,3],[2,4]),[1,3,2,4]);
});

test('pickMovie excludes watched and resets when the pool is exhausted', () => {
  const pool = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const r = L.pickMovie(pool, [1, 2], seqRng(1));
  assert.deepEqual(r, { movie: { id: 3 }, reset: false });
  assert.equal(L.pickMovie(pool, [1, 2, 3], seqRng(1)).reset, true);
});

// --- Scoring -----------------------------------------------------------------

const ans = (difficulty, correct) => ({ question: q(0, difficulty), correct });

test('scoreBreakdown: base points by difficulty', () => {
  const bd = L.scoreBreakdown([ans('easy', true), ans('medium', true), ans('hard', false)], false, 0);
  assert.equal(bd.base, 250);
  assert.equal(bd.streakBonus, 0);
  assert.equal(bd.perfectBonus, 0);
  assert.equal(bd.total, 250);
});

test('scoreBreakdown: streak bonus starts at the 3rd consecutive correct and resets on a miss', () => {
  const run = [true, true, true, true, false, true, true, true].map(c => ans('easy', c));
  assert.equal(L.scoreBreakdown(run, false, 0).streakBonus, 75); // 3rd, 4th, then 3rd of the new run
});

test('answerPoints: per-answer points add up to the breakdown base + streak bonus', () => {
  const game = [['easy', true], ['hard', true], ['medium', true], ['easy', true], ['hard', false], ['medium', true]]
    .map(([d, c]) => ans(d, c));
  const each = game.map((_, i) => L.answerPoints(game.slice(0, i + 1)));
  assert.deepEqual(each[2], { base: 150, streak: 25 });
  assert.deepEqual(each[4], { base: 0, streak: 0 });
  assert.deepEqual(L.answerPoints([]), { base: 0, streak: 0 });
  const bd = L.scoreBreakdown(game, false, 0);
  assert.equal(each.reduce((n, p) => n + p.base, 0), bd.base);
  assert.equal(each.reduce((n, p) => n + p.streak, 0), bd.streakBonus);
});

test('scoreBreakdown: perfect bonus only for a complete all-correct game', () => {
  const all = [ans('easy', true), ans('easy', true)];
  assert.equal(L.scoreBreakdown(all, false, 0).perfectBonus, 500);
  assert.equal(L.scoreBreakdown(all, false, 0, false).perfectBonus, 0);
  assert.equal(L.scoreBreakdown([], false, 0).perfectBonus, 0);
});

test('scoreBreakdown: daily bonus scales with streak, capped at 30 days', () => {
  assert.equal(L.scoreBreakdown([], true, 5).dailyBonus, 250);
  assert.equal(L.scoreBreakdown([], true, 30).dailyBonus, 500);
  assert.equal(L.scoreBreakdown([], true, 99).dailyBonus, 500);
  assert.equal(L.scoreBreakdown([], false, 99).dailyBonus, 0);
});

test('buildCatStats counts per category', () => {
  const a = [
    { question: q(1, 'easy', 'movies'), correct: true },
    { question: q(2, 'easy', 'movies'), correct: false },
    { question: q(3, 'easy', 'parks'), correct: true },
  ];
  assert.deepEqual(L.buildCatStats(a), { movies: { answered: 2, correct: 1 }, parks: { answered: 1, correct: 1 } });
});

// --- Checkpoint / resume -------------------------------------------------------

test('dailyResumeCount matches what a resume would actually restore', () => {
  const qs = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const answers = [{ questionId: 1, correct: true }, { questionId: 2, correct: false }, { questionId: 9, correct: true }];
  const entry = { dateKey: '2026-12-08', answers, questions: qs, resetRevision: 1 };
  assert.equal(L.dailyResumeCount(entry, '2026-12-08', 1), 2);      // stops where the order breaks
  assert.equal(L.dailyResumeCount(entry, '2026-12-08', 2), 0);      // an admin reset since: starts at Q1
  assert.equal(L.dailyResumeCount(entry, '2026-12-09', 1), 0);      // another day
  assert.equal(L.dailyResumeCount({ dateKey: '2026-12-08', answers }, '2026-12-08'), 3);   // legacy: raw count
  assert.equal(L.dailyResumeCount(null, '2026-12-08'), 0);
});
test('reconcileDailyProgress resumes a matching prefix and restores score/streak', () => {
  const qs = [q(10), q(11), q(12), q(13)];
  const progress = { dateKey: '2026-10-05', answers: [
    { questionId: 10, correct: false, selectedText: 'x' },
    { questionId: 11, correct: true, selectedText: 'a' },
    { questionId: 12, correct: true, selectedText: 'a' },
  ] };
  const gs = L.reconcileDailyProgress(qs, progress, '2026-10-05');
  assert.equal(gs.currentIndex, 3);
  assert.equal(gs.score, 2);
  assert.equal(gs.currentStreak, 2);
  assert.equal(gs.isDaily, true);
  assert.equal(gs.answers[0].question, qs[0]);
});

test('reconcileDailyProgress keeps only the prefix that still lines up with the pins', () => {
  const qs = [q(10), q(99), q(12)];
  const progress = { dateKey: '2026-10-05', answers: [
    { questionId: 10, correct: true, selectedText: 'a' },
    { questionId: 11, correct: true, selectedText: 'a' },
    { questionId: 12, correct: true, selectedText: 'a' },
  ] };
  assert.equal(L.reconcileDailyProgress(qs, progress, '2026-10-05').currentIndex, 1);
});

test('reconcileDailyProgress ignores progress from another day', () => {
  const progress = { dateKey: '2026-10-04', answers: [{ questionId: 10, correct: true, selectedText: 'a' }] };
  const gs = L.reconcileDailyProgress([q(10)], progress, '2026-10-05');
  assert.equal(gs.currentIndex, 0);
  assert.equal(gs.score, 0);
});

test('reconcileDailyProgress with a complete set lands at the end (caller retries endGame)', () => {
  const qs = [q(1), q(2)];
  const progress = { dateKey: 'd', answers: qs.map(x => ({ questionId: x.id, correct: true, selectedText: 'a' })) };
  const gs = L.reconcileDailyProgress(qs, progress, 'd');
  assert.equal(gs.currentIndex, gs.questions.length);
  assert.equal(gs.ended, undefined);
});

test('serializeAnswers round-trips through reconcileRegularCheckpoint', () => {
  const qs = [q(1, 'hard'), q(2), q(3), q(4)];
  const byId = new Map(qs.map(x => [x.id, x]));
  const answers = [
    { question: qs[0], selectedText: 'a', correct: true },
    { question: qs[1], selectedText: 'b', correct: false },
  ];
  const cp = { questionIds: qs.map(x => x.id), answers: L.serializeAnswers(answers) };
  const gs = L.reconcileRegularCheckpoint(JSON.parse(JSON.stringify(cp)), byId);
  assert.deepEqual(gs.questions.map(x => x.id), [1, 2, 3, 4]);
  assert.equal(gs.currentIndex, 2);
  assert.equal(gs.score, 1);
  assert.equal(gs.currentStreak, 0);
  assert.equal(gs.isDaily, false);
  assert.equal(gs.answers[0].question, qs[0]);
});

test('reconcileRegularCheckpoint drops questions deleted from the shards', () => {
  const byId = new Map([[1, q(1)], [3, q(3)], [4, q(4)]]); // 2 was deleted
  const cp = { questionIds: [1, 2, 3, 4], answers: [
    { questionId: 1, correct: true, selectedText: 'a' },
    { questionId: 2, correct: true, selectedText: 'a' },
  ] };
  const gs = L.reconcileRegularCheckpoint(cp, byId);
  assert.deepEqual(gs.questions.map(x => x.id), [1, 3, 4]);
  assert.equal(gs.currentIndex, 1);
  assert.equal(gs.score, 1);
});

test('reconcileRegularCheckpoint returns null for unusable checkpoints', () => {
  assert.equal(L.reconcileRegularCheckpoint(null, new Map()), null);
  assert.equal(L.reconcileRegularCheckpoint({ questionIds: [1] }, new Map()), null);
  assert.equal(L.reconcileRegularCheckpoint({ questionIds: [1], answers: [] }, new Map()), null);
});

test('reconcileRegularCheckpoint: a fully answered checkpoint lands at the end', () => {
  const byId = new Map([[1, q(1)], [2, q(2)]]);
  const cp = { questionIds: [1, 2], answers: [
    { questionId: 1, correct: true, selectedText: 'a' },
    { questionId: 2, correct: true, selectedText: 'a' },
  ] };
  const gs = L.reconcileRegularCheckpoint(cp, byId);
  assert.equal(gs.currentIndex, gs.questions.length);
  assert.equal(gs.currentStreak, 2);
});

// --- Game log ------------------------------------------------------------------

test('appendGameLog prepends newest first and caps the length', () => {
  assert.deepEqual(L.appendGameLog(undefined, 'a'), ['a']);
  assert.deepEqual(L.appendGameLog(['b', 'c'], 'a'), ['a', 'b', 'c']);
  const full = Array.from({ length: L.GAME_LOG_MAX }, (_, i) => i);
  const next = L.appendGameLog(full, 'new');
  assert.equal(next.length, L.GAME_LOG_MAX);
  assert.equal(next[0], 'new');
  assert.equal(next[next.length - 1], L.GAME_LOG_MAX - 2);
  assert.deepEqual(full.slice(0, 2), [0, 1]); // input not mutated
});

test('buildGameLogEntry counts answers and stamps the time', () => {
  const answers = [{ correct: true }, { correct: false }, { correct: true }];
  const e = L.buildGameLogEntry({
    mode: 'regular', status: 'exited', questionIds: [1, 2, 3, 4], answers, points: 225,
    dateKey: '2026-10-24', device: 'abc123', platform: 'iPhone app', version: '1.38',
    now: Date.UTC(2026, 9, 24, 19, 28)
  });
  assert.equal(e.at, '2026-10-24T19:28:00.000Z');
  assert.equal(e.answered, 3);
  assert.equal(e.correct, 2);
  assert.deepEqual(e.questionIds, [1, 2, 3, 4]);
  assert.equal('firstDaily' in e, false);
});

test('buildGameLogEntry never emits undefined (Firestore rejects it)', () => {
  for (const mode of ['daily', 'regular']) {
    for (const status of ['complete', 'exited', 'abandoned']) {
      const e = L.buildGameLogEntry({ mode, status }); // everything else missing
      for (const [k, v] of Object.entries(e)) assert.notEqual(v, undefined, `${mode}/${status}.${k}`);
      assert.equal(e.firstDaily === undefined, mode !== 'daily');
    }
  }
});

test('runtime question validation rejects malformed published data', () => {
  assert.ok(L.validQuestion(q(1)));
  assert.equal(!!L.validQuestion({...q(1),category:'<img onerror=alert(1)>'}),false);
  assert.equal(!!L.validQuestion({...q(1),answers:['a','a','c','d']}),false);
  assert.equal(!!L.validQuestion({...q(1),question:''}),false);
});

// --- Automatic recovery of unsaved games ---------------------------------------

test('completedUnsavedGames returns fully answered dailies and regular games, oldest first', () => {
  const qs = [q(1), q(2), q(3)];
  const ans = ids => ids.map((id, i) => ({ questionId: id, selectedText: 'a', correct: i % 2 === 0 }));
  const archives = {
    oldies: {
      '2026-11-15': { dateKey: '2026-11-15', questions: qs, answers: ans([1, 2, 3]) },
      '2026-11-14': { dateKey: '2026-11-14', questions: qs, answers: ans([1, 2, 3]), resetRevision: 2 },
      '2026-11-13': { dateKey: '2026-11-13', questions: qs, answers: ans([1, 2]) }        // unfinished: left alone
    },
    cara: { '2026-11-12': { dateKey: '2026-11-12', answers: ans([1, 2, 3]) } }           // no snapshot: cannot rebuild
  };
  const checkpoints = {
    kristen: { gameId: 'g1', dateKey: '2026-11-14', questionIds: [1, 2], questions: [q(1), q(2)], answers: ans([1, 2]) },
    milo: { gameId: 'g2', dateKey: '2026-11-14', questionIds: [1, 2, 3], answers: ans([1]) }  // unfinished
  };
  const games = L.completedUnsavedGames(archives, checkpoints, new Map(qs.map(x => [x.id, x])));
  assert.deepEqual(games.map(g => [g.userId, g.gameId, g.dateKey]), [
    ['oldies', 'daily_2026-11-14', '2026-11-14'],
    ['kristen', 'g1', '2026-11-14'],
    ['oldies', 'daily_2026-11-15', '2026-11-15']
  ]);
  const [first] = games;
  assert.equal(first.isDaily, true);
  assert.equal(first.resetRevision, 2);
  assert.equal(first.score, 2);
  assert.equal(first.answers.length, 3);
  assert.equal(first.recovered, true);
  assert.equal(games[1].isDaily, false);
});

test('completedUnsavedGames rejects answers that no longer line up with the daily snapshot', () => {
  const qs = [q(1), q(2)];
  const archives = { a: { '2026-11-14': { dateKey: '2026-11-14', questions: qs,
    answers: [{ questionId: 1, correct: true }, { questionId: 9, correct: true }] } } };
  assert.deepEqual(L.completedUnsavedGames(archives, {}), []);
  assert.deepEqual(L.completedUnsavedGames(null, null), []);
});

test('buildGameLogEntry marks automatically recovered saves', () => {
  const base = { mode: 'daily', status: 'complete', answers: [], now: 0 };
  assert.equal(L.buildGameLogEntry({ ...base, recovered: true }).recovered, true);
  assert.equal('recovered' in L.buildGameLogEntry(base), false);
});

test('dailyStandings puts the best points first and unplayed last', () => {
  const users = [{ name: 'Cara', p: 995 }, { name: 'Zoe' }, { name: 'Milo', p: 1810 }, { name: 'Abe' }, { name: 'Flo', p: 0 }];
  const rows = L.dailyStandings(users, u => u.p === undefined ? null : { score: 5, points: u.p });
  assert.deepEqual(rows.map(r => r.user.name), ['Milo', 'Cara', 'Flo', 'Abe', 'Zoe']);
});

// --- Daily button, placement, results titles (backlog #33-#35) -----------------

test('dailyButtonState: unplayed, resumed, played, earlier reset revision', () => {
  const qs = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const answers = [{ questionId: 1, correct: true }, { questionId: 2, correct: false }];
  const progress = { dateKey: '2026-12-17', answers, questions: qs, resetRevision: 1 };
  assert.deepEqual(L.dailyButtonState({ lastDailyDate: '2026-12-16' }, null, '2026-12-17'), { state: 'play', resumeCount: 0 });
  assert.deepEqual(L.dailyButtonState({ lastDailyDate: '2026-12-16', resetRevision: 1 }, progress, '2026-12-17'), { state: 'resume', resumeCount: 2 });
  assert.deepEqual(L.dailyButtonState({ lastDailyDate: '2026-12-17', resetRevision: 1 }, progress, '2026-12-17'), { state: 'played', resumeCount: 0 });
  // Progress kept from before an admin reset does not resume.
  assert.deepEqual(L.dailyButtonState({ resetRevision: 2 }, progress, '2026-12-17'), { state: 'play', resumeCount: 0 });
  assert.deepEqual(L.dailyButtonState(null, null, '2026-12-17'), { state: 'play', resumeCount: 0 });
});

const standingsOf = rows => L.dailyStandings(rows.map(([id, pts]) => ({ id, name: id })),
  u => { const r = rows.find(x => x[0] === u.id); return r[1] === null ? null : { score: 5, points: r[1] }; });

test('dailyPlacement: first, last, tie, alone, others unplayed', () => {
  const first = L.dailyPlacement(standingsOf([['Kristen', 1500], ['Cara', 1650], ['Oldies', null]]), 'Cara');
  assert.deepEqual(first, { rank: 1, of: 2, tiedWith: [], aheadName: null, gap: 0, waiting: ['Oldies'] });
  assert.equal(L.placementHeadline(first), '🥇 1st so far today');

  const last = L.dailyPlacement(standingsOf([['Kristen', 1650], ['Cara', 1500], ['Milo', 900]]), 'Milo');
  assert.deepEqual(last, { rank: 3, of: 3, tiedWith: [], aheadName: 'Cara', gap: 600, waiting: [] });
  assert.equal(L.placementHeadline(last), '🥉 3rd today · 600 pts behind Cara');

  const second = L.dailyPlacement(standingsOf([['Kristen', 1650], ['Cara', 1500], ['Milo', null]]), 'Cara');
  assert.equal(L.placementHeadline(second), '🥈 2nd so far today · 150 pts behind Kristen');

  const tie = L.dailyPlacement(standingsOf([['Kristen', 1200], ['Cara', 1200], ['Milo', 800]]), 'Kristen');
  assert.deepEqual(tie, { rank: 1, of: 3, tiedWith: ['Cara'], aheadName: null, gap: 0, waiting: [] });
  assert.equal(L.placementHeadline(tie), '🥇 Tied for 1st with Cara');
  const tie2 = L.dailyPlacement(standingsOf([['A', 2000], ['B', 1200], ['C', 1200], ['D', 1200]]), 'C');
  assert.equal(L.placementHeadline(tie2), '🥈 Tied for 2nd with B and D · 800 pts behind A');

  const alone = L.dailyPlacement(standingsOf([['Kristen', 900], ['Cara', null], ['Milo', null]]), 'Kristen');
  assert.deepEqual(alone, { rank: 1, of: 1, tiedWith: [], aheadName: null, gap: 0, waiting: ['Cara', 'Milo'] });
  assert.equal(L.placementHeadline(alone), 'First to play today!');

  assert.equal(L.dailyPlacement(standingsOf([['Kristen', 900], ['Cara', null]]), 'Cara'), null);
  assert.equal(L.placementHeadline(null), '');
  assert.equal(L.placementHeadline(alone, false), 'First to play!');
  assert.equal(L.placementHeadline(second, false), '🥈 2nd so far · 150 pts behind Kristen');
  assert.equal(L.placementHeadline(last, false), '🥉 3rd · 600 pts behind Cara');
  // Nearest player above, not the leader; big gaps get a thousands separator.
  const far = L.dailyPlacement(standingsOf([['A', 5000], ['B', 2400], ['C', 1000]]), 'C');
  assert.equal(far.aheadName, 'B');
  assert.equal(L.placementHeadline(L.dailyPlacement(standingsOf([['A', 2500], ['B', 100]]), 'B')), '🥈 2nd today · 2,400 pts behind A');
});

test('ordinal', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(L.ordinal),
    ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
});

test('usualAccuracy needs 30 lifetime answers', () => {
  assert.equal(L.usualAccuracy({ totalAnswered: 29, totalCorrect: 29 }), null);
  assert.equal(L.usualAccuracy({ totalAnswered: 30, totalCorrect: 15 }), 50);
  assert.equal(L.usualAccuracy({ totalAnswered: 300, totalCorrect: 207 }), 69);
  assert.equal(L.usualAccuracy({}), null);
  assert.equal(L.usualAccuracy(null), null);
  assert.equal(L.usualAccuracy({ totalAnswered: '40', totalCorrect: 'x' }), 0);
});

test('resultsHeadline judges against the player\'s usual', () => {
  const t = (p, u) => { const h = L.resultsHeadline(p, u); return [h.emoji, h.title, h.note]; };
  assert.deepEqual(t(100, 40), ['🏰', 'Perfect Score!', '']);
  assert.deepEqual(t(80, 90), ['✨', 'Enchanting!', '']);
  assert.deepEqual(t(60, 48), ['🌟', 'Your best kind of day!', 'Well above your usual 48%']);
  assert.deepEqual(t(58, 48), ['🌟', 'Your best kind of day!', 'Well above your usual 48%']);   // +10 is the line
  assert.deepEqual(t(57, 48), ['🐭', 'Right on track!', 'Your usual is 48%']);
  assert.deepEqual(t(43, 48), ['🐭', 'Right on track!', 'Your usual is 48%']);   // -5 still on track
  assert.deepEqual(t(40, 48), ['🧚', 'A little pixie dust tomorrow!', 'Tough set today']);
  assert.deepEqual(t(0, 0), ['🐭', 'Right on track!', 'Your usual is 0%']);
  assert.deepEqual(t(70, null), ['🐭', 'Well Done!', '']);
  assert.deepEqual(t(60, undefined), ['🐭', 'Well Done!', '']);
  assert.deepEqual(t(50, null), ['🧚', 'A little pixie dust tomorrow!', '']);
  for (let p = 0; p <= 100; p += 10) for (const u of [null, 20, 50, 80]) {
    assert.doesNotMatch(L.resultsHeadline(p, u).title, /Keep (Trying|Practicing)/);
  }
});

// --- Seasonal theme (backlog #40) ---------------------------------------------

test('seasonFor: December only, by local date', () => {
  assert.equal(L.seasonFor(new Date(2026, 10, 30, 23, 59)), null);
  assert.equal(L.seasonFor(new Date(2026, 11, 1, 0, 0)), 'christmas');
  assert.equal(L.seasonFor(new Date(2026, 11, 31, 23, 59)), 'christmas');
  assert.equal(L.seasonFor(new Date(2027, 0, 1, 0, 0)), null);
});

test('activeSeason: ?season= overrides the date', () => {
  const july = new Date(2026, 6, 4), dec = new Date(2026, 11, 10);
  assert.equal(L.activeSeason('', july), null);
  assert.equal(L.activeSeason('', dec), 'christmas');
  assert.equal(L.activeSeason('?season=christmas', july), 'christmas');
  assert.equal(L.activeSeason('?season=none', dec), null);
  assert.equal(L.activeSeason('?season=easter', dec), 'christmas');  // unknown: ignored
  assert.equal(L.activeSeason('?v=1&season=none', dec), null);
});

test('christmasCountdown: sleeps, eve, the day, then nothing', () => {
  assert.equal(L.christmasCountdown(new Date(2026, 10, 30)), null);
  assert.equal(L.christmasCountdown(new Date(2026, 11, 1)), '🎄 24 sleeps until Christmas');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 17, 23, 30)), '🎄 8 sleeps until Christmas');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 23)), '🎄 2 sleeps until Christmas');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 24)), '🎄 Christmas is tomorrow!');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 25), 'Kristen'), '🎁 Merry Christmas, Kristen!');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 25)), '🎁 Merry Christmas!');
  assert.equal(L.christmasCountdown(new Date(2026, 11, 26), 'Cara'), null);
  assert.equal(L.christmasCountdown(new Date(2026, 11, 31)), null);
});

// --- Family reveal (backlog #36) ---------------------------------------------

test('dailyAnswersFor: last slot, prev slot, neither', () => {
  const last = [{ questionId: 1, selectedText: 'A', correct: true }];
  const prev = [{ questionId: 2, selectedText: 'B', correct: false }];
  const u = { lastDailyDate: '2026-12-18', lastDailyAnswers: last, prevDailyDate: '2026-12-17', prevDailyAnswers: prev };
  assert.equal(L.dailyAnswersFor(u, '2026-12-18'), last);
  assert.equal(L.dailyAnswersFor(u, '2026-12-17'), prev);
  assert.equal(L.dailyAnswersFor(u, '2026-12-16'), null);
  assert.equal(L.dailyAnswersFor({ lastDailyDate: '2026-12-18' }, '2026-12-18'), null);   // played, no detail
  assert.equal(L.dailyAnswersFor({ lastDailyDate: '2026-12-18', lastDailyAnswers: 'bad' }, '2026-12-18'), null);
  assert.equal(L.dailyAnswersFor(null, '2026-12-18'), null);
});

test('shortAnswer keeps short picks and cuts long ones with an ellipsis', () => {
  assert.equal(L.shortAnswer('Stitch'), 'Stitch');
  assert.equal(L.shortAnswer('x'.repeat(24)), 'x'.repeat(24));
  const cut = L.shortAnswer('The Hunchback of Notre Dame II');
  assert.equal(cut, 'The Hunchback of Notre…');
  assert.ok(cut.length <= 24);
  assert.equal(L.shortAnswer(undefined), '');
});

test('familyReveal lists others who played that day, sorted, with their pick', () => {
  const day = '2026-12-18';
  const users = [
    { id: 'me', name: 'Milo', lastDailyDate: day, lastDailyAnswers: [{ questionId: 5, selectedText: 'X', correct: true }] },
    { id: 'c', name: 'Cara', lastDailyDate: day, lastDailyAnswers: [{ questionId: 5, selectedText: 'Stitch', correct: false }] },
    { id: 'k', name: 'Kristen', prevDailyDate: day, prevDailyAnswers: [{ questionId: 5, selectedText: 'Lilo', correct: true }] },
    { id: 'o', name: 'The Oldies', lastDailyDate: '2026-12-17', lastDailyAnswers: [{ questionId: 5, selectedText: 'Lilo', correct: true }] },
    { id: 'm', name: 'Muse', lastDailyDate: day, lastDailyAnswers: [{ questionId: 6, selectedText: 'Lilo', correct: true }] },
  ];
  assert.deepEqual(L.familyReveal(users, 'me', day, 5), [
    { name: 'Cara', correct: false, pick: 'Stitch' },
    { name: 'Kristen', correct: true, pick: 'Lilo' },
  ]);
  assert.deepEqual(L.familyReveal(users, 'me', day, 99), []);
  assert.deepEqual(L.familyReveal(undefined, 'me', day, 5), []);
});

// Backlog #38: "your report was fixed" notices on home.
test('flagNotices: first run marks reports resolved over 14 days ago as seen', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const f = (id, outcome, at, extra = {}) => ({ id, questionText: `Q ${id}?`, resolutionId: 'r' + id,
    resolution: { outcome, reason: `Reason ${id}`, at }, ...extra });
  const flags = [f(1, 'fixed', '2026-11-01T00:00:00Z'), f(2, 'fixed', '2026-12-10T00:00:00Z'),
    f(3, 'accepted', '2026-12-15T00:00:00Z'), f(4, 'reopened', '2026-12-16T00:00:00Z'),
    f(5, 'fixed', 'not a date')];
  const first = L.flagNotices(flags, null, now);
  assert.deepEqual(first.show.map(n => n.resolutionId), ['r3', 'r2']);   // newest first, reopened never
  assert.deepEqual(first.seen, ['r1', 'r5']);                             // old and undated count as seen
  assert.deepEqual(first.unsent, [{ id: 1, resolutionId: 'r1' }, { id: 5, resolutionId: 'r5' }]);
  assert.equal(first.show[0].id, 3);
  assert.equal(first.show[0].outcome, 'accepted');
  assert.equal(first.show[1].questionText, 'Q 2?');
  // Later runs: the stored list decides, and nothing new is stored.
  const later = L.flagNotices(flags, ['r1', 'r5', 'r3'], now);
  assert.deepEqual(later.show.map(n => n.resolutionId), ['r2']);
  assert.equal(later.seen, null);
  assert.deepEqual(later.unsent.map(n => n.resolutionId), ['r1', 'r3', 'r5']);   // seen here, server not told yet
});

test('flagNotices: at most three, reasons trimmed and capped, bad rows skipped', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const flags = [1, 2, 3, 4].map(i => ({ id: i, questionText: 'Q?', resolutionId: 'r' + i,
    resolution: { outcome: 'fixed', reason: i === 4 ? 'x'.repeat(400) : '  ', at: `2026-12-1${i}T00:00:00Z` } }));
  const { show } = L.flagNotices([...flags, null, { resolutionId: '', resolution: { outcome: 'fixed' } },
    { resolutionId: 'x', resolution: null }], [], now);
  assert.equal(show.length, L.FLAG_NOTICE_MAX);
  assert.deepEqual(show.map(n => n.resolutionId), ['r4', 'r3', 'r2']);
  assert.equal(show[0].reason.length, L.FLAG_REASON_MAX);
  assert.ok(show[0].reason.endsWith('…'));
  assert.equal(show[1].reason, '');
  assert.deepEqual(L.flagNotices(undefined, null, now), { show: [], seen: [], unsent: [] });
});

test('textSizeValue: only the three sizes, anything else is Normal', () => {
  assert.deepEqual(L.TEXT_SIZES, ['1', '1.15', '1.3']);
  assert.equal(L.textSizeValue('1.15'), '1.15');
  assert.equal(L.textSizeValue(1.3), '1.3');
  for (const bad of [null, undefined, '', '2', '1.1', 'large', '0']) assert.equal(L.textSizeValue(bad), '1');
});

// Backlog #45: days an admin cancelled.
test('a voided day neither breaks nor extends a streak, a missed day still breaks it', () => {
  const voids = new Map([['2026-12-23', { at: 'x' }]]);
  const u = { dailyStreak: 6, lastDailyDate: '2026-12-22' };
  assert.equal(L.liveDailyStreak(u, '2026-12-23', voids), 6);
  assert.equal(L.liveDailyStreak(u, '2026-12-24', voids), 6);
  assert.equal(L.liveDailyStreak(u, '2026-12-24'), 0);
  assert.equal(L.liveDailyStreak(u, '2026-12-25', voids), 0);
  assert.equal(L.nextDailyStreak('2026-12-22', 6, '2026-12-24', voids), 7);
  assert.equal(L.nextDailyStreak('2026-12-21', 6, '2026-12-24', voids), 1);
  assert.equal(L.nextDailyStreak(undefined, 0, '2026-12-24', voids), 1);
  assert.equal(L.dailyRun(new Set(['2026-12-21', '2026-12-22']), '2026-12-24', voids), 3);
  assert.equal(L.dailyRun(new Set(['2026-12-22', '2026-12-23']), '2026-12-24', voids), 3);   // played before the void: counts
  assert.equal(L.dailyRun(new Set(['2026-12-21']), '2026-12-24', voids), 1);
});
test('dailyButtonState shows a voided day unless it was already played', () => {
  const voids = new Map([['2026-12-17', { at: 'x' }]]);
  const progress = { dateKey: '2026-12-17', answers: [{ questionId: 1, correct: true }] };
  assert.equal(L.dailyButtonState({}, progress, '2026-12-17', voids).state, 'void');
  assert.equal(L.dailyButtonState({ lastDailyDate: '2026-12-17' }, null, '2026-12-17', voids).state, 'played');
  assert.equal(L.dailyButtonState({}, progress, '2026-12-18', voids).state, 'play');
});
test('unfinishedDailies drops a half-played voided day but keeps a finished one', () => {
  const voids = new Map([['2026-12-17', {}], ['2026-12-18', {}]]);
  const qs = [{ id: 1 }, { id: 2 }];
  const entries = { a: { dateKey: '2026-12-17', answers: [1], questions: qs }, b: { dateKey: '2026-12-18', answers: [1, 2], questions: qs } };
  assert.deepEqual(L.unfinishedDailies(entries, {}, '2026-12-20', voids).map(x => x.dateKey), ['2026-12-18']);
});
