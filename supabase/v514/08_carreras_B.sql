\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SET LOCAL lock_timeout='1s';
SELECT set_config('test.action', :'action',true);
DO $$ BEGIN
 BEGIN PERFORM v514_test.act(current_setting('test.action'));RAISE EXCEPTION 'EXPECTED contention: A must hold lock';
 EXCEPTION WHEN lock_not_available THEN NULL;END;
END $$;
ROLLBACK;
\echo 'PASS contention; commit A, then execute retry in a new transaction'
