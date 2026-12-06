-- =============================================================
-- Constancia — recordatorios programados
-- Requiere la función "recordatorios" desplegada (sin verificación JWT).
-- =============================================================

-- Tabla privada para claves del servidor (solo la usa la función).
create table if not exists public.app_secrets (
  name   text primary key,
  value  jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Cada 15 minutos revisa a quién le toca recordatorio.
select cron.unschedule('constancia-recordatorios')
where exists (select 1 from cron.job where jobname = 'constancia-recordatorios');

select cron.schedule(
  'constancia-recordatorios',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := 'https://ekqrlclojmefsffcnptg.supabase.co/functions/v1/recordatorios',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);
