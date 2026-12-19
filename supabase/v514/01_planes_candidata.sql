-- CANDIDATA LOCAL V51.4. NO EJECUTADA. Requiere V48 01/02/07/12.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
 IF current_user <> 'postgres' THEN RAISE EXCEPTION 'POSTGRES_REQUIRED'; END IF;
 IF to_regprocedure('public.v48_guardar_sesion(bigint,uuid,jsonb,jsonb,jsonb)') IS NULL
 OR to_regprocedure('v48_private.nombre_canonico(text)') IS NULL THEN RAISE EXCEPTION 'V513_REQUIRED'; END IF;
END $$;
-- Barrera: ninguna reserva/cierre puede cruzar la clasificación de transición.
LOCK TABLE public.rutinas IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.entrenos IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.sesiones_planes (
 profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 sesion_id uuid NOT NULL,
 entreno_id uuid,
 origen text NOT NULL CHECK(origen IN ('reserva','transicion')),
 formato_version integer NOT NULL DEFAULT 1 CHECK(formato_version=1),
 plan_inicial jsonb,
 plan_final jsonb,
 final_estado text NOT NULL DEFAULT 'pendiente' CHECK(final_estado IN ('pendiente','disponible','no_disponible')),
 creada_ms bigint NOT NULL,
 final_ms bigint,
 PRIMARY KEY(profile_id,sesion_id),
 UNIQUE(entreno_id),
 FOREIGN KEY(entreno_id,profile_id) REFERENCES public.entrenos(id,profile_id) ON DELETE CASCADE,
 CHECK((origen='reserva' AND plan_inicial IS NOT NULL) OR (origen='transicion' AND plan_inicial IS NULL)),
 CHECK(plan_inicial IS NULL OR (jsonb_typeof(plan_inicial)='object' AND octet_length(plan_inicial::text)<=1048576)),
 CHECK(plan_final IS NULL OR (jsonb_typeof(plan_final)='object' AND octet_length(plan_final::text)<=1048576)),
 CHECK((final_estado='pendiente' AND entreno_id IS NULL AND plan_final IS NULL AND final_ms IS NULL)
 OR (final_estado='disponible' AND entreno_id IS NOT NULL AND plan_final IS NOT NULL AND final_ms IS NOT NULL)
 OR (final_estado='no_disponible' AND origen='transicion' AND entreno_id IS NOT NULL AND plan_final IS NULL AND final_ms IS NOT NULL))
);
REVOKE ALL ON public.sesiones_planes FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.sesiones_planes ENABLE ROW LEVEL SECURITY;
CREATE POLICY planes_owner_read ON public.sesiones_planes FOR SELECT TO authenticated
 USING(profile_id=auth.uid() AND entreno_id IS NOT NULL);
GRANT SELECT ON public.sesiones_planes TO authenticated;

CREATE FUNCTION v48_private.archivar_plan(d jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE e jsonb; xs jsonb:='[]'; result jsonb;
BEGIN
 PERFORM v48_private.plan(d);
 IF jsonb_typeof(d->'id') IS DISTINCT FROM 'string' OR nullif(d->>'id','') IS NULL
 OR jsonb_typeof(d->'nombre') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'PLAN_ARCHIVE_INVALID'; END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(d->'exercises') LOOP
  IF jsonb_typeof(e->'reps') IS DISTINCT FROM 'string'
  OR (e ? 'omitido' AND jsonb_typeof(e->'omitido')<>'boolean')
  OR (e ? 'extra' AND jsonb_typeof(e->'extra')<>'boolean') THEN RAISE EXCEPTION 'PLAN_ARCHIVE_INVALID'; END IF;
  xs:=xs || jsonb_build_array(jsonb_build_object('id',e->'id','nombre',e->'nombre',
    'series',e->'series','reps',e->'reps','omitido',coalesce(e->'omitido','false'::jsonb),
    'extra',coalesce(e->'extra','false'::jsonb),'notas',coalesce(e->'notas','""'::jsonb)));
 END LOOP;
 result:=jsonb_build_object('version',1,'id',d->'id','nombre',d->'nombre',
 'specialGroups',d->'specialGroups','fullBody',d->'fullBody','exercises',xs);
 IF octet_length(result::text)>1048576 THEN RAISE EXCEPTION 'PLAN_ARCHIVE_INVALID'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION v48_private.planes_inmutables() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.profile_id,NEW.sesion_id,NEW.origen,NEW.formato_version,NEW.plan_inicial,NEW.creada_ms)
 IS DISTINCT FROM (OLD.profile_id,OLD.sesion_id,OLD.origen,OLD.formato_version,OLD.plan_inicial,OLD.creada_ms)
 OR OLD.final_estado<>'pendiente' THEN RAISE EXCEPTION 'PLAN_IMMUTABLE'; END IF;
 IF NEW.entreno_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.entrenos e
 WHERE e.id=NEW.entreno_id AND e.profile_id=NEW.profile_id AND e.sesion_id=NEW.sesion_id AND e.is_special)
 THEN RAISE EXCEPTION 'PLAN_WORKOUT_MISMATCH'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER planes_inmutables BEFORE UPDATE ON public.sesiones_planes
 FOR EACH ROW EXECUTE FUNCTION v48_private.planes_inmutables();

