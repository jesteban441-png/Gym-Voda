'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {inventory,stable,requireOK,pending,history,apply,grant,fingerprint}=require('./engine.cjs');
const {isolated,restoreTest,legacy,previousCheck}=require('./rehearsal.cjs');
const root=path.join(os.homedir(),'VodaFit-Actualizaciones');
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
function main(){
  locked(root,()=>{
    const id=randomUUID(),out=path.join(root,'ensayos',id);
    fs.mkdirSync(out,{recursive:true});
    const report={id,mode:'LOCAL_SYNTHETIC',productionAllowed:false,steps:[]};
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
      requireOK(base===stable,'PREVIOUS_PROFILE_REQUIRED');
      isolated((db,create)=>{
        log('PostgreSQL aislado listo. Creando y restaurando respaldo sintetico.');
        const {clone,proof}=restoreTest(db,create,out);
        report.backup=proof.hash;
        const old=legacy(db);
        requireOK(old.includes('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')&&legacy(clone)===old,'LEGACY_RPC');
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
      log('ENSAYO COMPLETADO. Sin publicacion ni acceso a Supabase.');
    }catch(e){
      log('DETENIDO: '+(/^[A-Za-z_]+$/.test(e.message)?e.message:'LOCAL_CHECK_FAILED'));
      throw e;
    }finally{console.log('Informe: '+path.join(out,'informe.json'))}
  });
}
if(require.main===module)try{main()}catch(e){
  if(e.code==='EEXIST')console.error('Bloqueo activo. Revisar el proceso antes de reintentar.');
  process.exitCode=1;
}
module.exports={locked,consumeReview};
