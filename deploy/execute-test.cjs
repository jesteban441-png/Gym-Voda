'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {simulate}=require('./execute.cjs');
require('./postmerge-test.cjs');
const {digest,git,stable,backup}=require('./engine.cjs');
const {adoption,production,expected}=require('./preflight.cjs');
const {verifyCopy,bundle}=require('./release.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vf-simulation-'));
async function tests(){
  await require('./dialog-test.cjs')();
  // Never call the real launcher from tests, even if a local permit exists.
  const head=git('rev-parse','HEAD').trim(),tree=git('rev-parse',head+'^{tree}').trim();
  const sha=git('commit-tree',tree,'-p',stable,'-p',head,'-m','disposable test').trim();
  const build=bundle(sha,path.join(dir,'output'));
  const {consumePermit,checkLink,checkOutput}=require('./operations.cjs');
  assert.throws(()=>consumePermit(dir,null,head,sha),/PRODUCTION_DISABLED/);
  const permit={scope:'activate-pr-3',project:production,domain:'gym-voda.vercel.app',head,
    merge:sha,base:stable,sqlHash:digest(adoption),expires:Date.now()+60000,
    interaction:{number:5,head,merge:sha,tree,run:1,attempt:1,job:1}};
  assert.throws(()=>consumePermit(dir,{...permit,interaction:undefined},head,sha),/DIALOG_PIN_REQUIRED/);
  for(const bad of [{head:stable},{merge:head},{domain:'example.com'},{project:'testing'},{expires:0},{sqlHash:''}])
    assert.throws(()=>consumePermit(dir,{...permit,...bad},head,sha),/PRODUCTION_DISABLED/);
  consumePermit(dir,permit,head,sha);
  assert.throws(()=>consumePermit(dir,permit,head,sha),{code:'EEXIST'});
  fs.mkdirSync(path.join(dir,'.vercel'));
  fs.writeFileSync(path.join(dir,'.vercel','project.json'),'other');
  assert.throws(()=>checkLink(dir,'approved'),/VERCEL_LINK_CHANGED/);
  const out=path.join(dir,'output');
  checkOutput(out,build);
  const media=Object.keys(build.hashes).find(f=>f.startsWith('ejercicios/'));
  const mediaPath=path.join(out,'static',media),original=fs.readFileSync(mediaPath);
  fs.writeFileSync(mediaPath,'changed');
  assert.throws(()=>checkOutput(out,build),/BUILD_CHANGED/);
  fs.writeFileSync(mediaPath,original);
  const fetch=global.fetch;
  try{
    global.fetch=async url=>new Response(url.endsWith(media)?'changed':fs.readFileSync(path.join(out,'static',new URL(url).pathname.slice(1))));
    await assert.rejects(require('./release.cjs').verifyPublished(build),/DEPLOY_MISMATCH_STOP/);
  }finally{global.fetch=fetch}
  const candidate={build,pr:{draft:false,number:3,head,base:stable,run:1},project:'prj_mock',merged:{sha,tree,parents:[stable,head]}};
  let prior;
  for(const fault of ['denied','changed','replay','backup','drift','rollback','lost','upload','wrong','promote','ok']){
    let active='old',installed=false,writes=0,reads=0;
    const io={kind:'fixture',candidate:()=>candidate,current:()=>active,
      schema:()=>({base:stable,signature:require('./history.cjs').stableSignature,
        extended:fault==='drift'&&++reads>1?'bad':expected,adopt:!installed,sqlHash:digest(adoption)}),
      backup:()=>digest('dump'),restore:b=>fault==='backup'?null:b,recheck:()=>fault!=='changed',
      install(sql){assert.equal(sql,adoption);writes++;if(fault==='rollback')throw Error();installed=true;if(fault==='lost')throw Error()},
      upload(){if(fault==='upload')throw Error();return 'new'},
      verify(b,url){assert.equal(b,build);if(fault==='wrong')throw Error();assert.ok(['new','gym-voda.vercel.app'].includes(url))},
      promote(id){active=id;if(fault==='promote')throw Error()}};
    const folder=path.join(dir,fault);
    const run=()=>simulate(io,folder,({key,artifact,previous,sqlHash})=>{
      assert.equal(artifact,build.artifact);
      assert.equal(previous,'old');
      assert.equal(sqlHash,digest(adoption));
      if(fault==='denied')return null;
      if(fault==='changed')prior=key;
      return fault==='replay'?prior:key;
    });
    if(fault==='ok')assert.equal(await run(),'VERIFIED');
    else{
      const code={denied:'NOT_APPROVED',replay:'NOT_APPROVED',changed:'STATE_CHANGED',backup:'RESTORE_REQUIRED',drift:'SCHEMA_DRIFT',rollback:'COMMIT_UNKNOWN_STOP',lost:'COMMITTED_STOP',upload:'PREVIOUS_STILL_LIVE_STOP',wrong:'PREVIOUS_STILL_LIVE_STOP',promote:'PUBLISHED_STOP'}[fault];
      await assert.rejects(run(),new RegExp(code));
      if(writes)await assert.rejects(run(),/RECONCILIATION_REQUIRED/);
      else assert.ok(['denied','replay','changed','backup','drift'].includes(fault));
    }
    assert.equal(active,['ok','promote'].includes(fault)?'new':'old');
  }
  console.log('PASS disabled, replay, drift, rollback, lost responses, reconciliation, upload, promote, domain');
  if(process.argv.includes('--postgres')){
    require('./rehearsal.cjs').isolated(db=>{
      db.query("CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users SELECT id FROM public.profiles; CREATE TABLE public.peso_corporal(id int); INSERT INTO public.entrenos(profile_id) SELECT id FROM public.profiles; INSERT INTO public.registros(profile_id) SELECT id FROM public.profiles");
      const start=Date.now()-1000;
      const copy=backup(db,dir);
      assert.equal(verifyCopy({...db,target:production},copy.file,start),copy.hash);
      assert.equal(require('./trial.cjs').trial(copy.file,copy.hash,dir),copy.hash);
    });
    console.log('PASS PostgreSQL application restore');
  }
}
tests().finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
