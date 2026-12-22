'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {digest,git,requireOK:check}=require('./engine.cjs');
const {checkProject,checkLink,checkOutput}=require('./operations.cjs');
const {commandError,verifyResponse}=require('./update.cjs');
const {packageAt}=require('./candidate.cjs');
const {get}=require('./preview.cjs');
const domain='gym-voda.vercel.app',scope='mi-cartera1';
function hosting(dir){
  const home=path.join(process.env.LOCALAPPDATA,'VodaFit-Actualizaciones/cli/node_modules/vercel');
  const cli=path.join(home,'dist/vc.js');
  check(require(path.join(home,'package.json')).version==='69.6.0','VERCEL_CLI_REQUIRED');
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(VERCEL_|VF_|PG|NODE_OPTIONS)/i.test(k)));
  const web=fs.mkdtempSync(path.join(dir,'web-')),out=path.join(web,'.vercel/output');
  function call(args,options=[]){
    const r=cp.spawnSync(process.execPath,[cli,...args,'--scope',scope,...options],
      {cwd:web,env,stdio:'pipe',windowsHide:true,timeout:360000,maxBuffer:32000000});
    if(r.status!==0){
      const error=commandError('VERCEL_COMMAND_FAILED',r);
      error.safeDiagnostic.tool='vercel '+args[0];
      throw error;
    }
    return r.stdout;
  }
  const api=route=>JSON.parse(call(['api',route,'--raw']).toString());
  function project(){
    const p=api('/v9/projects/gym-voda');checkProject(p);
    const d=api('/v9/projects/gym-voda/domains');
    check(!d.pagination?.next&&d.domains.length===1&&d.domains[0].name===domain&&
      !d.domains[0].redirect&&!d.domains[0].gitBranch,'DOMAIN_CHANGED');
    return p;
  }
  const p=project(),link=JSON.stringify({orgId:p.accountId,projectId:p.id});
  fs.mkdirSync(path.join(web,'.vercel'));
  fs.writeFileSync(path.join(web,'.vercel/project.json'),link,{flag:'wx'});
  function inspect(id){
    const d=api('/v13/deployments/'+id);
    check(d.projectId===p.id&&d.readyState==='READY'&&d.target==='production'&&
      /^dpl_[a-zA-Z0-9]+$/.test(d.id)&&/^gym-voda-[a-z0-9]+-mi-cartera1\.vercel\.app$/.test(d.url)&&
      (id===domain||d.id===id),'VERCEL_TARGET');
    return d;
  }
  function authenticated(host,file){
    return call(['curl','/'+file,'--deployment','https://'+host],['--','--fail','--silent']);
  }
  async function readStaged(url,file){
    return new Promise((resolve,reject)=>cp.execFile(process.execPath,
      [cli,'curl','/'+file,'--deployment','https://'+url,'--scope',scope,'--','--fail','--silent'],
      {cwd:web,env,encoding:'buffer',timeout:60000,maxBuffer:32000000,windowsHide:true},
      (err,data,stderr)=>err?reject(commandError('STAGED_UNAVAILABLE',{stderr,status:err.code})):resolve(data)));
  }
  function inventory(id,build){
    const remaining=new Set(['config.json',...Object.keys(build.hashes).map(f=>'static/'+f)]);
    function walk(nodes,dir=''){
      for(const n of nodes){
        const name=dir+n.name;
        if(n.type==='directory'){walk(n.children,name+'/');continue}
        const rel=name.slice('src/.vercel/output/'.length);
        check(n.type==='file'&&name==='src/.vercel/output/'+rel&&remaining.delete(rel)&&
          n.uid===require('node:crypto').createHash('sha1').update(fs.readFileSync(path.join(out,rel))).digest('hex'),'REMOTE_INVENTORY');
      }
    }
    walk(api('/v6/deployments/'+id+'/files'));
    check(!remaining.size,'REMOTE_INCOMPLETE');
  }
  let build,stable;
  return {
    async audit(revision,id){
      check(inspect(domain).id===id,'DOMAIN_CHANGED');
      build=packageAt(revision,out);
      checkOutput(out,build);
      return this.verify(id,true);
    },
    async discover(candidate,saved){
      build=packageAt(candidate.head,out);
      const active=inspect(domain);
      const previous=saved?.previous||active.id;
      const revision=saved?.revision||(await (await get('https://'+domain+'/revision.txt',{'Cache-Control':'no-cache'})).text()).trim();
      check(/^[a-f0-9]{40}$/.test(revision),'STABLE_REQUIRED');
      git('merge-base','--is-ancestor',revision,candidate.base);
      stable=packageAt(revision);
      check(JSON.stringify({...stable.hashes,'revision.txt':null})===
        JSON.stringify({...packageAt(candidate.base).hashes,'revision.txt':null}),'UNRELEASED_BASE');
      return {previous,revision,domain,project:p.id,team:p.accountId,artifact:build.artifact,assets:Object.keys(build.hashes).length};
    },
    inspect(plan,id){
      checkLink(web,link);checkOutput(out,build);project();
      const active=inspect(domain).id;
      const rows=api('/v6/deployments?projectId='+p.id+'&target=production&meta-vfRelease='+id+'&limit=100');
      const matches=rows.deployments.filter(d=>d.meta?.vfRelease===id);
      check(matches.length<=1&&!rows.pagination?.next,'AMBIGUOUS_DEPLOYMENT');
      const deployment=matches[0]?.uid;
      if(deployment){
        const d=inspect(deployment);
        check(d.meta.vfRelease===id&&d.meta.vfHead===plan.head&&d.meta.vfArtifact===plan.artifact,'DEPLOYMENT_CHANGED');
        inventory(deployment,build);
      }
      return {active,deployment};
    },
    upload(plan,id){
      checkOutput(out,build);checkLink(web,link);
      check(inspect(domain).id===plan.previous,'DOMAIN_MOVED');
      // Re-read by immutable metadata even if stdout is empty or not a URL.
      call(['deploy','--prebuilt','--prod','--skip-domain','--yes','--meta','vfRelease='+id,
        '--meta','vfHead='+plan.head,'--meta','vfArtifact='+plan.artifact]);
    },
    async verify(id,live,previous=false){
      const d=inspect(id),pkg=previous?stable:build;
      if(!previous)inventory(id,pkg);
      if(live)check(inspect(domain).id===id,'DOMAIN_MOVED');
      const privateFiles=[];
      const entries=Object.entries(pkg.hashes);
      let index=0;
      async function worker(){
        while(index<entries.length){
          const [f,h]=entries[index++];
          if(!live){check(digest(await readStaged(d.url,f))===h,'STAGED_MISMATCH');continue}
          const res=await get('https://'+domain+'/'+f,{'Cache-Control':'no-cache'});
          const bytes=Buffer.from(await res.arrayBuffer());
          if(res.status===403)check(!['sw.js','index.html','manifest.json'].some(key=>
            require('./engine.cjs').read(pkg.head,key).includes(path.basename(f))),'PUBLIC_DEPENDENCY');
          const proof=res.status===403&&f==='vendor/jspdf-2.5.1/jspdf.umd.min.js.map'?authenticated(d.url,f):null;
          if(verifyResponse(pkg,f,res.status,bytes,proof)==='PRIVATE_MAP'){
            check(digest(authenticated(domain,f))===h,'MAP_INTEGRITY');privateFiles.push(f);
          }
        }
      }
      await Promise.all(Array.from({length:4},worker));
      if(live){
        const home=await get('https://'+domain+'/',{'Cache-Control':'no-cache'});
        check(home.ok&&digest(Buffer.from(await home.arrayBuffer()))===pkg.hashes['index.html']&&
          inspect(domain).id===id,'DOMAIN_MISMATCH');
      }
      return {files:entries.length,privateFiles,artifact:pkg.artifact};
    },
    promote(id,previous){
      checkLink(web,link);project();inventory(id,build);
      check(inspect(id).id===id&&inspect(domain).id===previous,'DOMAIN_MOVED');
      call(['promote',id,'--yes']);
    }
  };
}
module.exports={hosting};
