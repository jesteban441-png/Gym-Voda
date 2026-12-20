'use strict';
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const cp=require('node:child_process');
const {createPublicKey,publicEncrypt}=require('node:crypto');
const {dialog}=require('./dialog.cjs');
async function test(){
  const spawn=cp.spawn,originalTimer=global.setTimeout,programFiles=process.env.ProgramFiles;
  const token='a'.repeat(64),value='  synthetic ñ test  ';
  const review={key:token,expires:Date.now()+60000};
  try{
    process.env.ProgramFiles=programFiles||'/fixture';
    for(const fault of ['password','authorize','wrong','cancel','start','missing','timeout','hidden','unfocused','malformed']){
      let killed=false;
      global.setTimeout=(callback,ms,...args)=>{
        if((ms===15000&&fault==='missing')||(ms===360000&&fault==='timeout'))ms=1;
        return originalTimer(callback,ms,...args);
      };
      cp.spawn=(exe,args,options)=>{
        const child=new EventEmitter();
        child.pid=100;
        child.exitCode=null;
        child.stdout=new EventEmitter();
        child.stdout.setEncoding=()=>{};
        child.kill=()=>{killed=true};
        assert.equal(options.windowsHide,false);
        assert.deepEqual(options.stdio,['ignore','pipe','ignore']);
        assert.ok(args.includes('Normal')&&args.includes('-STA'));
        assert.ok(!JSON.stringify([args,options]).includes(value));
        assert.ok(!args.includes(token)&&!args.includes('-Demo'));
        queueMicrotask(()=>{
          if(fault==='start')return child.emit('error',Error(value));
          if(fault==='missing')return;
          if(fault==='hidden')return child.emit('close',3);
          const send=chunk=>child.stdout.emit('data',chunk);
          send('VIS');send('IBLE\r\n');
          if(fault==='timeout')return;
          if(fault==='cancel')return child.emit('close',2);
          if(fault!=='unfocused')send('FOCUSED\r\n');
          if(fault==='malformed')send('corrupt');
          else{
            const key=createPublicKey({key:Buffer.from(options.env.VF_DIALOG_KEY,'base64'),format:'der',type:'spki'});
            send(publicEncrypt({key,oaepHash:'sha256'},Buffer.from(fault==='authorize'?token:value)).toString('base64'));
          }
          child.emit('close',0);
        });
        return child;
      };
      const mode=['authorize','wrong'].includes(fault)?'authorize':'password';
      const result=dialog(mode,mode==='password'?{}:review);
      if(fault===mode)assert.equal(await result,mode==='password'?value:token);
      else{
        const message={cancel:'CANCELLED',start:'DIALOG_START_FAILED',timeout:'DIALOG_TIMEOUT',
          missing:'DIALOG_NOT_VISIBLE',hidden:'DIALOG_NOT_VISIBLE'}[fault]||'DIALOG_PROTOCOL';
        await assert.rejects(result,{message});
        if(['missing','timeout'].includes(fault))assert.equal(killed,true);
      }
    }
    const {dialogPlan}=require('./postmerge.cjs');
    assert.throws(()=>dialogPlan(undefined),/DIALOG_PIN_REQUIRED/);
    console.log('PASS dialog visibility, focus, cancellation, timing, startup, encryption, wrong receipt');
  }finally{
    cp.spawn=spawn;global.setTimeout=originalTimer;
    if(programFiles===undefined)delete process.env.ProgramFiles;
    else process.env.ProgramFiles=programFiles;
  }
}
module.exports=test;
if(require.main===module)test();
