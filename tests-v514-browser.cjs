'use strict';
// Real catalog/UI on isolated loopback, synthetic auth, all external requests blocked.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{seal}=require('./v49-release.cjs');
const root=__dirname,read=p=>fs.readFileSync(path.join(root,p));
const sdk=Buffer.from(`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(cb){cb('INITIAL_SESSION',null);return {data:{subscription:{unsubscribe(){}}}};}},from(){throw Error('Backend forbidden');}})};`);
const get=p=>p.includes('vendor/supabase-js-')?sdk:read(p);
const sealed=seal(read('index.html').toString(),read('sw.js').toString(),get);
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
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const outbound=[];await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(outbound.push(r.request().url()),r.abort()));
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/index.html');await page.waitForFunction(()=>window.__appTest);
  const result=await page.evaluate(()=>{
    const A=window.__appTest,check=(v,m)=>{if(!v)throw Error(m);};let seed=17;
    const original=Math.random;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    A.state.profile={id:'generator-test',edad:25,metaSemanal:3};A.state.activeSlot='automatica';
    A.state.rutinaSlots={personalizada:{days:[]},automatica:{days:[{id:'routine-day',exercises:[{nombre:'Press de banca con barra'}]}]},enfocada:{days:[]}};
    A.state.rutina=A.state.rutinaSlots.automatica;A.state.session=null;A.state.unresolvedSession=null;
    const before=JSON.stringify([A.state.rutinaSlots,A.state.session,A.state.unresolvedSession,A.state.rutinaRaw]);
    const examples=[];let generated=0;
    try{
      for(const age of [null,25,50,70]){
        A.state.profile.edad=age;
        for(let n=0;n<=10;n++)for(let i=0;i<10;i++){
          const d=A.generateSpecialDay(A.SPECIAL_SUBGROUPS.slice(0,n),i%2?'B':'A'),names=d.exercises.map(e=>e.nombre);
          check(names.length===new Set(names).size,'duplicate');check(names.every(name=>A.EXERCISES.includes(name)),'invalid catalog name');
          if(age>=50)check(names.every(name=>!A.EXERCISES_RISKY_50PLUS.has(name)),'age exclusion');
          check(d.exercises.every(e=>e.series===String(A.seriesForExercise(e.nombre,age)) && e.reps==='10'),'series policy');
          check(names.length<=d.generationInfo.targetCount,'count overflow');
          if(n===0){
            const gs=new Set(names.map(A.exerciseSubgroup10));
            for(const g of ['pecho','espalda','hombros','core'])check(gs.has(g),'missing Full Body '+g);
            check(gs.has('biceps')||gs.has('triceps'),'missing arms');check(['cuadriceps','gluteos','isquiosurales','gemelos'].some(g=>gs.has(g)),'missing legs');
          }
          generated++;
        }
      }
      A.state.profile.edad=25;
      for(const selection of [['pecho','biceps'],[],[]]){
        const k=examples.length===2?'B':'A',d=A.generateSpecialDay(selection,k);examples.push({groups:selection,variant:d.fullBody,names:d.exercises.map(e=>e.nombre),info:d.generationInfo});
      }
      check(JSON.stringify([A.state.rutinaSlots,A.state.session,A.state.unresolvedSession,A.state.rutinaRaw])===before,'state mutation');
      A.openSpecialDayModal();
      return {generated,examples};
    }finally{Math.random=original;}
  });
  await page.locator('[data-sgroup="pecho"]').click();await page.locator('[data-sgroup="biceps"]').click();
  await page.locator('[data-act="gen"]').click();
  assert(await page.getByText('Proporción orientativa.',{exact:false}).isVisible());
  assert(await page.locator('[data-act="start"]').isEnabled());
  assert((await page.locator('[data-act="start"]').textContent()).includes('Comenzar'));
  const bounds=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,session:window.__appTest.state.session}));
  assert(bounds.scroll<=bounds.width,'mobile overflow');assert.equal(bounds.session,null);
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
  console.log(JSON.stringify({pass:true,generated:result.generated,mobile:'390x844',examples:result.examples}));
  await ctx.close();
})().catch(e=>{console.error(e.stack);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
