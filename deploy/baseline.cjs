'use strict';
// Reviewed snapshot adapter: only synthetic fixtures from a pinned Git object.
const path=require('node:path');
const {stable,read,requireOK}=require('./engine.cjs');
const prefix='vodafit_v514_test_';
function seed(db){
    const dir='supabase/v514/';
    const fixture=read(stable,dir+'02_fixture_descartable.sql').replace(/^\\ir (.*)$/gm,(_,f)=>read(stable,path.posix.join(dir,f.trim())));
    requireOK(!/^\\(?!set ON_ERROR_STOP)/m.test(fixture),'UNEXPECTED_INCLUDE');
    db.tool('psql',['-X','-qAt','-w','-v','ON_ERROR_STOP=1','-f','-'],fixture);
}
const previousCheck="public.v514_capacidades() = '{\"version\":1,\"persistencia_v514\":true}'::jsonb AND "+
  "(select count(*)=1 from public.sesiones_planes where origen='transicion') AND "+
  "(select count(*)=1 from public.rutinas where data->'sesionActiva'->>'sessionId'='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')";
function legacy(db){
  const reply=db.query("BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.v48_estado('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); ROLLBACK");
  requireOK(JSON.parse(reply).data.sesionActiva.sessionId==='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','LEGACY_SESSION');
  const probe=db.query("BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='22222222-2222-4222-8222-222222222222'; SELECT public.v48_cancelar((public.v48_estado(NULL)->>'revision')::bigint,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); ROLLBACK");
  requireOK(JSON.parse(probe).terminal.estado==='cancelada','LEGACY_WRITE');
  return reply;
}
module.exports={base:stable,prefix,seed,previousCheck,legacy};
