\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SELECT set_config('test.expected', :'expected',true);
SELECT v514_test.act(:'action');
DO $$ DECLARE o uuid:='11111111-1111-4111-8111-111111111111';e text:=current_setting('test.expected');
BEGIN
 IF (SELECT estado FROM public.sesiones_v48_control WHERE profile_id=o AND sesion_id='99999999-9999-4999-8999-999999999999') IS DISTINCT FROM e THEN RAISE EXCEPTION 'wrong terminal'; END IF;
 IF e='finalizada' THEN
  IF (SELECT count(*) FROM public.entrenos WHERE profile_id=o)<>1 OR (SELECT count(*) FROM public.sesiones_planes WHERE profile_id=o AND final_estado='disponible')<>1 THEN RAISE EXCEPTION 'duplicate or missing final archive'; END IF;
 ELSIF e='eliminada' THEN
  IF EXISTS(SELECT 1 FROM public.entrenos WHERE profile_id=o) OR EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=o) OR EXISTS(SELECT 1 FROM public.registros WHERE profile_id=o) THEN RAISE EXCEPTION 'resurrection'; END IF;
 ELSE RAISE EXCEPTION 'UNKNOWN_EXPECTED';END IF;
END $$;
COMMIT;
