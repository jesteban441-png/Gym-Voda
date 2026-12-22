'use strict';
const {git,stable,requireOK:check}=require('./engine.cjs');
const {api,repo}=require('./integration.cjs');
// The exact evidence observed before merging #3. Never select "latest success".
const original=Object.freeze({
  number:3,branch:'codex/v51.5',base:stable,
  head:'fd55191a3377f0a5b9882ed198a3f765c75e2bf5',
  merge:'a4fd6fcfc62cec90c363334477c695556f53d7f8',
  tree:'3e07d8a6d55d2484d632106fde6e7e1e30270eaf',
  run:50571103822,attempt:1,job:156043005466
});
const repository=r=>r?.id===1368471053&&r.full_name===repo;
const successful=x=>x?.status==='completed'&&x.conclusion==='success';
const positive=n=>Number.isSafeInteger(n)&&n>0;
const sha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
function recoveryPlan(pin){
  check(pin?.number>3&&positive(pin.number)&&positive(pin.run)&&positive(pin.attempt)&&positive(pin.job)&&
    sha(pin.head)&&sha(pin.merge)&&sha(pin.tree),'RECOVERY_PIN_REQUIRED');
  return {...pin,base:original.merge,branch:'codex/recovery-pr3'};
}
function dialogPlan(pin){
  check(pin?.number>4&&positive(pin.number)&&positive(pin.run)&&positive(pin.attempt)&&positive(pin.job)&&
    sha(pin.head)&&sha(pin.merge)&&sha(pin.tree),'DIALOG_PIN_REQUIRED');
  return {...pin,base:'6a26063404ee44e039af961e74ab4cf9e8f31545',branch:'codex/visible-prompts'};
}
function topology(plan){
  const {base,head,merge,tree}=plan;
  check(git('show','-s','--format=%P %T',merge).trim()===[base,head,tree].join(' ')&&
    git('rev-parse',head+'^{tree}').trim()===tree,'MERGE_CHANGED');
  if(plan.branch==='codex/visible-prompts'){
    const files=git('diff','--name-only','--no-renames','-z',base,merge).split('\0').filter(Boolean);
    check(files.length>0&&files.every(f=>['deploy/confirm.ps1','deploy/dialog.cjs','deploy/dialog-test.cjs',
      'deploy/operations.cjs','deploy/postmerge.cjs','deploy/execute-test.cjs'].includes(f)),'DIALOG_SCOPE');
  }else if(plan.number!==3){
    const changed=git('diff','--name-only','--no-renames','-z',base,merge).split('\0').filter(Boolean);
    check(changed.length>0&&changed.every(f=>['deploy/operations.cjs','deploy/postmerge.cjs',
      'deploy/execute-test.cjs','deploy/postmerge-test.cjs'].includes(f)),'RECOVERY_SCOPE');
  }
  return {sha:merge,parents:[base,head],tree};
}
function validate(plan,{pr,workflow,run,jobs,control},open=false){
  const {number,branch,head,merge,base}=plan;
  check(pr.number===number&&(open?pr.state==='open'&&!pr.merged&&!pr.auto_merge&&pr.mergeable_state==='clean'&&
    run.pull_requests?.some(p=>p.number===number&&p.head.sha===head&&p.base.sha===base):pr.state==='closed'&&pr.merged===true)&&pr.draft===false&&
    pr.merge_commit_sha===merge&&pr.base.ref==='main'&&pr.base.sha===base&&
    pr.head.ref===branch&&pr.head.sha===head&&repository(pr.head.repo)&&repository(pr.base.repo),'PR_REQUIRED');
  // GitHub can empty pull_requests after merge. Join by pinned IDs, source,
  // timestamps, workflow, merge parents and tree instead.
  check(workflow.id===460667523&&workflow.path==='.github/workflows/vodafit.yml'&&workflow.state==='active'&&
    run.id===plan.run&&run.run_attempt===plan.attempt&&run.workflow_id===workflow.id&&run.path===workflow.path&&
    repository(run.repository)&&repository(run.head_repository)&&run.event==='pull_request'&&
    run.head_branch===branch&&run.head_sha===head&&run.head_commit?.id===head&&successful(run)&&
    Date.parse(pr.created_at)<=Date.parse(run.created_at)&&Date.parse(run.created_at)<=Date.parse(run.updated_at)&&
    (open||Date.parse(run.updated_at)<=Date.parse(pr.merged_at)),'PR_CHECK_REQUIRED');
  const job=jobs.jobs?.[0];
  check(jobs.total_count===1&&jobs.jobs.length===1&&job.id===plan.job&&job.name==='verify'&&
    job.run_id===run.id&&job.run_attempt===plan.attempt&&job.head_sha===head&&successful(job)&&
    job.steps?.length&&job.steps.every(s=>s.conclusion==='success')&&
    control.id===job.id&&control.app?.id===15368&&positive(run.check_suite_id)&&
    control.check_suite?.id===run.check_suite_id&&control.name==='verify'&&control.head_sha===head&&
    control.details_url==='https://github.com/'+repo+'/actions/runs/'+run.id+'/job/'+job.id&&
    successful(control),'VERIFY_REQUIRED');
}
async function verifyMerge(plan){
  const merged=topology(plan);
  const route='actions/runs/'+plan.run;
  const [pr,workflow,run,jobs,control]=await Promise.all(['pulls/'+plan.number,
    'actions/workflows/vodafit.yml',route,route+'/attempts/'+plan.attempt+'/jobs',
    'check-runs/'+plan.job].map(api));
  validate(plan,{pr,workflow,run,jobs,control});
  return {merged,pr:{number:plan.number,head:plan.head,base:plan.base,draft:false,run:plan.run}};
}
module.exports={original,recoveryPlan,dialogPlan,verifyMerge,validate,topology};
