'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {digest,requireOK:check}=require('./engine.cjs');
const hash=o=>digest(JSON.stringify(o));
const map='vendor/jspdf-2.5.1/jspdf.umd.min.js.map';
function verifyResponse(build,file,status,bytes,authenticated){
  check(Object.hasOwn(build.hashes,file),'UNKNOWN_FILE');
  if(status===403&&file===map){
    check(build.hashes[file]==='9731ab0dc8c9b7b2ac60f772c06200e20ca2825b5ad0e69fd60aaab9d3d436ac'&&
      authenticated&&digest(authenticated)===build.hashes[file],'MAP_INTEGRITY');
    return 'PRIVATE_MAP';
  }
  check(status===200&&digest(bytes)===build.hashes[file],'PUBLIC_MISMATCH');
  return 'PUBLIC';
}
function failure(error){
  const original=error?.message||'';
  return {code:/^[A-Z][A-Z_0-9]{2,70}$/.test(original)?original:'OPERATION_FAILED',
    system:/^(ETIMEDOUT|ENOENT|ECONNRESET|EEXIST|EACCES|ENOTFOUND)$/.test(error?.code)?error.code:undefined,
    ...error?.safeDiagnostic};
}
// Persist only recognized diagnostics, never SQL, stderr, command arguments or headers.
function commandError(step,r){
  const line=String(r.stderr||'');
  const reason=line.match(/certificate verify failed|password authentication failed|permission denied|connection refused|connection timed out|no password supplied|rate limit exceeded|invalid token|token expired|could not translate host name|canceling statement due to lock timeout|connection reset by peer|unexpected end of file|unauthorized|forbidden|no existing credentials found/i);
  const err=Error(step);
  err.safeDiagnostic={exit:r.status,signal:r.signal,reason:reason?.[0]||'UNCLASSIFIED',
    sqlstate:line.match(/\b(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/)?.[1]};
  err.code=r.error?.code;
  return err;
}
function write(file,obj){
  const tmp=file+'.'+crypto.randomUUID();
  fs.writeFileSync(tmp,JSON.stringify(obj),{flag:'wx',flush:true});
  fs.renameSync(tmp,file);
}
function acquire(dir){
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'integracion.lock');
  const owner={pid:process.pid,id:crypto.randomUUID()};
  try{fs.writeFileSync(file,JSON.stringify(owner),{flag:'wx',flush:true})}
  catch(e){
    if(e.code!=='EEXIST')throw e;
    // Legacy locks and unknown owners require explicit investigation.
    const old=JSON.parse(fs.readFileSync(file));
    check(Number.isInteger(old.pid)&&old.pid>0&&/^[a-f0-9-]{36}$/.test(old.id),'LOCKED');
    try{process.kill(old.pid,0);throw Error('LOCKED')}catch(err){if(err.code!=='ESRCH')throw err}
    fs.writeFileSync(path.join(dir,old.id+'.orphan'),JSON.stringify(old),{flag:'wx',flush:true});
    check(JSON.parse(fs.readFileSync(file)).id===old.id,'LOCKED');
    fs.unlinkSync(file);
    return acquire(dir);
  }
  return ()=>{if(JSON.parse(fs.readFileSync(file)).id===owner.id)fs.unlinkSync(file)};
}
async function cycle(dir,io){
  const unlock=acquire(dir),file=path.join(dir,'current-update.json');
  let state,stage='DISCOVERY';
  const mark=(next,extra={})=>{
    stage=next;
    state.stage=stage;
    write(file,state);
    fs.appendFileSync(path.join(dir,'events.jsonl'),JSON.stringify({at:Date.now(),id:state.id,
      stage,head:state.plan.head,artifact:state.plan.artifact,deployment:state.deployment,...extra})+'\n',{flush:true});
    console.log(next);
  };
  try{
    check(!fs.existsSync(path.join(dir,'unresolved.json')),'LEGACY_RECONCILIATION_REQUIRED');
    const prior=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
    if(prior)check(prior.seal===hash(prior.plan),'STATE_INVALID');
    const plan=await io.discover(prior?.plan);
    if(prior){
      check(hash(plan)===hash(prior.plan)&&prior.seal===hash(plan),'PLAN_CHANGED');
      state=prior;
    }else{
      state={plan,seal:hash(plan),id:crypto.randomUUID()};
      mark('DISCOVERED');
    }
    const inspect=async()=>{
      const s=await io.inspect(plan,state.id);
      check(s.main===plan.base||s.main===s.merge&&s.merge,'MAIN_MOVED');
      check(!state.merge||state.merge===s.merge,'MERGE_CHANGED');
      check(s.schema==='before'||s.schema==='after','SCHEMA_DRIFT');
      check(!state.committed||s.schema==='after','HISTORY_CHANGED');
      check(!state.deployment||state.deployment===s.deployment,'DEPLOYMENT_CHANGED');
      check(s.active===plan.previous||s.deployment&&s.active===s.deployment,'DOMAIN_MOVED');
      if(s.merge)check(s.merge===s.main&&state.mergeIntent,'UNEXPECTED_MERGE');
      if(s.deployment)check(state.uploadIntent&&s.merge&&s.schema==='after','UNEXPECTED_UPLOAD');
      if(s.schema==='after'&&plan.pending.length)check(state.sqlIntent&&s.merge,'UNEXPECTED_HISTORY');
      if(s.active!==plan.previous)check(state.promoteIntent,'UNEXPECTED_PROMOTION');
      if(s.merge)state.merge=s.merge;
      if(s.schema==='after')state.committed=true;
      if(s.deployment)state.deployment=s.deployment;
      return s;
    };
    if(state.mergeIntent||state.sqlIntent||state.uploadIntent||state.promoteIntent){
      check(/^[a-f0-9]{64}$/.test(state.receipt),'MISSING_RECEIPT');
      const used=JSON.parse(fs.readFileSync(path.join(dir,state.receipt+'.used')));
      check(hash(used)===state.receipt&&used.id===state.id&&hash(used.plan)===state.seal&&
        (used.backup===state.backup?.hash||!state.sqlIntent&&!state.uploadIntent),'INVALID_RECEIPT');
    }
    let s=await inspect();
    if(state.uploadIntent&&!s.deployment)throw Error('UPLOAD_UNKNOWN_STOP');
    if(state.mergeIntent&&!s.merge)throw Error('MERGE_UNKNOWN_STOP');
    if(state.promoteIntent&&s.active!==s.deployment)throw Error('PROMOTION_UNKNOWN_STOP');
    if(state.sqlIntent&&!state.committed)throw Error('COMMIT_UNKNOWN_STOP');
    const out=path.join(dir,state.id);
    check(/^[a-f0-9-]{36}$/.test(state.id),'STATE_INVALID');
    fs.mkdirSync(out,{recursive:true});
    if(s.active===plan.previous){
      if(!state.backup||(!state.sqlIntent&&!state.uploadIntent&&Date.now()-state.backup.at>=3300000)){
        mark('BACKUP');
        state.backup=await io.backup(out);
        mark('RESTORED');
      }
      await io.proof(state.backup,out);
      if(s.deployment)await io.verify(s.deployment,false);
      const nonce=crypto.randomUUID(),expires=Date.now()+600000;
      const review={scope:'release',plan,id:state.id,merge:state.merge,committed:state.committed,
        deployment:state.deployment,backup:state.backup.hash,nonce,expires};
      const key=hash(review);
      mark('REVIEW');
      check(await io.confirm({...review,key})===key&&Date.now()<expires,'NOT_APPROVED');
      fs.writeFileSync(path.join(dir,key+'.used'),JSON.stringify(review),{flag:'wx',flush:true});
      state.receipt=key;
      mark('APPROVED',{key});
      const guard=async()=>{
        const live=await inspect();
        await io.proof(state.backup,out);
        check(hash(plan)===state.seal&&Date.now()<expires&&live.active===plan.previous,'STATE_CHANGED');
        return live;
      };
      s=await guard();
      if(s.schema==='before'&&io.rehearse){
        mark('REHEARSE_SQL');
        await io.rehearse(plan,state.backup,out);
        s=await guard();
      }
      if(!s.merge){
        state.mergeIntent=true;mark('MERGE');
        await io.merge(plan);
        s=await guard();check(s.merge,'MERGE_UNKNOWN_STOP');mark('MERGED');
      }
      if(s.schema==='before'){
        check(plan.pending.length>0&&!state.sqlIntent,'HISTORY_CHANGED');
        await io.migrate(plan,state.backup,out,async()=>{
          const fresh=await guard();
          check(fresh.schema==='before'&&!state.sqlIntent,'HISTORY_CHANGED');
          state.sqlIntent=true;mark('COMMIT');
        });
        s=await guard();check(state.committed,'COMMIT_UNKNOWN_STOP');mark('COMMITTED');
      }
      if(!s.deployment){
        state.uploadIntent=true;mark('UPLOAD');
        await io.upload(plan,state.id);
        s=await guard();check(s.deployment,'UPLOAD_UNKNOWN_STOP');mark('UPLOADED');
      }
      const target=s.deployment;
      await io.verify(target,false);
      s=await guard();check(target&&s.deployment===target,'DEPLOYMENT_CHANGED');
      state.promoteIntent=true;mark('PROMOTE');
      await io.promote(target);
    }
    mark('VERIFY');
    s=await inspect();check(s.deployment&&s.active===s.deployment,'DOMAIN_MISMATCH');
    const evidence=await io.verify(s.active,true);
    check((await inspect()).active===s.active,'DOMAIN_MOVED');
    mark('VERIFIED',{evidence});
    fs.renameSync(file,path.join(out,'verified.json'));
    return state;
  }catch(e){
    fs.appendFileSync(path.join(dir,'events.jsonl'),JSON.stringify({at:Date.now(),id:state?.id,stage,
      result:'STOP',...failure(e)})+'\n',{flush:true});
    throw e;
  }finally{unlock()}
}
module.exports={cycle,hash,verifyResponse,commandError,failure,acquire};
