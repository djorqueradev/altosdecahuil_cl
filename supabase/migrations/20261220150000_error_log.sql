-- Panel → Errores: lo que falla en el sitio, clasificado y con el log completo.
create table if not exists public.error_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  category text not null,          -- devolucion | pago | webhook | sincronizacion | correo | notificacion | cron | servidor
  title text not null,             -- "Devolución fallida", "Pago fallido"…
  message text,                    -- resumen claro
  detail text,                     -- log completo (respuesta del proveedor, stack…)
  booking_id uuid references public.bookings(id) on delete set null,
  context jsonb,
  fingerprint text,                -- para agrupar repetidos
  count integer not null default 1,
  resolved_at timestamptz,
  resolved_by text                 -- 'panel' | 'auto'
);
create index if not exists error_log_open_idx on public.error_log (last_seen_at desc) where resolved_at is null;
create index if not exists error_log_fp_idx on public.error_log (fingerprint, last_seen_at desc);
alter table public.error_log enable row level security; -- solo el servidor (service role)
