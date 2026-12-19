-- -v action=reserve|finish|remove, según escenario del README.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
SET LOCAL application_name='v514_race_A';
SELECT v514_test.act(:'action');
\prompt 'A retiene lock: ejecutar B; true tras PASS, false para abortar: ' ready
\if :ready
COMMIT;
\else
ROLLBACK;
\endif
