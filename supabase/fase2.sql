-- =============================================================
-- Constancia — Fase 2: audios de 1 minuto
-- Supabase → SQL Editor → pegar todo → Run
-- =============================================================

-- Tareas que se marcan solas (por ejemplo, al guardar un audio)
alter table public.tasks
  add column if not exists auto_check text check (auto_check in ('audio', 'foto'));

-- ---------- Grabaciones ----------
create table if not exists public.recordings (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day           date not null,
  kind          text not null check (kind in ('libre', 'lectura')),
  topic         text check (char_length(topic) <= 300),
  duration_sec  real not null check (duration_sec > 0 and duration_sec <= 75),
  path          text not null,
  mime          text not null,
  created_at    timestamptz not null default now()
);
create index if not exists recordings_user_day_idx on public.recordings (user_id, day);

-- ---------- Ajustes del usuario ----------
create table if not exists public.user_settings (
  user_id       uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  language      text check (char_length(language) <= 40),
  reading_text  text check (char_length(reading_text) <= 2000),
  updated_at    timestamptz not null default now()
);

-- ---------- Seguridad (RLS) ----------
alter table public.recordings    enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "recordings: solo el dueño" on public.recordings;
create policy "recordings: solo el dueño" on public.recordings
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings: solo el dueño" on public.user_settings;
create policy "user_settings: solo el dueño" on public.user_settings
  for all to authenticated
  using      ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.recordings, public.user_settings to authenticated;
revoke all on public.recordings    from anon;
revoke all on public.user_settings from anon;

-- ---------- Almacenamiento PRIVADO para los audios ----------
-- Cada archivo se guarda en una carpeta con tu ID: audios/<tu-id>/archivo.m4a
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audios', 'audios', false, 5242880,
        array['audio/mp4', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/x-m4a', 'audio/wav'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "audios: leer los propios"   on storage.objects;
drop policy if exists "audios: subir los propios"  on storage.objects;
drop policy if exists "audios: borrar los propios" on storage.objects;

create policy "audios: leer los propios" on storage.objects
  for select to authenticated
  using (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "audios: subir los propios" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "audios: borrar los propios" on storage.objects
  for delete to authenticated
  using (bucket_id = 'audios' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Si ya tienes la tarea "Hablar 1 minuto…" de la plantilla, se marcará sola al guardar un audio.
update public.tasks
   set auto_check = 'audio'
 where auto_check is null
   and archived_on is null
   and name ilike 'hablar%minuto%';
