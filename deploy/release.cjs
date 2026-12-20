'use strict';
// Preparation only. No network writes, merge, restore or production grant issuer.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {stable,git,read,digest,requireOK:check}=require('./engine.cjs');
const {api,repo,protection}=require('./integration.cjs');
const {production,adoption,expected}=require('./preflight.cjs');
const target='gym-voda.vercel.app';
const sha=/^[0-9a-f]{40}$/;
function checkPR(pr,run,head,branch){
  check(pr?.state==='open'&&!pr.auto_merge&&pr.head.repo.full_name===repo&&pr.base.repo.full_name===repo&&
    pr.head.sha===head&&pr.head.ref===branch&&pr.base.ref==='main'&&pr.base.sha===stable&&
    pr.mergeable===true&&sha.test(pr.merge_commit_sha),'PR_MISMATCH');
  check(run?.event==='pull_request'&&run.head_sha===head&&run.head_repository?.full_name===repo&&
    run.path==='.github/workflows/vodafit.yml'&&run.status==='completed'&&run.conclusion==='success'&&
    run.pull_requests.some(p=>p.number===pr.number&&p.base.sha===stable&&p.head.sha===head),'PR_CHECK_REQUIRED');
  return {number:pr.number,head,base:stable,run:run.id,draft:pr.draft};
}
async function pull(head,branch){
  await protection();
  const list=await api('pulls?state=open&base=main&head='+encodeURIComponent('jesteban441-png:'+branch));
  check(list.length===1,'PR_REQUIRED');
  const pr=await api('pulls/'+list[0].number);
  const runs=await api('actions/workflows/vodafit.yml/runs?event=pull_request&head_sha='+head);
  return checkPR(pr,runs.workflow_runs[0],head,branch);
}
// First activation only: runtime must remain byte-identical to the stable tree.
function bundle(head,out){
  check(sha.test(head),'INVALID_HEAD');
  const config=JSON.parse(read(head,'vercel.json'));
  check(JSON.stringify(config.git)===JSON.stringify({deploymentEnabled:{main:false}})&&config.buildCommand==='node deploy/preview.cjs'&&
    config.outputDirectory==='vf-preview'&&Object.keys(config).length===3,'AUTO_DEPLOY_RISK');
  const files=git('ls-tree','-r','--name-only','-z',stable).split('\0').filter(f=>
    /^(index\.html|sw\.js|manifest\.json|v48-(history|lifecycle|persistence|session|reconcile)\.js|[^/]+\.png|vendor\/.+|ejercicios\/.+)$/.test(f));
  check(!git('diff','--name-only',stable,head,'--',...files),'RUNTIME_CHANGED');
  const hashes={};
  function emit(file,data){
    hashes[file]=digest(data);
    if(out){
      const dest=path.join(out,'static',file);
      fs.mkdirSync(path.dirname(dest),{recursive:true});
      fs.writeFileSync(dest,data,{flag:'wx'});
    }
  }
  if(out){
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out,'config.json'),JSON.stringify({version:3}),{flag:'wx'});
  }
  for(const file of files){
    const bytes=cp.execFileSync('git',['show',head+':'+file],{cwd:path.join(__dirname,'..'),maxBuffer:32000000});
    emit(file,bytes);
  }
  emit('revision.txt',head+'\n');
  return {head,tree:git('rev-parse',head+'^{tree}').trim(),artifact:digest(JSON.stringify(hashes)),hashes};
}
function verifyCopy(db,file,started){
  check(db.target===production&&Number.isSafeInteger(started)&&started<=Date.now()&&
    Date.now()-started<3600000&&fs.statSync(file).mtimeMs>=started,'FRESH_BACKUP_REQUIRED');
  const toc=db.tool('pg_restore',['--list',file]);
  for(const name of ['profiles','rutinas','entrenos','registros','peso_corporal','sesiones_v48_control','sesiones_planes'])
    check(toc.includes(' TABLE DATA public '+name+' '),'INCOMPLETE_BACKUP');
  check(toc.includes(' TABLE DATA auth users '),'INCOMPLETE_BACKUP');
  db.tool('pg_restore',['--exit-on-error','--file=NUL',file]);
  return digest(fs.readFileSync(file));
}
// A digest is a review challenge, never a credential or an authorization.
function challenge({pr,merged,build,schema,backup,restored,expires}){
  check(build.hashes&&digest(JSON.stringify(build.hashes))===build.artifact&&
    build.hashes['revision.txt']===digest(merged.sha+'\n'),'INVALID_ARTIFACT');
  check(pr?.draft===false&&pr.base===stable&&sha.test(pr.head)&&pr.run&&pr.number,'PR_REQUIRED');
  check(merged.parents.length===2&&merged.parents[0]===stable&&merged.parents[1]===pr.head&&
    merged.tree===build.tree&&merged.sha===build.head&&sha.test(merged.sha)&&
    git('rev-parse',pr.head+'^{tree}').trim()===build.tree&&
    git('show','-s','--format=%P %T',merged.sha).trim()===[stable,pr.head,build.tree].join(' '),'MERGE_CHANGED');
  check(schema.base===stable&&schema.extended===expected&&schema.signature===require('./history.cjs').stableSignature&&
    schema.adopt===true&&schema.sqlHash===digest(adoption),'SCHEMA_DRIFT');
  check(/^[a-f0-9]{64}$/.test(backup)&&restored===backup,'RESTORE_REQUIRED');
  check(Number.isSafeInteger(expires)&&expires>Date.now()&&expires<=Date.now()+600000,'EXPIRED');
  return digest(JSON.stringify(['production',repo,target,production,pr.number,pr.run,stable,pr.head,
    merged.sha,build.tree,build.artifact,schema.signature,schema.extended,schema.sqlHash,backup,expires]));
}
async function verifyPublished(build){
  check(sha.test(build.head)&&digest(JSON.stringify(build.hashes))===build.artifact,'INVALID_ARTIFACT');
  for(const file of Object.keys(build.hashes)){
    const r=await require('./preview.cjs').get('https://'+target+'/'+file,{'Cache-Control':'no-cache'});
    check(r.ok&&digest(Buffer.from(await r.arrayBuffer()))===build.hashes[file],'DEPLOY_MISMATCH_STOP');
  }
}
module.exports={bundle,pull,checkPR,verifyCopy,challenge,verifyPublished};
