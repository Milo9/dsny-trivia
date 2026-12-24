const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
// Same Firebase compat version production loads from the CDN (bootstrap.js,
// review.html); keep the firebase-cdn alias in package.json in step with it.
// rules-unit-testing keeps its own newer firebase peer for the rules context.
const firebase=require('firebase-cdn/compat/app');require('firebase-cdn/compat/firestore');
for(const page of ['bootstrap.js','review.html']) {
  const cdn=[...fs.readFileSync(page,'utf8').matchAll(/firebasejs\/([0-9.]+)\//g)].map(m=>m[1]);
  assert.ok(cdn.length && cdn.every(v=>v===firebase.SDK_VERSION),`${page} CDN Firebase ${cdn} must match the tested SDK ${firebase.SDK_VERSION} (package.json firebase-cdn)`);
}
const L=require('../game-logic.js');const {scoreReset}=require('../data-logic.js');
const project='demo-disney-trivia';
let env,adapter,db;
const question={id:1,question:'Question?',answers:['A','B','C','D'],category:'movies',difficulty:'easy'};
before(async()=>{
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST,'Run through npm run test:emulator; never use production.');
  const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');
  env=await initializeTestEnvironment({projectId:project,firestore:{host,port:Number(port),rules:fs.readFileSync('firestore.rules','utf8')}});
  firebase.initializeApp({projectId:project,apiKey:'demo-key'});
  db=firebase.firestore();db.useEmulator(host,Number(port));
});
beforeEach(async()=>{
  await env.clearFirestore();
  // Run production code in this realm: the SDK intentionally rejects objects
  // constructed in a separate VM realm as custom class instances.
  const source=['game-logic.js','data-logic.js','storage.js'].map(file=>fs.readFileSync(file,'utf8')).join('\n');
  adapter=new Function('firebase','module','require',source+'\nreturn storage;')(firebase,undefined,undefined);
  await adapter.getUsers();
});
after(async()=>{if(db)await db.terminate();if(env)await env.cleanup();if(firebase.apps.length)await firebase.app().delete();});
function submit(id='a',daily=false,revision=0,date='2026-10-29') {
  const answers=[{question,correct:true,selectedText:'A'}];
  return adapter.updateStats('kristen',1,1,0,daily?{dateKey:date,answers:L.serializeAnswers(answers)}:null,
    L.buildCatStats(answers),[1],date.slice(0,7),{mode:daily?'daily':'regular',status:'complete',points:0},
    {gameId:id,resetRevision:revision,dateKey:date,answers,complete:true});
}
test('real transactions deduplicate simultaneous regular submissions and later retries',async()=>{
  await Promise.all([submit(),submit()]);await submit();
  const u=(await db.collection('users').doc('kristen').get()).data();
  assert.equal(u.gamesPlayed,1);assert.equal(u.totalAnswered,1);assert.equal(u.totalPoints,600);
});
test('real transactions award a concurrent daily from two devices exactly once',async()=>{
  const results=await Promise.all([submit('device-a',true),submit('device-b',true)]);
  const u=(await db.collection('users').doc('kristen').get()).data();
  assert.equal(u.gamesPlayed,1);assert.equal(u.totalPoints,810);assert.equal(u.dailyStreak,1);
  assert.equal(results.filter(r=>r.alreadySaved).length,1);
});
test('late daily credits its captured month without overwriting the latest daily',async()=>{
  await submit('new',true,0,'2026-11-01');await submit('old',true,0,'2026-10-31');
  const u=(await db.collection('users').doc('kristen').get()).data();
  assert.equal(u.lastDailyDate,'2026-11-01');assert.equal(u.prevDailyDate,'2026-10-31');
  assert.equal(u.monthlyTotals['2026-10'],810);assert.equal(u.monthlyTotals['2026-11'],810);
});
test('rules reject corrupt counters, unexpected fields, deletes, and receipt replacement',async()=>{
  await submit();const user=db.collection('users').doc('kristen');
  await assertFails(user.update({totalPoints:-1}));await assertFails(user.update({unexpected:'bad'}));
  await assertFails(user.delete());await assertFails(user.collection('games').doc('0_a').update({points:99}));
  await assertFails(db.collection('unknown').doc('x').set({data:true}));
});
test('immutable daily snapshots survive competing creators and reject replacement',async()=>{
  const a=Array.from({length:10},(_,i)=>({...question,id:i+1}));
  const b=a.map(q=>({...q,id:q.id+10}));
  const [one,two]=await Promise.all([adapter.claimDailyQuestions('2026-10-29',a,a),adapter.claimDailyQuestions('2026-10-29',b,b)]);
  assert.deepEqual(Array.from(one,q=>q.id),Array.from(two,q=>q.id));
  await assertFails(db.collection('dailies').doc('2026-10-29').set({questionIds:b.map(q=>q.id),questions:b}));
});
test('legacy ID-only pins can be upgraded once without changing the IDs',async()=>{
  const qs=Array.from({length:10},(_,i)=>({...question,id:i+1}));
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().collection('dailies').doc('2026-10-29').set({questionIds:qs.map(q=>q.id)});
  });
  const r=await adapter.claimDailyQuestions('2026-10-29',[],qs);
  assert.equal(r.length,10);assert.equal(r[0].id,1);
  await assertFails(db.collection('dailies').doc('2026-10-29').update({questions:[]}));
});
test('daily history backfills from dailies, records new pins, and never rewrites a day',async()=>{
  const day=(n,base)=>Array.from({length:10},(_,i)=>({...question,id:base+i}));
  await env.withSecurityRulesDisabled(async ctx=>{
    for(const [date,base] of [['2026-10-01',100],['2026-10-20',200],['2026-09-01',300]]) {
      const qs=day(10,base);await ctx.firestore().collection('dailies').doc(date).set({questionIds:qs.map(q=>q.id),questions:qs});
    }
  });
  // No cache yet: many missing days -> one query; unplayed days recorded as [].
  let days=await adapter.getDailyHistory('2026-09-20','2026-10-22');
  assert.deepEqual(Array.from(days['2026-10-01']),day(10,100).map(q=>q.id));
  assert.deepEqual(Array.from(days['2026-10-02']),[]);assert.ok(!('2026-09-01' in days));
  // Recent gaps stay open: another player may still pin that day.
  assert.ok(!('2026-10-21' in days));
  const pick=day(10,400);
  await adapter.claimDailyQuestions('2026-10-22',pick,pick,{since:'2026-09-20',days});
  const cache=(await db.collection('meta').doc('dailyHistory').get()).data().days;
  assert.deepEqual(Array.from(cache['2026-10-22']),pick.map(q=>q.id));
  assert.deepEqual(Array.from(cache['2026-10-20']),day(10,200).map(q=>q.id));
  // A day pinned without the cache (old app version) is read directly next time.
  await env.withSecurityRulesDisabled(async ctx=>{
    const qs=day(10,500);await ctx.firestore().collection('dailies').doc('2026-10-23').set({questionIds:qs.map(q=>q.id),questions:qs});
  });
  days=await adapter.getDailyHistory('2026-09-20','2026-10-24');
  assert.deepEqual(Array.from(days['2026-10-23']),day(10,500).map(q=>q.id));
  // Rules: days can be added or pruned, never rewritten; other fields rejected.
  const ref=db.collection('meta').doc('dailyHistory');
  await assertFails(ref.update({'days.2026-10-22':[1,2,3]}));
  await assertFails(ref.update({extra:true}));
  await assertFails(ref.delete());
  await assertSucceeds(ref.update({'days.2026-10-25':[7,8]}));
  const pruned={...cache};delete pruned['2026-09-20'];
  await assertSucceeds(ref.set({days:pruned}));
});
test('transactional homework changes merge against fresh server history',async()=>{
  const movies=[{id:1},{id:2},{id:3}];
  await adapter.updateHomework({type:'refresh'},movies,'2026-10-29','2026-10-29');
  await Promise.all([adapter.updateHomework({type:'watch'},movies,'2026-10-29','2026-10-29'),
    adapter.updateHomework({type:'unwatch',movieId:99},movies,'2026-10-29','2026-10-29')]);
  assert.equal((await adapter.getHomeworkState()).watched.length,1);
});
test('reset snapshot is immutable and old game revisions cannot restore reset points',async()=>{
  await submit();const ref=db.collection('users').doc('kristen'),backup=ref.collection('backups').doc('reset');
  await db.runTransaction(async tx=>{const s=await tx.get(ref);tx.set(backup,{at:'2026-10-29',user:s.data()});tx.set(ref,scoreReset(s.data()));});
  await assertFails(backup.update({at:'changed'}));await assertFails(backup.delete());
  await assert.rejects(submit('old',false,0),e=>e.code==='reset-game');
  await assertSucceeds(submit('new',false,1));
  assert.equal((await ref.get()).data().gamesPlayed,1);
});
test('flag schema rejects markup in enums and accepts normal reports',async()=>{
  const report={questionId:1,questionText:'Q?',correctAnswer:'A',allAnswers:['A','B','C','D'],
    category:'movies',difficulty:'easy',reportedBy:'Kristen',comment:null,timestamp:'2026-10-29T12:00:00Z'};
  await assertSucceeds(adapter.flagReport(report));
  await assertFails(adapter.flagReport({...report,category:'<img onerror=alert(1)>'}));
});

