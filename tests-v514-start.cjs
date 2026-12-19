'use strict';
// Real lifecycle/adapter, transactional memory cache and synthetic RPC only.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root={crypto:require('node:crypto').webcrypto};
for(const file of ['v48-persistence.js','v48-session.js','v48-lifecycle.js'])vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{window:root,Intl,Date,Map,Promise});
const P=root.VodaFitPersistence,L=root.VodaFitLifecycle,copy=x=>JSON.parse(JSON.stringify(x));
function fixture(){
  const day={id:'day',nombre:'Día Especial',isSpecial:true,specialGroups:['pecho'],fullBody:null,exercises:[{id:'e2',nombre:'Press de banca con barra',series:'3',reps:'8-12'},{id:'e1',nombre:'Aperturas',series:'2',reps:'10'}]};
  const base={revision:4,clienteV48:true,schemaReady:true,data:{personalizada:{days:[{id:'p'}]},automatica:{days:[{id:'a'}]},enfocada:{days:[{id:'f'}]},activeSlot:'enfocada',sesionActiva:null}};
  let cap={version:1,persistencia_v514:true},capCalls=0;
  let row=null,branches=[],remote=copy(base),calls=[],epoch=0,owner='owner',uuidCount=0,mode='ok',failPut=0,puts=0,hook=null;
  const step=async phase=>{if(hook)await hook(phase);};
  const cache={get:async()=>{await step('get');return copy(row);},conflicts:async()=>{await step('conflicts');return copy(branches);},put:async(next,version)=>{
    puts++;await step('put'+puts);if(failPut===puts)throw Error('storage failure');
    if(version!==(row?.localVersion||0)){branches.push(copy(next));return {conflict:true,backupSaved:true};}
    row={...copy(next),localVersion:version+1};return copy(row);
  }};
  const rpc=async(o,name,args)=>{
    assert.equal(o,'owner');
    if(name==='v514_capacidades'){capCalls++;await step('capability');if(cap==='throw')throw Error('query network');return cap==='absent'?{error:{code:'PGRST202'}}:{data:copy(cap)};}
    if(name==='v48_estado'){await step('lookup');return {data:copy(remote)};}
    assert.equal(name,'v48_iniciar');calls.push(copy(args));await step('rpc');
    if(mode==='lost-before')throw Error('network');
    if(mode==='revision')return {error:{code:'40001'}};
    if(mode==='other')return {error:{message:'ACTIVE_SESSION_EXISTS'}};
    if(!remote.data.sesionActiva){
      assert.equal(args.p_revision,remote.revision);remote.revision++;
      remote.data.sesionActiva=P.createSessionDraft(args.p_dia_especial||day,{sessionId:args.p_sesion,slot:args.p_slot,startedAt:args.p_inicio_ms,timezone:args.p_zona});
    }else assert.equal(remote.data.sesionActiva.sessionId,args.p_sesion);
    if(mode==='lost-after')throw Error('network');
    const result=copy(remote);if(mode==='divergent')result.data.sesionActiva.day.exercises.reverse();
    return {data:result};
  };
  const options={cache,adapter:L.createAdapter({capabilities:{metadata:true,rpc:true},rpc}),current:o=>o===owner,identity:()=>epoch,uuid:()=> 'uuid-'+(++uuidCount),now:()=>1700000000000,zone:()=> 'UTC'};
  const controller=L.createController(options);
  return {day,base,controller,cache,options,start:(d=day,on=true)=>controller.start('owner',base,d,'especial',on),
    row:()=>copy(row),remote:()=>copy(remote),calls:()=>copy(calls),branches:()=>copy(branches),uuids:()=>uuidCount,
    cap:v=>cap=v,capCalls:()=>capCalls,mode:v=>mode=v,failPut:n=>failPut=n,hook:f=>hook=f,account:(v,again=false)=>{owner=v;epoch++;if(again){owner='owner';epoch++;}},
    mutateRow:f=>f(row),mutateRemote:f=>f(remote)};
}
let passed=0;async function test(name,fn){await fn();passed++;console.log('PASS '+name);}
(async()=>{
  await test('Normal edited special preserves plan/order/slots and creates incomplete neutral sets',async()=>{
    const f=fixture(),r=await f.start();assert(r.ok);assert.equal(r.outcome,'confirmed');const s=f.row().draft.sesionActiva;
    assert.deepEqual(copy(s.day),f.day);assert(s.sets.every(x=>!x.completed && x.peso===null && x.reps===null));assert.equal(s.sets.length,5);
    for(const k of ['personalizada','automatica','enfocada','activeSlot'])assert.deepEqual(f.remote().data[k],f.base.data[k]);
  });
  for(const mode of ['lost-before','lost-after'])await test(mode+': durable original, incompatible edits rejected, same UUID retry',async()=>{
    const f=fixture();f.mode(mode);let r=await f.start();assert.equal(r.outcome,'pending');assert(r.pending);const req=copy(r.request);
    const edited=copy(f.day);edited.exercises.reverse();r=await f.start(edited);assert.equal(r.code,'START_PENDING');assert.equal(f.calls().length,1);assert.deepEqual(copy(r.request),req);
    f.mode('ok');r=await f.start();assert.equal(r.outcome,'recovered');assert.equal(f.uuids(),1);if(mode==='lost-before')assert.deepEqual(f.calls()[0],f.calls()[1]);else assert.equal(f.calls().length,1);
  });
  await test('Reload recovery and evolved remote session display authoritative content',async()=>{
    const f=fixture();f.mode('lost-after');await f.start();f.mutateRemote(r=>r.data.sesionActiva.day.exercises[0].omitido=true);f.mode('ok');
    const r=await L.createController(f.options).recover('owner',f.remote(),true);assert(r.ok);assert.equal(r.outcome,'recovered');assert(r.envelope.data.sesionActiva.day.exercises[0].omitido);
  });
  await test('Double click shares promise; incompatible simultaneous proposal rejected',async()=>{
    const f=fixture(),a=f.start(),b=f.start();assert.strictEqual(a,b);const other=copy(f.day);other.exercises[0].reps='12';
    const c=await f.start(other);assert.equal(c.code,'START_IN_PROGRESS');assert((await a).ok);assert.equal(f.calls().length,1);assert.equal(f.uuids(),1);
  });
  await test('Two tabs: CAS stores conflicting copy, only one RPC',async()=>{
    const f=fixture(),other=L.createController(f.options);const results=await Promise.all([f.start(),other.start('owner',f.base,{...f.day,id:'other'},'especial',true)]);
    assert.equal(results.filter(r=>r.ok).length,1);assert.equal(f.calls().length,1);assert.equal(f.branches().length,1);
  });
  for(const phase of ['get','conflicts','capability','put1','rpc','put2'])for(const again of [false,true])await test('Auth epoch '+phase+(again?' A-B-A':' A-B'),async()=>{
    const f=fixture();f.hook(p=>{if(p===phase)f.account('other',again);});const r=await f.start();assert(!r.ok);assert.equal(r.code,'ACCOUNT_CHANGED');
    if(['get','conflicts','capability','put1'].includes(phase))assert.equal(f.calls().length,0);
  });
  await test('Offline before request is rejected; offline durable request remains pending',async()=>{
    const f=fixture();assert.equal((await f.start(f.day,false)).outcome,'rejected');assert.equal(f.uuids(),0);
    f.mode('lost-before');await f.start();const r=await f.start(f.day,false);assert.equal(r.outcome,'pending');assert(r.request);assert.equal(f.calls().length,1);
  });
  await test('Local failure before reservation vs acknowledgement failure after remote commit',async()=>{
    const f=fixture();f.failPut(1);assert.equal((await f.start()).outcome,'rejected');assert.equal(f.calls().length,0);assert.equal(f.row(),null);
    const g=fixture();g.failPut(2);assert.equal((await g.start()).outcome,'pending');assert(g.remote().data.sesionActiva);assert(g.row().draft.__v48StartRequest);
    g.failPut(0);assert.equal((await g.start()).outcome,'recovered');assert.equal(g.uuids(),1);
  });
  await test('Revision conflict or unexpected fresh snapshot never acknowledged',async()=>{
    for(const mode of ['revision','divergent']){const f=fixture();f.mode(mode);const r=await f.start();assert.equal(r.outcome,'conflict');assert(f.row().draft.__v48StartRequest);assert(!f.row().draft.sesionActiva);}
  });
  await test('Concurrent routine write during RPC retained by CAS',async()=>{
    const f=fixture();f.hook(p=>{if(p==='rpc')f.mutateRow(r=>{r.localVersion++;r.draft.automatica={days:[{id:'concurrent'}]};});});
    const r=await f.start();assert.equal(r.code,'LOCAL_CONFLICT');assert.equal(f.row().draft.automatica.days[0].id,'concurrent');assert.equal(f.branches().length,1);
  });
  await test('Pending terminal operation and side edits block reserve without overwriting',async()=>{
    const f=fixture();f.mode('lost-before');await f.start();f.mutateRow(r=>r.draft.__v48TerminalRequest={action:'remove'});
    assert.equal((await f.start()).code,'OPERATION_IN_PROGRESS');assert.equal(f.calls().length,1);
    const g=fixture();g.mode('lost-before');await g.start();g.mutateRow(r=>r.draft.enfocada={days:[{id:'local'}]});assert.equal((await g.start()).code,'UNSYNCED_CHANGES');assert.equal(g.calls().length,1);
  });
  await test('Server reports another session; request remains intact',async()=>{
    const f=fixture();f.mode('other');const r=await f.start();assert.equal(r.code,'ACTIVE_SESSION_EXISTS');assert(r.pending);assert(f.row().draft.__v48StartRequest);
  });
  await test('Caller mutation while awaiting cache cannot change snapshot',async()=>{
    const f=fixture();f.hook(p=>{if(p==='get')f.day.exercises[0].reps='99';});const r=await f.start();assert(r.ok);assert.equal(f.calls()[0].p_dia_especial.exercises[0].reps,'8-12');
  });
  for(const phase of ['conflicts','put1'])await test('Live eligibility changes during '+phase+' prevent RPC',async()=>{
    const f=fixture();let allowed=true;f.hook(p=>{if(p===phase)allowed=false;});
    const c=L.createController({...f.options,validate:()=>allowed?[]:['profile changed']});
    const r=await c.start('owner',f.base,f.day,'especial',true);
    assert.equal(r.code,'INVALID_SPECIAL_DAY');assert.equal(f.calls().length,0);assert.equal(r.pending,phase==='put1');
  });
  for(const cap of ['absent','throw',null,{},[],{version:2,persistencia_v514:true},{version:'1',persistencia_v514:true},{version:1,persistencia_v514:1},{version:1,persistencia_v514:false}])await test('Capability blocks without changing edited draft '+JSON.stringify(cap),async()=>{
    const f=fixture();f.day.exercises.reverse();f.day.exercises[0].reps='manual 8-10';const before=copy(f.day);f.cap(cap);
    const r=await f.start();assert(!r.ok);assert.equal(r.pending,false);assert.equal(f.calls().length,0);assert.equal(f.uuids(),0);assert.equal(f.row(),null);assert.deepEqual(f.day,before);
    f.cap({version:1,persistencia_v514:true});assert((await f.start()).ok);assert.equal(f.capCalls(),2);
  });
  await test('No V48 blocks before querying capability',async()=>{const f=fixture();f.base.clienteV48=false;assert.equal((await f.start()).code,'V48_NOT_READY');assert.equal(f.capCalls(),0);assert.equal(f.row(),null);});
  await test('Lost response recovers confirmed historical session without capability',async()=>{const f=fixture();f.mode('lost-after');await f.start();f.cap('absent');assert((await L.createController(f.options).recover('owner',f.remote(),true)).ok);assert.equal(f.capCalls(),1);assert.equal(f.calls().length,1);});
  await test('Pending unconfirmed request needs fresh capability, retains identity',async()=>{const f=fixture();f.mode('lost-before');await f.start();const saved=f.row();f.cap('absent');assert.equal((await f.start()).code,'V514_CAPABILITY_ERROR');assert.deepEqual(f.row(),saved);assert.equal(f.calls().length,1);});
  await test('Normal V48 never queries special capability',async()=>{const f=fixture();f.cap('throw');const c=await f.controller.start('owner',f.base,f.day,'personalizada',true);assert(c.ok);assert.equal(f.capCalls(),0);});
  await test('Reload while reserve is in flight retains UUID and creates one remote session',async()=>{
    const f=fixture();let entered,release,first=true;const waiting=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    f.hook(async phase=>{if(phase==='rpc'&&first){first=false;entered();await gate;}});
    const original=f.start();await waiting;
    const recovered=await L.createController(f.options).recover('owner',f.base,true);assert(recovered.ok);release();await original;
    assert.equal(f.uuids(),1);assert.equal(f.calls().length,2);assert.deepEqual(f.calls()[0],f.calls()[1]);assert.equal(f.remote().revision,5);
  });
  for(const again of [false,true])await test('Account change during recovery lookup '+again,async()=>{const f=fixture();f.mode('lost-after');await f.start();f.hook(p=>{if(p==='lookup')f.account('other',again);});assert.equal((await f.start()).code,'ACCOUNT_CHANGED');assert(f.row().draft.__v48StartRequest);assert.equal(f.calls().length,1);});
  console.log(JSON.stringify({pass:passed,fail:0}));
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
