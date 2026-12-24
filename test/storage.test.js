const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {scoreReset,prepareStatsUpdate,mutateHomework,effectivePeriodPoints}=require('../data-logic.js');
function adapter() {
  const data=new Map();
  const context=vm.createContext({console,Date,Math,Set,Map,Promise,setTimeout,clearTimeout,
    localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)}});
  for(const file of ['game-logic.js','data-logic.js','storage.js']) vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8')
    .replace('const storage = new FirebaseAdapter();','globalThis.storage = new LocalStorageAdapter();'),context);
  return context.storage;
}
const question={id:10,question:'Q?',answers:['A','B','C','D'],difficulty:'easy',category:'movies'};
function submit(s,{daily=false,date='2026-10-29',id='game-a',revision=0,correct=true,finishedAt=null}={}) {
  const answers=[{question,selectedText:correct?'A':'B',correct}];
  return s.updateStats('kristen',1,Number(correct),0,daily?{dateKey:date,answers:serializeAnswers(answers)}:null,
    buildCatStats(answers),[10],date.slice(0,7),{mode:daily?'daily':'regular',status:'complete',points:0},
    {gameId:id,resetRevision:revision,dateKey:date,answers,complete:true,finishedAt});
}
test('a retry after a lost response returns the receipt without applying stats twice',async()=>{
  const s=adapter();const first=await submit(s),retry=await submit(s);
  assert.equal(retry.alreadySaved,true);assert.equal(retry.user.gamesPlayed,1);assert.equal(retry.points,first.points);
});
test('two device game ids for the same daily award stats and bonus once',async()=>{
  const s=adapter();const [a,b]=await Promise.all([submit(s,{daily:true,id:'device-a'}),submit(s,{daily:true,id:'device-b'})]);
  assert.equal(b.alreadySaved,true);assert.equal(b.user.totalAnswered,1);assert.equal(a.points,b.points);
});
test('daily completion uses its captured date and month, even after rollover',async()=>{
  const s=adapter();const r=await submit(s,{daily:true,date:'2026-09-30'});
  assert.equal(r.user.lastDailyDate,'2026-09-30');assert.equal(r.user.monthlyKey,'2026-09');
});
test('late games credit their own month without corrupting newer totals',async()=>{
  const s=adapter();await submit(s,{id:'new',date:'2026-11-01'});const r=await submit(s,{id:'old',date:'2026-10-31'});
  assert.equal(r.user.monthlyKey,'2026-11');assert.equal(effectivePeriodPoints(r.user,'2026-10'),600);
  assert.equal(effectivePeriodPoints(r.user,'2026-11'),600);
});
test('late daily completion preserves newer review slots and repairs a streak gap',async()=>{
  const s=adapter();await submit(s,{daily:true,date:'2026-10-27'});await submit(s,{daily:true,date:'2026-10-29'});
  const r=await submit(s,{daily:true,date:'2026-10-28'});
  assert.equal(r.user.lastDailyDate,'2026-10-29');assert.equal(r.user.prevDailyDate,'2026-10-28');assert.equal(r.user.dailyStreak,3);
});
test('score reset clears monthly scores and invalidates old checkpoints',async()=>{
  const s=adapter();const r=await submit(s);const d=s._load();d.users.kristen=scoreReset(r.user);s._save(d);
  assert.equal(effectivePeriodPoints(d.users.kristen,'2026-10'),0);
  await assert.rejects(submit(s),e=>e.code==='reset-game');
  const fresh=await submit(s,{id:'fresh',revision:1});assert.equal(fresh.user.gamesPlayed,1);
});
test('per-question attempts and missed ids accumulate and correct answers clear misses',async()=>{
  const s=adapter();let r=await submit(s,{correct:false});assert.deepEqual(Array.from(r.user.missedQuestionIds),[10]);
  r=await submit(s,{id:'second'});assert.equal(r.user.missedQuestionIds.length,0);assert.equal(r.user.questionStats[10].answered,2);
});
test('recent history merges across devices without duplicate ids',async()=>{
  const s=adapter();await s.saveRecentQuestionIds('kristen',[1,2]);await s.saveRecentQuestionIds('kristen',[2,3]);
  assert.deepEqual(Array.from((await s.getUsers()).find(u=>u.id==='kristen').recentQuestionIds),[1,2,3]);
});
test('published daily snapshots survive content removal and competing candidates',async()=>{
  const s=adapter();const qs=Array.from({length:10},(_,i)=>({...question,id:i+1}));
  const first=await s.claimDailyQuestions('2026-10-29',qs,qs);
  const again=await s.claimDailyQuestions('2026-10-29',[{...question,id:99}],[]);
  assert.equal(again.length,10);assert.equal(again[0].id,first[0].id);
});
test('local daily history lists pins in the window, legacy and snapshot alike',async()=>{
  const s=adapter();const qs=Array.from({length:10},(_,i)=>({...question,id:i+1}));
  await s.saveDailyPins('2026-10-01',[50,51]);await s.claimDailyQuestions('2026-10-29',qs,qs);
  await s.saveDailyPins('2026-09-01',[60]);
  const days=await s.getDailyHistory('2026-09-15','2026-10-30');
  assert.deepEqual(Object.keys(days),['2026-10-01','2026-10-29']);
  assert.deepEqual(Array.from(days['2026-10-01']),[50,51]);assert.equal(days['2026-10-29'].length,10);
});
test('legacy pins migrate in order and missing ids never get private replacements',async()=>{
  const s=adapter();await s.saveDailyPins('2026-10-29',[10]);
  await assert.rejects(s.claimDailyQuestions('2026-10-29',[question],[]));
  const qs=await s.claimDailyQuestions('2026-10-29',[question],[question]);assert.equal(qs[0].id,10);
});
test('homework updates preserve server history and rollover does not assume a watch',async()=>{
  const movies=[{id:1},{id:2},{id:3}];
  const old={weekKey:'2026-10-22',movieId:1,pickedAt:'2026-10-22',watched:[{id:2,watchedAt:'2026-10-20'}]};
  const next=mutateHomework(old,{type:'refresh'},movies,'2026-10-29','2026-10-29',()=>0);
  assert.deepEqual(next.watched,old.watched);assert.equal(next.movieId,3);
  const watched=mutateHomework(next,{type:'watch'},movies,'2026-10-29','2026-10-29');
  assert.equal(watched.watched.length,2);assert.equal(old.watched.length,1);
  // A device still showing an older pick (shuffled elsewhere) must not mark the new one.
  const stale=mutateHomework(next,{type:'watch',movieId:1},movies,'2026-10-29','2026-10-29');
  assert.equal(stale.watched.length,1);assert.equal(stale.movieId,3);
  const shown=mutateHomework(next,{type:'watch',movieId:3},movies,'2026-10-29','2026-10-29');
  assert.deepEqual(shown.watched.map(w=>w.id),[2,3]);
});
module.exports={adapter,question};
test('a Firebase load that failed at start-up is retried, never cached as permanent',async()=>{
  // A phone that opened the app on bad wifi must be able to save later without a restart.
  const context=vm.createContext({console,Date,Math,Set,Map,Promise,setTimeout,clearTimeout});
  for(const file of ['game-logic.js','data-logic.js','storage.js']) vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8')
    .replace('const storage = new FirebaseAdapter();','globalThis.storage = new FirebaseAdapter();'),context);
  let loads=0;
  context.loadFirebase=async()=>{
    loads++;
    if(loads===1) throw new Error('Connection timed out.');
    context.firebase={apps:[1],firestore:()=>({runTransaction:async()=>{}})};
  };
  context.storage._seed=async()=>{};
  await assert.rejects(context.storage._ready(),/timed out/);
  await Promise.all([context.storage._ready(),context.storage._ready()]);   // concurrent callers share one retry
  assert.equal(loads,2);
  assert.ok(context.storage.db);
});
test('a seed that failed offline is retried by the next player-list load',async()=>{
  // Opening the app offline must not leave home on "Couldn't load players" until a reload.
  const context=vm.createContext({console,Date,Math,Set,Map,Promise,setTimeout,clearTimeout});
  for(const file of ['game-logic.js','data-logic.js','storage.js']) vm.runInContext(fs.readFileSync(require.resolve('../'+file),'utf8')
    .replace('const storage = new FirebaseAdapter();','globalThis.storage = new FirebaseAdapter();'),context);
  let seeds=0;
  context.loadFirebase=async()=>{
    context.firebase={apps:[1],firestore:()=>({
      runTransaction:async()=>{ if(++seeds<=4) throw new Error('unavailable'); },
      collection:()=>({get:async()=>({docs:[{data:()=>({id:'kristen'})}]})})
    })};
  };
  await assert.rejects(context.storage.getUsers(),/unavailable/);
  const users=await context.storage.getUsers();
  assert.equal(users[0].id,'kristen');
});
test('a correct practice answer clears only that missed question and nothing else',async()=>{
  const {withoutMissed}=require('../data-logic.js');
  assert.deepEqual(withoutMissed({missedQuestionIds:[1,2,3]},[2]),[1,3]);
  assert.equal(withoutMissed({missedQuestionIds:[1]},[9]),null);
  assert.equal(withoutMissed({},[1]),null);
  const s=adapter();await submit(s,{correct:false});
  const before=JSON.stringify({...(await s.getUsers()).find(u=>u.id==='kristen'),missedQuestionIds:[]});
  await s.clearMissed('kristen',[10]);await s.clearMissed('nobody',[10]);
  const after=(await s.getUsers()).find(u=>u.id==='kristen');
  assert.deepEqual(Array.from(after.missedQuestionIds),[]);
  assert.equal(JSON.stringify(after),before);   // counters, stats and points untouched
});
// Backlog #27c: an exit save that timed out but landed leaves a partial receipt.
function play(s,marks,complete,{id='resumed',first=1}={}) {
  const answers=marks.map((correct,i)=>({question:{...question,id:first+i},selectedText:correct?'A':'B',correct}));
  return s.updateStats('kristen',answers.length,marks.filter(Boolean).length,0,null,buildCatStats(answers),
    answers.map(a=>a.question.id),'2026-10',{mode:'regular',status:complete?'complete':'exited',points:0},
    {gameId:id,resetRevision:0,dateKey:'2026-10-29',answers,complete});
}
test('a game resumed after its exit save landed records the later answers once',async()=>{
  const whole=(await play(adapter(),[true,true,true,true],true)).user;
  const s=adapter();await play(s,[true,true],false);
  const r=await play(s,[true,true,true,true],true);
  assert.equal(!!r.alreadySaved,false);assert.equal(r.answers.length,4);assert.equal(r.score,4);assert.equal(r.points,whole.totalPoints);
  for(const key of ['totalAnswered','totalCorrect','gamesPlayed','totalPoints','monthlyTotals','categoryStats','questionStats'])
    assert.equal(JSON.stringify(r.user[key]),JSON.stringify(whole[key]),key);
  const again=await play(s,[true,true,true,true],true);
  assert.equal(again.alreadySaved,true);assert.equal(again.points,whole.totalPoints);
  assert.equal(again.user.totalAnswered,4);assert.equal(again.user.totalPoints,whole.totalPoints);
});
test('a game exited twice with both saves landing still counts every answer once',async()=>{
  const s=adapter();await play(s,[true,false],false);await play(s,[true,false,true],false);
  const r=await play(s,[true,false,true,false],true);
  assert.equal(r.user.totalAnswered,4);assert.equal(r.user.totalCorrect,2);assert.equal(r.user.gamesPlayed,1);
  assert.equal(r.user.totalPoints,200);assert.deepEqual(Array.from(r.user.missedQuestionIds),[2,4]);
  const late=await play(s,[true,false],false);   // the first exit save lands last
  assert.equal(late.alreadySaved,true);assert.equal(late.user.totalAnswered,4);
});
test('a receipt that is not the start of the game, or is malformed, is never added to',async()=>{
  const s=adapter();await play(s,[true,true],false,{first:50});
  assert.equal((await play(s,[true,true,true],true)).alreadySaved,true);
  const d=s._load();d.receipts['kristen/0_bad']={points:0,score:0,answers:[]};
  d.receipts['kristen/0_loop']=d.receipts['kristen/0_loop_after2']={...d.receipts['kristen/0_resumed']};s._save(d);
  assert.equal((await play(s,[true],true,{id:'bad'})).alreadySaved,true);
  assert.equal((await play(s,[true,true,true],true,{id:'loop',first:50})).alreadySaved,true);
  assert.equal((await s.getUsers()).find(u=>u.id==='kristen').totalAnswered,2);
});
test('local getResolvedFlags returns this player\'s resolved reports with their decision',async()=>{
  const s=adapter();
  const base={questionId:1,questionText:'Q?',correctAnswer:'A',allAnswers:['A','B','C','D'],difficulty:'easy',category:'movies',comment:null,timestamp:'t'};
  const ev={at:'2026-12-17T00:00:00Z',reviewer:'Milo',outcome:'fixed',reason:'Reworded.',reference:'https://x'};
  await s.flagReport({...base,_id:'a',reportedBy:'Kristen',_resolved:true,_resolutionId:'e1',resolutions:{e1:ev}});
  await s.flagReport({...base,_id:'b',reportedBy:'Kristen',_resolved:false,_resolutionId:'e2',resolutions:{e2:{...ev,outcome:'reopened'}}});
  await s.flagReport({...base,_id:'c',reportedBy:'Kristen',_resolved:true});                       // legacy
  await s.flagReport({...base,_id:'d',reportedBy:'Cara',_resolved:true,_resolutionId:'e3',resolutions:{e3:ev}});
  const rows=await s.getResolvedFlags('Kristen');
  assert.equal(rows.length,1);
  assert.equal(rows[0].id,'a');assert.equal(rows[0].resolutionId,'e1');
  assert.equal(rows[0].resolution.outcome,'fixed');assert.equal(rows[0].resolution.reason,'Reworded.');
  await s.markFlagSeen('a','stale');assert.equal((await s.getResolvedFlags('Kristen')).length,1);
  await s.markFlagSeen('a','e1');assert.equal((await s.getResolvedFlags('Kristen')).length,0);
});

