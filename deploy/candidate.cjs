'use strict';
const path=require('node:path'),cp=require('node:child_process'),fs=require('node:fs');
const {git,read,migration,digest,requireOK:check}=require('./engine.cjs');
const {api,repo,verify,protection}=require('./integration.cjs');
const {validate}=require('./postmerge.cjs');
const sha=x=>/^[a-f0-9]{40}$/.test(x);
const list=(rev,...paths)=>git('ls-tree','-r','--name-only','-z',rev,...paths).split('\0').filter(Boolean);
function migrations(head){
  const paths=list(head,'supabase/migrations','supabase/checks');
  const items=paths.filter(f=>f.startsWith('supabase/migrations/')).map(f=>{
    const id=path.basename(f,'.sql'),test='supabase/checks/'+id+'.sql';
    check(f==='supabase/migrations/'+id+'.sql'&&paths.includes(test),'CHECK_REQUIRED');
    const item=migration(id,read(head,f),read(head,test));
    check(!item.sql.includes('\\')&&!item.check.includes('\\')&&!item.check.includes(';'),'UNSAFE_SQL');
    return item;
  });
  check(paths.length===items.length*2,'ORPHAN_CHECK');
  return items;
}
function packageAt(head,out){
  check(sha(head),'INVALID_HEAD');
  const files=list(head).filter(f=>/^(index\.html|sw\.js|manifest\.json|v\d+-[a-z0-9-]+\.js|[^/]+\.png|vendor\/.+|ejercicios\/.+)$/.test(f));
  const hashes={};
  if(out){
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'config.json'),'{"version":3}',{flag:'wx'});
  }
  function emit(name,data){
    hashes[name]=digest(data);
    if(out){
      const dest=path.join(out,'static',name);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.writeFileSync(dest,data,{flag:'wx'});
    }
  }
  for(const f of files){
    check(/^[a-zA-Z0-9_./-]+$/.test(f)&&!f.includes('..')&&
      /(?:\/LICENSE|\.(js|css|html|json|jpg|jpeg|png|webp|mp4|woff2|gif|map|ttf|txt))$/.test(f),'UNKNOWN_ASSET');
    const bytes=cp.execFileSync('git',['show',head+':'+f],{cwd:path.join(__dirname,'..'),maxBuffer:32000000});
    check(!bytes.includes('ittogcejkhonwnnjriot'),'TESTING_RUNTIME');
    if(f==='index.html')check(bytes.includes('const SUPABASE_URL = "https://wfuxtbxrjkjtdumgylrt.supabase.co"'),'TARGET');
    emit(f,bytes);
  }
  for(const asset of require('./engine.cjs').verifyShell(head)){
    check(Object.hasOwn(hashes,asset.split('?')[0].replace(/^\.\//,'')),'SHELL_ASSET_MISSING');
  }
  check(hashes['index.html']&&hashes['sw.js']&&hashes['manifest.json'],'INCOMPLETE_BUILD');
  emit('revision.txt',head+'\n');
  return {head,tree:git('rev-parse',head+'^{tree}').trim(),hashes,artifact:digest(JSON.stringify(hashes))};
}
function reviewFiles(base,head){
  check(/^https:\/\/github\.com\/jesteban441-png\/Gym-Voda(?:\.git)?$/i.test(git('remote','get-url','origin').trim()),'ORIGIN');
  git('merge-base','--is-ancestor',base,head);
  const config=JSON.parse(read(head,'vercel.json'));
  check(config.git?.deploymentEnabled?.main===false&&!git('diff','--name-only',base,head,'--',
    '.github','vercel.json','.vercelignore','deploy','v49-release.cjs'),'SEPARATE_INFRA_REVIEW');
  for(const f of git('diff','--name-only','--no-renames','-z',base,head).split('\0').filter(Boolean)){
    check(!/(^|\/)\.|\.local\.|backup|respaldo|credentials|\.(dump|backup|pem|key|log|tmp|pfx|zip)$/i.test(f),'PRIVATE_FILE');
    if(f.endsWith('.sql'))check(/^supabase\/(migrations|checks)\/\d{14}_[a-z][a-z0-9_]*\.sql$/.test(f),'UNKNOWN_SQL');
    if(git('ls-tree',head,'--',f)){
      check(/^100644 blob/.test(git('ls-tree',head,'--',f)),'NON_REGULAR');
      if(!/\.(jpg|jpeg|png|webp|mp4|woff2|gif)$/i.test(f))
        check(!/sb_secret_[\w-]{12}|postgres(?:ql)?:\/\/[^/\s]+:[^@\s]+@|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{20}/.test(read(head,f)),'SECRET');
    }
  }
}
async function discover(saved,token){
  await protection();
  const pulls=saved?[await api('pulls/'+saved.number)]:
    (await api('pulls?state=open&base=main&per_page=100')).filter(pr=>!pr.draft&&pr.head.repo?.full_name===repo&&/^codex\/[\w.-]+$/.test(pr.head.ref));
  check(pulls.length===1,'ONE_RELEASE_PR_REQUIRED');
  const pr=await api('pulls/'+pulls[0].number);
  const head=pr.head.sha,branch=pr.head.ref,base=pr.base.sha;
  check(sha(head)&&sha(base)&&pr.head.repo?.full_name===repo&&/^codex\/[\w.-]+$/.test(branch),'INVALID_PR');
  git('fetch','--no-tags','origin','main','refs/pull/'+pr.number+'/head');
  reviewFiles(base,head);
  const tree=git('rev-parse',head+'^{tree}').trim();
  const run=saved?await api('actions/runs/'+saved.run):
    (await api('actions/workflows/vodafit.yml/runs?event=pull_request&head_sha='+head)).workflow_runs[0];
  check(run,'PR_CHECK_REQUIRED');
  const job=(await api('actions/runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs')).jobs[0];
  check(job,'VERIFY_REQUIRED');
  const preview=await verify(head,branch,token);
  return {number:pr.number,head,base,branch,tree,run:run.id,attempt:run.run_attempt,job:job.id,preview};
}
async function checkGit(plan){
  await protection();
  const route='actions/runs/'+plan.run;
  const [pr,workflow,run,jobs,control]=await Promise.all(['pulls/'+plan.number,
    'actions/workflows/vodafit.yml',route,route+'/attempts/'+plan.attempt+'/jobs',
    'check-runs/'+plan.job].map(api));
  const merge=pr.merge_commit_sha;
  check(sha(merge),'MERGE_REQUIRED');
  validate({...plan,merge},{pr,workflow,run,jobs,control},!pr.merged);
  const main=git('ls-remote','origin','refs/heads/main').split(/\s/)[0];
  check(main===(pr.merged?merge:plan.base),'MAIN_CHANGED');
  git('fetch','--no-tags','origin',pr.merged?'main':'refs/pull/'+plan.number+'/merge');
  check(git('show','-s','--format=%P %T',merge).trim()===[plan.base,plan.head,plan.tree].join(' '),'MERGE_CHANGED');
  return {main,merge:pr.merged?merge:null};
}
module.exports={checkGit,discover,migrations,packageAt,reviewFiles};
