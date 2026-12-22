'use strict';
const fs=require('node:fs'),path=require('node:path');
const {digest,requireOK:check}=require('./engine.cjs');
const {isolated}=require('./rehearsal.cjs');
const hash=file=>digest(fs.readFileSync(file));
// A full Supabase dump includes managed services unavailable in vanilla PostgreSQL.
// Restore the application, dependencies and auth identity rows only.
function trial(file,expected,dir,rehearse){
  check(hash(file)===expected,'DUMP_CHANGED');
  const list=path.join(dir,'application.toc');
  try{
    isolated((_,create)=>{
      const db=create();
      const toc=db.tool('pg_restore',['--list',file]).split(/\r?\n/).filter(line=>
        /^\d+; \d+ \d+ (SCHEMA - (auth|extensions|v48_private) |EXTENSION - (pgcrypto|uuid-ossp) |TYPE auth |FUNCTION auth uid\(\) |TABLE (DATA )?auth users |CONSTRAINT auth users users_pkey |[A-Z ]+ (public|v48_private) )/.test(line));
      fs.writeFileSync(list,toc.join('\n')+'\n',{flag:'wx'});
      db.tool('pg_restore',['--single-transaction','--exit-on-error','--no-owner','--no-privileges','-L',list,'-d',db.target.split('/')[1],file]);
      if(rehearse)rehearse(db);
      const counts=db.query('SELECT '+['auth.users','public.profiles','public.rutinas','public.entrenos','public.registros',
        'public.peso_corporal','public.sesiones_v48_control','public.sesiones_planes'].map(t=>'(SELECT count(*) FROM '+t+')').join(','));
      check(counts.split('|').length===8&&counts.split('|').slice(0,5).every(n=>Number(n)>0),'EMPTY_RESTORE');
      check(db.query("SELECT NOT EXISTS(SELECT FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated) AND public.v514_capacidades() = '{\"version\":1,\"persistencia_v514\":true}'::jsonb AND to_regprocedure('public.v48_estado(uuid)') IS NOT NULL")==='t','RESTORE_CONTRACT');
    });
    check(hash(file)===expected,'DUMP_CHANGED');
    return expected;
  }finally{if(fs.existsSync(list))fs.unlinkSync(list)}
}
module.exports={trial};
