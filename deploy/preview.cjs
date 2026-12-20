'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {seal}=require('../v49-release.cjs');
const testing='https://ittogcejkhonwnnjriot.supabase.co';
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function check(ok,msg){if(!ok)throw Error(msg)}
async function get(url,headers={}){
  return fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(20000)});
}
async function publicKey(){
  const r=await get('https://gym-voda-staging.vercel.app/');
  check(r.ok,'STAGING_UNAVAILABLE');
  const src=await r.text(),key=src.match(/const SUPABASE_KEY = "(sb_publishable_[\w-]+)"/)?.[1];
  check(src.includes(testing)&&key&&hash(key)==='d7a44239502576faff20ece4f230ddd38efbe297a78e60bca6f733acacc9a6f6','TESTING_KEY_CHANGED');
  return key;
}
async function probe(){
  const apikey=await publicKey();
  const auth=await get(testing+'/auth/v1/settings',{apikey});
  check(auth.ok&&(await auth.json()).external,'AUTH_FAILED');
  for(const endpoint of ['rpc/v514_capacidades','sesiones_planes?select=sesion_id&limit=0']){
    const r=await get(testing+'/rest/v1/'+endpoint,{apikey});
    check([401,403].includes(r.status)&&(await r.json()).code==='42501','ANON_ACCESS_UNEXPECTED');
  }
}
async function shell(read){
  const key=await publicKey();
  const html=read('index.html').toString().replace('https://wfuxtbxrjkjtdumgylrt.supabase.co',testing)
    .replace(/const SUPABASE_KEY = "[^"]+";/,'const SUPABASE_KEY = "'+key+'";');
  check(!html.includes('wfuxtbxrjkjtdumgylrt')&&html.includes(testing)&&html.includes(key),'PREVIEW_TARGET');
  return seal(html,read('sw.js').toString(),read);
}
async function build(env,out='vf-preview'){
  check(env.VERCEL_ENV==='preview'&&env.VERCEL_GIT_COMMIT_REF?.startsWith('codex/')&&
    /^[a-f0-9]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA),'PRODUCTION_DISABLED');
  const {html,sw,shell:files}=await shell(f=>fs.readFileSync(f));
  fs.mkdirSync(out);
  for(const url of Object.keys(files)){
    const file=url.split('?')[0].slice(2);
    if(file==='index.html')continue;
    check(!file.includes('..')&&!path.isAbsolute(file),'ASSET_PATH');
    const dest=path.join(out,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(file,dest);
  }
  fs.cpSync('ejercicios',path.join(out,'ejercicios'),{recursive:true,filter:p=>
    !fs.lstatSync(p).isSymbolicLink()&&(fs.statSync(p).isDirectory()||/\.(jpg|webp|mp4)$/i.test(p))});
  fs.writeFileSync(path.join(out,'index.html'),html);
  fs.writeFileSync(path.join(out,'sw.js'),sw);
  fs.writeFileSync(path.join(out,'revision.txt'),env.VERCEL_GIT_COMMIT_SHA);
}
if(require.main===module)(process.argv[2]==='--probe'?probe():build(process.env))
  .then(()=>console.log('Testing OK')).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={build,shell,probe,get,check};
