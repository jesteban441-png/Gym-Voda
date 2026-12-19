'use strict';
// Local-only activation checks. Requires the same external Playwright as V49.
// Runtime variants (SDK stub and flag=false) are sealed IN MEMORY; no runtime file is rewritten.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{seal}=require('./v49-release.cjs');
const root=__dirname,read=p=>fs.readFileSync(path.join(root,p));
const integration=process.argv.includes('--integration-history')?require('./tests-v514-flow.cjs'):null;
const sdk=Buffer.from(`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(cb){cb('INITIAL_SESSION',null);return {data:{subscription:{unsubscribe(){}}}};}},from(...args){if(window.__legacyQuery)return window.__legacyQuery(...args);throw Error('Real backend forbidden');}})};`);
const variants=new Map();
for(const enabled of [true,false]){
  let html=read('index.html').toString();
  assert(html.includes('const SESION_OMITIR_HABILITADO = true;'));
  if(process.argv.includes('--baseline-history'))html=require('node:child_process').execFileSync('git',['show','HEAD:index.html'],{cwd:root,encoding:'utf8'});
  if(process.argv.includes('--original-sync'))html=require('node:child_process').execFileSync('git',['show','HEAD:index.html'],{cwd:root,encoding:'utf8'}).replace('const SESION_OMITIR_HABILITADO = false;','const SESION_OMITIR_HABILITADO = true;');
  if(!enabled)html=html.replace('const SESION_OMITIR_HABILITADO = true;','const SESION_OMITIR_HABILITADO = false;');
  const get=p=>p.includes('vendor/supabase-js-')?sdk:read(p);
  const result=seal(html,read('sw.js').toString(),get);
  variants.set(enabled,{html:result.html,get});
}
let enabled=true;
const server=http.createServer((req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://local').pathname),file=path.resolve(root,'.'+pathname);
    if(!file.startsWith(root+path.sep))throw Error('outside root');
    const variant=variants.get(enabled),data=pathname==='/index.html'?variant.html:variant.get('.'+pathname);
    const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.ttf':'font/ttf','.png':'image/png','.jpeg':'image/jpeg','.webp':'image/webp'}[path.extname(file)]||'application/octet-stream';
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(data);
  }catch(e){res.writeHead(404);res.end();}
});
let browser,origin;
async function context(){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  ctx.setDefaultTimeout(15000);
  await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  return ctx;
}
async function installFixture(page,native){
  await page.waitForFunction(()=>window.__appTest);
  await page.evaluate(async native=>{
    const T=window.__appTest,P=T.persistence,clone=x=>JSON.parse(JSON.stringify(x));
    await T.handleAuthStateChange('INITIAL_SESSION',null);
    const owner='activation-synthetic',key='activation-fixture';
    let db=JSON.parse(localStorage.getItem(key)||'null');
    if(!db){
      const day={id:'day-test',nombre:'Prueba aislada',exercises:[{id:'a',nombre:'Press de banca con barra',series:'2',reps:'10'},{id:'b',nombre:'Remo con barra',series:'1',reps:'10'}]};
      const common={slot:'personalizada',startedAt:Date.now()-600000};
      const session=native?{...common,schemaVersion:48,sessionId:'77777777-6666-5555-4444-333333333333',timezone:'America/Montevideo',day:clone(day),sets:[{exerciseInstance:'a',setNumber:1,completed:true,peso:30,reps:8},{exerciseInstance:'a',setNumber:2,completed:false,peso:null,reps:null},{exerciseInstance:'b',setNumber:1,completed:false,peso:null,reps:null}],references:{a:{accepted:false,sets:[{setNumber:1,peso:30,reps:8}]}},lifecycle:null}:{...common,dayId:day.id,dayNombre:day.nombre,sets:{a:[true,false],b:[false]},setLogs:{a:[{registroId:'record-a',peso:30,reps:8},null],b:[null]}};
      db={data:{personalizada:{days:[day]},automatica:{days:[]},enfocada:{days:[]},activeSlot:'personalizada',sesionActiva:null},revision:1,registros:[{id:'record-a',ejercicio:'Press de banca con barra',peso:30,reps:8,date:'2026-11-10'}],entrenos:[],calls:[],terminal:null};
      localStorage.setItem(key,JSON.stringify(db));
    }
    const save=()=>localStorage.setItem(key,JSON.stringify(db));
    const envelope=()=>({data:clone(db.data),revision:db.revision,clienteV48:native,schemaReady:true,terminal:clone(db.terminal)});
    T.Store.readRutina=async()=>envelope();
    T.Store.listPesoCorporal=async()=>[];
    T.Store.listRegistros=async()=>clone(db.registros);
    T.Store.listEntrenos=async()=>clone(db.entrenos);
    T.Store.addEntreno=async(owner,data)=>{db.entrenos.push(clone(data));save();return {ok:true,id:'synthetic-workout'};};
    T.Store.addRegistro=async(owner,data)=>{db.registros.push(clone(data));save();return {ok:true,id:data.id};};
    T.Store.nativeRpc=async(owner,name,args)=>{
      db.calls.push({name,args:clone(args)});
      if(name==='v514_capacidades'){
        save();if(window.__cap==='error')throw Error('query failed');
        if(window.__cap==='absent')return {error:{code:'PGRST202'}};
        return {data:window.__cap===undefined?{version:1,persistencia_v514:true}:window.__cap};
      }else if(name==='v48_iniciar'){
        if(window.__loss==='before'){window.__loss=null;save();throw Error('lost before reserve');}
        if(!db.data.sesionActiva){assertRevision();db.data.sesionActiva=P.createSessionDraft(args.p_dia_especial,{sessionId:args.p_sesion,slot:args.p_slot,startedAt:args.p_inicio_ms,timezone:args.p_zona});db.revision++;}
        else if(db.data.sesionActiva.sessionId!==args.p_sesion)return {error:{message:'ACTIVE_SESSION_EXISTS'}};
        save();if(window.__loss==='after'){window.__loss=null;throw Error('lost after reserve');}
      }else if(name==='v48_guardar_sesion'){

        const sets=clone(args.p_series).map(({exerciseInstance,setNumber,peso,reps,completed})=>({exerciseInstance,setNumber,peso,reps,completed}))
          .sort((a,b)=>a.exerciseInstance<b.exerciseInstance?-1:a.exerciseInstance>b.exerciseInstance?1:a.setNumber-b.setNumber);
        const patch={day:clone(args.p_dia),sets,references:clone(args.p_referencias)},s=db.data.sesionActiva;
        if(!P.equal({day:s.day,sets:s.sets,references:s.references},patch)){
          assertRevision();Object.assign(s,patch);db.revision++;
        }
      }else if(name==='v48_finalizar'){
        assertRevision();
        const s=db.data.sesionActiva,active=new Set(s.day.exercises.filter(x=>!x.omitido).map(x=>x.id));
        db.entrenos.push({setsTotales:args.p_series.filter(x=>active.has(x.exerciseInstance)).length,setsCompletados:args.p_series.filter(x=>x.completed).length});
        db.terminal={sessionId:args.p_sesion,estado:'finalizada',entrenoId:'synthetic-workout'};db.data.sesionActiva=null;db.revision++;
      }else if(name!=='v48_estado')throw Error('Unexpected RPC '+name);
      save();return {data:envelope()};
      function assertRevision(){if(args.p_revision!==db.revision)throw Error('Synthetic revision mismatch');}
    };
    // Keep the application's actual singleton, IndexedDB and terminal controller.
    // Only Store's remote transport is a synthetic double.
    T.Store.saveRutina=async(owner,data)=>{
      if(window.__saveFail)return {ok:false,code:'NETWORK_ERROR'};db.data=clone(data);db.revision++;save();return {ok:true,envelope:envelope()};
    };
    T.state.profile={id:owner,name:'Synthetic',edad:30,sexo:'m',metaSemanal:3};
    T.state.authSession={user:{id:owner}};
    await T.loadProfileData();T.state.tab='sesion';T.render();
  },native);
  if(integration)await integration.install(page);
}
async function snapshot(page){return page.evaluate(()=>{const T=__appTest;return JSON.parse(JSON.stringify({session:T.nativeSession()||T.state.session,progress:T.sessionProgress(),registros:T.state.registros,routine:T.state.rutinaSlots}));});}
async function settled(page){await page.evaluate(()=>__appTest.borradorV48.esperar());await page.waitForFunction(()=>!__appTest.borradorV48.hayPendiente);}
async function reload(page,native){await settled(page);await page.reload();await installFixture(page,native);}

