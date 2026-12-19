\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$ DECLARE c jsonb; BEGIN
 c:=public.v514_capacidades();
 IF c IS DISTINCT FROM '{"version":1,"persistencia_v514":true}'::jsonb THEN RAISE EXCEPTION 'unexpected capability %',c; END IF;
 -- Exact object: no owner, plans, session, SQL body or other private fields.
 IF public.v514_capacidades() IS DISTINCT FROM c THEN RAISE EXCEPTION 'unstable capability'; END IF;
END $$;
ROLLBACK;
\echo 'PASS installed, stable minimal response, authenticated READ ONLY transaction'
BEGIN;
CREATE FUNCTION pg_temp.check_cap(expected boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF public.v514_capacidades() IS DISTINCT FROM jsonb_build_object('version',1,'persistencia_v514',expected) THEN RAISE EXCEPTION 'capability mismatch'; END IF;
END $$;
-- Predicate SPECIFICATION for future client; this is not browser/client integration.
CREATE FUNCTION pg_temp.accept_cap(c jsonb) RETURNS boolean LANGUAGE sql AS $$
 SELECT coalesce(c->'version'='1'::jsonb AND c->'persistencia_v514'='true'::jsonb,false)
$$;
SELECT pg_temp.check_cap(true);
DO $$ BEGIN
 IF pg_temp.accept_cap('{"version":2,"persistencia_v514":true}')
 OR pg_temp.accept_cap('{"version":"1","persistencia_v514":true}')
 OR pg_temp.accept_cap(NULL) OR pg_temp.accept_cap('{}')
 OR pg_temp.accept_cap('{"version":1,"persistencia_v514":false}') THEN RAISE EXCEPTION 'incompatible accepted'; END IF;
 IF has_function_privilege('anon','public.v514_capacidades()','EXECUTE')
 OR has_function_privilege('service_role','public.v514_capacidades()','EXECUTE') THEN RAISE EXCEPTION 'unexpected grant'; END IF;
END $$;
SAVEPOINT absent;
ALTER FUNCTION public.v514_capacidades() RENAME TO test_cap_absent;
DO $$ BEGIN
 BEGIN EXECUTE 'SELECT public.v514_capacidades()'; RAISE EXCEPTION 'expected absent';
 EXCEPTION WHEN undefined_function THEN NULL; END;
END $$;
ROLLBACK TO absent;
SAVEPOINT incompatible;
CREATE OR REPLACE FUNCTION public.v514_capacidades() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT '{"version":2,"persistencia_v514":true}'::jsonb
$$;
DO $$ BEGIN
 IF pg_temp.accept_cap(public.v514_capacidades()) THEN RAISE EXCEPTION 'version 2 accepted'; END IF;
END $$;
ROLLBACK TO incompatible;
SAVEPOINT query_failure;
REVOKE EXECUTE ON FUNCTION public.v514_capacidades() FROM authenticated;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN PERFORM public.v514_capacidades(); RAISE EXCEPTION 'expected permission failure';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK TO query_failure;
SAVEPOINT drift;
-- Same public signature but no archive, as with generic/obsolete V48.
CREATE OR REPLACE FUNCTION public.v48_iniciar(p_revision bigint,p_sesion uuid,p_slot text,p_dia_id text,
 p_inicio_ms bigint,p_zona text,p_dia_especial jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN RETURN '{}'; END $$;
SELECT pg_temp.check_cap(false);
ROLLBACK TO drift;
SAVEPOINT helper_drift;
CREATE OR REPLACE FUNCTION v48_private.archivar_plan(d jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$ BEGIN RETURN '{}'; END $$;
SELECT pg_temp.check_cap(false);
ROLLBACK TO helper_drift;
SAVEPOINT disabled_trigger;
ALTER TABLE public.sesiones_planes DISABLE TRIGGER planes_inmutables;
SELECT pg_temp.check_cap(false);
ROLLBACK TO disabled_trigger;
SAVEPOINT missing_table;
ALTER TABLE public.sesiones_planes RENAME TO planes_missing;
SELECT pg_temp.check_cap(false);
ROLLBACK TO missing_table;
SELECT pg_temp.check_cap(true);
-- Independent reservation guarantee: no capability call required to enforce it.
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
-- Capacidad instalada no equivale a promesa de éxito para cualquier entrada.
SELECT pg_temp.check_cap(true);
DO $$ DECLARE before_row jsonb; BEGIN
 SELECT to_jsonb(r) INTO before_row FROM public.rutinas r WHERE profile_id=auth.uid();
 BEGIN
 PERFORM public.v48_iniciar(0,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','especial','test',1700000000000,'UTC',
 '{"id":"test","nombre":"Test","exercises":[{"id":"e","nombre":"Remo con barra","series":"1"}]}');
 RAISE EXCEPTION 'expected invalid archive';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_ARCHIVE_INVALID' THEN RAISE; END IF; END;
 IF (SELECT to_jsonb(r) FROM public.rutinas r WHERE profile_id=auth.uid()) IS DISTINCT FROM before_row
 OR EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=auth.uid()) THEN RAISE EXCEPTION 'partial invalid reservation'; END IF;
END $$;
CREATE FUNCTION pg_temp.suppress_archive() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
CREATE TRIGGER test_suppress BEFORE INSERT ON public.sesiones_planes FOR EACH ROW EXECUTE FUNCTION pg_temp.suppress_archive();
SELECT pg_temp.check_cap(false);
DO $$ DECLARE before_row jsonb; BEGIN
 SELECT to_jsonb(r) INTO before_row FROM public.rutinas r WHERE profile_id=auth.uid();
 BEGIN
 PERFORM public.v48_iniciar(0,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','especial','test',1700000000000,'UTC',
 '{"id":"test","nombre":"Test","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}');
 RAISE EXCEPTION 'expected archive failure';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_ARCHIVE_MISSING' THEN RAISE; END IF; END;
 IF (SELECT to_jsonb(r) FROM public.rutinas r WHERE profile_id=auth.uid()) IS DISTINCT FROM before_row
 OR EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=auth.uid()) THEN RAISE EXCEPTION 'partial reservation'; END IF;
END $$;
ROLLBACK;
\echo 'PASS absent, incompatible response specification, query permission failure, implementation drift, missing table, trigger drift, suppressed insert rollback'
