\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SET LOCAL application_name='v514_concurrency_A';
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT public.v48_iniciar(0,'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','especial','race',1700000000000,'UTC','{"id":"race","nombre":"Race","exercises":[{"id":"e","nombre":"Remo con barra","series":"1","reps":"10"}]}');
\echo 'A mantiene transacción abierta. Ejecutar B en segunda conexión ANTES de COMMIT.'
\prompt 'B terminó con bloqueo esperado; Enter para confirmar A: ' ready
COMMIT;
