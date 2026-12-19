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

  await test('Repeat copies final only, fresh UUIDs, flags, notes, groups; no progress; source immutable',async()=>{
    await page.evaluate(()=>{db.archive.plan_final.exercises[1].nombre='Sentadilla con barra';openDetail();});await settled();
    const data=await page.evaluate(()=>{
      const T=__appTest,plan=db.archive.plan_final,before=JSON.stringify(plan);
      plan.exercises[0].peso=99;plan.sets={old:true};
      const editor=T.repeatSpecialEditor(plan),again=T.repeatSpecialEditor(plan),day=T.specialEditorDay(editor);
      const clean=JSON.stringify(day);editor.day.exercises[0].notas='Edited';
      return {day,again:again.day,before,source:JSON.stringify(db.archive.plan_final),clean};
    });
    assert.equal(data.day.nombre,'Plan al cierre');assert.equal(data.day.exercises.length,3);
    assert(data.day.exercises[1].omitido);assert(data.day.exercises[2].extra);
    assert.deepEqual(data.day.specialGroups,['pecho']);assert.equal(data.day.fullBody,'equilibrado');
    assert.equal(data.day.exercises[0].notas,'Nota histórica');assert.equal(data.day.exercises[0].reps,'8-12');
    assert(!data.clean.includes('peso'));assert(!data.clean.includes('sets'));assert(!data.source.includes('Edited'));
    const ids=[data.day.id,...data.day.exercises.map(e=>e.id),data.again.id,...data.again.exercises.map(e=>e.id)];
    assert.equal(new Set(ids).size,8);ids.forEach(id=>assert.match(id,/^[0-9a-f-]{36}$/));
    await page.locator('[data-special-repeat]').dblclick();await page.locator('[data-special-row]').first().waitFor();
    assert.equal(await page.locator('.modal').count(),1);assert.equal(await page.locator('[data-special-row]').count(),3);
    assert.equal(await page.locator('[data-act="gen"]').count(),0);
    assert.match(await page.locator('.modal').innerText(),/Omitido/);assert.match(await page.locator('.modal').innerText(),/Extra/);
    assert.equal(await page.evaluate(()=>{const m=document.querySelector('.modal');return m.scrollWidth>m.clientWidth;}),false);
    assert.equal(await page.evaluate(()=>db.calls.some(c=>!['entrenos','sesiones_planes','registros'].includes(c.table))),false);
  });
  await test('Absent, unavailable, incompatible and failed final disable repeat with reason',async()=>{
    for(const mode of ['absent','unavailable','incompatible','error']){
      await fixture();await page.evaluate(mode=>{
        if(mode==='absent')db.archive=null;
        if(mode==='unavailable'){db.archive.origen='transicion';db.archive.final_estado='no_disponible';db.archive.plan_final=null;}
        if(mode==='incompatible')db.archive.formato_version=2;
        if(mode==='error')db.fail.sesiones_planes='NETWORK';openDetail();
      },mode);await settled();assert(await page.locator('[data-special-repeat]').isDisabled());
      assert.match(await page.locator('[data-repeat-reason]').innerText(),/no disponible|incompatible|No se pudo/);
    }
  });
  await test('Missing catalogue exercise blocks start; replacement repairs; omission can be restored',async()=>{
    await page.evaluate(()=>{db.archive.plan_final.exercises[1].nombre='Missing catalogue fixture';openDetail();});await settled();
    await page.locator('[data-special-repeat]').click();await page.locator('[data-special-row]').first().waitFor();
    assert(await page.locator('[data-act="start"]').isDisabled());assert.match(await page.locator('.modal').innerText(),/Reemplazá/);
    await page.locator('[data-edit]').nth(1).click();
    const name=await page.locator('#special-candidates option').first().getAttribute('value');
    await page.locator('[data-field="nombre"]').fill(name);await page.locator('[data-field="notas"]').fill('Nueva nota');
    await page.locator('[data-form="save"]').click();assert(await page.locator('[data-act="start"]').isEnabled());
    await page.locator('[data-omit]').nth(1).click();assert.doesNotMatch(await page.locator('[data-special-row]').nth(1).innerText(),/Omitido/);
    assert.equal(await page.evaluate(()=>db.archive.plan_final.exercises[1].nombre),'Missing catalogue fixture');
    assert.equal(await page.evaluate(()=>__appTest.state.session),null);
  });
  await test('Active workout cannot be discarded by repeat',async()=>{
    await page.evaluate(()=>{openDetail();});await settled();await page.evaluate(()=>{__appTest.state.session={sentinel:true};});
    await page.locator('[data-special-repeat]').click();await page.waitForTimeout(500);assert.equal(await page.locator('[data-special-row]').count(),0);
    assert.equal(await page.evaluate(()=>__appTest.state.session.sentinel),true);
  });
  await test('Late final response after account switch cannot enable repeat',async()=>{
    await page.evaluate(()=>{db.hold.sesiones_planes=true;openDetail();});await page.waitForFunction(()=>db.waiters?.length===2);
    await page.evaluate(async()=>{await __appTest.handleAuthStateChange('SIGNED_OUT',null);__appTest.state.profile={id:'owner-b'};release();});
    assert.equal(await page.locator('[data-special-repeat]').count(),0);assert.equal(await page.locator('[data-special-row]').count(),0);
  });
  await test('Repeat cannot fall back to V47; preparation remains editable',async()=>{
    await page.evaluate(()=>{db.archive.plan_final.exercises[1].nombre='Sentadilla con barra';openDetail();});await settled();
    await page.locator('[data-special-repeat]').click();await page.locator('[data-act="start"]').waitFor();
    assert(await page.locator('[data-act="start"]').isEnabled());await page.locator('[data-act="start"]').click();
    await page.getByText('Día especial requiere V48 y el contrato V51.4 disponible.',{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>__appTest.state.session),null);assert.equal(await page.locator('[data-special-row]').count(),3);
  });
  await test('Delayed opening is cancelled on close or A-B-A account epoch',async()=>{
    for(const change of ['close','account']){
      await fixture();await page.evaluate(()=>openDetail());await settled();
      await page.evaluate(async change=>{
        document.querySelector('[data-special-repeat]').click();
        if(change==='close')__appTest.closeModal();
        else{await __appTest.handleAuthStateChange('SIGNED_OUT',null);__appTest.state.profile={id:'owner-b'};
          await __appTest.handleAuthStateChange('SIGNED_OUT',null);__appTest.state.profile={id:'owner-a'};}
      },change);
      await page.waitForTimeout(500);assert.equal(await page.locator('[data-special-row]').count(),0);
    }
  });
  console.log(`${count} scenarios PASS; external requests blocked; no real backend.`);
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
