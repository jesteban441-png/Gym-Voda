'use strict';
// Real pure editor functions in VM; no browser, network or persistence.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const copy=x=>JSON.parse(JSON.stringify(x));
function freeze(x){if(x && typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}return x;}
const c={deepClone:copy,TextEncoder};vm.createContext(c);
vm.runInContext(slice('  function pickSpecialCandidate(', '  // Puro: entradas'),c);
vm.runInContext(slice('  // V51.4 bloque 2:', '  function openSpecialDayModal('),c);
function fixture(){
  let id=10;
  const ctx={edad:25,allowed:new Set(['a1','a2','a3','a4','b1','b2','b3']),habituales:new Set(['a1','a2','b1']),
    canonical:n=>n==='alias'?'a1':n,group:n=>n[0],pattern:n=>n,weight:()=>1,series:()=>3,id:()=>String(++id),random:()=>0};
  const day={id:'day',nombre:'Día Especial',isSpecial:true,specialGroups:['a','b'],fullBody:null,generationInfo:{old:true},exercises:
    [{id:'1',nombre:'a1',series:'4',reps:'10',notas:'nota',imagenUrl:''},{id:'2',nombre:'b1',series:'3',reps:'8-12',notas:'',imagenUrl:''}]};
  return {ctx,day,editor:c.createSpecialEditor(day)};
}
let count=0;
function test(name,fn){fn();count++;console.log('PASS '+name);}
const edit=(f,action)=>{const r=c.editSpecialPlan(f.editor,action,f.ctx);assert(r.ok,JSON.stringify(r));f.editor=r.editor;return r;};
test('Independent clone; export has only day/exercise fields',()=>{
  const f=fixture();freeze(f.day);f.editor.day.exercises[0].reps='12';assert.equal(f.day.exercises[0].reps,'10');
  const d=c.specialEditorDay(f.editor);assert(!('metaById'in d));assert(!('generationInfo'in d));assert.equal(d.exercises[0].id,'1');
});
test('Save series/reps retains ID, automatically protects and records provenance',()=>{
  const f=fixture();freeze(f.editor);edit(f,{type:'save',id:'1',nombre:'alias',series:12,reps:'8-12'});
  assert.equal(f.editor.day.exercises[0].id,'1');assert.equal(f.editor.metaById['1'].origin,'automatic');assert(f.editor.metaById['1'].locked);
  assert(f.editor.metaById['1'].manuallyEdited);
});
test('Replacement uses new ID at same position, protects and excludes old name',()=>{
  const f=fixture();edit(f,{type:'save',id:'1',nombre:'a2',series:3,reps:'10'});
  const ex=f.editor.day.exercises[0];assert.notEqual(ex.id,'1');assert.equal(ex.nombre,'a2');assert(f.editor.excludedNames.includes('a1'));assert(f.editor.metaById[ex.id].locked);
});
test('Manual additions exceed nine; unique IDs and protection; explicit re-add clears exclusion',()=>{
  const f=fixture();edit(f,{type:'remove',id:'1'});edit(f,{type:'add',nombre:'a1',series:3,reps:'10'});
  assert(!f.editor.excludedNames.includes('a1'));
  for(let i=0;i<12;i++){const n='c'+i;f.ctx.allowed.add(n);edit(f,{type:'add',nombre:n,series:3,reps:'10'});}
  assert.equal(f.editor.day.exercises.length,14);assert.equal(new Set(f.editor.day.exercises.map(e=>e.id)).size,14);
});
test('Move protects moved item, keeps IDs and positions through repeated regeneration',()=>{
  const f=fixture();edit(f,{type:'move',id:'2',direction:-1});const protectedItem=copy(f.editor.day.exercises[0]);
  for(let i=0;i<8;i++){const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert(r.ok);f.editor=r.editor;assert.deepEqual(copy(f.editor.day.exercises[0]),protectedItem);assert.equal(f.editor.day.exercises.length,2);}
});
test('Unlock permits replacement while preserving provenance until replaced',()=>{
  const f=fixture();edit(f,{type:'add',nombre:'a3',series:3,reps:'10'});const id=f.editor.day.exercises[2].id;
  edit(f,{type:'lock',id,locked:false});assert.equal(f.editor.metaById[id].origin,'manual');assert(f.editor.metaById[id].regenerationAllowed);
  const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert(r.ok);assert.notEqual(r.editor.day.exercises[2].id,id);
});
test('Deleted name cannot reappear; cardinality preserved',()=>{
  const f=fixture();edit(f,{type:'remove',id:'1'});for(let i=0;i<10;i++){const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert(r.ok);f.editor=r.editor;assert.equal(f.editor.day.exercises.length,1);assert(!f.editor.day.exercises.some(e=>e.nombre==='a1'));}
});
test('All protected is exact no-op; exhausted candidates preserve full original instance',()=>{
  const f=fixture();for(const e of f.editor.day.exercises)edit(f,{type:'lock',id:e.id,locked:true});
  const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert.strictEqual(r.editor,f.editor);assert(r.unchanged);assert(r.warnings.length);
  const g=fixture();g.ctx.allowed=new Set(['a1','b1']);const before=copy(g.editor.day.exercises);
  const limited=c.regenerateSpecialPlan(g.editor,g.ctx);assert.deepEqual(copy(limited.editor.day.exercises),before);assert.equal(limited.warnings.length,2);
});
test('Reserves all original names, aliases, exclusions and replacement IDs; no mutation',()=>{
  const f=fixture();f.editor.excludedNames=['a2'];freeze(f.editor);const before=JSON.stringify(f.editor);
  const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert(r.ok);assert.equal(JSON.stringify(f.editor),before);
  assert(!r.editor.day.exercises.some(e=>e.nombre==='a2'));assert.equal(new Set(r.editor.day.exercises.map(e=>e.nombre)).size,2);
  assert(r.editor.day.exercises.every((e,i)=>e.id!==f.editor.day.exercises[i].id));
});
test('Whole-plan patterns outrank ratio',()=>{
  const f=fixture();f.ctx.pattern=n=>['a1','a2','b1'].includes(n)?'same':n;edit(f,{type:'lock',id:'2',locked:true});
  const r=c.regenerateSpecialPlan(f.editor,f.ctx);assert.equal(r.editor.day.exercises[0].nombre,'a3');
});
test('Invalid forms/catalog/duplicates rejected atomically',()=>{
  for(const patch of [{nombre:'missing'},{nombre:'b1'},{series:'0'},{series:'13'},{series:'1.5'},{reps:''},{reps:'x'.repeat(13)},{reps:'8\n12'}]){
    const f=fixture(),before=JSON.stringify(f.editor);const r=c.editSpecialPlan(f.editor,{type:'save',id:'1',nombre:'a1',series:'3',reps:'10',...patch},f.ctx);assert(!r.ok,JSON.stringify(patch));assert.equal(JSON.stringify(f.editor),before);
  }
});
test('Empty/duplicate IDs/canonical duplicates/unknown exercises block export validation',()=>{
  for(const change of [e=>e.day.exercises=[],e=>e.day.exercises[1].id='1',e=>e.day.exercises[1].nombre='alias',e=>e.day.exercises[0]=null]){
    const f=fixture();change(f.editor);assert(c.validateSpecialEditor(f.editor,f.ctx).length);
  }
});
test('Changed profile blocks regen/start, but invalid rows can be repaired individually',()=>{
  const f=fixture();f.ctx.allowed.delete('a1');f.ctx.allowed.delete('b1');assert(!c.regenerateSpecialPlan(f.editor,f.ctx).ok);
  edit(f,{type:'save',id:'1',nombre:'a2',series:3,reps:'10'});edit(f,{type:'save',id:'2',nombre:'b2',series:3,reps:'10'});assert.equal(c.validateSpecialEditor(f.editor,f.ctx).length,0);
});
test('Collision or thrown selector causes no partial changes',()=>{
  const f=fixture(),before=JSON.stringify(f.editor);f.ctx.id=()=> 'same';assert(!c.regenerateSpecialPlan(f.editor,f.ctx).ok);assert.equal(JSON.stringify(f.editor),before);
  f.ctx.id=()=> '1';assert(!c.regenerateSpecialPlan(f.editor,f.ctx).ok);assert(!c.editSpecialPlan(f.editor,{type:'save',id:'1',nombre:'a2',series:'3',reps:'10'},f.ctx).ok);
  let n=0;f.ctx.id=()=>{if(n++)throw Error('injected');return 'new';};assert.throws(()=>c.regenerateSpecialPlan(f.editor,f.ctx));assert.equal(JSON.stringify(f.editor),before);
});
test('Actual structural byte limit is validated without a nine-exercise cap',()=>{
  const f=fixture();f.editor.day.exercises[0].notas='x'.repeat(1048576);assert(c.validateSpecialEditor(f.editor,f.ctx).some(x=>x.includes('tamaño')));
});
console.log(JSON.stringify({pass:count,fail:0}));
