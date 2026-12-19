'use strict';
// Deterministic VM tests: real generator source, synthetic catalog, no DOM/network/storage.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8');
const section=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
const groups=['pecho','espalda','hombros','biceps','triceps','cuadriceps','gluteos','isquiosurales','gemelos','core'];
const clone=x=>JSON.parse(JSON.stringify(x));
function freeze(x){if(x && typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;}
function fixture({seed=1,age=25,catalog,aliases={},habituales=[],random}={}){
  let id=0,s=seed;const rng=random||(()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;});
  const pools=freeze(catalog||Object.fromEntries(groups.map(g=>[g,Array.from({length:12},(_,i)=>g+':'+i)])));
  const state=freeze({activeSlot:'automatica',rutinaSlots:{automatica:{days:[{exercises:habituales.map(nombre=>({nombre}))}]},personalizada:{days:[{exercises:[{nombre:'pecho:11'}]}]}},profile:age===undefined?null:{edad:age},session:{keep:'active-session-sentinel'}});
  const risks=new Set(['pecho:0','biceps:0']);
  const context={state,SPECIAL_SUBGROUPS:groups,SPECIAL_SUBGROUP_LABELS:Object.fromEntries(groups.map(g=>[g,g])),LEG_SUBGROUPS10:groups.slice(5,9),
    EXERCISES_RISKY_50PLUS:risks,EXERCISES_COMPOUND:new Set(groups.map(g=>g+':1')),
    EXERCISE_ALIASES:aliases,resolveExerciseNameNormalized:n=>n==='alias normalizado'?'pecho:1':null,
    exercisePattern:n=>n,exercisePredominanceWeight:()=>1,EXERCISE_EQUIPMENT:{'pecho:1':'Máquina'},GUIDED_EQUIPMENT:new Set(['Máquina','Polea']),PATTERN_REPEAT_PENALTY:0.15,
    subgroupPools:excluded=>Object.fromEntries(Object.entries(pools).map(([g,ns])=>[g,ns.filter(n=>!excluded?.has(n))])),
    uid:()=>String(++id),exerciseSubgroup10:n=>n.split(':')[0],Math:Object.assign(Object.create(Math),{random:rng}),
    esc:s=>String(s).replace(/</g,'&lt;'),persistRutina:()=>{throw Error('WRITE FORBIDDEN');},startSession:()=>{throw Error('SESSION FORBIDDEN');}};
  vm.createContext(context);
  for(const [a,b] of [['  function canonicalExerciseName(', '  // ---- Capa normalizadora'],['  function ageEquipmentWeight(', '  // ---- Sorteo'],['  function v31Weight(', '  function weightedPick('],['  function seriesForAge(', '  // ---- Ejercicios'],['  function seriesForExercise(', '  // ---- Descanso'],['  function reorderDayExercisesByGroup(', '  /* ================= V29:'],['  const SPECIAL_MAX_EXERCISES', '  /* ================= V31: RUTINA AUTOMÁTICA ENFOCADA']])vm.runInContext(section(a,b),context);
  vm.runInContext('function randInt(lo,hi){return lo+Math.floor(Math.random()*(hi-lo+1));}',context);
  return {c:context,pools,state,generate:(g=[],k='A')=>context.generateSpecialDay(g,k)};
}
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS '+name);}
const has=(d,code)=>d.generationInfo.warnings.some(w=>w.code===code);
test('0–10 groups, all count endpoints, eligible names and unique canonical identities',()=>{
  for(let n=0;n<=10;n++)for(let seed=1;seed<=24;seed++){
    const f=fixture({seed}),d=f.generate(groups.slice(0,n));const [lo,hi]=f.c.specialCountRange(n);
    assert(d.exercises.length>=lo && d.exercises.length<=hi);
    assert.equal(new Set(d.exercises.map(e=>e.nombre)).size,d.exercises.length);
    assert(d.exercises.every(e=>f.pools[e.nombre.split(':')[0]].includes(e.nombre)));
    if(n)assert(d.exercises.every(e=>groups.slice(0,n).includes(e.nombre.split(':')[0])));
  }
  for(const n of [0,1,2,3,5,10]){
    const f=fixture();vm.runInContext('Math.random=()=>0',f.c);assert.equal(f.c.specialTargetCount(n),f.c.specialCountRange(n)[0]);
    vm.runInContext('Math.random=()=>0.99999',f.c);assert.equal(f.c.specialTargetCount(n),f.c.specialCountRange(n)[1]);
  }
});
test('Pecho + Bíceps exactly 4+3, either input order; duplicates ignored',()=>{
  for(const g of [['pecho','biceps'],['biceps','pecho','biceps']]){
    const d=fixture().generate(g);assert.equal(d.exercises.length,7);
    assert.deepEqual(clone(d.generationInfo.actualDistribution),{pecho:4,biceps:3});
  }
});
test('Habituales use active slot only, canonical aliases and target 4/3',()=>{
  const f=fixture({habituales:['alias normalizado','alias pecho','pecho:2','biceps:1','biceps:2','biceps:3'],aliases:{'alias pecho':'pecho:0'}});
  const d=f.generate(['pecho','biceps']);assert.equal(d.generationInfo.habitualCount,4);assert.equal(d.generationInfo.differentCount,3);
  assert.equal(fixture().generate(['pecho']).generationInfo.habitualCount,0);
});
test('Pure selector: canonical duplicates across pools and frozen inputs',()=>{
  const f=fixture(),input=freeze({pools:{a:['alias','x','y'],b:['x','z']},habituales:['alias'],quotas:{a:2,b:1},total:3});
  const before=JSON.stringify(input);
  const r=f.c.selectSpecialExercises({...input,canonical:n=>n==='alias'?'x':n,pattern:n=>n,weight:()=>1,random:()=>0.2});
  assert.equal(new Set(r.names).size,3);assert.equal(JSON.stringify(input),before);
});
test('Fresh movement pattern outranks habitual ratio; repeat only after exhaustion',()=>{
  const f=fixture();
  const r=f.c.selectSpecialExercises({pools:{a:['h1','h2','d1']},habituales:['h1','h2'],quotas:{a:2},total:2,
    canonical:n=>n,pattern:n=>n.startsWith('h')?'press':'fly',weight:()=>1,random:()=>0});
  assert.deepEqual(clone(r.names),['h1','d1']);
  assert(!r.generationInfo.warnings.some(w=>w.code==='LIMITED_PATTERNS'));
});
test('Muscle coverage outranks ratio, with no unrelated fillers',()=>{
  const f=fixture({catalog:{pecho:['pecho:1','pecho:2'],biceps:['biceps:1']},habituales:['pecho:1','pecho:2']});
  const d=f.generate(['pecho','biceps']);assert.equal(d.exercises.length,3);
  assert(d.exercises.some(e=>e.nombre==='biceps:1'));assert(has(d,'INSUFFICIENT_CANDIDATES'));assert(has(d,'ADJUSTED_DISTRIBUTION'));
});
test('Empty routine, only familiar, only different, empty catalog and missing group',()=>{
  const cat={pecho:['pecho:1','pecho:2','pecho:3','pecho:4','pecho:5']};
  const all=fixture({catalog:cat,habituales:cat.pecho}).generate(['pecho']);assert.equal(all.generationInfo.differentCount,0);
  const none=fixture({catalog:cat}).generate(['pecho']);assert.equal(none.generationInfo.habitualCount,0);assert(has(none,'EMPTY_ACTIVE_ROUTINE'));
  const empty=fixture({catalog:{}}).generate(['pecho']);assert.equal(empty.exercises.length,0);assert(has(empty,'UNCOVERED_GROUPS'));
  const missing=fixture({catalog:cat}).generate(['pecho','biceps']);assert(has(missing,'UNCOVERED_GROUPS'));
});
test('Age boundaries preserve series, reps, exclusions and pass age to weighting',()=>{
  for(const age of [null,29,30,49,50,70]){
    const f=fixture({age}),seen=[];const original=f.c.v31Weight;f.c.v31Weight=(n,opts)=>{seen.push(opts.edad);return original(n,opts);};
    const d=f.generate(['pecho','biceps']);assert(seen.length && seen.every(x=>x===age));
    for(const e of d.exercises){assert.equal(e.series,String(f.c.seriesForExercise(e.nombre,age)));assert.equal(e.reps,'10');if(age>=50)assert(!f.c.EXERCISES_RISKY_50PLUS.has(e.nombre));}
    assert.equal(f.c.seriesForExercise('pecho:1',age),age!=null && age<=29?4:3);
    assert.equal(f.c.seriesForExercise('pecho:2',age),3);
  }
});
test('Full Body A/B cover six blocks at 7 and 8, and remain differentiated',()=>{
  for(const value of [0,0.99999])for(const k of ['A','B']){
    const d=fixture({random:()=>value}).generate([],k),g=d.exercises.map(e=>e.nombre.split(':')[0]);
    for(const required of ['pecho','espalda','hombros','core'])assert(g.includes(required));
    assert(g.includes(k==='A'?'biceps':'triceps'));assert(g.filter(x=>groups.slice(5,9).includes(x)).length>=2);
    if(value>0)assert.equal(g.filter(x=>groups.slice(5,9).includes(x)).length,k==='A'?2:3);
    assert.equal(d.fullBody,k);
  }
});
test('Limited Full Body preserves available legs and warns missing blocks',()=>{
  const d=fixture({catalog:{pecho:['pecho:1'],espalda:['espalda:1'],hombros:['hombros:1'],biceps:['biceps:1'],cuadriceps:['cuadriceps:1','cuadriceps:2']}}).generate([],'B');
  assert.equal(d.exercises.filter(e=>e.nombre.startsWith('cuadriceps')).length,2);assert(has(d,'UNCOVERED_GROUPS'));assert(has(d,'INSUFFICIENT_CANDIDATES'));
});
test('Excess groups rotate coverage and report every omitted group',()=>{
  const omitted=new Set();
  for(let seed=1;seed<=40;seed++){
    const d=fixture({seed}).generate(groups),actual=new Set(d.exercises.map(e=>e.nombre.split(':')[0]));
    const w=d.generationInfo.warnings.find(w=>w.code==='UNCOVERED_GROUPS');assert(w);
    assert.deepEqual([...w.groups].sort(),groups.filter(g=>!actual.has(g)).sort());w.groups.forEach(g=>omitted.add(g));
  }
  assert(omitted.size>5,'coverage should not always omit the same groups');
});
test('Invalid inputs never silently become Full Body; unknown variant falls back to A',()=>{
  for(const input of ['pecho',{},['invalid']]){const d=fixture().generate(input);assert.equal(d.exercises.length,0);assert.equal(d.fullBody,null);assert(has(d,'INVALID_GROUPS'));}
  assert.equal(fixture().generate([], 'invalid').fullBody,'A');
  assert(fixture().generate(['pecho','invalid']).exercises.every(e=>e.nombre.startsWith('pecho')));
});
test('Generator does not mutate state, active session, routine or pools; IDs are fresh',()=>{
  const f=fixture({habituales:['pecho:1']}),before=JSON.stringify([f.state,f.pools]);
  const a=f.generate(['pecho']),b=f.generate(['pecho']);assert.equal(JSON.stringify([f.state,f.pools]),before);
  assert.notEqual(a.id,b.id);assert(!a.exercises.some(e=>b.exercises.some(x=>x.id===e.id)));
});
test('Warnings render escaped labels without changing diagnostic data',()=>{
  const f=fixture({catalog:{}}),d=f.generate(['pecho']),before=JSON.stringify(d);
  assert(f.c.specialGenerationInfoHtml(d.generationInfo).includes('Sin cubrir'));assert.equal(JSON.stringify(d),before);
});
const sample=fixture({habituales:['pecho:0','pecho:1','pecho:2','biceps:1','biceps:2','biceps:3']}).generate(['pecho','biceps']);
console.log('EXAMPLE '+JSON.stringify({exercises:sample.exercises.map(e=>e.nombre),info:sample.generationInfo}));
console.log(JSON.stringify({pass:passed,fail:0}));
