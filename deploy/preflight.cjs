'use strict';
// Fixed metadata queries only. No application rows or candidate SQL.
const {requireOK:check,stable,digest}=require('./engine.cjs');
const {surface,compareSurface,bootstrap,baseline,inspect,reconcile}=require('./history.cjs');
const production='wfuxtbxrjkjtdumgylrt',testing='ittogcejkhonwnnjriot';
const extra=String.raw`WITH entries(item) AS (
 SELECT concat_ws('|','table',oid::regclass,relrowsecurity,relforcerowsecurity,relkind) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v')
 UNION ALL SELECT concat_ws('|','col',c.oid::regclass,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v') AND a.attnum>0 AND NOT a.attisdropped
 UNION ALL SELECT concat_ws('|','constraint',conrelid::regclass,conname,pg_get_constraintdef(oid),convalidated) FROM pg_constraint WHERE connamespace='public'::regnamespace
 UNION ALL SELECT concat_ws('|','idx',indexdef) FROM pg_indexes WHERE schemaname='public'
 UNION ALL SELECT concat_ws('|','trigger',pg_get_triggerdef(t.oid),t.tgenabled) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal
 UNION ALL SELECT concat_ws('|','fn',replace(pg_get_functiondef(p.oid),E'\r\n',E'\n'),has_function_privilege('anon',p.oid,'execute'),has_function_privilege('authenticated',p.oid,'execute')) FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid WHERE n.nspname IN ('public','v48_private') AND p.prokind='f'
 UNION ALL SELECT concat_ws('|','grant',c.oid::regclass,r.role,k.priv) FROM pg_class c CROSS JOIN (VALUES ('anon'),('authenticated')) r(role) CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) k(priv) WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p','v') AND has_table_privilege(r.role,c.oid,k.priv)
) SELECT encode(sha256(convert_to(string_agg(item,E'\n' ORDER BY item COLLATE "C"),'UTF8')),'hex') AS extended,count(*) AS total FROM entries`;
const expected='a0586dca3166256b37f502e81b680a323359fd1d113c09b24ca8a9121f1b3c3c';
// Before adoption the read-only role may lack EXECUTE. Verify function source
// via the pinned signatures and effective client grants. Bootstrap itself
// still runs the capability assertion in the transaction.
const metadata=baseline.slice(baseline.indexOf('has_function_privilege'));
const query=`SELECT s.*,e.*,to_regnamespace('vf_release') IS NOT NULL AS installed,
 (${metadata}) AS compatible FROM (${surface}) s CROSS JOIN (${extra}) e`;
// Only for initial adoption. A partial or unexpected installation must stop.
const adoption=bootstrap.replace('CREATE SCHEMA vf_release;',`
DO $guard$ BEGIN
 PERFORM pg_advisory_xact_lock(515,1);
 IF NOT EXISTS(SELECT FROM (${query}) q WHERE NOT installed AND compatible
   AND signature='${require('./history.cjs').stableSignature}' AND items=86
   AND extended='${expected}' AND total=198)
 THEN RAISE EXCEPTION 'BASELINE_DRIFT'; END IF;
END $guard$;
CREATE SCHEMA vf_release;`);
function compare(prod,test){
  check(prod?.compatible===true&&test?.compatible===true&&test.installed===true,'BASELINE_UNVERIFIED');
  check(compareSurface(prod)===compareSurface(test)&&prod.extended===expected&&
    test.extended===expected&&Number(prod.total)===198&&Number(test.total)===198,'SCHEMA_DRIFT');
  check(typeof prod.installed==='boolean','HISTORY_UNKNOWN');
  return {base:stable,signature:prod.signature,extended:expected,adopt:!prod.installed,
    sqlHash:prod.installed?null:digest(adoption)};
}
async function read(ref,token,sql){
  const code=ref===production?'PRODUCTION_READ_AUTH_REQUIRED':'TESTING_AUTH_REQUIRED';
  check(token,code);
  const response=await fetch('https://api.supabase.com/v1/projects/'+ref+'/database/query/read-only',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query:sql})});
  check(![401,403].includes(response.status),code);
  check(response.ok,'METADATA_UNAVAILABLE');
  const rows=await response.json();
  check(Array.isArray(rows)&&rows.length===1,'METADATA_INVALID');
  return rows[0];
}
async function live(keys,items){
  check(keys.production&&keys.production!==keys.testing,'PRODUCTION_READ_AUTH_REQUIRED');
  const [prod,test]=await Promise.all([read(production,keys.production,query),read(testing,keys.testing,query)]);
  const evidence=compare(prod,test);
  const history=async ref=>reconcile((await read(ref,ref===production?keys.production:keys.testing,inspect+' AS evidence')).evidence,items);
  check(!(await history(testing)).length,'TESTING_PENDING');
  const pending=prod.installed?await history(production):items.map(m=>m.id);
  // Future schema changes require a reviewed before/after signature pair.
  check(!pending.length,'NEW_SCHEMA_PROFILE_REQUIRED');
  return evidence;
}
module.exports={read,testing,live,compare,query,adoption,production,expected};
