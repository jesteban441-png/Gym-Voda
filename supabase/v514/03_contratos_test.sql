\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF; END $$;
CREATE FUNCTION pg_temp.assert_true(b boolean,label text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF b IS DISTINCT FROM true THEN RAISE EXCEPTION 'ASSERT: %',label; END IF; END $$;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$
DECLARE o uuid:='11111111-1111-4111-8111-111111111111'; sid uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 d jsonb:='{"id":"special","nombre":"Sintético","specialGroups":["pecho"],"exercises":[{"id":"z","nombre":"Press de banca con barra","series":"1","reps":"8-12"},{"id":"a","nombre":"Remo con barra","series":"1","reps":"10"}]}';
 e jsonb; first_e jsonb; xs jsonb; final_d jsonb; wid uuid; slots jsonb; n bigint;
BEGIN
 SELECT data INTO slots FROM public.rutinas WHERE profile_id=o;
 e:=public.v48_iniciar(0,sid,'especial','special',1700000000000,'UTC',d);first_e:=e;
 PERFORM pg_temp.assert_true((SELECT plan_inicial->'exercises'->0->>'id'='z' AND final_estado='pendiente' FROM public.sesiones_planes WHERE profile_id=o),'initial order and pending');
 PERFORM pg_temp.assert_true(public.v48_iniciar(0,sid,'especial','special',1700000000000,'UTC',d)=e,'lost response / identical retry');
 BEGIN
  PERFORM public.v48_iniciar(0,sid,'especial','special',1700000000000,'UTC',jsonb_set(d,'{exercises,0,reps}','"99"'));
  RAISE EXCEPTION 'EXPECTED divergent start';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'IDEMPOTENCY_CONFLICT' THEN RAISE; END IF; END;
 -- Omisión, restauración y extra; las tres modificaciones usan la RPC existente.
 final_d:=jsonb_set(d,'{exercises,1,omitido}','true');xs:=e->'data'->'sesionActiva'->'sets';
 e:=public.v48_guardar_sesion((e->>'revision')::bigint,sid,xs,'{}',final_d);
 final_d:=jsonb_set(final_d,'{exercises,1,omitido}','false');
 e:=public.v48_guardar_sesion((e->>'revision')::bigint,sid,xs,'{}',final_d);
 final_d:=jsonb_set(final_d,'{exercises,1,omitido}','true');
 final_d:=jsonb_set(final_d,'{exercises}',(final_d->'exercises')||'[{"id":"extra","nombre":"Curl con barra","series":"1","reps":"12","extra":true}]');
 xs:=v48_private.plan(final_d);
 e:=public.v48_guardar_sesion((e->>'revision')::bigint,sid,xs,'{}',final_d);
 BEGIN
  PERFORM public.v48_finalizar(0,sid,1700000001000,xs,'{}');RAISE EXCEPTION 'EXPECTED revision';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 e:=public.v48_finalizar((e->>'revision')::bigint,sid,1700000001000,xs,'{}');
 wid:=(e->'terminal'->>'entrenoId')::uuid;
 PERFORM pg_temp.assert_true((SELECT plan_inicial=v48_private.archivar_plan(d) AND plan_final=v48_private.archivar_plan(final_d) AND entreno_id=wid FROM public.sesiones_planes WHERE profile_id=o),'both exact snapshots incl zero completed');
 PERFORM pg_temp.assert_true((SELECT count(*)=1 FROM public.entrenos WHERE profile_id=o),'one workout / no double count');
 PERFORM pg_temp.assert_true((SELECT count(*)=0 FROM public.registros WHERE entreno_id=wid),'no fabricated execution');
 PERFORM pg_temp.assert_true(public.v48_finalizar(0,sid,1700000001000,xs,'{}')=e,'terminal retry ignores obsolete revision');
 BEGIN PERFORM public.v48_finalizar(0,sid,1700000002000,xs,'{}');RAISE EXCEPTION 'EXPECTED divergent finish';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'IDEMPOTENCY_CONFLICT' THEN RAISE; END IF; END;
 BEGIN UPDATE public.sesiones_planes SET plan_final='{}' WHERE profile_id=o;RAISE EXCEPTION 'EXPECTED immutable';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'PLAN_IMMUTABLE' THEN RAISE; END IF; END;
 PERFORM pg_temp.assert_true((SELECT data-'sesionActiva'-'referenciasEjercicios'=slots FROM public.rutinas WHERE profile_id=o),'weekly slots intact');
 PERFORM public.v48_eliminar(sid);
 PERFORM pg_temp.assert_true(NOT EXISTS(SELECT 1 FROM public.sesiones_planes WHERE profile_id=o),'cascade deletes both snapshots');
 e:=public.v48_finalizar(0,sid,1700000001000,xs,'{}');
 PERFORM pg_temp.assert_true(e->'terminal'->>'estado'='eliminada','late close stays deleted');
 BEGIN PERFORM public.v48_iniciar(0,sid,'especial','special',1700000000000,'UTC',d);RAISE EXCEPTION 'EXPECTED terminal';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'SESSION_TERMINAL' THEN RAISE; END IF; END;
END $$;
-- Transición con reps ausentes: cierre legado válido, final no inventado.
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
SELECT public.v48_finalizar(revision,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',1700000001000,data->'sesionActiva'->'sets','{}') FROM public.rutinas WHERE profile_id=auth.uid();
SELECT pg_temp.assert_true((SELECT plan_inicial IS NULL AND plan_final IS NULL AND final_estado='no_disponible' FROM public.sesiones_planes WHERE profile_id=auth.uid()),'legacy absence is explicit');
SET LOCAL ROLE authenticated;
SELECT pg_temp.assert_true((SELECT count(*)=1 FROM public.sesiones_planes),'RLS own finalized');
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.assert_true((SELECT count(*)=0 FROM public.sesiones_planes),'RLS other owner hidden');
DO $$ BEGIN
 BEGIN DELETE FROM public.sesiones_planes;RAISE EXCEPTION 'EXPECTED denied';EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
\echo 'PASS assertions (transaction rolled back)'
