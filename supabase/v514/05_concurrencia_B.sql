\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SET LOCAL lock_timeout='1s';
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$ BEGIN
 BEGIN
 PERFORM public.v48_iniciar(0,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','especial','race',1700000000000,'UTC','{"id":"race","nombre":"Race","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}');
 RAISE EXCEPTION 'EXPECTED lock contention; A must be open';
 EXCEPTION WHEN lock_not_available THEN NULL; END;
END $$;
ROLLBACK;
\echo 'PASS B serialized behind A; now commit A and run 06'
