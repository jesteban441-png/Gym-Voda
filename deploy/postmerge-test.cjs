'use strict';
const assert=require('node:assert/strict');
const {original:p,validate,topology,recoveryPlan}=require('./postmerge.cjs');
const repo={id:1368471053,full_name:'jesteban441-png/Gym-Voda'};
const workflow={id:460667523,path:'.github/workflows/vodafit.yml',state:'active'};
const pr={number:3,state:'closed',merged:true,draft:false,merge_commit_sha:p.merge,
  head:{ref:p.branch,sha:p.head,repo},base:{ref:'main',sha:p.base,repo},
  created_at:'2026-12-20T01:10:23Z',merged_at:'2026-12-20T02:35:36Z'};
const success={status:'completed',conclusion:'success',head_sha:p.head};
const run={...success,id:p.run,run_attempt:1,workflow_id:workflow.id,path:workflow.path,
  repository:repo,head_repository:repo,event:'pull_request',head_branch:p.branch,head_commit:{id:p.head},
  check_suite_id:136656105498,created_at:'2026-12-20T02:35:01Z',updated_at:'2026-12-20T02:35:18Z',pull_requests:[]};
const job={...success,id:p.job,name:'verify',run_id:p.run,run_attempt:1,steps:[{conclusion:'success'}]};
const control={...success,id:p.job,name:'verify',app:{id:15368},check_suite:{id:run.check_suite_id},
  details_url:'https://github.com/'+repo.full_name+'/actions/runs/'+p.run+'/job/'+p.job};
const evidence={pr,workflow,run,jobs:{total_count:1,jobs:[job]},control};
validate(p,evidence);
validate(p,{...evidence,run:{...run,pull_requests:undefined}});
for(const bad of [{id:50566365455},{run_attempt:2},{head_sha:p.base},{head_commit:{id:p.merge}},
  {workflow_id:1},{path:'other'},{repository:{...repo,id:2}},{head_repository:{...repo,full_name:'other/repo'}},
  {head_branch:'main'},{event:'push'},{status:'queued'},{conclusion:'failure'},{updated_at:'2026-12-21T00:00:00Z'}])
  assert.throws(()=>validate(p,{...evidence,run:{...run,...bad}}),/PR_CHECK_REQUIRED/);
for(const bad of [{number:4},{merged:false},{merge_commit_sha:p.head},{base:{...pr.base,sha:p.head}},
  {head:{...pr.head,sha:p.base}},{head:{...pr.head,repo:{...repo,id:2}}}])
  assert.throws(()=>validate(p,{...evidence,pr:{...pr,...bad}}),/PR_REQUIRED/);
for(const bad of [{conclusion:'skipped'},{app:{id:1}},{check_suite:{id:1}},{name:'other'},{head_sha:p.merge}])
  assert.throws(()=>validate(p,{...evidence,control:{...control,...bad}}),/VERIFY_REQUIRED/);
for(const bad of [{run_id:1},{steps:[{conclusion:'failure'}]},{status:'in_progress'},{conclusion:'cancelled'}])
  assert.throws(()=>validate(p,{...evidence,jobs:{total_count:1,jobs:[{...job,...bad}]}}),/VERIFY_REQUIRED/);
topology(p);
for(const bad of [{head:p.base,base:p.head},{tree:p.head},{merge:p.head}])
  assert.throws(()=>topology({...p,...bad}),/MERGE_CHANGED/);
assert.throws(()=>recoveryPlan(),/RECOVERY_PIN_REQUIRED/);
assert.throws(()=>topology({...p,number:4}),/RECOVERY_SCOPE/);
console.log('PASS postmerge: empty association, exact PR, parents, tree, workflow, run, job and check');
