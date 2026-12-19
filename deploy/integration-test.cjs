'use strict';
const assert=require('node:assert/strict');
const {gate,validateProtection}=require('./integration.cjs');
const required={required_pull_request_reviews:{},enforce_admins:{enabled:true},required_status_checks:{strict:true,checks:[{context:'verify',app_id:15368}]},allow_force_pushes:{enabled:false},allow_deletions:{enabled:false}};
validateProtection(required);
for(const override of [{enforce_admins:{enabled:false}},{required_pull_request_reviews:null},{required_status_checks:{strict:true,checks:[{context:'verify',app_id:10}]}},{required_pull_request_reviews:{bypass_pull_request_allowances:{users:['admin']}}}]){
  assert.throws(()=>validateProtection({...required,...override}),/MAIN_UNPROTECTED/);
}
const {build}=require('./preview.cjs');
const sha='1'.repeat(40),base='2'.repeat(40),branch='codex/v51.5';
const valid={sha,head:sha,main:base,base,branch,environment:'preview',restore:true,testing:true,tests:true};
const grant={scope:'preview',sha,base,branch,expires:Date.now()+60000};
assert.equal(gate(valid,grant),sha+':refs/heads/'+branch);
assert.throws(()=>gate(valid),/NOT_APPROVED/);
assert.throws(()=>gate(valid,{...grant,sha:base}),/NOT_APPROVED/);
assert.throws(()=>gate(valid,{...grant,expires:0}),/NOT_APPROVED/);
for(const change of [{tests:false},{restore:false},{testing:false},{head:base},{main:sha},{environment:'production'},{branch:'main'}])
  assert.throws(()=>gate({...valid,...change},grant));
async function faults(){
  await assert.rejects(build({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',VERCEL_GIT_COMMIT_SHA:sha}),/PRODUCTION_DISABLED/);
  const {testingHistory,compareSurface}=require('./history.cjs');
  const {verify,verifyStable}=require('./integration.cjs');
  assert.throws(()=>compareSurface({signature:'0'.repeat(64),items:86}),/SCHEMA_DRIFT/);
  // No real credentials, requests or writes in fault simulations.
  const cp=require('node:child_process'),spawn=cp.spawnSync,original=global.fetch;
  cp.spawnSync=()=>({status:0,stdout:'password=synthetic\n'});
  const run={path:'.github/workflows/vodafit.yml',head_sha:sha,head_branch:branch,head_repository:{full_name:'jesteban441-png/Gym-Voda'},status:'completed',conclusion:'success'};
  const creator={login:'vercel[bot]'},deployment={sha,environment:'Preview',id:1,creator};
  const status={state:'success',creator,environment_url:'https://gym-voda-fixture-mi-cartera1.vercel.app'};
  try{
    for(const [fault,code] of Object.entries({ci:'CI_FAILED',missing:'PREVIEW_REQUIRED',production:'UNEXPECTED_PRODUCTION',failed:'VERCEL_FAILED',foreign:'PREVIEW_ORIGIN',expired:'VERCEL_AUTH_REQUIRED',stale:'PREVIEW_PROTECTED_OR_STALE',quota:'GITHUB_RATE_LIMIT',denied:'GITHUB_PERMISSION_REQUIRED'})){
      global.fetch=async(url,opts)=>{
        assert.equal(opts.method??'GET','GET');
        if(fault==='quota')return new Response(null,{status:429});
        if(fault==='denied')return new Response(null,{status:401});
        if(url.includes('/actions/runs'))return Response.json({workflow_runs:[fault==='ci'?{...run,conclusion:'failure'}:run]});
        if(url.includes('/deployments?'))return Response.json(fault==='missing'?[]:[fault==='production'?{...deployment,environment:'Production'}:deployment]);
        if(url.endsWith('/statuses'))return Response.json([{...status,...(fault==='failed'?{state:'failure'}:fault==='foreign'?{environment_url:'https://example.org'}:{})}]);
        assert.equal(url,status.environment_url+'/revision.txt');
        assert.equal(opts.redirect,'manual');
        return fault==='expired'?new Response(null,{status:403}):new Response(base);
      };
      await assert.rejects(verify(sha,branch,'synthetic'),new RegExp(code));
    }
    global.fetch=async()=>new Response(null,{status:401});
    await assert.rejects(testingHistory([],'synthetic'),/TESTING_AUTH_REQUIRED/);
    global.fetch=async()=>new Response('changed');
    await assert.rejects(verifyStable('HEAD'),/PRODUCTION_WEB_DRIFT/);
  }finally{global.fetch=original;cp.spawnSync=spawn}
}
faults().then(()=>console.log('PASS gate, protection, drift, CI, quota, authentication, failed/stale/foreign deployment, production disabled')).catch(e=>{console.error(e);process.exitCode=1});
