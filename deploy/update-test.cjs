'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {cycle,hash,commandError,failure,verifyResponse,acquire}=require('./update.cjs');
const {tls,expiry}=require('./tls.cjs'),{digest,git}=require('./engine.cjs');
const map='vendor/jspdf-2.5.1/jspdf.umd.min.js.map';
async function test(){
  assert.equal(tls().PGSSLMODE,'verify-full');
  assert.throws(()=>tls(Date.UTC(2100,1)),/CA_EXPIRED/);
  assert.throws(()=>expiry('x.'+Buffer.from('{"exp":1}').toString('base64url')+'.y','TESTING'),/AUTH_REQUIRED/);
  const bytes=require('node:child_process').execFileSync('git',['show','HEAD:'+map],{maxBuffer:5000000});
  const pkg={hashes:{[map]:digest(bytes),'index.html':digest(bytes)}};
  assert.equal(verifyResponse(pkg,map,403,null,bytes),'PRIVATE_MAP');
  assert.throws(()=>verifyResponse(pkg,map,403,null,Buffer.from('tamper')),/MAP_INTEGRITY/);
  assert.throws(()=>verifyResponse(pkg,'index.html',403,null,bytes),/PUBLIC_MISMATCH/);
  assert.throws(()=>verifyResponse(pkg,map,404,null,bytes),/PUBLIC_MISMATCH/);
  const error=failure(commandError('PG_OPERATION_FAILED',{status:1,stderr:'FATAL: 28P01: password authentication failed for user "sensitive"'}));
  assert.equal(error.reason,'password authentication failed');
  assert.equal(error.sqlstate,'28P01');
  assert(!JSON.stringify(error).includes('sensitive'));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vf-flow-'));
  try{
    const release=acquire(dir);
    assert.throws(()=>acquire(dir),/LOCKED/);release();
    for(const fault of ['approval','artifact','history','merge','commit','upload','promote','unknown','drift','withdraw','swap','legacy']){
      const folder=path.join(dir,fault);fs.mkdirSync(folder);
      const plan={head:git('rev-parse','HEAD').trim(),base:'base',previous:'previous',pending:['migration'],artifact:'a'};
      let approved,merge,committed=false,deployment,active=plan.previous,writes=0,uploads=0,promotions=0,first=true;
      const once=stage=>{if(first&&stage===fault)throw Error('LOST')};
      const io={
        discover:()=>plan,backup:()=>({at:Date.now(),hash:'backup'}),proof(){},
        inspect(){
          return {main:merge||plan.base,merge,schema:fault==='history'?'drift':committed?'after':'before',
            deployment,active};
        },
        confirm({key,...review}){
          assert.equal(key,hash(review));
          if(fault==='approval')return null;
          if(fault==='artifact')plan.artifact='b';
          if(fault==='drift')active='external';
          if(first)approved=key;else assert.notEqual(key,approved);
          return key;
        },
        merge(){merge='merged';once('merge')},
        async migrate(p,b,d,commit){await commit();committed=true;writes++;once('commit')},
        upload(){uploads++;once('unknown');deployment='staged';once('upload')},
        verify(){if(fault==='swap')deployment='different';if(fault==='withdraw')deployment=null},
        promote(){promotions++;active='staged';once('promote')}
      };
      if(fault==='legacy')fs.writeFileSync(path.join(folder,'unresolved.json'),'{}');
      await assert.rejects(cycle(folder,io),new RegExp(({approval:'NOT_APPROVED',artifact:'STATE_CHANGED',
        history:'SCHEMA_DRIFT',drift:'DOMAIN_MOVED',swap:'DEPLOYMENT_CHANGED',withdraw:'DEPLOYMENT_CHANGED',
        legacy:'LEGACY_RECONCILIATION_REQUIRED'})[fault]||'LOST'));
      first=false;
      if(['merge','commit','upload','promote'].includes(fault)){
        assert.equal((await cycle(folder,io)).stage,'VERIFIED');
        assert.deepEqual([writes,uploads,promotions],[1,1,1]);
      }else if(fault==='unknown'){
        await assert.rejects(cycle(folder,io),/UPLOAD_UNKNOWN_STOP/);assert.equal(uploads,1);
      }else assert.equal(promotions,0);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})}
  console.log('PASS update, TLS, credentials, map, lock, 12 failure and recovery scenarios');
}
test().catch(e=>{console.error(e);process.exitCode=1});