-- Marcadores explícitos; no se infiere antigüedad por timestamps del cliente.
INSERT INTO public.sesiones_planes(profile_id,sesion_id,origen,creada_ms)
 SELECT profile_id,(data->'sesionActiva'->>'sessionId')::uuid,'transicion',
 (extract(epoch FROM clock_timestamp())*1000)::bigint FROM public.rutinas
 WHERE data->'sesionActiva'->>'schemaVersion'='48' AND data->'sesionActiva'->>'slot'='especial';

CREATE FUNCTION v48_private.cerrar_plan(owner_id uuid,session_id uuid,workout_id uuid,d jsonb,at_ms bigint) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.sesiones_planes; frozen jsonb; availability text:='disponible';
BEGIN
 SELECT * INTO p FROM public.sesiones_planes WHERE profile_id=owner_id AND sesion_id=session_id FOR UPDATE;
 IF NOT FOUND OR p.final_estado<>'pendiente' THEN RAISE EXCEPTION 'PLAN_ARCHIVE_MISSING'; END IF;
 IF p.origen='transicion' THEN
  BEGIN frozen:=v48_private.archivar_plan(d);
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM NOT IN ('PLAN_ARCHIVE_INVALID','INVALID_DAY','INVALID_EXERCISE_INSTANCE','EMPTY_DAY') THEN RAISE; END IF;
   frozen:=NULL;availability:='no_disponible';
  END;
 ELSE frozen:=v48_private.archivar_plan(d);
 END IF;
 UPDATE public.sesiones_planes SET plan_final=frozen,final_estado=availability,entreno_id=workout_id,final_ms=at_ms
 WHERE profile_id=owner_id AND sesion_id=session_id;
END $$;


