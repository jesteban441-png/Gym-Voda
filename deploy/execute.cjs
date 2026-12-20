'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {digest,requireOK:check}=require('./engine.cjs');
const {challenge}=require('./release.cjs');
const {adoption,production}=require('./preflight.cjs');
const domain='gym-voda.vercel.app';
function receipt(plan,project,nonce){
  check(/^prj_[a-zA-Z0-9]+$/.test(project),'PROJECT_REQUIRED');
  return digest(JSON.stringify([challenge(plan),project,production,domain,plan.previous,nonce]));
}
function journal(dir,record){
  const fd=fs.openSync(path.join(dir,'events.jsonl'),'a');
  try{fs.writeFileSync(fd,JSON.stringify({...record,at:Date.now()})+'\n');fs.fsyncSync(fd)}
  finally{fs.closeSync(fd)}
}
async function reconcile(io,plan,stage){
  try{
    if(stage==='ADOPT'){
      const state=await io.schema();
      return state.adopt===false?'COMMITTED_STOP':'COMMIT_UNKNOWN_STOP';
    }
    if(stage==='PROMOTE'||stage==='UPLOAD'||stage==='VERIFY'){
      const current=await io.current();
      if(plan.deployment&&current===plan.deployment){
        await io.verify(plan.build,domain);
        return 'PUBLISHED_STOP';
      }
      return current===plan.previous?'PREVIOUS_STILL_LIVE_STOP':'DEPLOY_UNKNOWN_STOP';
    }
  }catch{}
  return 'UNKNOWN_STOP';
}
async function cycle(io,dir,review){
  fs.mkdirSync(dir,{recursive:true});
  const lock=path.join(dir,'integracion.lock'),incident=path.join(dir,'unresolved.json');
  const fd=fs.openSync(lock,'wx');
  const nonce=randomUUID();
  let stage='PREPARE',plan;
  function mark(next){
    stage=next;
    journal(dir,{nonce,stage,head:plan?.merged.sha,backup:plan?.backup,previous:plan?.previous,deployment:plan?.deployment});
  }
  try{
    check(!fs.existsSync(incident),'RECONCILIATION_REQUIRED');
    mark('PREPARE');
    const {pr,merged,project,build}=await io.candidate();
    const previous=await io.current();
    check(previous&&typeof previous==='string','PREVIOUS_REQUIRED');
    const schema=await io.schema();
    check(schema.adopt===true,'UNEXPECTED_HISTORY');
    const backup=await io.backup();
    const restored=await io.restore(backup);
    plan={pr,merged,build,backup,restored,schema,previous,expires:Date.now()+600000};
    const key=receipt(plan,project,nonce);
    const consent=await review({key,nonce,pr:pr.number,candidate:pr.head,sha:merged.sha,tree:build.tree,
      artifact:build.artifact,project,production,domain,previous,backup,sqlHash:schema.sqlHash,
      signature:schema.signature,extended:schema.extended,expires:plan.expires});
    check(consent===key,'NOT_APPROVED');
    const used=fs.openSync(path.join(dir,key+'.used'),'wx');
    fs.closeSync(used);
    const guard=async()=>{
      check(await io.recheck(plan,project)&&await io.current()===previous&&
        receipt(plan,project,nonce)===key,'STATE_CHANGED');
    };
    await guard();
    const fresh=await io.schema();
    check(receipt({...plan,schema:fresh},project,nonce)===key,'STATE_CHANGED');
    fs.writeFileSync(incident,JSON.stringify({nonce,key,sha:merged.sha,previous,backup,project}),{flag:'wx',flush:true});
    mark('ADOPT');
    check(plan.expires>Date.now(),'EXPIRED');
    await io.install(adoption);
    check((await io.schema()).adopt===false,'ADOPTION_UNCONFIRMED');
    await guard();
    check((await io.schema()).adopt===false,'ADOPTION_UNCONFIRMED');
    check(plan.expires>Date.now(),'EXPIRED');
    mark('UPLOAD');
    plan.deployment=await io.upload(build,previous);
    check(plan.deployment&&plan.deployment!==previous,'DEPLOYMENT_REQUIRED');
    await io.verify(build,plan.deployment);
    await guard();
    check((await io.schema()).adopt===false,'ADOPTION_UNCONFIRMED');
    check(plan.expires>Date.now(),'EXPIRED');
    mark('PROMOTE');
    await io.promote(plan.deployment,previous);
    mark('VERIFY');
    check(await io.current()===plan.deployment,'DOMAIN_MISMATCH');
    await io.verify(build,domain);
    check(await io.current()===plan.deployment,'DOMAIN_MISMATCH');
    mark('VERIFIED');
    fs.unlinkSync(incident);
    return 'VERIFIED';
  }catch(e){
    if(plan&&fs.existsSync(incident)){
      const result=await reconcile(io,plan,stage);
      mark(result);
      throw Error(result);
    }
    throw e;
  }finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
async function execute(){
  return require('./operations.cjs').launch();
}
module.exports={execute,cycle,reconcile,simulate:async(io,dir,review)=>{
  check(io.kind==='fixture','SIMULATION_ONLY');
  return cycle(io,dir,review);
}};
