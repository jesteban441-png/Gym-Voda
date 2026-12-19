'use strict';
// Explicit local-only execution. Never reads ambient PG credentials.
const fs=require('fs'),path=require('path'),cp=require('child_process'),crypto=require('crypto');
const dir=__dirname,toolsRoot=fs.readFileSync(path.join(dir,'.pg-tools-path.local.txt'),'utf8').trim();
const bin=path.join(toolsRoot,'pgsql','bin');
const root=path.join(process.env.LOCALAPPDATA,'VodaFit-pg-tests','v514-'+crypto.randomUUID().replaceAll('-',''));
fs.mkdirSync(path.dirname(root),{recursive:true});
fs.mkdirSync(root,{recursive:false});
const env={...process.env};for(const k of Object.keys(env))if(k.startsWith('PG'))delete env[k];
const password=crypto.randomBytes(32).toString('hex');env.PGPASSWORD=password;
const pw=path.join(root,'test-password.txt');fs.writeFileSync(pw,password);env.PGPASSFILE=path.join(root,'unused');
const evidence={root,bin,port:55417,results:[],started:false};
fs.writeFileSync(path.join(dir,'.pg-last-run.local.txt'),root);
function run(exe,args,label){
 const logPath=path.join(root,label+'.log'),fd=fs.openSync(logPath,'w');
 let r;try{r=cp.spawnSync(path.join(bin,exe+'.exe'),args,{env,encoding:'utf8',windowsHide:true,timeout:120000,stdio:['ignore',fd,fd]});}finally{fs.closeSync(fd);}
 const log=fs.readFileSync(logPath,'utf8');
 evidence.results.push({label,exe,args,status:r.status,error:r.error?.message});save();
 if(r.status!==0)throw Error(label+' failed: '+log.slice(-5000));return log.trim();
}
function save(){fs.writeFileSync(path.join(root,'evidence.json'),JSON.stringify(evidence,null,2));}
const data=path.join(root,'data'),args=['-X','-h','127.0.0.1','-p','55417','-U','postgres','-v','ON_ERROR_STOP=1'];
async function main(){try{
 run('initdb',['-D',data,'-U','postgres','--pwfile='+pw,'--auth-host=scram-sha-256','--auth-local=scram-sha-256','--encoding=UTF8'],'initdb');
 run('pg_ctl',['-D',data,'-l',path.join(root,'server.log'),'-o','-h 127.0.0.1 -p 55417','-w','start'],'start');evidence.started=true;save();
 const proof=run('psql',[...args,'-d','postgres','-At','-c',"SELECT json_build_object('host',inet_server_addr(),'port',inet_server_port(),'data',current_setting('data_directory'),'version',current_setting('server_version'),'db',current_database());"],'isolation');
 const p=JSON.parse(proof);if(p.host!=='127.0.0.1'||p.port!==55417||path.resolve(p.data).toLowerCase()!==path.resolve(data).toLowerCase()||!p.version.startsWith('17.')||p.db!=='postgres')throw Error('ISOLATION FAILED');evidence.isolation=p;save();
 run('psql',[...args,'-d','postgres','-c','CREATE DATABASE vodafit_v514_test_main'],'create-db');
 const db=[...args,'-d','vodafit_v514_test_main'];
 run('psql',[...db,'-f',path.join(dir,'02_fixture_descartable.sql')],'fixture');
 const scenario=process.argv[2]||'basic';evidence.scenario=scenario;
 if(scenario==='basic'){
 for(const f of ['03_contratos_test.sql','04_atomicidad_test.sql','07_limites_permisos_historicos.sql','09_capacidades_test.sql'])run('psql',[...db,'-f',path.join(dir,f)],f.slice(0,2));
 }else{
 const scenarios={'reserve-reserve':['reserve','reserve','active'],'reserve-close':['reserve','finish','finalizada'],'close-close':['finish','finish','finalizada'],'close-delete':['finish','remove','eliminada'],'delete-close':['remove','finish','eliminada']};
 const cfg=scenarios[scenario];if(!cfg)throw Error('Unknown scenario');
 run('psql',[...db,'-v','first='+cfg[0],'-f',path.join(dir,'08_carreras_setup.sql')],'race-setup');
 const a=cp.spawn(path.join(bin,'psql.exe'),[...db,'-v','action='+cfg[0],'-f',path.join(dir,'08_carreras_A.sql')],{env,windowsHide:true,stdio:['pipe','pipe','pipe']});
 let output='';let exited=false;const ended=new Promise(resolve=>a.on('exit',code=>{exited=true;resolve(code);}));
 try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('A barrier timeout')),20000);const receive=data=>{output+=data.toString();if(output.includes('A retiene lock')){clearTimeout(timer);resolve();}};a.stdout.on('data',receive);a.stderr.on('data',receive);a.on('error',reject);a.on('exit',code=>{clearTimeout(timer);reject(Error('A exited before barrier '+code));});});
 run('psql',[...db,'-v','action='+cfg[1],'-f',path.join(dir,'08_carreras_B.sql')],'race-B');
 a.stdin.end('true\n');const code=await ended;if(code!==0)throw Error('A failed '+output);
 if(cfg[2]==='active'){
 run('psql',[...db,'-c',"BEGIN; SELECT v514_test.act('reserve'); DO $$ BEGIN IF (SELECT count(*) FROM public.sesiones_planes WHERE profile_id='11111111-1111-4111-8111-111111111111')<>1 THEN RAISE EXCEPTION 'duplicate archive'; END IF; END $$; COMMIT;"],'race-retry');
 }else run('psql',[...db,'-v','action='+cfg[1],'-v','expected='+cfg[2],'-f',path.join(dir,'08_carreras_retry.sql')],'race-retry');
 }finally{if(!exited){a.stdin.end('false\n');await ended;}fs.writeFileSync(path.join(root,'race-A.log'),output);}
 }

 console.log(JSON.stringify({root,pass:true}));
}catch(e){evidence.failure=e.message;console.error(e.message);process.exitCode=1;}
finally{try{if(fs.existsSync(path.join(data,'postmaster.pid')))run('pg_ctl',['-D',data,'-m','fast','-w','stop'],'stop');evidence.stopped=!fs.existsSync(path.join(data,'postmaster.pid'));}catch(e){evidence.stopError=e.message;process.exitCode=1;}save();console.log('Evidence '+root);}

}
main().catch(e=>{console.error(e);process.exitCode=1;});