CREATE OR REPLACE FUNCTION public.v48_iniciar(p_revision bigint,p_sesion uuid,p_slot text,p_dia_id text,
  p_inicio_ms bigint,p_zona text,p_dia_especial jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.rutinas := v48_private.bloquear(); dia jsonb; sesion jsonb; previo jsonb := r.data->'sesionActiva';
BEGIN
  IF p_sesion IS NULL OR p_slot IS NULL OR p_slot NOT IN ('personalizada','automatica','enfocada','especial')
    OR nullif(p_dia_id,'') IS NULL THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
  IF EXISTS(SELECT 1 FROM public.sesiones_v48_control WHERE profile_id=r.profile_id AND sesion_id=p_sesion) THEN
    RAISE EXCEPTION 'SESSION_TERMINAL'; END IF;
  IF coalesce(previo,'null'::jsonb) <> 'null'::jsonb THEN
    IF previo->>'sessionId'=p_sesion::text AND previo->>'slot'=p_slot AND previo->>'dayId'=p_dia_id
      AND (previo->>'startedAt')::bigint=p_inicio_ms AND previo->>'timezone'=p_zona THEN
      IF p_slot='especial' THEN
        IF NOT EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=r.profile_id AND sesion_id=p_sesion) THEN RAISE EXCEPTION 'PLAN_ARCHIVE_MISSING'; END IF;
        IF EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=r.profile_id AND sesion_id=p_sesion AND origen='reserva'
          AND plan_inicial IS DISTINCT FROM v48_private.archivar_plan(p_dia_especial)) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
      END IF;
      RETURN v48_private.respuesta(r.profile_id,p_sesion);
    END IF;
    RAISE EXCEPTION 'ACTIVE_SESSION_EXISTS';
  END IF;
  IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF p_inicio_ms IS NULL OR p_inicio_ms<=0 OR p_inicio_ms>(extract(epoch FROM clock_timestamp())*1000)::bigint+60000
    OR p_zona IS NULL OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_zona) THEN
    RAISE EXCEPTION 'INVALID_START_TIME'; END IF;
  IF p_slot='especial' THEN
    dia := p_dia_especial;
  ELSE
    SELECT value INTO dia FROM jsonb_array_elements(coalesce(r.data->p_slot->'days','[]'))
      WHERE value->>'id'=p_dia_id;
  END IF;
  IF dia IS NULL OR dia->>'id' IS DISTINCT FROM p_dia_id THEN RAISE EXCEPTION 'DAY_NOT_FOUND'; END IF;
  sesion := jsonb_build_object('schemaVersion',48,'sessionId',p_sesion,'slot',p_slot,
    'dayId',p_dia_id,'dayNombre',dia->>'nombre','startedAt',p_inicio_ms,'timezone',p_zona,
    'day',dia,'sets',v48_private.series(dia,v48_private.plan(dia)),'references','{}'::jsonb);
  IF p_slot='especial' THEN
    INSERT INTO public.sesiones_planes(profile_id,sesion_id,origen,plan_inicial,creada_ms)
    VALUES(r.profile_id,p_sesion,'reserva',v48_private.archivar_plan(dia),(extract(epoch FROM clock_timestamp())*1000)::bigint);
    -- Independiente de capacidades: detectar incluso una inserción suprimida.
    IF NOT EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=r.profile_id
      AND sesion_id=p_sesion AND origen='reserva' AND final_estado='pendiente'
      AND plan_inicial=v48_private.archivar_plan(dia)) THEN
      RAISE EXCEPTION 'PLAN_ARCHIVE_MISSING';
    END IF;
  END IF;
  UPDATE public.rutinas SET data=jsonb_set(data,'{sesionActiva}',sesion,true) WHERE profile_id=r.profile_id;
  RETURN v48_private.respuesta(r.profile_id,p_sesion);
END $$;

