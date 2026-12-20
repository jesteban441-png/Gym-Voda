'use strict';
// No issuer in this repository. The Windows user's external activation
// permit is independent of the final interactive package approval.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const {git,stable,requireOK:check,digest,backup}=require('./engine.cjs');
const {adoption,live,production}=require('./preflight.cjs');
const {bundle,verifyCopy,verifyPublished}=require('./release.cjs');
const {api,protection,verifyStable,verify}=require('./integration.cjs');
const domain='gym-voda.vercel.app',scope='mi-cartera1',projectName='gym-voda';
function command(binary,args,cwd,env,input,code){
  const r=cp.spawnSync(binary,args,{cwd,env,input,encoding:'utf8',stdio:'pipe',windowsHide:true,timeout:360000,maxBuffer:16000000});
  check(r.status===0,code);
  return r.stdout.trim();
}
function postgres(password,dir){
  const root=path.join(process.env.LOCALAPPDATA,'VodaFit-pg-tools');
  const bin=path.join(root,fs.readdirSync(root).find(n=>/^17\.12-[a-f0-9]+$/.test(n)),'pgsql','bin');
  const clean=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
  const connection={...clean,PGHOST:'aws-0-us-west-2.pooler.supabase.com',PGPORT:'5432',
    PGDATABASE:'postgres',PGUSER:'postgres.'+production,PGSSLMODE:'verify-full',PGSSLROOTCERT:'system',
    PGCONNECT_TIMEOUT:'15',PGPASSWORD:password,PGCLIENTENCODING:'UTF8'};
  const tool=(name,args,input)=>command(path.join(bin,name+'.exe'),args,dir,
    name==='pg_restore'?clean:connection,input,'PG_OPERATION_FAILED');
  return {target:production,tool,install(sql){
    check(sql===adoption,'UNKNOWN_SQL');
    tool('psql',['-X','-q','-w','-v','ON_ERROR_STOP=1','-f','-'],sql);
  }};
}
function checkLink(dir,link){
  const folder=path.join(dir,'.vercel'),file=path.join(folder,'project.json');
  check([dir,folder,file].every(p=>!fs.lstatSync(p).isSymbolicLink())&&
    fs.readFileSync(file,'utf8')===link,'VERCEL_LINK_CHANGED');
}
function checkProject(project){
  check(project.id==='prj_mS7s3PQ83CWnhGOj2hCQYMbtSc0P'&&project.accountId==='team_B8GD30yNS4grXxgFHosK3iLs'&&
    project.name===projectName&&!project.rootDirectory&&!project.buildCommand&&!project.outputDirectory&&
    project.link?.productionBranch==='main'&&project.link.org==='jesteban441-png'&&project.link.repo==='Gym-Voda'&&
    project.link.deployHooks?.length===0,'VERCEL_PROJECT');
}
function vercel(dir){
  // Use an independently authenticated CLI. Never send the Preview secret to the CLI.
  const home=path.join(process.env.LOCALAPPDATA,'VodaFit-Actualizaciones','cli','node_modules','vercel');
  const cli=path.join(home,'dist','vc.js');
  check(fs.existsSync(cli)&&require(path.join(home,'package.json')).version==='69.6.0','VERCEL_CLI_REQUIRED');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(VERCEL_|VF_|PG|NODE_OPTIONS)/i.test(k)));
  const call=(...args)=>command(process.execPath,[cli,...args,'--scope',scope],dir,env,null,'VERCEL_SESSION_OR_COMMAND_FAILED');
  const get=route=>JSON.parse(call('api',route,'--raw'));
  const project=get('/v9/projects/'+projectName);
  checkProject(project);
  fs.mkdirSync(path.join(dir,'.vercel'));
  const link=JSON.stringify({orgId:project.accountId,projectId:project.id});
  fs.writeFileSync(path.join(dir,'.vercel','project.json'),link,{flag:'wx'});
  const deployments=new Map();
  function inspect(host){
    const d=get('/v13/deployments/'+host);
    check(d.projectId===project.id&&d.target==='production'&&d.readyState==='READY'&&
      /^gym-voda-[a-z0-9]+-mi-cartera1\.vercel\.app$/.test(d.url),'VERCEL_TARGET');
    check(/^dpl_[a-zA-Z0-9]+$/.test(d.id)&&(!deployments.has(d.url)||deployments.get(d.url)===d.id),'DEPLOYMENT_CHANGED');
    if(!deployments.size)check(host===domain&&d.id==='dpl_J8oNBMdi5VpxHzF5wLdejwvANi1K'&&d.meta?.githubCommitSha===stable,'STABLE_CHANGED');
    deployments.set(d.url,d.id);
    return d.url;
  }
  function current(){
    checkLink(dir,link);
    checkProject(get('/v9/projects/'+projectName));
    return inspect(domain);
  }
  return {project:project.id,current,
    upload(build,previous){
      check(current()===previous,'DOMAIN_MOVED');
      checkOutput(path.join(dir,'.vercel','output'),build);
      checkLink(dir,link);
      const url=new URL(call('deploy','--prebuilt','--prod','--skip-domain','--yes'));
      check(url.protocol==='https:'&&/^gym-voda-[a-z0-9]+-mi-cartera1\.vercel\.app$/.test(url.host)&&
        inspect(url.host)===url.host,'UNEXPECTED_UPLOAD');
      return url.host;
    },
    async verify(build,host){
      if(host===domain)return verifyPublished(build);
      check(inspect(host)===host,'UNEXPECTED_UPLOAD');
      for(const file of Object.keys(build.hashes)){
        const bytes=commandBytes(cli,['curl','/'+file,'--deployment','https://'+host,'--scope',scope,'--','--fail','--silent'],dir,env);
        check(digest(bytes)===build.hashes[file],'STAGED_MISMATCH');
      }
    },
    promote(host,previous){
      check(deployments.has(host)&&inspect(host)===host&&current()===previous,'UNEXPECTED_UPLOAD');
      checkLink(dir,link);
      call('promote',deployments.get(host),'--yes');
    }};
}
function checkOutput(output,build){
  check(!fs.lstatSync(output).isSymbolicLink()&&digest(JSON.stringify(build.hashes))===build.artifact&&
    fs.readFileSync(path.join(output,'config.json'),'utf8')==='{"version":3}','BUILD_CHANGED');
  const files=fs.readdirSync(output,{recursive:true,withFileTypes:true});
  check(!files.some(f=>f.isSymbolicLink())&&files.filter(f=>f.isFile()).length===Object.keys(build.hashes).length+1&&
    Object.entries(build.hashes).every(([f,h])=>digest(fs.readFileSync(path.join(output,'static',f)))===h),'BUILD_CHANGED');
}
function commandBytes(cli,args,cwd,env){
  const r=cp.spawnSync(process.execPath,[cli,...args],{cwd,env,stdio:'pipe',timeout:60000,maxBuffer:32000000,windowsHide:true});
  check(r.status===0,'STAGED_UNAVAILABLE');return r.stdout;
}
async function mergedCandidate(keys){
  await protection();
  const pr=await api('pulls/3');
  check(pr.merged===true&&pr.base.ref==='main'&&pr.head.ref==='codex/v51.5'&&
    pr.head.repo.full_name==='jesteban441-png/Gym-Voda'&&pr.base.repo.full_name===pr.head.repo.full_name,'PR_REQUIRED');
  const sha=pr.merge_commit_sha,head=pr.head.sha;
  check(/^[a-f0-9]{40}$/.test(sha)&&git('ls-remote','origin','refs/heads/main').split(/\s/)[0]===sha&&
    git('rev-parse','HEAD').trim()===sha&&!git('status','--porcelain','-uno').trim(),'MAIN_MOVED');
  const parents=git('show','-s','--format=%P',sha).trim().split(' ');
  const tree=git('rev-parse',sha+'^{tree}').trim();
  check(parents.join(' ')===stable+' '+head&&tree===git('rev-parse',head+'^{tree}').trim()&&
    !git('ls-tree','-r',sha,'supabase/migrations','supabase/checks'),'UNREVIEWED_CHANGE');
  const [run]=(await api('actions/workflows/vodafit.yml/runs?event=pull_request&head_sha='+head)).workflow_runs;
  check(run?.head_sha===head&&run.status==='completed'&&run.conclusion==='success'&&
    run.pull_requests.some(p=>p.number===3&&p.base.sha===stable&&p.head.sha===head),'PR_CHECK_REQUIRED');
  await verify(head,pr.head.ref,keys.preview);
  await verifyStable(stable);
  return {merged:{sha,parents,tree},pr:{number:3,head,base:stable,draft:false,run:run.id}};
}
function consumePermit(root,permit,head,merge){
  check(permit?.scope==='activate-pr-3'&&permit.project===production&&permit.domain===domain&&
    permit.base===stable&&permit.head===head&&permit.merge===merge&&
    /^[a-f0-9]{40}$/.test(head)&&/^[a-f0-9]{40}$/.test(merge)&&permit.sqlHash===digest(adoption)&&
    Number.isSafeInteger(permit.expires)&&permit.expires>Date.now()&&permit.expires<=Date.now()+3600000,
    'PRODUCTION_DISABLED');
  const id=digest(JSON.stringify([permit.scope,head,merge,permit.sqlHash,permit.expires]));
  fs.writeFileSync(path.join(root,id+'.activation-used'),JSON.stringify(permit),{flag:'wx',flush:true});
}
async function launch(){
  const root=path.join(os.homedir(),'VodaFit-Actualizaciones');
  const file=path.join(root,'aprobaciones','activation-3.dpapi');
  check(process.platform==='win32'&&fs.existsSync(file),'PRODUCTION_DISABLED');
  check(!fs.existsSync(path.join(root,'unresolved.json'))&&!fs.existsSync(path.join(root,'integracion.lock')),
    'RECONCILIATION_REQUIRED');
  const merge=git('rev-parse','HEAD').trim();
  const [base,head,...other]=git('show','-s','--format=%P',merge).trim().split(' ');
  check(base===stable&&head&&!other.length&&!git('status','--porcelain','-uno').trim(),'MERGE_CHANGED');
  const permit=JSON.parse(command(path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe'),
    ['-NoProfile','-Command',"[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes('activation-3.dpapi'),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))"],
    path.dirname(file),process.env,null,'PRODUCTION_DISABLED'));
  consumePermit(root,permit,head,merge);
  const dir=fs.mkdtempSync(path.join(root,'release-'));
  const web=path.join(dir,'web');
  fs.mkdirSync(web);
  const output=path.join(web,'.vercel','output');
  const keys=require('./run.cjs').access();
  keys.production=require('./run.cjs').productionRead();
  const vc=vercel(web);
  const prompt=(mode,data)=>command(path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe'),
    ['-NoProfile','-File',path.join(__dirname,'confirm.ps1'),mode],dir,process.env,JSON.stringify(data),'CANCELLED');
  let db,copy,start;
  return require('./execute.cjs').cycle({...vc,
    async candidate(){
      const c=await mergedCandidate(keys);
      check(c.merged.sha===merge&&c.pr.head===head&&permit.expires>Date.now(),'PERMIT_CHANGED');
      return {...c,project:vc.project,build:bundle(c.merged.sha,output)};
    },
    schema:()=>live(keys,[]),
    backup(){
      db=postgres(prompt('password',{}),dir);
      start=Date.now();copy=backup(db,dir);
      return verifyCopy(db,copy.file,start);
    },
    restore:hash=>require('./trial.cjs').trial(copy.file,hash,dir),
    async recheck(plan){
      check(permit.expires>Date.now(),'EXPIRED');
      check(verifyCopy(db,copy.file,start)===plan.backup,'DUMP_CHANGED');
      const c=await mergedCandidate(keys);
      check(c.pr.run===plan.pr.run&&c.merged.sha===plan.merged.sha,'REF_MOVED');
      checkOutput(output,plan.build);
      return true;
    },
    install:sql=>db.install(sql)
  },root,data=>prompt('authorize',data));
}
module.exports={launch,checkOutput,checkLink,checkProject,consumePermit};