test('flag resolutions retain immutable reasons and require an atomic parent decision',async()=>{
  const flag=db.collection('flags').doc('audit-report');
  const report={questionId:1,questionText:'Q?',correctAnswer:'A',allAnswers:['A','B','C','D'],
    category:'movies',difficulty:'easy',reportedBy:'Kristen',comment:null,timestamp:'2026-11-01T12:00:00Z'};
  await flag.set(report);
  const fixed={at:'2026-11-01T13:00:00Z',reviewer:'Milo',outcome:'fixed',
    reason:'Checked the credits.\nCorrected the attribution.',reference:'https://github.com/Milo9/dsny-trivia/commit/abc'};
  const save=(id,event,resolved=true)=>{
    const batch=db.batch();batch.set(flag.collection('resolutions').doc(id),event);
    batch.update(flag,{_resolved:resolved,_resolutionId:id});return batch.commit();
  };
  await assertFails(flag.update({_resolved:true}));
  await assertFails(save('bad',{...fixed,reason:'   '}));
  await assertFails(save('bad',{...fixed,reference:''}));
  await assertFails(save('bad',{...fixed,reference:'javascript:alert(1)'}));
  await assertFails(save('bad',{...fixed,reviewer:''}));
  await assertFails(save('bad',{...fixed,extra:'unexpected'}));
  await assertFails(save('bad',{...fixed,outcome:'reopened'},true));
  await assertFails(flag.collection('resolutions').doc('orphan').set(fixed));
  await assertSucceeds(save('fix',fixed));
  await assertFails(flag.update({_resolved:true,_resolutionId:'fix'}));
  await assertFails(flag.collection('resolutions').doc('fix').update({reason:'erased'}));
  await assertFails(flag.collection('resolutions').doc('fix').delete());
  await assertFails(flag.delete());
  await assertSucceeds(save('reopen',{...fixed,outcome:'reopened',reason:'Another option needs checking.',reference:''},false));
  assert.equal((await flag.collection('resolutions').get()).size,2);
  await assertSucceeds(save('accept',{...fixed,outcome:'accepted',reason:'Distinct facts after review.',reference:'https://example.org'}));
});
test('getResolvedFlags reads fixed and accepted reports under the deployed rules, skipping reopened and legacy',async()=>{
  const report=(name)=>({questionId:1,questionText:`Q from ${name}?`,correctAnswer:'A',allAnswers:['A','B','C','D'],
    category:'movies',difficulty:'easy',reportedBy:name,comment:null,timestamp:'2026-12-01T12:00:00Z'});
  const ev=(outcome,reason)=>({at:'2026-12-10T13:00:00Z',reviewer:'Milo',outcome,reason,
    reference:outcome==='fixed'?'https://github.com/Milo9/dsny-trivia/commit/abc':''});
  const decide=(flag,id,event,resolved)=>{
    const batch=db.batch();batch.set(flag.collection('resolutions').doc(id),event);
    batch.update(flag,{_resolved:resolved,_resolutionId:id});return batch.commit();
  };
  const ids={};
  for(const k of ['fixed','accepted','reopened','legacy','other']) {
    const ref=db.collection('flags').doc(k);ids[k]=ref;
    await ref.set(report(k==='other'?'Cara':'Kristen'));
  }
  await decide(ids.fixed,'fix1',ev('fixed','Corrected the year.'),true);
  await decide(ids.accepted,'acc1',ev('accepted','The answer is right.'),true);
  await decide(ids.reopened,'fix2',ev('fixed','First pass.'),true);
  await decide(ids.reopened,'re1',ev('reopened','Needs another look.'),false);
  await decide(ids.other,'fix3',ev('fixed','Cara report.'),true);
  // Legacy: resolved before resolution events existed (written outside the rules).
  await env.withSecurityRulesDisabled(c=>c.firestore().collection('flags').doc('legacy').update({_resolved:true}));
  const rows=(await adapter.getResolvedFlags('Kristen')).sort((a,b)=>a.id.localeCompare(b.id));
  assert.deepEqual(rows.map(r=>[r.id,r.resolutionId,r.resolution.outcome,r.resolution.reason]),
    [['accepted','acc1','accepted','The answer is right.'],['fixed','fix1','fixed','Corrected the year.']]);
  assert.equal(rows[0].questionText,'Q from Kristen?');
  assert.deepEqual(await adapter.getResolvedFlags('Nobody'),[]);
  // "Got it" (backlog #48): only the current decision of a resolved report, nothing else.
  await assertFails(adapter.markFlagSeen('fixed','other'));
  await assertFails(adapter.markFlagSeen('reopened','re1'));
  await assertFails(adapter.markFlagSeen('legacy','x'));
  await assertFails(ids.fixed.update({_seenResolutionId:'fix1',questionText:'changed'}));
  await assertSucceeds(adapter.markFlagSeen('fixed','fix1'));
  assert.deepEqual((await adapter.getResolvedFlags('Kristen')).map(r=>r.id),['accepted']);
  // Reopened and decided again: a new decision, so a new notice.
  await decide(ids.fixed,'re2',ev('reopened','Again.'),false);
  await decide(ids.fixed,'fix4',ev('fixed','Second fix.'),true);
  assert.deepEqual((await adapter.getResolvedFlags('Kristen')).map(r=>r.resolutionId).sort(),['acc1','fix4']);
});

