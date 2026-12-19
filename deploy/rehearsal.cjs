'use strict';
// Only a freshly created loopback cluster. No remote connection options or external dumps.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {randomBytes,randomUUID}=require('node:crypto');
const {stable,read,digest,backup,requireOK}=require('./engine.cjs');
const dir=path.join(process.env.LOCALAPPDATA,'VodaFit-pg-tools');
function isolated(run){
  const bin=fs.readdirSync(dir).filter(x=>/^17\.\d+-/.test(x)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))
    .map(x=>path.join(dir,x,'pgsql','bin')).find(x=>fs.existsSync(path.join(x,'pg_dump.exe')));
  requireOK(bin,'PG_TOOLS');
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'vf-engine-'));
  const data=path.join(tmp,'data'),pw=path.join(tmp,'init.txt');
  const port=String(require('node:crypto').randomInt(49152,65535));
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)));
  Object.assign(env,{PGPASSWORD:randomBytes(32).toString('hex'),PGHOST:'127.0.0.1',PGPORT:port,
    PGUSER:'postgres',PGCONNECT_TIMEOUT:'4',PGCLIENTENCODING:'UTF8',PGSSLMODE:'disable'});
  function exec(name,args,db,input){
    const sub={...env,PGDATABASE:db||'postgres'};
    if(['pg_ctl','initdb'].includes(name))delete sub.PGPASSWORD;
    const r=cp.spawnSync(path.join(bin,name+'.exe'),args,{env:sub,input,encoding:'utf8',windowsHide:true,timeout:90000,stdio:name==='pg_ctl'?'ignore':'pipe'});
    requireOK(r.status===0,name+'_FAILED');return (r.stdout||'').trim();
  }
  function database(name){
    const tool=(exe,args,input)=>exec(exe,args,name,input);
    const query=sql=>tool('psql',['-X','-qAt','-w','-v','ON_ERROR_STOP=1','-c',sql]);
    return {tool,query,target:'local:'+port+'/'+name};
  }
  try{
    fs.writeFileSync(pw,env.PGPASSWORD,{flag:'wx'});
    exec('initdb',['-D',data,'-U','postgres','--pwfile='+pw,'-A','scram-sha-256','--locale=C','-E','UTF8']);
    fs.unlinkSync(pw);
    exec('pg_ctl',['-D',data,'-l',path.join(tmp,'pg.log'),'-o','-h 127.0.0.1 -p '+port+' -c statement_timeout=60000','-w','start']);
    const admin=database('postgres');
    requireOK(path.resolve(admin.query('show data_directory')).toLowerCase()===path.resolve(data).toLowerCase(),'ISOLATION');
    function create(){
      const name='vodafit_v514_test_'+randomUUID().replaceAll('-','');
      admin.query('create database '+name);return database(name);
    }
    const db=create();
    const dir='supabase/v514/';
    const fixture=read(stable,dir+'02_fixture_descartable.sql').replace(/^\\ir (.*)$/gm,(_,f)=>read(stable,path.posix.join(dir,f.trim())));
    requireOK(!/^\\(?!set ON_ERROR_STOP)/m.test(fixture),'UNEXPECTED_INCLUDE');
    db.tool('psql',['-X','-qAt','-w','-v','ON_ERROR_STOP=1','-f','-'],fixture);
    db.query('CREATE SCHEMA vf_release; REVOKE ALL ON SCHEMA vf_release FROM PUBLIC; CREATE TABLE vf_release.history(id text primary key,hash text not null)');
    run(db,create);
  }finally{
    if(fs.existsSync(pw))fs.unlinkSync(pw);
    if(fs.existsSync(path.join(data,'postmaster.pid')))exec('pg_ctl',['-D',data,'-m','fast','-w','stop']);
    if(!fs.existsSync(path.join(data,'postmaster.pid')))fs.rmSync(tmp,{recursive:true,force:true});
  }
}
const previousCheck="public.v514_capacidades() = '{\"version\":1,\"persistencia_v514\":true}'::jsonb AND "+
  "(select count(*)=1 from public.sesiones_planes where origen='transicion') AND "+
  "(select count(*)=1 from public.rutinas where data->'sesionActiva'->>'sessionId'='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')";
function restoreTest(db,create,out){
  const copy=backup(db,out),clone=create();
  clone.tool('pg_restore',['-w','--exit-on-error','--single-transaction','-d',clone.target.split('/')[1],copy.file]);
  const snapshot="select jsonb_agg(to_jsonb(r) order by profile_id) from public.rutinas r";
  requireOK(clone.query(snapshot)===db.query(snapshot)&&clone.query('select '+previousCheck)==='t','RESTORE_MISMATCH');
  requireOK(copy.hash===digest(fs.readFileSync(copy.file)),'CHANGED_DUMP');
  return {clone,proof:Object.freeze({...copy,base:stable,target:clone.target})};
}
function legacy(db){
  return db.query("BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.v48_estado('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); ROLLBACK");
}
module.exports={isolated,previousCheck,restoreTest,legacy};
