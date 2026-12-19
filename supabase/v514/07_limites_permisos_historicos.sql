\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
CREATE FUNCTION pg_temp.check_ok(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT %',label; END IF; END $$;
-- Frontera exacta del tamaño del día de entrada; el formato archivado agrega bytes.
DO $$ DECLARE d jsonb:='{"id":"size","nombre":"Size","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10","notas":""}]}'; sized jsonb; bad jsonb; n integer;
BEGIN
 n:=1048576-octet_length(d::text);
 sized:=jsonb_set(d,'{exercises,0,notas}',to_jsonb(repeat('x',n)));
 PERFORM pg_temp.check_ok(octet_length(sized::text)=1048576,'exact input boundary');
 PERFORM v48_private.plan(sized);
 BEGIN PERFORM v48_private.plan(jsonb_set(sized,'{exercises,0,notas}',to_jsonb(repeat('x',n+1))));RAISE EXCEPTION 'EXPECTED oversized';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_DAY' THEN RAISE; END IF; END;
 -- Dimensionar el resultado proyectado exactamente a 1 MiB, sin superar la entrada.
 n:=1048576-octet_length(v48_private.archivar_plan(d)::text);
 sized:=jsonb_set(d,'{exercises,0,notas}',to_jsonb(repeat('x',n)));
 PERFORM pg_temp.check_ok(octet_length(v48_private.archivar_plan(sized)::text)=1048576,'exact output boundary');
 BEGIN PERFORM v48_private.archivar_plan(jsonb_set(sized,'{exercises,0,notas}',to_jsonb(repeat('x',n+1))));RAISE EXCEPTION 'EXPECTED projected oversized';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_ARCHIVE_INVALID' THEN RAISE; END IF; END;
 FOREACH bad IN ARRAY ARRAY[jsonb_set(d,'{exercises,0,reps}','null'),jsonb_set(d,'{exercises,0,omitido}','"true"'),jsonb_set(d,'{exercises,0,extra}','1')] LOOP
  BEGIN PERFORM v48_private.archivar_plan(bad);RAISE EXCEPTION 'EXPECTED invalid structure';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_ARCHIVE_INVALID' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN PERFORM v48_private.archivar_plan(jsonb_set(d,'{exercises}',(d->'exercises')||(d->'exercises')));RAISE EXCEPTION 'EXPECTED duplicate';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INVALID_EXERCISE_INSTANCE' THEN RAISE; END IF; END;
 BEGIN PERFORM v48_private.archivar_plan(jsonb_set(d,'{exercises}','[]'));RAISE EXCEPTION 'EXPECTED empty';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'EMPTY_DAY' THEN RAISE; END IF; END;
END $$;
-- El marcador es antiguo; agregar reps al día existente simula variante histórica archivable.
-- No se fabrica plan inicial: se conserva NULL incluso cuando el final sí es confiable.
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
UPDATE public.rutinas SET data=jsonb_set(data,'{sesionActiva,day,exercises,0,reps}','"10"') WHERE profile_id=auth.uid();
SELECT public.v48_finalizar(revision,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',1700000001000,data->'sesionActiva'->'sets','{}') FROM public.rutinas WHERE profile_id=auth.uid();
SELECT pg_temp.check_ok((SELECT plan_inicial IS NULL AND final_estado='disponible' AND plan_final->'exercises'->0->>'reps'='10' FROM public.sesiones_planes WHERE profile_id=auth.uid()),'legacy final only');
-- Propietario A genera ejecución real; B no puede leerla ni modificarla.
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT public.v48_iniciar(0,'ffffffff-ffff-4fff-8fff-ffffffffffff','especial','access',1700000000000,'UTC','{"id":"access","nombre":"Access","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}');
DO $$ BEGIN
 BEGIN UPDATE public.sesiones_planes SET plan_inicial='{}' WHERE profile_id=auth.uid();RAISE EXCEPTION 'EXPECTED immutable initial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_IMMUTABLE' THEN RAISE; END IF; END;
END $$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_ok((SELECT count(*)=0 FROM public.sesiones_planes),'pending hidden even from owner');
RESET ROLE;
SELECT public.v48_finalizar(revision,'ffffffff-ffff-4fff-8fff-ffffffffffff',1700000001000,
 '[{"exerciseInstance":"e","setNumber":1,"peso":20,"reps":10,"completed":true}]',
 '{"e":{"accepted":false,"sets":[{"setNumber":1,"peso":20,"reps":10}]}}') FROM public.rutinas WHERE profile_id=auth.uid();
SELECT pg_temp.check_ok((SELECT count(*)=1 FROM public.registros WHERE profile_id=auth.uid()),'one actual set');
SET LOCAL ROLE authenticated;
SELECT pg_temp.check_ok((SELECT count(*)=1 FROM public.sesiones_planes),'owner sees own finalized only');
DO $$ BEGIN
 BEGIN UPDATE public.sesiones_planes SET plan_final='{}';RAISE EXCEPTION 'EXPECTED UPDATE denied';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.sesiones_planes(profile_id,sesion_id,origen,creada_ms) VALUES(auth.uid(),gen_random_uuid(),'transicion',1);RAISE EXCEPTION 'EXPECTED INSERT denied';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM count(*) FROM public.sesiones_planes;RAISE EXCEPTION 'EXPECTED anon denied';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT public.v48_eliminar('ffffffff-ffff-4fff-8fff-ffffffffffff');
SELECT pg_temp.check_ok(NOT EXISTS(SELECT 1 FROM public.registros WHERE profile_id=auth.uid()),'actual records cascade');
ROLLBACK;
\echo 'PASS extended contracts (rolled back)'