// Backlog #45: a voided day.
function voidDay(s,date,at) { const d=s._load();d.dailyVoids={...d.dailyVoids,[date]:{at,reason:'Bad set.'}};s._save(d); }
test('a voided day in the middle keeps the streak going without counting',async()=>{
  const s=adapter();await submit(s,{daily:true,date:'2026-10-27'});voidDay(s,'2026-10-28','2026-10-28T12:00:00.000Z');
  assert.equal((await submit(s,{daily:true,date:'2026-10-29'})).user.dailyStreak,2);
  assert.equal((await submit(s,{daily:true,date:'2026-10-31'})).user.dailyStreak,1);
});
test('a voided day scores only games finished before the void, and keeps points already saved',async()=>{
  const at='2026-10-29T12:00:00.000Z',late='2026-10-29T12:05:00.000Z';
  const s=adapter();voidDay(s,'2026-10-29',at);
  await assert.rejects(submit(s,{daily:true,finishedAt:late}),e=>e.code==='void-day');
  assert.equal((await s.getUsers()).find(u=>u.id==='kristen').totalPoints,0);
  assert.equal((await submit(s,{finishedAt:late})).points,600);   // regular games are unaffected
  assert.equal((await submit(s,{daily:true,finishedAt:'2026-10-29T11:59:00.000Z'})).firstDaily,true);
  assert.equal((await submit(s,{daily:true,finishedAt:late})).alreadySaved,true);
});
