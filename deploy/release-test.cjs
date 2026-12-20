'use strict';
const assert=require('node:assert/strict');
const {stable,git,digest}=require('./engine.cjs');
const {repo}=require('./integration.cjs');
const {live,compare,expected,adoption}=require('./preflight.cjs');
const {stableSignature}=require('./history.cjs');
const {checkPR,bundle,challenge,verifyCopy}=require('./release.cjs');
const branch='codex/v51.5',head=git('rev-parse','HEAD').trim();
const prod={signature:stableSignature,items:86,extended:expected,total:198,installed:false,compatible:true};
const test={...prod,installed:true};
const schema=compare(prod,test);
assert.equal(schema.sqlHash,digest(adoption));
for(const bad of [{compatible:false},{total:197},{signature:''},{extended:''},{installed:null}])
  assert.throws(()=>compare({...prod,...bad},test));
const pr={number:1,state:'open',draft:false,mergeable:true,merge_commit_sha:head,
  head:{sha:head,ref:branch,repo:{full_name:repo}},base:{sha:stable,ref:'main',repo:{full_name:repo}}};
const run={id:1,event:'pull_request',head_sha:head,head_repository:{full_name:repo},path:'.github/workflows/vodafit.yml',
  status:'completed',conclusion:'success',pull_requests:[pr]};
const proof=checkPR(pr,run,head,branch);
for(const bad of [{auto_merge:{}},{mergeable:false},{head:{...pr.head,sha:'0'.repeat(40)}}])
  assert.throws(()=>checkPR({...pr,...bad},run,head,branch));
for(const bad of [{event:'push'},{conclusion:'failure'},{pull_requests:[]}])
  assert.throws(()=>checkPR(pr,{...run,...bad},head,branch));
assert.throws(()=>verifyCopy({},'missing',0),/FRESH_BACKUP/);
const config=require('../vercel.json');
assert.deepEqual(config,{git:{deploymentEnabled:{main:false}},buildCommand:'node deploy/preview.cjs',outputDirectory:'vf-preview'});
async function mocks(){
  const original=global.fetch,keys={production:'mock-production',testing:'mock-testing'};
  try{
    const hashes=Object.fromEntries(['revision.txt','index.html','sw.js','manifest.json','v48-lifecycle.js'].map(f=>[f,digest(f)]));
    const artifact={head,hashes,artifact:digest(JSON.stringify(hashes))};
    global.fetch=async url=>new Response(url.split('/').pop());
    await require('./release.cjs').verifyPublished(artifact);
    global.fetch=async()=>new Response('stale');
    await assert.rejects(require('./release.cjs').verifyPublished(artifact),/DEPLOY_MISMATCH_STOP/);
    global.fetch=async()=>new Response(null,{status:401});
    await assert.rejects(live(keys,[]),/AUTH_REQUIRED/);
    global.fetch=async(url,opts)=>{
      const isProd=url.includes('wfuxtbxrjkjtdumgylrt');
      assert.equal(opts.headers.Authorization,'Bearer '+(isProd?keys.production:keys.testing));
      assert.ok(url.endsWith('/query/read-only'));
      assert.equal(opts.redirect,'error');
      return Response.json([isProd?prod:{...test,evidence:{baseline:stable,verified:true,rows:[]}}]);
    };
    assert.deepEqual(await live(keys,[]),schema);
    await assert.rejects(live(keys,[{id:'unknown'}]),/TESTING_PENDING/);
  }finally{global.fetch=original}
}
if(process.argv.includes('--local')){
  // Unreferenced test object. Never update a branch.
  const tree=git('rev-parse',head+'^{tree}').trim();
  const sha=git('commit-tree',tree,'-p',stable,'-p',head,'-m','isolated merge test').trim();
  const build=bundle(sha);
  const plan={pr:proof,merged:{parents:[stable,head],tree,sha},build,schema,backup:digest('copy'),restored:digest('copy'),expires:Date.now()+60000};
  assert.equal(challenge(plan).length,64);
  for(const bad of [{expires:0},{restored:null},{schema:{...schema,sqlHash:''}},{pr:{...proof,draft:true}},{merged:{...plan.merged,sha:head}}])
    assert.throws(()=>challenge({...plan,...bad}));
  console.log('PASS local merge, bundle, digest, expiration, restore and adoption gates');
}
mocks().then(()=>console.log('PASS fixed targets, live comparison, PR checks, auth, blocked production'));
