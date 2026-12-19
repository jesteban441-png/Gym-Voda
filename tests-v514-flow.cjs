'use strict';
// Run: node tests-v514-start-browser.cjs --integration-history
// Extends the existing UI journey. Archive/rows are a synthetic server projection
// of actual reserve/save/finalize payloads, NOT evidence of SQL execution.
const assert=require('node:assert/strict');
exports.install=async page=>page.evaluate(()=>{
  const T=__appTest,clone=x=>JSON.parse(JSON.stringify(x)),key='v514-flow-server';
  const read=()=>JSON.parse(localStorage.getItem(key)||'null');
  const project=day=>({version:1,id:day.id,nombre:day.nombre,specialGroups:day.specialGroups??null,fullBody:day.fullBody??null,
    exercises:day.exercises.map(e=>({id:e.id,nombre:e.nombre,series:e.series,reps:e.reps,notas:e.notas||'',omitido:!!e.omitido,extra:!!e.extra}))});
  const rpc=T.Store.nativeRpc;
  T.Store.nativeRpc=async(owner,name,args)=>{
    const active=JSON.parse(localStorage.getItem('activation-fixture')).data.sesionActiva;
    const result=await rpc(owner,name,args);
    if(name==='v48_iniciar'&&!result.error&&!read())localStorage.setItem(key,JSON.stringify({initial:project(args.p_dia_especial)}));
    if(name==='v48_finalizar'&&!result.error){
      const db=read(),date=new Date(args.p_fin_ms).toISOString().slice(0,10),id='synthetic-workout';
      db.workout={id,profile_id:owner,date,day_nombre:active.day.nombre,is_special:active.slot==='especial',sesion_id:args.p_sesion,
        sets_completados:args.p_series.filter(s=>s.completed).length};
      db.archive={entreno_id:id,sesion_id:args.p_sesion,origen:'reserva',formato_version:1,plan_inicial:db.initial,plan_final:project(active.day),final_estado:'disponible'};
      db.records=args.p_series.filter(s=>s.completed).map((s,i)=>({id:'flow-'+i,profile_id:owner,entreno_id:id,ejercicio_instancia:s.exerciseInstance,
        exercise:active.day.exercises.find(e=>e.id===s.exerciseInstance).nombre,peso:s.peso,reps:String(s.reps),set_number:s.setNumber,date}));
      localStorage.setItem(key,JSON.stringify(db));
    }
    return result;
  };
  const listE=T.Store.listEntrenos,listR=T.Store.listRegistros;
  T.Store.listEntrenos=async(...args)=>{const d=read();return d?.workout?[{id:d.workout.id,date:d.workout.date,dayNombre:d.workout.day_nombre,
    isSpecial:d.workout.is_special,sessionId:d.workout.sesion_id,setsCompletados:d.workout.sets_completados}]:listE(...args);};
  T.Store.listRegistros=async(...args)=>{const d=read();return d?.records?d.records.map(r=>({...r,entrenoId:r.entreno_id,exerciseInstance:r.ejercicio_instancia,setNumber:r.set_number})):listR(...args);};
  window.__flowReads=[];
  window.__legacyQuery=table=>{
    const filters={},call={table,filters};__flowReads.push(call);
    const q={select(){return this;},eq(k,v){filters[k]=v;return this;},order(){return this;},
      async result(a=0,b=499){
        const d=read();
        if(filters.profile_id!==T.state.profile.id||filters[table==='entrenos'?'id':'entreno_id']!==d.workout.id)throw Error('Unscoped flow query');
        return {data:clone(table==='entrenos'?d.workout:table==='sesiones_planes'?d.archive:d.records.slice(a,b+1)),error:null};
      },maybeSingle(){return this.result();},range(a,b){return this.result(a,b);}};
    return q;
  };
});
exports.verify=async(page,{initial,extra,sessionId})=>{
  const db=await page.evaluate(()=>JSON.parse(localStorage.getItem('v514-flow-server')));
  assert.equal(db.workout.is_special,true);assert.equal(db.workout.sesion_id,sessionId);
  assert.deepEqual(db.archive.plan_inicial.exercises.map(e=>e.id),initial.exercises.map(e=>e.id));
  assert.equal(db.archive.plan_inicial.exercises[0].series,'2');
  assert.equal(db.archive.plan_inicial.exercises.length,7);assert.equal(db.archive.plan_final.exercises.length,8);
  assert.equal(db.archive.plan_final.exercises.find(e=>e.id===extra.id).extra,true);
  assert.equal(db.records.length,1);assert.equal(db.records[0].ejercicio_instancia,extra.id);
  assert.equal(db.records[0].peso,12);assert.equal(db.records[0].reps,'8');
  await page.evaluate(async()=>{
    const T=__appTest;await T.loadProfileData();T.state.tab='registro';T.state.historyExpanded=T.state.registros[0].exercise;T.render();
  });
  await page.locator('[data-special-history]').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-special-retry]').length===3);
  const initialSection=page.locator('[data-special-section="initial"]'),finalSection=page.locator('[data-special-section="final"]'),records=page.locator('[data-special-section="records"]');
  assert.equal(await initialSection.locator('.card').count(),7);assert.equal(await finalSection.locator('.card').count(),8);
  assert.match(await initialSection.innerText(),/2 series/);assert.doesNotMatch(await initialSection.innerText(),/Extra/);
  assert.match(await finalSection.innerText(),/Extra/);assert.match(await records.innerText(),/12 kg × 8/);
  assert.match(await records.innerText(),/Instancia del plan final: Remo con barra · Extra/);
  assert.equal(await records.locator('.card').count(),1);
  assert.doesNotMatch(await page.locator('.special-history').innerText(),/incompatible|No se pudo/);
  const calls=await page.evaluate(()=>__flowReads);
  assert(calls.some(c=>c.table==='sesiones_planes'));assert(calls.some(c=>c.table==='registros'));
  console.log('PASS 4E same journey -> generated/edited/reserved -> logged/finalized -> History initial/final/records via real Store readers');
};
