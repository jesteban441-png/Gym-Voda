'use strict';
const fs=require('node:fs'), path=require('node:path'), cp=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const stable='ab7bf426ffb80b79113c9ea3050916282cb107a1';
const digest=x=>createHash('sha256').update(x).digest('hex');
const requireOK=(ok,code)=>{if(!ok)throw Error(code)};
const git=(...args)=>cp.execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16000000,stdio:['ignore','pipe','pipe']});
const read=(sha,file)=>git('show',sha+':'+file);
const lines=s=>s.split('\0').filter(Boolean);
const hex=/^[a-f0-9]{64}$/;
function migration(id,sql,check){
  requireOK(/^\d{14}_[a-z][a-z0-9_]*$/.test(id)&&sql.trim()&&check.trim()&&
    !/^\s*\\/m.test(sql+'\n'+check),'INVALID_MIGRATION');
  return {id,sql,check,hash:digest(JSON.stringify([id,sql,check]))};
}
function verifyShell(sha){
  requireOK(/^[a-f0-9]{40}$/.test(sha),'INVALID_HEAD');
  const bytes=f=>cp.execFileSync('git',['show',sha+':'+f.replace(/^\.\//,'')],{cwd:root,maxBuffer:32000000});
  const html=bytes('index.html').toString(),sw=bytes('sw.js').toString();
  const sealed=require('../v49-release.cjs').seal(html,sw,bytes);
  requireOK(html===sealed.html&&sw===sealed.sw,'SHELL_DRIFT');
  for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(match[1].trim())new Function(match[1]);
  new Function(sw);
  return Object.keys(sealed.shell);
}
function inventory(){
  const head=git('rev-parse','HEAD').trim(),base=git('rev-parse','origin/main').trim();
  requireOK(/^https:\/\/github\.com\/jesteban441-png\/Gym-Voda(?:\.git)?$/i.test(git('remote','get-url','origin').trim()),'ORIGIN');
  requireOK(git('ls-remote','--exit-code','origin','refs/heads/main').split(/\s/)[0]===base,'REMOTE_CHANGED');
  git('merge-base','--is-ancestor',stable,base);
  git('merge-base','--is-ancestor',base,head);
  requireOK(git('branch','--show-current').trim()!=='main','MAIN_NOT_CANDIDATE');
  requireOK(!git('status','--porcelain','-uno').trim(),'TRACKED_CHANGES');
  const ignored=lines(git('ls-files','-o','--exclude-standard','-z'));
  const changed=lines(git('diff','--no-renames','--name-only','-z',base,head));
  const pkg=lines(git('ls-tree','-r','--name-only','-z',head)).filter(f=>
    /^(index\.html|sw\.js|manifest\.json|v48-(history|lifecycle|persistence|session|reconcile)\.js|[^/]+\.png|vendor\/.+|ejercicios\/.+)$/.test(f));
  requireOK(read(head,'.vercelignore').trim()===read(stable,'.vercelignore').trim()+
    '\n!/vercel.json\n!/v49-release.cjs\n!/deploy/\n/deploy/*\n!/deploy/preview.cjs','REVIEW_DEPLOY_FILTER');
  for(const f of changed){
    if(!['.github/workflows/vodafit.yml','.vercelignore'].includes(f))
      requireOK(!/(^|\/)\.|\.local\.|(?:backup|respaldo|credentials)|\.(dump|backup|pem|key|log|tmp|pfx|zip)$/i.test(f),'PRIVATE_FILE');
    if(f.endsWith('.sql'))requireOK(/^supabase\/(migrations|checks)\/\d{14}_[a-z][a-z0-9_]*\.sql$/.test(f),'UNKNOWN_SQL');
    if(pkg.includes(f))requireOK(/\.(js|css|html|json|jpg|jpeg|png|webp|mp4|woff2|gif)$/i.test(f),'UNKNOWN_ASSET');
    if(!/\.(jpg|jpeg|png|webp|mp4|woff2|gif)$/i.test(f)&&git('ls-tree',head,'--',f)){
      const content=read(head,f);
      requireOK(!/sb_secret_[\w-]{12}|postgres(?:ql)?:\/\/[^/\s]+:[^@\s]+@|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{20}/.test(content),'SECRET');
      if(pkg.includes(f))requireOK(!content.includes('ittogcejkhonwnnjriot'),'TESTING_RUNTIME');
    }
  }
  requireOK(/const SUPABASE_URL = "https:\/\/wfuxtbxrjkjtdumgylrt\.supabase\.co"/.test(read(head,'index.html')),'TARGET');
  requireOK(read(stable,'v49-release.cjs')===read(head,'v49-release.cjs'),'REVIEW_SEALER');
  verifyShell(head);
  const files=lines(git('ls-tree','-r','--name-only','-z',head,'supabase/migrations','supabase/checks'));
  const items=files.filter(f=>f.startsWith('supabase/migrations/')).map(f=>{
    const id=path.basename(f,'.sql'),check='supabase/checks/'+id+'.sql';
    requireOK(f==='supabase/migrations/'+id+'.sql'&&files.includes(check),'CHECK_MISSING');
    return migration(id,read(head,f),read(head,check));
  });
  requireOK(files.length===items.length*2,'ORPHAN_CHECK');
  const review=digest(JSON.stringify(['isolated-only',base,head,items.map(m=>[m.id,m.hash])]));
  return {head,base,changed,excluded:ignored.length,assets:pkg.length,items,review};
}
function pending(items,history){
  requireOK(history.length<=items.length,'HISTORY_AHEAD');
  items.forEach((m,i)=>{
    requireOK(!i||items[i-1].id<m.id,'ORDER');
    if(i<history.length)requireOK(history[i].id===m.id&&history[i].hash===m.hash,'DRIFT');
  });
  return items.slice(history.length);
}
function fingerprint(plan){
  requireOK(/^[a-f0-9]{40}$/.test(plan.head)&&/^[a-f0-9]{40}$/.test(plan.base)&&
    hex.test(plan.backup)&&plan.previousCheck?.trim()&&plan.items.every(m=>m.hash===migration(m.id,m.sql,m.check).hash),'INVALID_PLAN');
  return digest(JSON.stringify([plan.head,plan.base,plan.target,plan.backup,plan.previousCheck,
    plan.items.map(m=>migration(m.id,m.sql,m.check).hash)]));
}
// A grant is local to this process and consumed even on a rejected attempt.
function grant(reviewedHash){
  let used=false;
  return plan=>{
    requireOK(!used,'ALREADY_USED');used=true;
    requireOK(hex.test(reviewedHash)&&reviewedHash===fingerprint(plan),'NOT_APPROVED');
  };
}
function backup(db,dir){
  const file=path.join(dir,'VodaFit_'+new Date().toISOString().replace(/[:.]/g,'-')+'.dump');
  const tmp=file+'.partial';
  db.tool('pg_dump',['-Fc','--lock-wait-timeout=5s','-f',tmp]);
  const toc=db.tool('pg_restore',['--list',tmp]);
  for(const t of ['profiles','rutinas','entrenos','registros'])
    requireOK(toc.includes(' TABLE DATA public '+t+' '),'INCOMPLETE_BACKUP');
  db.tool('pg_restore',['--exit-on-error','--file=NUL',tmp]);
  fs.renameSync(tmp,file);
  return {file,hash:digest(fs.readFileSync(file))};
}
const historySQL="select coalesce(json_agg(h order by id),'[]') from vf_release.history h";
function history(db){
  requireOK(db.query("select to_regclass('vf_release.history') is not null")==='t','BASELINE_REQUIRED');
  return JSON.parse(db.query(historySQL));
}
// Lock, compare history, execute approved statements and assertions in one server statement.
// Dynamic EXECUTE inside DO rejects transaction control. SQL is reviewed, never sandboxed by regex.
function apply(db,plan,authorize,proof){
  requireOK(/^local:\d+\/vodafit_[a-z0-9_]+_test_[a-f0-9]{32}$/.test(db.target),'REMOTE_DISABLED');
  authorize(plan);
  requireOK(db.target===plan.target&&proof.target===db.target&&proof.base===plan.base&&proof.hash===plan.backup&&
    digest(fs.readFileSync(proof.file))===plan.backup,'RESTORE_REQUIRED');
  const before=history(db),todo=pending(plan.items,before);
  const statement=migrationBlock(plan,before,todo);
  return executeBlock(db,plan,before,todo,statement);
}
function migrationBlock(plan,before,todo,pre='true'){
  const tag=()=>'$x'+randomUUID().replaceAll('-','')+'$';
  const literal=s=>{const t=tag();return t+s+t};
  const verify=s=>"EXECUTE "+literal('select ('+s+')::boolean')+" INTO passed; IF passed IS NOT TRUE THEN RAISE EXCEPTION 'CHECK_FAILED'; END IF;\n";
  const block=tag();
  const statement='DO '+block+' DECLARE passed boolean; BEGIN\n'+
    "PERFORM set_config('lock_timeout','5s',true); LOCK TABLE vf_release.history IN EXCLUSIVE MODE;\n"+
    "IF ("+historySQL+")::jsonb <> "+literal(JSON.stringify(before))+"::jsonb THEN RAISE EXCEPTION 'HISTORY_CHANGED'; END IF;\n"+
    verify(pre)+todo.map(m=>'EXECUTE '+literal(m.sql)+';\n'+verify(m.check)+
      'INSERT INTO vf_release.history(id,hash,commit_sha) VALUES('+literal(m.id)+','+literal(m.hash)+','+literal(plan.head)+');\n').join('')+
    verify(plan.previousCheck)+'END '+block;
  return statement;
}
function executeBlock(db,plan,before,todo,statement){
  try{db.query(statement)}catch{
    let current;
    try{current=history(db)}catch{throw Error('COMMIT_UNKNOWN_STOP')}
    if(JSON.stringify(current)===JSON.stringify(before))throw Error('FAILED_UNCHANGED');
    if(current.length===plan.items.length&&todo.every((m,i)=>{
      const row=current[before.length+i];
      return row?.id===m.id&&row.hash===m.hash&&row.commit_sha===plan.head;
    }))throw Error('COMMITTED_RESPONSE_LOST_STOP');
    throw Error('HISTORY_CHANGED_STOP');
  }
  try{requireOK(!pending(plan.items,history(db)).length,'POSTCOMMIT_STOP')}
  catch{throw Error('POSTCOMMIT_VERIFICATION_FAILED_STOP')}
  return todo.length;
}
module.exports={verifyShell,migrationBlock,stable,read,git,inventory,backup,migration,history,pending,apply,grant,fingerprint,digest,requireOK};
