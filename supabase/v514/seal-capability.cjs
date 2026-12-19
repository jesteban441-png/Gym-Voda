const fs=require('fs'),path=require('path'),crypto=require('crypto');
const file=path.join(__dirname,'01_planes_candidata.sql');
const sql=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
// Fixed source fingerprints, produced OFFLINE from reviewed candidate, never from live DB.
const signatures={archivar_plan:'jsonb',planes_inmutables:'',cerrar_plan:'uuid,uuid,uuid,jsonb,bigint',v48_iniciar:'bigint,uuid,text,text,bigint,text,jsonb',v48_finalizar:'bigint,uuid,bigint,jsonb,jsonb',v48_cancelar:'bigint,uuid'};
const rows=[];
for(const [name,args] of Object.entries(signatures)){
 const schema=name.startsWith('v48_')?'public':'v48_private';
 const re=new RegExp('CREATE(?: OR REPLACE)? FUNCTION '+schema+'\\.'+name+'\\([\\s\\S]*?AS \\$\\$([\\s\\S]*?)\\$\\$;');
 const match=sql.match(re);if(!match)throw Error(name);
 const hash=crypto.createHash('sha256').update(match[1]).digest('hex');
 rows.push(`      ('${schema}.${name}(${args})','${hash}',${schema==='public'})`);
}
const block=`-- BEGIN V514 CAPABILITY (node supabase/v514/seal-capability.cjs)
-- Huellas fijas de esta candidata. Un cambio de cuerpo exige revisión y resellado local.
CREATE FUNCTION public.v514_capacidades() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $cap$
  SELECT pg_catalog.jsonb_build_object('version',1,'persistencia_v514',
    NOT EXISTS (
      SELECT 1 FROM (VALUES
${rows.join(',\n')}
      ) expected(signature,sha256,definer)
      LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(expected.signature)
      LEFT JOIN pg_catalog.pg_language l ON l.oid=p.prolang
      WHERE p.oid IS NULL OR l.lanname IS DISTINCT FROM 'plpgsql'
        OR p.prosecdef IS DISTINCT FROM expected.definer
        OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='postgres')
        OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
        OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
          pg_catalog.replace(p.prosrc,E'\\r\\n',E'\\n'),'UTF8')),'hex') IS DISTINCT FROM expected.sha256
    )
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid=pg_catalog.to_regclass('public.sesiones_planes') AND c.relrowsecurity AND c.relkind='r')
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid=pg_catalog.to_regclass('public.sesiones_planes')
      AND t.tgname='planes_inmutables' AND t.tgenabled='O' AND t.tgtype=19
      AND t.tgfoid=pg_catalog.to_regprocedure('v48_private.planes_inmutables()'))
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid IN (pg_catalog.to_regclass('public.sesiones_planes'),pg_catalog.to_regclass('public.rutinas'))
      AND NOT t.tgisinternal AND (t.tgenabled NOT IN ('O','A')
        OR (t.tgrelid=pg_catalog.to_regclass('public.sesiones_planes') AND t.tgname<>'planes_inmutables')))
  );
$cap$;
REVOKE ALL ON FUNCTION public.v514_capacidades() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v514_capacidades() TO authenticated;
-- END V514 CAPABILITY`;
const re=/-- BEGIN V514 CAPABILITY[\s\S]*?-- END V514 CAPABILITY/;
const next=re.test(sql)?sql.replace(re,()=>block):sql.replace('COMMIT;',block+'\nCOMMIT;');
if(process.argv.includes('--check')){if(next!==sql)throw Error('Capability fingerprints stale');console.log('PASS fixed capability fingerprints');}
else fs.writeFileSync(file,next);
