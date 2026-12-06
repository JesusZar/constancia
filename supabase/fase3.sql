-- =============================================================
-- Constancia — Fase 3 y extras
-- Fotos, medidas, nota del día, vocabulario, transcripción,
-- recordatorios. Supabase → SQL Editor → pegar todo → Run
-- =============================================================

-- ---------- Fotos de progreso ----------
create table if not exists public.photos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  pose        text not null check (pose in ('frente', 'lado', 'espalda')),
  path        text not null,
  width       integer,
  height      integer,
  created_at  timestamptz not null default now()
);
create index if not exists photos_user_day_idx on public.photos (user_id, day);

-- ---------- Medidas (todas opcionales) ----------
create table if not exists public.measurements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  waist       numeric(5,1) check (waist  between 20 and 300),
  chest       numeric(5,1) check (chest  between 20 and 300),
  hips        numeric(5,1) check (hips   between 20 and 300),
  arm         numeric(5,1) check (arm    between 10 and 100),
  weight      numeric(5,1) check (weight between 20 and 400),
  created_at  timestamptz not null default now(),
  unique (user_id, day)
);

-- ---------- Nota del día ----------
create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  mood        smallint check (mood between 1 and 5),
  energy      smallint check (energy between 1 and 5),
  text        text check (char_length(text) <= 280),
  updated_at  timestamptz not null default now(),
  unique (user_id, day)
);

-- ---------- Vocabulario con repaso espaciado ----------
create table if not exists public.vocab (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  term           text not null check (char_length(term) between 1 and 120),
  meaning        text check (char_length(meaning) <= 300),
  example        text check (char_length(example) <= 300),
  due            date not null default current_date,
  interval_days  integer not null default 0,
  ease           real not null default 2.5,
  reps           integer not null default 0,
  lapses         integer not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists vocab_user_due_idx on public.vocab (user_id, due);

-- ---------- Suscripciones a notificaciones ----------
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  device      text,
  created_at  timestamptz not null default now()
);

-- ---------- Columnas nuevas ----------
alter table public.recordings
  add column if not exists transcript text check (char_length(transcript) <= 5000),
  add column if not exists word_count integer;

alter table public.user_settings
  add column if not exists photo_day        smallint default 0 check (photo_day between 0 and 6),
  add column if not exists photo_poses      text[]  default '{frente}',
  add column if not exists discreet         boolean default false,
  add column if not exists reminder_time    time,
  add column if not exists timezone         text,
  add column if not exists last_reminder_on date;

-- ---------- Seguridad (RLS): solo el dueño ----------
do $$
declare t text;
begin
  foreach t in array array['photos','measurements','notes','vocab','push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: solo el dueño" on public.%I', t, t);
    execute format(
      'create policy "%s: solo el dueño" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t, t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- ---------- Almacenamiento PRIVADO para las fotos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 3145728, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fotos: leer las propias"   on storage.objects;
drop policy if exists "fotos: subir las propias"  on storage.objects;
drop policy if exists "fotos: borrar las propias" on storage.objects;

create policy "fotos: leer las propias" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "fotos: subir las propias" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "fotos: borrar las propias" on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
