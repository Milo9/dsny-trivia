// Read-only daily difficulty-mix simulation (backlog #25). Runs the real
// pickDailyQuestions over the local question bank, seeded with the live 181-day
// pin history and players' recentQuestionIds (GETs only: never writes production).
//
//   node scripts/simulate_daily_mix.cjs
//   HD=150 node scripts/simulate_daily_mix.cjs           repeat window (DAILY_HISTORY_DAYS)
//   SYN=100 PLAYERS=4 node scripts/simulate_daily_mix.cjs stress: that many extra regular-game
//       IDs per player, at each mix's easy share, from unpinned questions (held fixed, disjoint)
//   MIXES='0.2/0.5/0.3,0.3/0.4/0.3' DAYS=500 START=2026-11-29
//
// Per mix it prints: short = days below the easy target (a short day comes out
// harder, not repeated), minFreshEasy = fewest unexcluded easy questions on any day,
// excludedPicks = picks taken from the excluded set (daily pins or recent IDs).
// 2026-11-29 results are in IMPROVEMENT_BACKLOG.md #25.
const fs = require('fs'), os = require('os'), path = require('path'), https = require('https');
const root = path.join(__dirname, '..');
const BASE = 'https://firestore.googleapis.com/v1/projects/disneytrivia-38ac6/databases/(default)/documents/';
const get = url => new Promise((res, rej) => https.get(url, r => {
  let s = ''; r.on('data', d => s += d); r.on('end', () => res(JSON.parse(s)));
}).on('error', rej));
const val = v => v == null ? null : 'integerValue' in v ? Number(v.integerValue) : 'stringValue' in v ? v.stringValue
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(val)
  : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : null;
const doc = d => val({ mapValue: { fields: d.fields || {} } });
function mulberry(a) {
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// A temp copy of game-logic.js with the mix and window swapped (the repo is untouched).
function loadLogic(shares, historyDays) {
  const src = fs.readFileSync(path.join(root, 'game-logic.js'), 'utf8')
    .replace(/const MIX_SHARES = \{[^}]*\};/, `const MIX_SHARES = ${JSON.stringify(shares)};`)
    .replace(/const DAILY_HISTORY_DAYS = \d+;/, `const DAILY_HISTORY_DAYS = ${historyDays};`);
  const file = path.join(os.tmpdir(), `disney-sim-${process.pid}-${shares.easy}.js`);
  fs.writeFileSync(file, src);
  try { return require(file); } finally { fs.unlinkSync(file); }
}

(async () => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'questions/manifest.json')));
  const pool = m.shards.flatMap(s => JSON.parse(fs.readFileSync(path.join(root, s))));
  const retired = JSON.parse(fs.readFileSync(path.join(root, m.retired)));
  const hist = doc(await get(BASE + 'meta/dailyHistory')).days || {};
  const users = ((await get(BASE + 'users?pageSize=100')).documents || []).map(doc);
  const recentLive = users.flatMap(u => u.recentQuestionIds || []);
  const historyDays = Number(process.env.HD || 180), days = Number(process.env.DAYS || 500);
  const mixes = (process.env.MIXES || '0.2/0.5/0.3,0.3/0.4/0.3').split(',')
    .map(s => { const [easy, medium, hard] = s.split('/').map(Number); return { easy, medium, hard }; });
  console.log(`pool ${pool.length}, history days ${Object.keys(hist).length}, live recent ids ${new Set(recentLive).size}, window ${historyDays}`);
  for (const shares of mixes) {
    const L = loadLogic(shares, historyDays);
    let recent = recentLive;
    if (process.env.SYN) {
      const pinned = new Set(L.dailyHistoryIds(hist)), free = L.shuffle(pool.filter(q => !pinned.has(q.id)), mulberry(7));
      const n = Number(process.env.SYN), k = Number(process.env.PLAYERS || 4), wantEasy = Math.round(n * shares.easy);
      const easy = free.filter(q => q.difficulty === 'easy'), other = free.filter(q => q.difficulty !== 'easy');
      recent = [...recentLive];
      for (let p = 0; p < k; p++) recent.push(...easy.slice(p * wantEasy, (p + 1) * wantEasy).map(q => q.id),
        ...other.slice(p * (n - wantEasy), (p + 1) * (n - wantEasy)).map(q => q.id));
    }
    const pins = { ...hist }, want = L.difficultyTargets(10, shares);
    const stats = { short: 0, excludedPicks: 0, minFreshEasy: Infinity, firstShortDays: [] };
    let date = process.env.START || L.todayKey();
    for (let i = 0; i < days; i++, date = L.addDays(date, 1)) {
      const since = L.addDays(date, -historyDays);
      const window = Object.fromEntries(Object.entries(pins).filter(([d]) => d >= since && d < date));
      const excl = L.withReplacements([...L.dailyHistoryIds(window), ...recent], retired);
      stats.minFreshEasy = Math.min(stats.minFreshEasy, pool.filter(q => q.difficulty === 'easy' && !excl.has(q.id)).length);
      const picked = L.pickDailyQuestions(pool, date, 10, excl);
      stats.excludedPicks += picked.filter(q => excl.has(q.id)).length;
      const c = { easy: 0, medium: 0, hard: 0 }; picked.forEach(q => c[q.difficulty]++);
      if (c.easy < want.easy) { stats.short++; if (stats.firstShortDays.length < 5) stats.firstShortDays.push(`${date} ${c.easy}/${c.medium}/${c.hard}`); }
      pins[date] = picked.map(q => q.id);
    }
    console.log(`${shares.easy}/${shares.medium}/${shares.hard} target ${want.easy}/${want.medium}/${want.hard}`, JSON.stringify(stats));
  }
})().catch(e => { console.error(e); process.exit(1); });
