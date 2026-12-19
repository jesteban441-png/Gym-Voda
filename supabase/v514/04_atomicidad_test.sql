\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
CREATE FUNCTION pg_temp.fail_archive() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'INJECTED_ARCHIVE_FAILURE'; END $$;
CREATE TRIGGER test_fail_archive BEFORE INSERT OR UPDATE ON public.sesiones_planes FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_archive();
DO $$
DECLARE d jsonb:='{"id":"atomic","nombre":"Atomic","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}';e jsonb; before_data jsonb;
BEGIN
 SELECT data INTO before_data FROM public.rutinas WHERE profile_id=auth.uid();
 BEGIN PERFORM public.v48_iniciar(0,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','especial','atomic',1700000000000,'UTC',d);RAISE EXCEPTION 'EXPECTED failure';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_ARCHIVE_FAILURE' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=auth.uid()) OR (SELECT data FROM public.rutinas WHERE profile_id=auth.uid())<>before_data THEN RAISE EXCEPTION 'partial reserve'; END IF;
END $$;
DROP TRIGGER test_fail_archive ON public.sesiones_planes;
SELECT public.v48_iniciar(0,'cccccccc-cccc-4ccc-8ccc-cccccccccccc','especial','atomic',1700000000000,'UTC','{"id":"atomic","nombre":"Atomic","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}');
CREATE TRIGGER test_fail_archive BEFORE UPDATE ON public.sesiones_planes FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_archive();
DO $$ DECLARE r public.rutinas;xs jsonb; refs jsonb;
BEGIN
 SELECT * INTO r FROM public.rutinas WHERE profile_id=auth.uid();
 xs:='[{"exerciseInstance":"e","setNumber":1,"peso":20,"reps":10,"completed":true}]';
 refs:='{"e":{"accepted":false,"sets":[{"setNumber":1,"peso":20,"reps":10}]}}';
 BEGIN PERFORM public.v48_finalizar(r.revision,'cccccccc-cccc-4ccc-8ccc-cccccccccccc',1700000001000,xs,refs);RAISE EXCEPTION 'EXPECTED failure';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'INJECTED_ARCHIVE_FAILURE' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.entrenos WHERE profile_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.registros WHERE profile_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.sesiones_v48_control WHERE profile_id=auth.uid()) THEN RAISE EXCEPTION 'partial close'; END IF;
 IF (SELECT data FROM public.rutinas WHERE profile_id=auth.uid())<>r.data THEN RAISE EXCEPTION 'lost active session'; END IF;
END $$;
DROP TRIGGER test_fail_archive ON public.sesiones_planes;
SELECT public.v48_cancelar(revision,'cccccccc-cccc-4ccc-8ccc-cccccccccccc') FROM public.rutinas WHERE profile_id=auth.uid();
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=auth.uid()) THEN RAISE EXCEPTION 'cancel orphan'; END IF; END $$;
-- Normal V48: misma firma, ningún archivo.
UPDATE public.rutinas SET data=jsonb_set(data,'{personalizada,days}','[{"id":"normal","nombre":"Normal","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}]') WHERE profile_id=auth.uid();
SELECT public.v48_iniciar(revision,'dddddddd-dddd-4ddd-8ddd-dddddddddddd','personalizada','normal',1700000000000,'UTC') FROM public.rutinas WHERE profile_id=auth.uid();
SELECT public.v48_guardar_sesion(revision,'dddddddd-dddd-4ddd-8ddd-dddddddddddd',data->'sesionActiva'->'sets','{}') FROM public.rutinas WHERE profile_id=auth.uid();
SELECT public.v48_finalizar(revision,'dddddddd-dddd-4ddd-8ddd-dddddddddddd',1700000001000,data->'sesionActiva'->'sets','{}') FROM public.rutinas WHERE profile_id=auth.uid();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=auth.uid()) OR (SELECT count(*) FROM public.entrenos WHERE profile_id=auth.uid())<>1 THEN RAISE EXCEPTION 'normal regression'; END IF;
END $$;
ROLLBACK;
\echo 'PASS atomicity and normal compatibility (rolled back)'