async function openEdited(page){
  await page.evaluate(()=>__appTest.openSpecialDayModal());
  await page.locator('[data-sgroup="pecho"]').click();await page.locator('[data-sgroup="biceps"]').click();await page.locator('[data-act="gen"]').click();
  await page.locator('[data-edit]').first().click();await page.locator('[data-field="series"]').fill('2');await page.locator('[data-form="save"]').click();
}
async function run(mode){
 const ctx=await context(),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(origin+'/index.html');await installFixture(page,true);
  const before=await snapshot(page);await openEdited(page);
  await page.evaluate(mode=>{window.__loss=mode;},mode);
  await page.locator('[data-act="start"]').dblclick();
  if(mode){
   await page.locator('[data-act="recover-start"]').waitFor();
   assert.equal(await page.locator('[data-edit]').count(),0);assert.equal(await page.locator('[data-act="gen"]').count(),0);
   const request=await page.evaluate(async()=> (await __appTest.persistence.createCache(indexedDB).get('activation-synthetic')).draft.__v48StartRequest);
   assert(request.specialDay.exercises.length===7);
   if(mode==='before'){
    await page.locator('[data-act="close-pending"]').click();await page.evaluate(()=>__appTest.openSpecialDayModal());
    await page.locator('[data-act="recover-start"]').click();
   }else{await page.reload();await installFixture(page,true);}
  }
  await page.waitForFunction(()=>!!__appTest.nativeSession());
  await page.waitForFunction(()=>!document.querySelector('[data-act="recover-start"]'));
  let snap=await snapshot(page);assert.equal(snap.session.slot,'especial');assert.equal(snap.session.day.exercises.length,7);
  assert(snap.session.sets.every(s=>!s.completed));assert.deepEqual(snap.routine,before.routine);
  assert(!JSON.stringify(snap.session.day).includes('metaById'));assert.equal(snap.session.day.exercises[0].series,'2');
  let db=await page.evaluate(()=>JSON.parse(localStorage.getItem('activation-fixture')));
  const calls=db.calls.filter(x=>x.name==='v48_iniciar');assert.equal(calls.length,mode==='before'?2:1);
  if(mode==='before')assert.deepEqual(calls[0].args,calls[1].args);
  const id=snap.session.day.exercises[0].id;
  await page.locator('[data-sesion-omitir="'+id+'"]').click();await page.locator('[data-sesion-restaurar="'+id+'"]').waitFor();await reload(page,true);
  assert.equal(await page.locator('[data-sesion-restaurar="'+id+'"]').count(),1);
  await page.locator('[data-sesion-restaurar="'+id+'"]').click();await settled(page);
  await page.locator('[data-sesion-agregar-extra]').click();await page.locator('#sesion-extra-name').fill('Remo con barra');await page.locator('#sesion-extra-series').fill('1');
  await page.locator('.modal-back [data-act="save"]').click();await page.locator('.modal-back').waitFor({state:'detached'});await reload(page,true);
  snap=await snapshot(page);const extra=snap.session.day.exercises.find(e=>e.extra);assert(extra);
  await page.locator('[data-native-card="'+extra.id+'"] [data-native-field="peso"]').first().fill('12');
  await page.locator('[data-native-card="'+extra.id+'"] [data-native-field="reps"]').first().fill('8');
  await page.locator('[data-native-card="'+extra.id+'"] [data-native-check]').first().click();await settled(page);
  await page.locator('[data-native-finalize]').click();const dialog=page.locator('.modal-back');await dialog.waitFor();
  const decline=dialog.getByRole('button',{name:'No guardar',exact:true});
  if(await decline.count()){await decline.click();await dialog.waitFor({state:'detached'});await page.locator('[data-native-finalize]').click();}
  await page.locator('.modal-back').getByRole('button',{name:'Finalizar',exact:true}).click();
  await page.waitForFunction(()=>!__appTest.nativeSession()&&!__appTest.state.session);
  db=await page.evaluate(()=>JSON.parse(localStorage.getItem('activation-fixture')));
  assert.equal(db.entrenos.length,1);assert.equal(db.calls.filter(x=>x.name==='v48_finalizar').length,1);
  for(const slot of ['personalizada','automatica','enfocada'])assert.deepEqual(db.data[slot],before.routine[slot]);
  if(integration)await integration.verify(page,{initial:calls[0].args.p_dia_especial,extra,sessionId:snap.session.sessionId});
  assert.deepEqual(errors,[]);console.log('PASS browser special '+(mode||'normal')+' -> edited start -> omit/restore/extra/reload/finalize');
 }finally{await ctx.close();}
}
async function blocked(native,cap){
 const ctx=await context(),page=await ctx.newPage();try{
  await page.goto(origin+'/index.html');await installFixture(page,native);await openEdited(page);
  await page.evaluate(cap=>{window.__cap=cap;},cap);
  await page.locator('[data-act="start"]').click();
  await page.getByText(/Conservamos la preparación completa|Conservamos la preparación;/).first().waitFor();
  assert.equal(await page.locator('[data-edit]').count(),7);
  const result=await page.evaluate(()=>({session:__appTest.state.session,native:__appTest.nativeSession(),db:JSON.parse(localStorage.getItem('activation-fixture'))}));
  assert(!result.session&&!result.native);assert.equal(result.db.calls.filter(x=>x.name==='v48_iniciar').length,0);
  // Manual prescription survives rejection and stays editable.
  await page.locator('[data-edit]').first().click();assert.equal(await page.locator('[data-field="series"]').inputValue(),'2');
  await page.locator('[data-form="save"]').click();
  if(native){await page.evaluate(()=>{delete window.__cap;});await page.locator('[data-act="start"]').click();await page.waitForFunction(()=>!!__appTest.nativeSession());}
  console.log('PASS browser rejected capability/V48 preserves edited preparation '+JSON.stringify({native,cap}));
 }finally{await ctx.close();}
}
async function legacy(){
 const ctx=await context(),page=await ctx.newPage();try{
  await page.goto(origin+'/index.html');await installFixture(page,false);
  const r=await page.evaluate(async()=>{
   const T=__appTest,day=T.generateSpecialDay(['pecho','biceps']);
   const blocked=await T.startSession(day,{special:true});
   // Synthetic historical V47 special, already started before this client.
   const sets={},setLogs={};for(const ex of day.exercises){sets[ex.id]=Array(Number(ex.series)).fill(false);setLogs[ex.id]=Array(Number(ex.series)).fill(null);}
   T.state.session={dayId:day.id,slot:'especial',dayNombre:day.nombre,startedAt:Date.now(),sets,setLogs,specialDay:day};
   const recovered=await T.startSession(day,{special:true,recoverStart:true});
   T.state.session=null;const normal=await T.startSession(T.state.rutina.days[0]);
   return {blocked,recovered,normal};
  });
  assert.equal(r.blocked.code,'V48_NOT_READY');assert.equal(r.recovered.outcome,'recovered');assert(r.recovered.legacy);assert(r.normal.ok&&r.normal.legacy,JSON.stringify(r));
  console.log('PASS browser no V47 fallback; historical V47 recovery and normal V47 start preserved');
 }finally{await ctx.close();}
}

(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});
 if(integration)await run(null);
 else{
  for(const mode of [null,'before','after'])await run(mode);await legacy();
  for(const cap of ['absent','error',{version:2,persistencia_v514:true},null])await blocked(true,cap);await blocked(false,null);
 }
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
