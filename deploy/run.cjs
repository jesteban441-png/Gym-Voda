'use strict';
// Consume optional process-only credentials before launching Git, tests or PostgreSQL.
const testingToken=process.env.VF_TESTING_READ_TOKEN;
const previewToken=process.env.VF_PREVIEW_AUTOMATION;
delete process.env.VF_PRODUCTION_READ_TOKEN;
delete process.env.VF_TESTING_READ_TOKEN;
delete process.env.VF_PREVIEW_AUTOMATION;
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {inventory,requireOK,pending,history,apply,grant,fingerprint}=require('./engine.cjs');
const profile=require('./baseline.cjs');
const {git}=require('./engine.cjs');
const {probe,publish,verify,protection,verifyStable}=require('./integration.cjs');
const cp=require('node:child_process');
const {isolated,restoreTest,legacy,previousCheck}=require('./rehearsal.cjs');
const root=path.join(os.homedir(),'VodaFit-Actualizaciones');
function productionRead(){
  const exe=path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe');
  const r=cp.spawnSync(exe,['-NoProfile','-File',path.join(__dirname,'access.ps1'),'read-production'],
    {encoding:'utf8',windowsHide:true,timeout:15000,stdio:'pipe'});
  requireOK(r.status===0,'PRODUCTION_READ_AUTH_REQUIRED');
  const value=JSON.parse(r.stdout);
  requireOK(value.project===require('./preflight.cjs').production&&/^sbp_[\w-]{15,}$/.test(value.production),'PRODUCTION_READ_AUTH_REQUIRED');
  return value.production;
}
function access(){
  if(testingToken&&previewToken)return {testing:testingToken,preview:previewToken};
  const exe=path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe');
  requireOK(fs.existsSync(exe),'POWERSHELL_7_REQUIRED');
  const args=['-NoProfile','-File',path.join(__dirname,'access.ps1')];
  const read=()=>cp.spawnSync(exe,[...args,'read'],{encoding:'utf8',windowsHide:true,timeout:15000});
  let result=read();
  if((result.status===2&&process.stdin.isTTY)||process.argv.includes('--configure')){
    requireOK(cp.spawnSync(exe,[...args,'configure'],{windowsHide:false}).status===0,'SETUP_CANCELLED');
    result=read();
  }
  requireOK(result.status===0,'SETUP_REQUIRED');
  const stored=JSON.parse(result.stdout);
  return {testing:testingToken||stored.testing,preview:previewToken||stored.preview};
}
function locked(folder,fn){
  fs.mkdirSync(folder,{recursive:true});
  const lock=path.join(folder,'motor.lock');
  const fd=fs.openSync(lock,'wx');
  try{fs.writeFileSync(fd,String(process.pid));return fn()}
  finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
// Issued outside Git by the review step. A rehearsal receipt cannot authorize production.
function consumeReview(folder,review,out){
  const receipt=path.join(folder,'aprobaciones',review+'.json');
  requireOK(fs.existsSync(receipt),'SQL_REVIEW_REQUIRED');
  const used=path.join(out,'aprobacion-consumida.json');
  fs.renameSync(receipt,used);
  const entry=JSON.parse(fs.readFileSync(used,'utf8'));
  requireOK(entry.scope==='isolated-only'&&entry.review===review&&
    Number.isSafeInteger(entry.expires)&&entry.expires>Date.now(),'INVALID_REVIEW');
}
async function main(){
  requireOK(process.argv.slice(2).every(a=>['--configure','--prepare'].includes(a)),'PRODUCTION_DISABLED');
  const lock=path.join(root,'integracion.lock');
  fs.mkdirSync(root,{recursive:true});
  const fd=fs.openSync(lock,'wx');
  try{
    const id=randomUUID(),out=path.join(root,'ensayos',id);
    fs.mkdirSync(out,{recursive:true});
    const report={id,mode:'TESTING_PREVIEW',productionAllowed:false,steps:[]};
    function log(step){
      report.steps.push({time:new Date().toISOString(),step});
      fs.appendFileSync(path.join(root,'historial.jsonl'),JSON.stringify({id,...report.steps.at(-1)})+'\n');
      fs.writeFileSync(path.join(out,'informe.json'),JSON.stringify(report,null,2));
      console.log(step);
    }
    try{
      log('Ensayo aislado. Produccion deshabilitada.');
      const {head,base,changed,excluded,assets,items,review}=inventory();
      Object.assign(report,{head,base,changed,excluded,assets,review,migrations:items.map(({id,hash})=>({id,hash}))});
      log('Integridad OK | '+head+' | archivos locales excluidos: '+excluded);
      requireOK(base===profile.base,'PREVIOUS_PROFILE_REQUIRED');
      await protection();
      report.stableWeb=await verifyStable(base);
      log('GitHub autenticado. PR y verify obligatorios incluso para administradores.');
      isolated((db,create)=>{
        log('PostgreSQL aislado listo. Creando y restaurando respaldo sintetico.');
        const {clone,proof}=restoreTest(db,create,out);
        report.backup=proof.hash;
        const old=legacy(db);
        requireOK(old&&legacy(clone)===old,'LEGACY_RPC');
        log('Restauracion y lectura con contrato anterior correctas.');
        report.pending=pending(items,history(clone)).map(m=>m.id);
        log('Pendientes sobre la base de ensayo: '+report.pending.length);
        if(report.pending.length){
          consumeReview(root,review,out);
          requireOK(inventory().review===review,'CHANGED_HEAD');
          const plan={head,base,items,target:clone.target,backup:proof.hash,previousCheck};
          log('Migrando solo el clon restaurado.');
          report.applied=apply(clone,plan,grant(fingerprint(plan)),proof);
          requireOK(legacy(clone)===old,'PREVIOUS_CLIENT_INCOMPATIBLE');
          log('Historial, verificaciones SQL y lectura de sesion anterior OK.');
        }
        requireOK(inventory().review===review,'CHANGED_HEAD');
      });
      log('Ensayo aislado OK. Verificando Testing y controles locales.');
      await probe();
      const keys=access();
      report.history=await require('./history.cjs').testingHistory(items,keys.testing);
      log('Historial remoto: '+report.history.status);
      requireOK(report.history.status==='verified','TESTING_LOGIN_REQUIRED');
      requireOK(!report.history.pending?.length,'REMOTE_MIGRATIONS_PENDING');
      if(process.argv.includes('--prepare')){
        report.schema=await require('./preflight.cjs').live({testing:keys.testing,production:productionRead()},items);
        log('Esquemas en vivo verificados. Sin escritura.');
      }
      report.testing='auth-and-anonymous-denial';
      for(const name of ['deploy/integration-test','tests-v513-confirmation','tests-v514-start','tests-v514-generator','tests-v514-editor']){
        cp.execFileSync(process.execPath,[name+'.cjs'],{cwd:path.join(__dirname,'..'),stdio:'pipe',timeout:60000});
      }
      const branch=git('branch','--show-current').trim();
      requireOK(/^codex\/[\w.-]+$/.test(branch)&&inventory().review===review,'CHANGED_HEAD');
      const remote=()=>git('ls-remote','origin','refs/heads/'+branch).split(/\s/)[0];
      if(remote()!==head){
        requireOK(!process.argv.includes('--prepare'),'PUSH_SEPARATELY');
        const ticket=path.join(root,'aprobaciones',head+'.preview.json');
        requireOK(fs.existsSync(ticket),'PREVIEW_APPROVAL_REQUIRED');
        const used=path.join(out,'preview.json');
        fs.renameSync(ticket,used);
        const approval=JSON.parse(fs.readFileSync(used,'utf8'));
        await protection();
        report.phase='PUSH_REQUESTED';
        log('Autorizacion de Preview consumida para '+head);
        publish({sha:head,base,branch,environment:'preview',restore:true,testing:true,tests:true},approval);
      }
      report.phase='REMOTE_BRANCH_PENDING_VERIFICATION';
      log('Comprobando GitHub Actions y Vercel Preview.');
      for(let retry=0;;retry++){
        try{report.preview=await verify(head,branch,keys.preview);break}
        catch(e){
          if(retry>=12||!['CI_NOT_GREEN','PREVIEW_REQUIRED','PREVIEW_FAILED'].includes(e.message))throw e;
          await new Promise(resolve=>setTimeout(resolve,10000));
        }
      }
      requireOK(remote()===head&&inventory().review===review,'CHANGED_HEAD');
      await protection();
      await verifyStable(base);
      report.phase='PREVIEW_VERIFIED';
      if(process.argv.includes('--prepare')){
        const release=require('./release.cjs');
        report.pr=await release.pull(head,branch);
        report.bundle=release.bundle(head);
        log('PR y paquete revisados. Sin autorizacion de produccion.');
      }
      log('Preview verificada. Produccion bloqueada.');
    }catch(e){
      log('DETENIDO: '+(/^[A-Za-z_]+$/.test(e.message)?e.message:'LOCAL_CHECK_FAILED'));
      const advice={
        TESTING_AUTH_REQUIRED:'Renovar acceso de lectura de Testing con --configure.',
        VERCEL_AUTH_REQUIRED:'Renovar acceso de automatizacion de Preview con --configure.',
        PRODUCTION_READ_AUTH_REQUIRED:'Falta acceso independiente de solo lectura a produccion o fue rechazado. Renovarlo en Supabase.',
        GITHUB_PERMISSION_REQUIRED:'Revalidar GitHub en Git Credential Manager y revisar permisos.',
        GITHUB_LOGIN_REQUIRED:'Iniciar sesion en Git Credential Manager.',
        SETUP_REQUIRED:'Renovar accesos cifrados con --configure.'
      };
      if(Object.hasOwn(advice,e.message))log(advice[e.message]);
      throw e;
    }finally{console.log('Informe: '+path.join(out,'informe.json'))}
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
if(require.main===module)main().catch(e=>{
  if(e.message==='PRODUCTION_DISABLED')console.error('PRODUCTION_DISABLED');
  if(e.code==='EEXIST')console.error('Bloqueo activo. Revisar el proceso antes de reintentar.');
  process.exitCode=1;
});
module.exports={locked,consumeReview,access,productionRead};
