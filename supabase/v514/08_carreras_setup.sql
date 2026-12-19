-- Una base fixture FRESCA por escenario. psql -v first=reserve|finish|remove
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SELECT set_config('test.first', :'first',true);
CREATE SCHEMA v514_test;
CREATE FUNCTION v514_test.act(action text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r bigint;sid uuid:='99999999-9999-4999-8999-999999999999';d jsonb:='{"id":"race2","nombre":"Race2","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
 SELECT revision INTO r FROM public.rutinas WHERE profile_id=auth.uid();
 IF action='reserve' THEN RETURN public.v48_iniciar(r,sid,'especial','race2',1700000000000,'UTC',d);
 ELSIF action='finish' THEN RETURN public.v48_finalizar(r,sid,1700000001000,v48_private.plan(d),'{}');
 ELSIF action='remove' THEN RETURN public.v48_eliminar(sid);
 ELSE RAISE EXCEPTION 'UNKNOWN_TEST_ACTION';END IF;
END $$;
DO $$ BEGIN
 IF current_setting('test.first') NOT IN ('reserve','finish','remove') THEN RAISE EXCEPTION 'UNKNOWN_FIRST'; END IF;
 IF current_setting('test.first') IN ('finish','remove') THEN PERFORM v514_test.act('reserve'); END IF;
 IF current_setting('test.first')='remove' THEN PERFORM v514_test.act('finish'); END IF;
END $$;
COMMIT;
