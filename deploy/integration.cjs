'use strict';
const {get,check,probe,shell}=require('./preview.cjs');
const {git,read,digest}=require('./engine.cjs');
const repo='jesteban441-png/Gym-Voda';
async function api(suffix){
  const r=await get('https://api.github.com/repos/'+repo+'/'+suffix);
  check(r.ok,'GITHUB_UNAVAILABLE');return r.json();
}
function gate(plan,approval){
  check(plan.environment==='preview'&&/^codex\/[\w.-]+$/.test(plan.branch),'PRODUCTION_DISABLED');
  check(plan.tests===true&&plan.restore===true&&plan.testing===true,'CHECKS_FAILED');
  check(approval?.scope==='preview'&&approval.sha===plan.sha&&approval.base===plan.base&&
    approval.branch===plan.branch&&/^[0-9a-f]{40}$/.test(plan.sha)&&approval.expires>Date.now(),'NOT_APPROVED');
  check(plan.head===plan.sha&&plan.main===plan.base,'REF_MOVED');
  return plan.sha+':refs/heads/'+plan.branch;
}
function publish(plan,approval){
  const ref=gate({...plan,head:git('rev-parse','HEAD').trim(),
    main:git('ls-remote','origin','refs/heads/main').split(/\s/)[0]},approval);
  git('push','origin',ref);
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
  check(/^https:\/\/gym-voda-[a-z0-9-]+-mi-cartera1\.vercel\.app$/.test(url.origin),'PREVIEW_ORIGIN');
  async function asset(file){
    const headers=previewToken?{'x-vercel-protection-bypass':previewToken}:{};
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
module.exports={gate,publish,verify,probe};
