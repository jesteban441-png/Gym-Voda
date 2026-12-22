'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {git,requireOK:check}=require('./engine.cjs');
const {cycle,hash,failure}=require('./update.cjs');
const candidate=require('./candidate.cjs');
const {database}=require('./database.cjs');
const {hosting}=require('./hosting.cjs');
const {access,productionRead}=require('./run.cjs');
const {dialog}=require('./dialog.cjs');
const {probe,mergeProtected,verify}=require('./integration.cjs');
const {tls,expiry}=require('./tls.cjs');
const root=path.join(os.homedir(),'VodaFit-Actualizaciones');
function authorizeEngine(){
  // Never evaluate modules from a candidate. The running updater must already
  // be on the protected main lineage and match its current reviewed sources.
  const main=git('ls-remote','origin','refs/heads/main').split(/\s/)[0];
  check(/^[a-f0-9]{40}$/.test(main)&&!git('status','--porcelain','-uno').trim(),'TRACKED_CHANGES');
  git('fetch','--no-tags','origin','main');
  check(!git('diff','--name-only',main,'HEAD','--','deploy','v49-release.cjs','.github','vercel.json','.vercelignore'),'ENGINE_NOT_ON_MAIN');
  check(!git('ls-files','--others','-z','--','deploy').length,'UNTRACKED_ENGINE');
}
async function run(){
  if(process.argv.length===3&&['--audit','--resolve'].includes(process.argv[2]))return require('./reconcile.cjs').reconcile(process.argv[2]==='--resolve');
  check(process.argv.length===2,'INVALID_ARGS');
  let db,vc,plan,keys;
  await cycle(root,{
    async discover(saved){
      tls();authorizeEngine();
      keys=access();keys.production=productionRead();
      for(const [name,key] of Object.entries(keys))expiry(key,name.toUpperCase());
      await probe();
      const gitPlan=await candidate.discover(saved,keys.preview);
      db=database(keys);vc=hosting(root);
      const data=await db.discover(gitPlan,saved);
      plan={...gitPlan,...data,...await vc.discover(gitPlan,saved)};
      return plan;
    },
    async inspect(p,id){
      const gitState=await candidate.checkGit(p);
      const site=vc.inspect(p,id);
      return {...gitState,...site,schema:await db.inspect(p)};
    },
    async backup(out){
      await vc.verify(plan.previous,true,true);
      return db.backup(out);
    },
    proof:(copy,out)=>db.proof(copy,out),
    async confirm(data){
      check(hash(await verify(plan.head,plan.branch,keys.preview))===hash(plan.preview),'PREVIEW_CHANGED');
      return dialog('authorize',data);
    },
    merge:mergeProtected,
    rehearse:(...args)=>db.rehearse(...args),
    migrate:(...args)=>db.migrate(...args),
    upload:(...args)=>vc.upload(...args),
    verify:(...args)=>vc.verify(...args),
    promote:id=>vc.promote(id,plan.previous)
  });
}
const advice={
  LEGACY_RECONCILIATION_REQUIRED:'Incidente anterior protegido. Hace falta reconciliacion independiente. No vuelva a publicar.',
  ONE_RELEASE_PR_REQUIRED:'Debe existir un solo PR de version listo para revision hacia main.',
  ENGINE_NOT_ON_MAIN:'Utilizar el actualizador revisado de main. No se ejecuta el de una rama candidata.',
  CA_EXPIRED:'Renovar el certificado oficial mediante una actualizacion revisada del motor.',
  VERCEL_COMMAND_FAILED:'Revisar la sesion de Vercel CLI del equipo y renovar el acceso si vencio.',
  GITHUB_LOGIN_REQUIRED:'Renovar GitHub mediante Git Credential Manager.',
  GITHUB_PERMISSION_REQUIRED:'Revisar permisos de GitHub en Git Credential Manager.',
  PRODUCTION_AUTH_REQUIRED:'Renovar el token de solo lectura mediante el configurador de produccion.',
  PREVIEW_AUTH_REQUIRED:'Renovar el acceso de Vercel Preview en el configurador de accesos cifrados.',
  SETUP_REQUIRED:'Renovar las credenciales faltantes en el configurador local.',
  TESTING_AUTH_REQUIRED:'Renovar la cuenta de Testing en el configurador de accesos cifrados.',
  PRODUCTION_READ_AUTH_REQUIRED:'Renovar el token Database Read only del proyecto original en el configurador de produccion.',
  VERCEL_AUTH_REQUIRED:'Renovar el acceso de Preview en el configurador de accesos cifrados.'
};
module.exports={authorizeEngine};
if(require.main===module)run().catch(e=>{
  const info=failure(e);
  console.error('DETENIDO',info,advice[info.code]||'Consulte events.jsonl. No repita operaciones externas.');
  process.exitCode=1;
});