test('practice clears a missed question under the deployed rules without touching scores',async()=>{
  const answers=[{question,correct:false,selectedText:'B'}];
  await adapter.updateStats('kristen',1,0,0,null,L.buildCatStats(answers),[1],'2026-10',{mode:'regular',status:'complete',points:0},
    {gameId:'miss',resetRevision:0,dateKey:'2026-10-29',answers,complete:true});
  const ref=db.collection('users').doc('kristen'),before=(await ref.get()).data();
  assert.deepEqual(before.missedQuestionIds,[1]);
  await adapter.clearMissed('kristen',[1]);
  const after=(await ref.get()).data();
  assert.deepEqual(after.missedQuestionIds,[]);
  assert.deepEqual({...after,missedQuestionIds:[1]},before);
});
test('answers after a landed exit save are added under a second immutable receipt, once',async()=>{
  const play=(n,complete)=>{
    const answers=Array.from({length:n},(_,i)=>({question:{...question,id:i+1},correct:true,selectedText:'A'}));
    return adapter.updateStats('kristen',n,n,0,null,L.buildCatStats(answers),answers.map(a=>a.question.id),'2026-10',
      {mode:'regular',status:complete?'complete':'exited',points:0},{gameId:'r',resetRevision:0,dateKey:'2026-10-29',answers,complete});
  };
  await play(2,false);
  const results=await Promise.all([play(4,true),play(4,true)]);await play(4,true);
  assert.equal(results.filter(r=>r.alreadySaved).length,1);
  const user=db.collection('users').doc('kristen'),u=(await user.get()).data();
  assert.equal(u.totalAnswered,4);assert.equal(u.gamesPlayed,1);assert.equal(u.totalPoints,950);
  assert.deepEqual((await user.collection('games').get()).docs.map(d=>d.id).sort(),['0_r','0_r_after2']);
});

