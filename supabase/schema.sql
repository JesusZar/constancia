-- =============================================================
-- App de hábitos (idiomas + físico) — Fase 1
-- Pega TODO este archivo en Supabase → SQL Editor → Run
-- =============================================================

-- ---------- Tareas ----------
create table if not exists public.tasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  area         text not null check (area in ('idioma', 'fisico')),
  days         smallint[] not null default '{0,1,2,3,4,5,6}',  -- 0 = domingo … 6 = sábado
  min_version  text check (char_length(min_version) <= 80),     -- versión mínima para días difíciles
  sort         integer not null default 0,
  start_date   date not null default current_date,              -- desde cuándo cuenta para rachas
  archived_on  date,                                            -- si se archiva, deja de contar desde ese día
  created_at   timestamptz not null default now()
);

-- ---------- Checks diarios ----------
create table if not exists public.checks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  task_id     uuid not null references public.tasks(id) on delete cascade,
  day         date not null,
  kind        text not null check (kind in ('full', 'min')),   -- completa o versión mínima
  created_at  timestamptz not null default now(),
  unique (task_id, day)
);

create index if not exists checks_user_day_idx on public.checks (user_id, day);
create index if not exists tasks_user_idx on public.tasks (user_id);

-- =============================================================
-- SEGURIDAD: Row Level Security
-- Cada usuario solo puede ver y modificar SUS propias filas.
-- =============================================================
alter table public.tasks  enable row level security;
alter table public.checks enable row level security;

drop policy if exists "tasks: solo el dueño" on public.tasks;
create policy "tasks: solo el dueño" on public.tasks
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "checks: solo el dueño" on public.checks;
create policy "checks: solo el dueño" on public.checks
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    -- además, la tarea marcada tiene que ser tuya
    and exists (select 1 from public.tasks t where t.id = task_id and t.user_id = (select auth.uid()))
  );

-- Permisos de la API: solo usuarios con sesión iniciada (y RLS filtra por dueño).
grant select, insert, update, delete on public.tasks, public.checks to authenticated;

-- Los usuarios anónimos (sin sesión) no tienen ningún permiso.
revoke all on public.tasks  from anon;
revoke all on public.checks from anon;
