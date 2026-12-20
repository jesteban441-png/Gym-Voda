'use strict';
// Explicit bootstrap only. No remote caller runs this DDL automatically.
const {pending,requireOK,stable}=require('./engine.cjs');
const ref='ittogcejkhonwnnjriot';
const baseline="public.v514_capacidades() = '{\"version\":1,\"persistencia_v514\":true}'::jsonb"+
  " AND has_function_privilege('authenticated','public.v514_capacidades()','EXECUTE')"+
  " AND NOT has_function_privilege('anon','public.v514_capacidades()','EXECUTE')"+
  " AND EXISTS (SELECT FROM pg_policies WHERE schemaname='public' AND tablename='sesiones_planes' AND policyname='planes_owner_read')";
const bootstrap="BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='20s';\n"+
  "DO $$ BEGIN IF ("+baseline+") IS NOT TRUE THEN RAISE EXCEPTION 'BASELINE_UNVERIFIED'; END IF; END $$;\n"+
  "CREATE SCHEMA vf_release; REVOKE ALL ON SCHEMA vf_release FROM PUBLIC,anon,authenticated,service_role;\n"+
  "CREATE TABLE vf_release.baseline(singleton boolean PRIMARY KEY CHECK(singleton), commit_sha text NOT NULL, checked_at timestamptz DEFAULT now());\n"+
  "INSERT INTO vf_release.baseline(singleton,commit_sha) VALUES(true,'"+stable+"');\n"+
  "CREATE TABLE vf_release.history(id text PRIMARY KEY, hash text NOT NULL CHECK(hash ~ '^[a-f0-9]{64}$'), applied_at timestamptz NOT NULL DEFAULT now(), commit_sha text NOT NULL CHECK(commit_sha ~ '^[a-f0-9]{40}$'));\n"+
  "ALTER TABLE vf_release.baseline ENABLE ROW LEVEL SECURITY; ALTER TABLE vf_release.history ENABLE ROW LEVEL SECURITY; "+
  "REVOKE ALL ON ALL TABLES IN SCHEMA vf_release FROM PUBLIC,anon,authenticated,service_role; "+
  "DO $$ BEGIN IF EXISTS(SELECT FROM pg_roles WHERE rolname='supabase_read_only_user') THEN "+
  "CREATE POLICY release_read ON vf_release.baseline FOR SELECT TO supabase_read_only_user USING (true); "+
  "CREATE POLICY release_read ON vf_release.history FOR SELECT TO supabase_read_only_user USING (true); "+
  "GRANT USAGE ON SCHEMA vf_release TO supabase_read_only_user; "+
  "GRANT SELECT ON vf_release.baseline,vf_release.history TO supabase_read_only_user; "+
  "GRANT EXECUTE ON FUNCTION public.v514_capacidades() TO supabase_read_only_user; END IF; END $$; COMMIT;";
const inspect="SELECT json_build_object('baseline',(SELECT commit_sha FROM vf_release.baseline WHERE singleton),"+
  "'verified',("+baseline+"),'rows',(SELECT coalesce(json_agg(h ORDER BY id),'[]') FROM vf_release.history h))";
function reconcile(snapshot,items){
  requireOK(snapshot?.baseline===stable&&snapshot.verified===true&&Array.isArray(snapshot.rows),'BASELINE_UNVERIFIED');
  requireOK(snapshot.rows.every(r=>/^[0-9a-f]{40}$/.test(r.commit_sha)&&Number.isFinite(Date.parse(r.applied_at))),'INVALID_HISTORY');
  return pending(items,snapshot.rows).map(x=>x.id);
}
// Snapshot captured independently on both projects for the stable release.
// It does not replace a fresh production-side check at promotion time.
const stableSignature='47d2c690cb2e8205658f8a1bef7c948bae61acf40288c2fc99c170f3a22b0ec3';
const surface=String.raw`WITH surface AS (
 SELECT 'column:'||table_name||':'||column_name||':'||udt_name||':'||is_nullable AS item FROM information_schema.columns WHERE table_schema='public' AND table_name in ('profiles','rutinas','entrenos','registros','peso_corporal','sesiones_v48_control','sesiones_planes')
 UNION ALL SELECT 'rpc:'||p.oid::regprocedure::text||':'||p.prosecdef::text||':'||replace(p.prosrc,E'\r\n',E'\n') FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (left(proname,4)='v48_' OR proname='v514_capacidades')
 UNION ALL SELECT 'rls:'||tablename||':'||policyname||':'||cmd||':'||roles::text||':'||coalesce(qual,'')||':'||coalesce(with_check,'') FROM pg_policies WHERE schemaname='public'
) SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') as signature, count(*) as items FROM surface`;
function compareSurface(row){
  requireOK(row?.signature===stableSignature&&Number(row.items)===86,'SCHEMA_DRIFT');
  return row.signature;
}
// Only fixed read-only queries. No migration supplied by the candidate is sent to Testing.
async function testingHistory(items,token){
  if(!token)return {status:'TESTING_LOGIN_REQUIRED'};
  const r=await fetch('https://api.supabase.com/v1/projects/'+ref+'/database/query/read-only',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query:inspect+' AS evidence, s.* FROM ('+surface+') s'})});
  requireOK(![401,403].includes(r.status),'TESTING_AUTH_REQUIRED');
  requireOK(r.ok,'TESTING_HISTORY_UNAVAILABLE');
  const rows=await r.json();
  return {status:'verified',schema:compareSurface(rows[0]),pending:reconcile(rows[0]?.evidence,items)};
}
module.exports={bootstrap,inspect,reconcile,testingHistory,compareSurface,surface,baseline,stableSignature};