// Backlog #45. The rules accept only today's date, so these use the real clock.
test('a day can be voided once, only today, only with a set, and never undone',async()=>{
  const at=firebase.firestore.FieldValue.serverTimestamp(),today=L.todayKey(),voids=db.collection('dailyVoids');
  const qs=Array.from({length:10},(_,i)=>({...question,id:i+1}));
  await assertFails(voids.doc(today).set({at,reason:'No set yet.'}));
  for(const d of [L.dayKey(1),today,L.dayKey(-1)]) await adapter.claimDailyQuestions(d,qs,qs);
  await assertFails(voids.doc(L.dayKey(1)).set({at,reason:'Yesterday.'}));
  await assertFails(voids.doc(L.dayKey(-1)).set({at,reason:'Tomorrow.'}));
  await assertFails(voids.doc('nonsense').set({at,reason:'x'}));
  await assertFails(voids.doc(today).set({at,reason:'   '}));
  await assertFails(voids.doc(today).set({at,reason:'x'.repeat(501)}));
  await assertFails(voids.doc(today).set({at,reason:'x',extra:1}));
  await assertFails(voids.doc(today).set({at:new Date(0),reason:'Backdated.'}));
  await assertSucceeds(voids.doc(today).set({at,reason:'Two right answers.\nSorry.'}));
  await assertFails(voids.doc(today).update({reason:'changed'}));await assertFails(voids.doc(today).delete());
  assert.deepEqual([...(await adapter.getDailyVoids()).keys()],[today]);
});
test('a real save refuses a daily finished after the void and bridges the streak over it',async()=>{
  const qs=Array.from({length:10},(_,i)=>({...question,id:i+1})),today=L.todayKey();
  await adapter.claimDailyQuestions(today,qs,qs);await submit('y',true,0,L.dayKey(1));
  await db.collection('dailyVoids').doc(today).set({at:firebase.firestore.FieldValue.serverTimestamp(),reason:'Bad.'});
  const answers=[{question,correct:true,selectedText:'A'}];
  const save=finishedAt=>adapter.updateStats('kristen',1,1,0,{dateKey:today,answers:L.serializeAnswers(answers)},L.buildCatStats(answers),[1],
    today.slice(0,7),{mode:'daily',status:'complete',points:0},{gameId:'t',resetRevision:0,dateKey:today,answers,complete:true,finishedAt});
  await assert.rejects(save(new Date(Date.now()+60000).toISOString()),e=>e.code==='void-day');
  assert.equal((await submit('t',true,0,L.dayKey(-1))).user.dailyStreak,2);
  assert.equal((await save(new Date(Date.now()-3600000).toISOString())).user.dailyStreak,3);
});
test('before the void rules are deployed, reading voids means none and dailies still save',async()=>{
  const {loadFirestoreRules}=require('./rules-reload.js');
  const rules=fs.readFileSync('firestore.rules','utf8');
  try {
    await loadFirestoreRules(project,rules.replace('match /dailyVoids/','match /notDeployedYet/'));
    assert.equal((await adapter.getDailyVoids()).size,0);
    assert.equal((await submit('d',true)).user.dailyStreak,1);
  } finally { await loadFirestoreRules(project,rules); }
});