CREATE OR REPLACE FUNCTION public.v48_finalizar(p_revision bigint,p_sesion uuid,p_fin_ms bigint,
  p_series jsonb,p_referencias jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.rutinas := v48_private.bloquear(); s jsonb := r.data->'sesionActiva';
  c public.sesiones_v48_control; n jsonb; refs jsonb; h bytea; id_entreno uuid := gen_random_uuid();
  dia jsonb; fila jsonb; e jsonb; nombre text; fecha text; referencia jsonb;
  referencias jsonb := coalesce(r.data->'referenciasEjercicios','{}'); aceptadas jsonb := '{}';
  ahora bigint := (extract(epoch FROM clock_timestamp())*1000)::bigint;
BEGIN
  IF p_sesion IS NULL OR p_fin_ms IS NULL THEN RAISE EXCEPTION 'INVALID_CLOSE'; END IF;
  IF jsonb_typeof(p_series) IS DISTINCT FROM 'array' OR jsonb_typeof(p_referencias) IS DISTINCT FROM 'object'
    OR octet_length(p_series::text)>1048576 OR octet_length(p_referencias::text)>1048576 THEN
    RAISE EXCEPTION 'INVALID_CLOSE'; END IF;
  SELECT * INTO c FROM public.sesiones_v48_control WHERE profile_id=r.profile_id AND sesion_id=p_sesion;
  IF FOUND THEN
    IF c.estado<>'finalizada' THEN RETURN v48_private.respuesta(r.profile_id,p_sesion); END IF;
    IF jsonb_typeof(p_series) IS DISTINCT FROM 'array' OR jsonb_typeof(p_referencias) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'INVALID_CLOSE'; END IF;
    SELECT jsonb_agg(value ORDER BY value->>'exerciseInstance',(value->>'setNumber')::integer)
      INTO n FROM jsonb_array_elements(p_series);
    h := v48_private.hash_cierre(p_sesion,p_fin_ms,n,p_referencias);
    IF c.contenido_sha256 IS DISTINCT FROM h THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN v48_private.respuesta(r.profile_id,p_sesion);
  END IF;
  IF s->>'sessionId' IS DISTINCT FROM p_sesion::text THEN RAISE EXCEPTION 'SESSION_NOT_ACTIVE'; END IF;
  IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
  IF p_fin_ms < (s->>'startedAt')::bigint OR p_fin_ms>ahora+60000 THEN RAISE EXCEPTION 'INVALID_END_TIME'; END IF;
  dia := s->'day'; n := v48_private.series(dia,p_series);
  refs := v48_private.referencias(dia,n,p_referencias,true);
  h := v48_private.hash_cierre(p_sesion,p_fin_ms,n,refs);
  fecha := to_char(to_timestamp((s->>'startedAt')::numeric/1000) AT TIME ZONE (s->>'timezone'),'YYYY-MM-DD');
  INSERT INTO public.entrenos(id,profile_id,date,day_id,day_nombre,sets_totales,sets_completados,
    created_at,is_manual,is_special,routine_origin,sesion_id,inicio_ms,fin_ms,zona_horaria)
  VALUES(id_entreno,r.profile_id,fecha,s->>'dayId',s->>'dayNombre',
    -- V51.3: ÚNICO cambio real de esta función. Antes: jsonb_array_length(n).
    -- Ahora excluye las series de ejercicios con "omitido":true. No hace
    -- falta tocar sets_completados: un ejercicio omitido nunca puede tener
    -- completed=true (ver v48_private.series más arriba), así que ya queda
    -- en 0 sin ningún cambio.
    (SELECT count(*) FROM jsonb_array_elements(n) x
      WHERE NOT coalesce((SELECT (y->>'omitido')::boolean FROM jsonb_array_elements(dia->'exercises') y
        WHERE y->>'id'=x->>'exerciseInstance'),false)),
    (SELECT count(*) FROM jsonb_array_elements(n) x WHERE (x->>'completed')::boolean),
    ahora,false,s->>'slot'='especial',s->>'slot',p_sesion,(s->>'startedAt')::bigint,p_fin_ms,s->>'timezone');
  FOR e IN SELECT value FROM jsonb_array_elements(dia->'exercises') LOOP
    nombre := v48_private.nombre_canonico(e->>'nombre');
    FOR fila IN SELECT value FROM jsonb_array_elements(n)
      WHERE value->>'exerciseInstance'=e->>'id' AND (value->>'completed')::boolean LOOP
      INSERT INTO public.registros(id,profile_id,exercise,peso,reps,series,set_number,date,created_at,
        entreno_id,ejercicio_instancia)
      VALUES(gen_random_uuid(),r.profile_id,nombre,(fila->>'peso')::numeric,fila->>'reps','1',
        (fila->>'setNumber')::integer,fecha,ahora,id_entreno,e->>'id');
    END LOOP;
    IF coalesce((refs->(e->>'id')->>'accepted')::boolean,false) THEN
      referencia := refs->(e->>'id')->'sets';
      IF aceptadas ? nombre AND aceptadas->nombre IS DISTINCT FROM referencia THEN
        RAISE EXCEPTION 'CONFLICTING_EXERCISE_REFERENCES'; END IF;
      aceptadas := aceptadas || jsonb_build_object(nombre,referencia);
      referencias := referencias || jsonb_build_object(nombre,jsonb_build_object('series',referencia,
        'updatedAt',ahora,'sourceSessionId',p_sesion));
    END IF;
  END LOOP;
  IF s->>'slot'='especial' THEN
    PERFORM v48_private.cerrar_plan(r.profile_id,p_sesion,id_entreno,dia,ahora);
  END IF;
  UPDATE public.rutinas SET data=(data-'sesionActiva') || jsonb_build_object(
    'sesionActiva',NULL,'referenciasEjercicios',referencias) WHERE profile_id=r.profile_id;
  INSERT INTO public.sesiones_v48_control(profile_id,sesion_id,entreno_id,estado,contenido_sha256,creada_ms)
    VALUES(r.profile_id,p_sesion,id_entreno,'finalizada',h,ahora);
  RETURN v48_private.respuesta(r.profile_id,p_sesion);
END $$;

CREATE OR REPLACE FUNCTION public.v48_cancelar(p_revision bigint,p_sesion uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.rutinas := v48_private.bloquear();
BEGIN
  IF p_sesion IS NULL THEN RAISE EXCEPTION 'INVALID_SESSION'; END IF;
  IF EXISTS(SELECT 1 FROM public.sesiones_v48_control WHERE profile_id=r.profile_id AND sesion_id=p_sesion) THEN
    RETURN v48_private.respuesta(r.profile_id,p_sesion); END IF;
  IF r.data->'sesionActiva'->>'sessionId' IS DISTINCT FROM p_sesion::text THEN RAISE EXCEPTION 'SESSION_NOT_ACTIVE'; END IF;
  IF r.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'REVISION_CONFLICT' USING ERRCODE='40001'; END IF;
  DELETE FROM public.sesiones_planes WHERE profile_id=r.profile_id AND sesion_id=p_sesion AND entreno_id IS NULL;
  UPDATE public.rutinas SET data=jsonb_set(data,'{sesionActiva}','null',true) WHERE profile_id=r.profile_id;
  INSERT INTO public.sesiones_v48_control(profile_id,sesion_id,estado,creada_ms)
    VALUES(r.profile_id,p_sesion,'cancelada',(extract(epoch FROM clock_timestamp())*1000)::bigint);
  RETURN v48_private.respuesta(r.profile_id,p_sesion);
END $$;

REVOKE ALL ON FUNCTION v48_private.archivar_plan(jsonb),v48_private.planes_inmutables(),v48_private.cerrar_plan(uuid,uuid,uuid,jsonb,bigint) FROM PUBLIC,anon,authenticated,service_role;
-- CREATE OR REPLACE conserva firmas, propietarios y grants previos.
-- BEGIN V514 CAPABILITY (node supabase/v514/seal-capability.cjs)
-- Huellas fijas de esta candidata. Un cambio de cuerpo exige revisión y resellado local.
CREATE FUNCTION public.v514_capacidades() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $cap$
  SELECT pg_catalog.jsonb_build_object('version',1,'persistencia_v514',
    NOT EXISTS (
      SELECT 1 FROM (VALUES
      ('v48_private.archivar_plan(jsonb)','c26978fde2dc25507b3b82b8f75e9e3495d7a758a68cd67a90c8185a0e4cd1d5',false),
      ('v48_private.planes_inmutables()','e20eebca4583d3dd528a2db96351bf5683410079ef73b8e799f55b8bca153242',false),
      ('v48_private.cerrar_plan(uuid,uuid,uuid,jsonb,bigint)','7afe7413d9f7f9497c2cce01c86abf1f7b9f068e696159a1af731cad7dc0c34a',false),
      ('public.v48_iniciar(bigint,uuid,text,text,bigint,text,jsonb)','8bb22880195c0a25d99fa0bb8fa8cc917aca22ff1538c3ba4b236410230baaa4',true),
      ('public.v48_finalizar(bigint,uuid,bigint,jsonb,jsonb)','33f2dbbfd0b2b52fbecdef72cfcbe4220fd866b090bf8de8d64d18bcaf464001',true),
      ('public.v48_cancelar(bigint,uuid)','2554a86136522f61b39f9ef1f2ed41a3b65ec3dcc0be0da8ada825f5830de61b',true)
      ) expected(signature,sha256,definer)
      LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(expected.signature)
      LEFT JOIN pg_catalog.pg_language l ON l.oid=p.prolang
      WHERE p.oid IS NULL OR l.lanname IS DISTINCT FROM 'plpgsql'
        OR p.prosecdef IS DISTINCT FROM expected.definer
        OR p.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname='postgres')
        OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
        OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
          pg_catalog.replace(p.prosrc,E'\r\n',E'\n'),'UTF8')),'hex') IS DISTINCT FROM expected.sha256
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
-- END V514 CAPABILITY
COMMIT;
