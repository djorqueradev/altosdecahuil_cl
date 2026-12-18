-- ¿Airbnb y Booking ya bloquearon las fechas de cada reserva web/manual?
-- La sincronización lo detecta sola: cuando su calendario muestra esas noches como no disponibles.
alter table public.bookings add column if not exists airbnb_blocked_at timestamptz;
alter table public.bookings add column if not exists booking_blocked_at timestamptz;
alter table public.bookings add column if not exists channel_alerted_at timestamptz;
-- Cuántos avisos se mandaron (a los 5, 15 y 30 minutos).
alter table public.bookings add column if not exists channel_alert_count integer not null default 0;
-- Candado para que dos sincronizaciones simultáneas no se pisen.
alter table public.channel_feeds add column if not exists sync_lock_until timestamptz;
