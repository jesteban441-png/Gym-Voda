'use strict';
// Real app/Store/DOM in Edge. Synthetic authenticated SDK; all external network blocked.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{seal}=require('./v49-release.cjs');
const read=p=>fs.readFileSync(path.join(__dirname,p));
const sdk=Buffer.from(`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(cb){cb('INITIAL_SESSION',null);return {data:{subscription:{unsubscribe(){}}}};}},from(...args){return window.__historyQuery(...args);}})};`);
const get=p=>p.includes('vendor/supabase-js-')?sdk:read(p);
const html=seal(read('index.html').toString(),read('sw.js').toString(),get).html;
const server=http.createServer((req,res)=>{
  try{const p=decodeURIComponent(new URL(req.url,'http://local').pathname);
    const file=path.resolve(__dirname,'.'+p);assert(file.startsWith(__dirname+path.sep));
    res.setHeader('Content-Type',p.endsWith('.html')?'text/html':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'application/octet-stream');
    res.end(p==='/index.html'?html:get('.'+p));
  }catch(e){res.writeHead(404);res.end();}
});
let browser,ctx,page,origin,count=0;
const section=k=>page.locator(`[data-special-section="${k}"]`);
async function settled(){await page.waitForFunction(()=>document.querySelectorAll('[data-special-retry]').length===3);}
async function fixture(){
  await page.goto(origin+'/index.html');await page.waitForFunction(()=>window.__appTest);
  await page.locator('#splash').waitFor({state:'hidden'});
  await page.evaluate(async()=>{
    const T=__appTest;await T.handleAuthStateChange('INITIAL_SESSION',null);
    T.state.profile={id:'owner-a',name:'Fixture'};
    const ex=(id,nombre,extra=false)=>({id,nombre,series:'2',reps:'8-12',omitido:false,extra,notas:'Nota histórica'});
    const initial={version:1,id:'day',nombre:'Plan original',specialGroups:['pecho'],fullBody:'equilibrado',exercises:[ex('a','Press de banca con barra'),ex('b','Press de banca con barra')]};
    const final=JSON.parse(JSON.stringify(initial));final.nombre='Plan al cierre';final.exercises[1].omitido=true;final.exercises.push(ex('c','Remo con barra',true));
    window.db={workout:{id:'workout',profile_id:'owner-a',date:'2026-11-14',day_nombre:'Día especial de prueba',is_special:true,sesion_id:'session',sets_completados:3},
      archive:{entreno_id:'workout',sesion_id:'session',origen:'reserva',formato_version:1,plan_inicial:initial,plan_final:final,final_estado:'disponible'},
      records:[{id:'r1',profile_id:'owner-a',entreno_id:'workout',ejercicio_instancia:'a',exercise:'Press de banca con barra',peso:20,reps:'10',set_number:1},
        {id:'r2',profile_id:'owner-a',entreno_id:'workout',ejercicio_instancia:'c',exercise:'Remo con barra',peso:30,reps:'8',set_number:1},
        {id:'r3',profile_id:'owner-a',entreno_id:'workout',ejercicio_instancia:null,exercise:'Press de banca con barra',peso:15,reps:'9',set_number:1}],calls:[],fail:{},hold:{}};
    window.__historyQuery=table=>{
      const filters={},call={table,filters};db.calls.push(call);
      const query={select(fields){call.fields=fields;return this;},eq(k,v){filters[k]=v;return this;},order(k){call.order=k;return this;},
        async result(single,from=0,to=999){
          if(filters.profile_id!=='owner-a')throw Error('Unscoped query');
          if(db.fail[table])return {data:null,error:{code:db.fail[table]}};
          let data=table==='entrenos'?db.workout:table==='sesiones_planes'?db.archive:db.records.filter(r=>r.entreno_id===filters.entreno_id).slice(from,to+1);
          data=JSON.parse(JSON.stringify(data));
          if(db.hold[table])await new Promise(resolve=>{(db.waiters||(db.waiters=[])).push(resolve);});
          return {data,error:null};
        },maybeSingle(){return this.result(true);},range(a,b){call.range=[a,b];return this.result(false,a,b);}};
      return query;
    };
    T.state.entrenos=[{id:'workout',isSpecial:true,sessionId:'session',date:'2026-11-14',dayNombre:'Día especial',setsCompletados:3,setsTotales:6}];
    window.openDetail=()=>T.openSpecialHistoryDetail('workout');
    window.release=()=>{db.hold={};(db.waiters||[]).splice(0).forEach(fn=>fn());};
  });
}
async function test(name,fn){await fixture();await fn();count++;console.log('PASS '+name);}
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({channel:'msedge',headless:true});ctx=await browser.newContext({viewport:{width:360,height:780},serviceWorkers:'block'});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());page=await ctx.newPage();
  await test('Owner-scoped reads; plans separate from performed records; instance-only matching; mobile',async()=>{
    await page.evaluate(()=>openDetail());await settled();
    assert.match(await section('initial').innerText(),/Plan original/);assert.match(await section('final').innerText(),/Omitido/);assert.match(await section('final').innerText(),/Extra/);
    assert.match(await section('records').innerText(),/20 kg × 10/);assert.match(await section('records').innerText(),/Sin identificador/);
    assert.equal(await section('records').locator('.card').count(),3);assert.doesNotMatch(await section('records').innerText(),/Omitido/);
    const calls=await page.evaluate(()=>db.calls);assert(calls.every(c=>c.filters.profile_id==='owner-a'));assert(calls.every(c=>c.filters[c.table==='entrenos'?'id':'entreno_id']==='workout'));
    assert.equal(await page.evaluate(()=>{const m=document.querySelector('.modal');return m.scrollWidth>m.clientWidth;}),false);
    await page.screenshot({path:path.join(process.env.TEMP||__dirname,'vodafit-4d-mobile.png'),animations:'disabled'});
    await section('records').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(process.env.TEMP||__dirname,'vodafit-4d-records.png'),animations:'disabled'});
  });
  await test('Calendar and History enter the same detail; normal history unchanged',async()=>{
    await page.evaluate(()=>__appTest.openCalDayModal('2026-11-14'));await page.locator('[data-view-native-session]').click();await settled();
    await page.locator('[data-special-back]').click();assert.equal(await page.locator('[data-view-native-session]').count(),1);
    await page.evaluate(()=>{
      const T=__appTest;T.closeModal();const rows=[{id:'r',exercise:'Press de banca con barra',entrenoId:'workout',date:'2026-11-14',peso:20,reps:'10',setNumber:1}];
      const screen=document.createElement('div');screen.id='screen';document.body.appendChild(screen);
      T.state.registros=rows;T.state.historyExpanded=rows[0].exercise;screen.innerHTML=T.screenRegistro();T.mountRegistro();
    });await page.locator('[data-special-history]').click();await settled();
    assert.equal(await page.evaluate(()=>{__appTest.state.entrenos[0].isSpecial=false;return __appTest.registroHistorialHtml([{entrenoId:'workout',date:'2026-11-14'}],false).includes('data-special-history');}),false);
  });
  await test('No archive; transition initial absent/final available; transition final unavailable',async()=>{
    await page.evaluate(()=>{window.saved=db.archive;db.archive=null;openDetail();});await settled();assert.match(await section('initial').innerText(),/no hay snapshot/);assert.match(await section('records').innerText(),/20 kg/);
    await page.evaluate(()=>{db.archive=saved;db.archive.origen='transicion';db.archive.plan_inicial=null;openDetail();});await settled();assert.match(await section('initial').innerText(),/antes de la captura/);assert.match(await section('final').innerText(),/Plan al cierre/);
    await page.evaluate(()=>{db.archive.final_estado='no_disponible';db.archive.plan_final=null;});await section('final').locator('button').click();await settled();assert.match(await section('final').innerText(),/histórico no disponible/);
  });
  await test('Errors distinct from missing/incompatible; retries preserve other sections',async()=>{
    await page.evaluate(()=>{db.fail.sesiones_planes='42P01';openDetail();});await settled();assert.match(await section('initial').innerText(),/No se pudo/);
    const records=await section('records').innerHTML();await page.evaluate(()=>{delete db.fail.sesiones_planes;db.archive.formato_version=2;});await section('initial').locator('button').click();await settled();assert.match(await section('initial').innerText(),/incompatible/);assert.equal(await section('records').innerHTML(),records);
    await page.evaluate(()=>{db.archive.formato_version=1;});await section('initial').locator('button').click();await settled();assert.match(await section('initial').innerText(),/Plan original/);assert.match(await section('final').innerText(),/No se pudo/);
    await section('final').locator('button').click();await settled();assert.match(await section('final').innerText(),/Plan al cierre/);
  });
  await test('Malformed snapshot, duplicate IDs and unsafe text',async()=>{
    await page.evaluate(()=>{db.archive.plan_inicial.exercises[1].id='a';db.archive.plan_final.nombre='<img src=x onerror=alert(1)>';openDetail();});await settled();
    assert.match(await section('initial').innerText(),/incompatible/);assert.equal(await section('final').locator('img').count(),0);assert.match(await section('final').innerText(),/<img/);
  });
  await test('Paginated records beyond 1000 and zero records',async()=>{
    await page.evaluate(()=>{db.records=Array.from({length:1001},(_,i)=>({...db.records[0],id:'r'+i}));db.workout.sets_completados=1001;openDetail();});await settled();
    assert.equal(await page.evaluate(()=>db.calls.filter(c=>c.table==='registros').length),3);
    await page.evaluate(()=>{db.records=[];db.workout.sets_completados=0;});await section('records').locator('button').click();await settled();assert.match(await section('records').innerText(),/No hay registros realizados/);
  });
  await test('Records error retries alone; mismatch count is not presented as completion',async()=>{
    await page.evaluate(()=>{db.fail.registros='NETWORK';openDetail();});await settled();const initial=await section('initial').innerHTML();
    await page.evaluate(()=>{delete db.fail.registros;db.workout.sets_completados=4;});await section('records').locator('button').click();await settled();assert.match(await section('records').innerText(),/No se pudo/);assert.equal(await section('initial').innerHTML(),initial);
    await page.evaluate(()=>{db.workout.sets_completados=3;});await section('records').locator('button').click();await settled();assert.match(await section('records').innerText(),/20 kg/);
  });
  await test('Concurrent deletion clears already loaded sections and ignores late responses',async()=>{
    await page.evaluate(()=>{db.hold.registros=true;openDetail();});await page.waitForFunction(()=>document.querySelectorAll('[data-special-retry]').length===2);
    await page.evaluate(()=>{db.workout=null;release();});await page.waitForFunction(()=>document.querySelector('[data-special-notice]').textContent.includes('eliminado'));
    assert.equal(await page.locator('[data-special-retry]').count(),0);assert.doesNotMatch(await page.locator('.special-history').innerText(),/Plan original|20 kg/);
  });
  await test('Close/reopen modal ignores stale results',async()=>{
    await page.evaluate(()=>{db.hold.sesiones_planes=true;openDetail();});await page.waitForFunction(()=>db.waiters?.length===2);
    await page.evaluate(()=>{__appTest.closeModal();db.archive=null;db.hold={};openDetail();});await settled();await page.evaluate(()=>release());
    assert.match(await section('initial').innerText(),/no hay snapshot/);assert.equal(await page.locator('.modal').count(),1);
  });
  await test('A-B-A auth epoch suppresses reads and DOM commits',async()=>{
    await page.evaluate(()=>{db.hold.sesiones_planes=true;openDetail();});await page.waitForFunction(()=>db.waiters?.length===2);
    await page.evaluate(async()=>{await __appTest.handleAuthStateChange('SIGNED_OUT',null);__appTest.state.profile={id:'owner-b'};await __appTest.handleAuthStateChange('SIGNED_OUT',null);__appTest.state.profile={id:'owner-a'};window.callsBefore=db.calls.length;release();});
    await page.evaluate(()=>new Promise(r=>setTimeout(r,30)));assert.equal(await page.evaluate(()=>db.calls.length),await page.evaluate(()=>callsBefore));
    assert.equal(await page.locator('.special-history').count(),0);
  });
  await test('Legacy workout has no inferred records by date or name',async()=>{
    await page.evaluate(()=>{db.workout.sesion_id=null;db.archive=null;db.records=[];openDetail();});await settled();assert.match(await section('records').innerText(),/No hay registros/);
    assert.equal(await page.evaluate(()=>db.calls.some(c=>'date'in c.filters || 'exercise'in c.filters)),false);
  });
  console.log(`${count} scenarios PASS; external requests blocked; no real backend.`);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
