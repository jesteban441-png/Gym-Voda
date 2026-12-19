'use strict';
const assert=require('node:assert/strict');
const {gate}=require('./integration.cjs');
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
assert.rejects(build({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',VERCEL_GIT_COMMIT_SHA:sha}),/PRODUCTION_DISABLED/)
  .then(()=>console.log('PASS preview exact commit; blocked production, missing/expired approval, changed refs and failed checks'));
