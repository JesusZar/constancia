-- =============================================================
-- Constancia — Fase 4: práctica diaria de las 1500 palabras
-- Supabase → SQL Editor → pegar todo → Run
-- =============================================================

-- Progreso de cada palabra (repaso espaciado)
create table if not exists public.word_progress (
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  word           text not null check (char_length(word) between 1 and 40),
  due            date not null,
  interval_days  integer not null default 0,
  ease           real not null default 2.5,
  reps           integer not null default 0,
  lapses         integer not null default 0,
  seen           integer not null default 0,
  last_grade     text check (last_grade in ('bien', 'regular', 'mal')),
  updated_at     timestamptz not null default now(),
  primary key (user_id, word)
);

-- Minutos de práctica por día
create table if not exists public.practice_time (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  seconds     integer not null default 0 check (seconds between 0 and 86400),
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

do $$
declare t text;
begin
  foreach t in array array['word_progress','practice_time'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: solo el dueño" on public.%I', t, t);
    execute format(
      'create policy "%s: solo el dueño" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- La función de recordatorios lee el tiempo de práctica
grant select on public.practice_time to service_role;

-- Nueva opción: tarea que se completa con minutos de práctica de vocabulario
alter table public.tasks drop constraint if exists tasks_auto_check_check;
alter table public.tasks add constraint tasks_auto_check_check
  check (auto_check in ('audio', 'foto', 'vocab'));
