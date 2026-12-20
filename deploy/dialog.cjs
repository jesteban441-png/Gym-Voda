'use strict';
const cp=require('node:child_process'),path=require('node:path');
const {generateKeyPairSync,privateDecrypt}=require('node:crypto');

// The input control is a foreground WinForms dialog. The only stream is a
// private, one-way response channel. No password in argv, environment or files.
function dialog(mode,data={},demo=false){
  if(!['password','authorize'].includes(mode))throw Error('DIALOG_MODE');
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
    /^(SystemRoot|WINDIR|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|ProgramFiles|SystemDrive|PATH|COMSPEC)$/i.test(k)));
  env.VF_DIALOG_KEY=publicKey.export({type:'spki',format:'der'}).toString('base64');
  if(mode==='authorize')env.VF_DIALOG_REVIEW=JSON.stringify(data);
  const exe=path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe');
  const args=['-NoLogo','-NoProfile','-STA','-NonInteractive','-WindowStyle','Normal',
    '-File',path.join(__dirname,'confirm.ps1'),mode];
  if(demo)args.push('-Demo');
  return new Promise((resolve,reject)=>{
    const child=cp.spawn(exe,args,{cwd:__dirname,windowsHide:false,env,stdio:['ignore','pipe','ignore']});
    let visible=false,done=false,buffer='';
    let timer=setTimeout(()=>fail('DIALOG_NOT_VISIBLE'),15000);
    function fail(reason){
      if(done)return;
      done=true;
      clearTimeout(timer);
      if(child.pid&&child.exitCode===null)child.kill();
      reject(Error(reason));
    }
    child.on('error',()=>fail('DIALOG_START_FAILED'));
    child.stdout.on('error',()=>fail('DIALOG_CHANNEL_FAILED'));
    child.stdout.setEncoding('ascii');
    child.stdout.on('data',chunk=>{
      buffer+=chunk;
      if(buffer.length>2048)return fail('DIALOG_PROTOCOL');
      if(!visible&&buffer.includes('\n')){
        const end=buffer.indexOf('\n');
        if(buffer.slice(0,end).trim()!=='VISIBLE')return fail('DIALOG_PROTOCOL');
        buffer=buffer.slice(end+1);
        visible=true;
        clearTimeout(timer);
        timer=setTimeout(()=>fail('DIALOG_TIMEOUT'),360000);
        if(demo)console.log('DEMO visible: '+mode);
      }
    });
    child.on('close',code=>{
      if(done)return;
      if(code===3)return fail('DIALOG_NOT_VISIBLE');
      if(code===4)return fail('DIALOG_TIMEOUT');
      if(code===2&&visible)return fail('CANCELLED');
      if(code!==0||!visible)return fail('DIALOG_FAILED');
      let bytes;
      try{
        if(!/^FOCUSED\r?\n[A-Za-z0-9+/]{512}$/.test(buffer))throw Error();
        buffer=buffer.slice(buffer.indexOf('\n')+1);
        bytes=privateDecrypt({key:privateKey,oaepHash:'sha256'},Buffer.from(buffer,'base64'));
        const value=bytes.toString('utf8');
        if(!value||(demo&&value!=='demo-'+mode)||(!demo&&mode==='authorize'&&value!==data.key))throw Error();
        clearTimeout(timer);done=true;
        resolve(demo?true:value);
      }catch{fail('DIALOG_PROTOCOL')}finally{bytes?.fill(0)}
    });
  });
}
module.exports={dialog};
if(require.main===module&&process.argv[2]==='--demo'){
  (async()=>{
    await dialog('password',{},true);
    await dialog('authorize',{scope:'LOCAL TEST ONLY',destination:'offline',version:'DEMO'},true);
    console.log('PASS local dialogs only');
  })().catch(e=>{console.error(/^DIALOG_[A-Z_]+$|^CANCELLED$/.test(e.message)?e.message:'DEMO_FAILED');process.exitCode=1});
}
