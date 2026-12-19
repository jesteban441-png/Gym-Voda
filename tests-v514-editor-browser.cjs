'use strict';
// Real catalog/UI on isolated loopback, synthetic auth, all external requests blocked.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{seal}=require('./v49-release.cjs');
const root=__dirname,read=p=>fs.readFileSync(path.join(root,p));
const sdk=Buffer.from(`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(cb){cb('INITIAL_SESSION',null);return {data:{subscription:{unsubscribe(){}}}};}},from(){throw Error('Backend forbidden');}})};`);
const get=p=>p.includes('vendor/supabase-js-')?sdk:read(p);
const instrumented=read('index.html').toString().replace('function regenerateSpecialPlan(editor,ctx){','function regenerateSpecialPlan(editor,ctx){ window.__regenCalls=(window.__regenCalls||0)+1;');
const sealed=seal(instrumented,read('sw.js').toString(),get);
const server=http.createServer((req,res)=>{
  try{
    const pathname=new URL(req.url,'http://local').pathname,file=path.resolve(root,'.'+pathname);
    if(!file.startsWith(root+path.sep))throw Error('outside root');
    const data=pathname==='/index.html'?sealed.html:get('.'+pathname);
    const type={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf','.json':'application/json','.png':'image/png','.jpeg':'image/jpeg','.webp':'image/webp'}[path.extname(file)]||'application/octet-stream';
    res.writeHead(200,{'Content-Type':type});res.end(data);
  }catch(e){res.writeHead(404);res.end();}
});
let browser;
(async()=>{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const width of [320,390,430]){
    const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
    const outbound=[];await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(outbound.push(r.request().url()),r.abort()));
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/index.html');await page.waitForFunction(()=>window.__appTest);
    await page.evaluate(()=>{
      const A=window.__appTest;A.state.profile={id:'editor-test',edad:25,metaSemanal:3};A.state.activeSlot='automatica';
      A.state.rutinaSlots={personalizada:{days:[]},automatica:{days:[{id:'routine-day',exercises:[{nombre:'Press de banca con barra'}]}]},enfocada:{days:[]}};
      A.state.rutina=A.state.rutinaSlots.automatica;A.state.session=null;A.state.unresolvedSession=null;A.state.rutinaRaw={};A.state.persistence={clienteV48:true};
      window.__before=JSON.stringify([A.state.rutinaSlots,A.state.session,A.state.unresolvedSession,A.state.rutinaRaw]);window.__writes=[];
      const tx=IDBDatabase.prototype.transaction;IDBDatabase.prototype.transaction=function(...args){if(args[1]==='readwrite')window.__writes.push('idb');return tx.apply(this,args);};
      const open=indexedDB.open.bind(indexedDB);indexedDB.open=(...args)=>{window.__writes.push('idb-open');return open(...args);};
      const set=Storage.prototype.setItem;Storage.prototype.setItem=function(...args){window.__writes.push('storage');return set.apply(this,args);};
      A.openSpecialDayModal();
    });
    const rows=()=>page.locator('[data-special-row]');
    const ids=()=>rows().evaluateAll(es=>es.map(e=>e.dataset.specialRow));
    const action=async selector=>{await page.locator(selector).click();};
    const generate=async()=>{await action('[data-sgroup="pecho"]');await action('[data-sgroup="biceps"]');await action('[data-act="gen"]');assert.equal(await rows().count(),7);};
    await generate();
    const initial=await ids(),first=initial[0];
    await action('[data-edit="'+first+'"]');await page.locator('[data-field="series"]').fill('13');await action('[data-form="save"]');assert(await page.getByText('Las series deben ser enteras entre 1 y 12.',{exact:true}).isVisible());
    assert.equal(await page.locator('[data-act="start"]').count(),0);
    assert(await page.evaluate(()=>document.querySelector('.modal').scrollWidth<=document.querySelector('.modal').clientWidth),'form mobile overflow');
    await page.locator('[data-field="series"]').fill('5');await page.locator('[data-field="reps"]').fill('8-12');await action('[data-form="save"]');
    assert.equal((await ids())[0],first);assert((await rows().first().textContent()).includes('Protegido'));
    await action('[data-down="'+first+'"]');assert.equal((await ids())[1],first);
    const protectedText=await page.locator('[data-special-row="'+first+'"]').textContent();
    const regenCalls=await page.evaluate(()=>window.__regenCalls||0);
    const beforeRegen=await ids();await page.locator('[data-act="regen"]').dblclick();await page.waitForTimeout(600);
    assert.equal(await page.evaluate(()=>window.__regenCalls),regenCalls+1);assert.equal((await ids())[1],first);assert.equal(await page.locator('[data-special-row="'+first+'"]').textContent(),protectedText);
    assert.equal(await rows().count(),7);assert.notDeepEqual(await ids(),beforeRegen);
    const removeId=(await ids())[0],removedName=await page.locator('[data-special-row="'+removeId+'"] b').textContent();
    await action('[data-remove="'+removeId+'"]');assert.equal(await rows().count(),6);
    await action('[data-act="regen"]');await page.waitForTimeout(600);assert.equal(await rows().count(),6);
    // "Press de banca declinado" y "... en Smith" son ejercicios distintos.
    const exerciseName=t=>t.replace(/^\d+\. /,'');
    assert(!(await rows().locator('b').allTextContents()).map(exerciseName).includes(exerciseName(removedName)));
    await action('[data-add]');const candidate=await page.locator('#special-candidates option').first().getAttribute('value');
    await page.locator('[data-field="nombre"]').fill(candidate);await action('[data-form="save"]');assert.equal(await rows().count(),7);
    const added=(await ids()).at(-1);assert((await rows().last().textContent()).includes('Protegido'));
    await action('[data-edit="'+added+'"]');const replacement=await page.locator('#special-candidates option').evaluateAll(es=>es.map(e=>e.value).find(n=>n!==document.querySelector('[data-field="nombre"]').value));
    await page.locator('[data-field="nombre"]').fill(replacement);await action('[data-form="save"]');assert.notEqual((await ids()).at(-1),added);
    // Protect all, then no-op and explicit unlock.
    for(const id of await ids()){const button=page.locator('[data-lock="'+id+'"]');if(await button.getAttribute('aria-pressed')==='false')await button.click();}
    const locked=await ids();await action('[data-act="regen"]');await page.waitForTimeout(600);assert.deepEqual(await ids(),locked);assert(await page.getByText('Todos los ejercicios están protegidos.',{exact:false}).isVisible());
    await action('[data-lock="'+first+'"]');await action('[data-act="regen"]');await page.waitForTimeout(600);assert.notEqual((await ids())[1],first);
    // Group changes and dismissals retain plan when canceled.
    const saved=await ids();await page.locator('summary').click();await action('[data-sgroup="espalda"]');await action('[data-confirm="no"]');assert.deepEqual(await ids(),saved);
    await page.keyboard.press('Escape');await action('[data-confirm="no"]');assert.deepEqual(await ids(),saved);
    await action('[data-act="cancel"]');await action('[data-confirm="no"]');assert.deepEqual(await ids(),saved);
    const bounds=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,modal:document.querySelector('.modal').scrollWidth,client:document.querySelector('.modal').clientWidth,
      writes:window.__writes,before:window.__before,after:JSON.stringify([__appTest.state.rutinaSlots,__appTest.state.session,__appTest.state.unresolvedSession,__appTest.state.rutinaRaw])}));
    assert(bounds.scroll<=bounds.width);assert(bounds.modal<=bounds.client);assert.deepEqual(bounds.writes,[]);assert.equal(bounds.before,bounds.after);
    // A pending terminal operation appearing after render must block a click.
    await page.evaluate(()=>{__appTest.state.rutinaRaw.__v48TerminalRequest={action:'cancel'};});await action('[data-act="start"]');assert(await page.getByText('Hay otra sesión u operación pendiente',{exact:false}).isVisible());
    await page.evaluate(()=>{delete __appTest.state.rutinaRaw.__v48TerminalRequest;});
    await action('[data-lock="'+(await ids())[0]+'"]'); // redraw checks current guard
    // Real startSession entry, mocked reservation only; double-click starts exactly once.
    await page.evaluate(()=>{window.__starts=[];__appTest.nativeLifecycle.start=(...args)=>{window.__starts.push(args[2]);return new Promise(resolve=>{window.__resolveStart=()=>resolve({ok:false,code:'TEST_RESERVATION'});});};});
    await page.locator('[data-act="start"]').dblclick();await page.waitForFunction(()=>window.__starts.length===1);assert.equal(await page.evaluate(()=>__starts.length),1);
    const payload=await page.evaluate(()=>__starts[0]);assert(!payload.metaById);assert(!payload.generationInfo);assert(payload.exercises.every(e=>!e.locked && !e.regenerationAllowed));
    await page.evaluate(()=>__resolveStart());await page.getByText('No se confirmó el inicio. Conservamos la preparación',{exact:false}).waitFor();assert.equal(await rows().count(),7);
    await action('[data-act="cancel"]');await action('[data-confirm="yes"]');assert.equal(await page.locator('.modal-back').count(),0);
    assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
    console.log(JSON.stringify({width,pass:true,preparationWrites:bounds.writes.length,startCalls:1}));await ctx.close();
  }
})().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
