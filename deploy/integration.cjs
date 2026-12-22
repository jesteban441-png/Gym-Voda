'use strict';
const {get,check,probe,shell}=require('./preview.cjs');
const {git,digest,read}=require('./engine.cjs');
const canonical=text=>digest(text.replace(/\r\n/g,'\n'));
async function verifyStable(base){
  const hashes={};
  for(const file of ['index.html','sw.js','v48-lifecycle.js']){
    const r=await get('https://gym-voda.vercel.app/'+file,{'Cache-Control':'no-cache'});
    check(r.ok,'PRODUCTION_READ_FAILED');
    hashes[file]=canonical(await r.text());
    check(hashes[file]===canonical(read(base,file)),'PRODUCTION_WEB_DRIFT');
  }
  return hashes;
}
const repo='jesteban441-png/Gym-Voda';
let githubToken;
function githubSession(){
  if(!githubToken){
    const result=require('node:child_process').spawnSync('git',['-c','credential.interactive=false','credential','fill'],{
      input:'protocol=https\nhost=github.com\n\n',encoding:'utf8',windowsHide:true,timeout:15000,
      cwd:__dirname,env:{...process.env,GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'Never'}
    });
    const until=Number(result.stdout?.match(/^password_expiry_utc=(\d+)\r?$/m)?.[1])*1000;
    if(Number.isFinite(until)){
      check(until>Date.now(),'GITHUB_LOGIN_REQUIRED');
      if(until-Date.now()<604800000)console.warn('Renovar GitHub en Git Credential Manager antes de '+new Date(until).toISOString());
    }
    githubToken=result.status===0&&result.stdout.match(/^password=([^\r\n]+)/m)?.[1];
    check(githubToken,'GITHUB_LOGIN_REQUIRED');
  }
  return githubToken;
}
async function api(suffix){
  const r=await get('https://api.github.com/repos/'+repo+'/'+suffix,{Authorization:'Bearer '+githubSession()});
  check(r.status!==429&&r.headers.get('x-ratelimit-remaining')!=='0','GITHUB_RATE_LIMIT');
  check(r.status!==401&&r.status!==403,'GITHUB_PERMISSION_REQUIRED');
  check(r.ok,'GITHUB_UNAVAILABLE');return r.json();
}
function validateProtection(p){
  const rules=p.required_pull_request_reviews;
  check(rules&&p.enforce_admins?.enabled===true&&p.required_status_checks?.strict===true&&
    p.required_status_checks.checks?.some(c=>c.context==='verify'&&c.app_id===15368)&&
    p.allow_force_pushes?.enabled===false&&p.allow_deletions?.enabled===false&&
    !Object.values(rules.bypass_pull_request_allowances||{}).some(list=>list.length),'MAIN_UNPROTECTED');
}
async function protection(){validateProtection(await api('branches/main/protection'))}
function gate(plan,approval){
  check(plan.environment==='preview'&&/^codex\/[\w.-]+$/.test(plan.branch),'PRODUCTION_DISABLED');
  check(plan.tests===true&&plan.restore===true&&plan.testing===true,'CHECKS_FAILED');
  check(approval?.scope==='preview'&&approval.sha===plan.sha&&approval.base===plan.base&&
    approval.branch===plan.branch&&/^[0-9a-f]{40}$/.test(plan.sha)&&Number.isSafeInteger(approval.expires)&&approval.expires>Date.now(),'NOT_APPROVED');
  check(plan.head===plan.sha&&plan.main===plan.base,'REF_MOVED');
  return plan.sha+':refs/heads/'+plan.branch;
}
function publish(plan,approval){
  const ref=gate({...plan,head:git('rev-parse','HEAD').trim(),
    main:git('ls-remote','origin','refs/heads/main').split(/\s/)[0]},approval);
  try{git('push','origin',ref)}catch{
    let remote;
    try{remote=git('ls-remote','origin','refs/heads/'+plan.branch).split(/\s/)[0]}
    catch{throw Error('PUSH_UNKNOWN_STOP')}
    throw Error(remote===plan.sha?'PUSH_CONFIRMED_RESPONSE_LOST_STOP':'PUSH_FAILED_STOP');
  }
}
async function verify(sha,branch,previewToken){
  const query='?head_sha='+sha+'&event=push&branch='+encodeURIComponent(branch);
  const runs=(await api('actions/runs'+query)).workflow_runs;
  const run=runs.find(x=>x.path==='.github/workflows/vodafit.yml'&&x.head_sha===sha&&x.head_branch===branch&&x.head_repository?.full_name===repo);
  check(run?.status==='completed','CI_NOT_GREEN');
  check(run.conclusion==='success','CI_FAILED');
  const deployments=await api('deployments?sha='+sha);
  const preview=deployments.find(x=>x.sha===sha&&x.environment==='Preview'&&x.creator.login==='vercel[bot]');
  check(!deployments.some(x=>x.environment==='Production'),'UNEXPECTED_PRODUCTION');
  check(preview,'PREVIEW_REQUIRED');
  const [status]=await api('deployments/'+preview.id+'/statuses');
  check(!['failure','error','inactive'].includes(status?.state),'VERCEL_FAILED');
  check(status?.state==='success'&&status.creator.login==='vercel[bot]','PREVIEW_FAILED');
  const url=new URL(status.environment_url);
  check(/^https:\/\/gym-voda-[a-z0-9]+-mi-cartera1\.vercel\.app$/.test(url.origin),'PREVIEW_ORIGIN');
  async function asset(file){
    // Ask for the original build bytes, without Vercel's appended feedback script.
    const headers={'x-vercel-skip-toolbar':'1'};
    if(previewToken)headers['x-vercel-protection-bypass']=previewToken;
    const r=await fetch(url.origin+'/'+file,{headers,redirect:'manual',signal:AbortSignal.timeout(15000)});
    check(![301,302,303,307,308,401,403].includes(r.status),'VERCEL_AUTH_REQUIRED');
    return r;
  }
  const revision=await asset('revision.txt');
  check(revision.ok&&(await revision.text()).trim()===sha,'PREVIEW_PROTECTED_OR_STALE');
  const expected=await shell(f=>require('node:child_process').execFileSync('git',['show',sha+':'+f.replace(/^\.\//,'')],{cwd:__dirname+'/..',maxBuffer:16000000}));
  for(const [file,bytes] of [['index.html',expected.html],['sw.js',expected.sw]]){
    const r=await asset(file);
    check(r.ok&&digest((await r.text()).replace(/\r\n/g,'\n'))===digest(bytes.replace(/\r\n/g,'\n')),'PREVIEW_MISMATCH');
  }
  return {run:run.id,deployment:preview.id,origin:url.origin};
}
async function mergeProtected(plan){
  check(Number.isSafeInteger(plan.number)&&/^[a-f0-9]{40}$/.test(plan.head),'INVALID_PR');
  await protection();
  const pr=await api('pulls/'+plan.number);
  check(pr.base.sha===plan.base&&pr.head.sha===plan.head&&pr.base.ref==='main'&&
    pr.head.repo.full_name===repo&&pr.mergeable_state==='clean'&&!pr.auto_merge&&!pr.draft,'PR_MOVED');
  const r=await fetch('https://api.github.com/repos/'+repo+'/pulls/'+plan.number+'/merge',{
    method:'PUT',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+githubSession(),'Content-Type':'application/json'},
    body:JSON.stringify({sha:plan.head,merge_method:'merge'})});
  check(r.ok&&(await r.json()).merged===true,'MERGE_UNKNOWN_STOP');
}
module.exports={mergeProtected,gate,publish,verify,probe,protection,validateProtection,verifyStable,api,repo};
