-- Tarea cada 1 minuto (alertas a los 5/15/30 min); Booking/Airbnb se leen cada ~5 minutos usando pg_cron + pg_net de Supabase.
-- Ejecutar UNA vez en el SQL Editor de Supabase. Reemplaza PEGA_AQUI_TU_CRON_SECRET por el valor
-- de la variable CRON_SECRET de Vercel (proyecto altos-cahuil-wec4).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Candado para que dos sincronizaciones simultáneas no se pisen.
alter table public.channel_feeds add column if not exists sync_lock_until timestamptz;
alter table public.bookings add column if not exists airbnb_blocked_at timestamptz;
alter table public.bookings add column if not exists booking_blocked_at timestamptz;
alter table public.bookings add column if not exists channel_alerted_at timestamptz;
alter table public.bookings add column if not exists channel_alert_count integer not null default 0;

-- Si ya existía una versión anterior de la tarea, se reemplaza.
select cron.unschedule(jobname) from cron.job where jobname = 'altos-cahuil-sync-canales';

select cron.schedule(
  'altos-cahuil-sync-canales',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://www.altosdecahuil.com/api/cron/sync',
    headers := jsonb_build_object('Authorization', 'Bearer PEGA_AQUI_TU_CRON_SECRET'),
    timeout_milliseconds := 30000
  );
  $$
);

-- Ver que quedó:      select jobname, schedule, active from cron.job;
-- Ver últimas veces:  select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Para quitarla:      select cron.unschedule('altos-cahuil-sync-canales');
