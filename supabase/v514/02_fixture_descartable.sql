-- SOLO BASE VACÍA DESCARTABLE. NO usar como descripción del esquema productivo.
\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_database() NOT LIKE 'vodafit_v514_test_%' THEN RAISE EXCEPTION 'DISPOSABLE_DATABASE_REQUIRED'; END IF;
 IF to_regclass('public.profiles') IS NOT NULL THEN RAISE EXCEPTION 'EMPTY_DATABASE_REQUIRED'; END IF;
END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE TABLE public.profiles(id uuid PRIMARY KEY);
CREATE TABLE public.rutinas(profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),data jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.entrenos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile_id uuid REFERENCES public.profiles(id),date text,day_id text,day_nombre text,sets_totales integer,sets_completados integer,created_at bigint,is_manual boolean NOT NULL DEFAULT false,is_special boolean NOT NULL DEFAULT false,routine_origin text);
CREATE TABLE public.registros(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile_id uuid REFERENCES public.profiles(id),exercise text,peso numeric,reps text,series text,set_number integer,date text,created_at bigint,nota text);
\ir ../v48/01_expansion.sql
\ir ../v48/02_rpc.sql
\ir ../v48/07_cierre_canonico.sql
\ir ../v48/12_omitidos_extras.sql
GRANT EXECUTE ON FUNCTION public.v48_iniciar(bigint,uuid,text,text,bigint,text,jsonb),public.v48_finalizar(bigint,uuid,bigint,jsonb,jsonb),public.v48_cancelar(bigint,uuid),public.v48_eliminar(uuid),public.v48_estado(uuid) TO authenticated;
INSERT INTO public.profiles VALUES('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
INSERT INTO public.rutinas(profile_id,cliente_v48,data) SELECT id,true,'{"personalizada":{"days":[]},"automatica":{"days":[]},"enfocada":{"days":[]},"activeSlot":"personalizada"}' FROM public.profiles;
-- Sesión antigua real, creada ANTES de instalar la candidata.
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
SELECT public.v48_iniciar(0,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','especial','old',1700000000000,'UTC','{"id":"old","nombre":"Antiguo","exercises":[{"id":"old-ex","nombre":"Remo con barra","series":"1"}]}');
\ir 01_planes_candidata.sql
