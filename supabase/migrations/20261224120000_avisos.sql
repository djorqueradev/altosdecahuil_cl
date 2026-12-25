-- Avisos del panel: bloqueos con datos del cliente, recargas de DIRECTV y avisos de llegadas.

-- ---------------------------------------------------------------------------
-- Bloqueos: tipo de bloqueo y, si es una reserva por fuera (WhatsApp, teléfono…), los datos del cliente
-- ---------------------------------------------------------------------------
alter table public.blocks
  add column if not exists category text not null default 'otro',  -- reserva | limpieza | mantencion | uso_propio | otro
  add column if not exists guest_name text,
  add column if not exists guest_phone text,
  add column if not exists guest_email text,
  add column if not exists guests int check (guests is null or guests between 1 and 30),
  add column if not exists contact_channel text,                   -- whatsapp | telefono | instagram | otro
  add column if not exists arrival_time text,
  add column if not exists total int not null default 0 check (total >= 0),
  add column if not exists amount_paid int not null default 0 check (amount_paid >= 0),
  add column if not exists notes text,
  add column if not exists updated_at timestamptz;

update public.blocks set category = 'reserva'    where category = 'otro' and reason ilike '%reserva%';
update public.blocks set category = 'limpieza'   where category = 'otro' and reason ilike '%limpieza%';
update public.blocks set category = 'mantencion' where category = 'otro' and reason ilike '%manten%';
update public.blocks set category = 'uso_propio' where category = 'otro' and reason ilike '%uso propio%';

-- ---------------------------------------------------------------------------
-- Recargas de DIRECTV prepago (una fila por recarga; los días se acumulan)
-- ---------------------------------------------------------------------------
create table if not exists public.tv_recharges (
  id uuid primary key default gen_random_uuid(),
  cabin_id uuid not null references public.cabins(id) on delete cascade,
  recharged_on date not null,
  days int not null default 5 check (days between 1 and 365),
  amount int not null default 5000 check (amount >= 0),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists tv_recharges_cabin_idx on public.tv_recharges (cabin_id, recharged_on);
alter table public.tv_recharges enable row level security; -- solo el servidor

-- ---------------------------------------------------------------------------
-- Avisos ya enviados al celular (para no repetirlos)
-- ---------------------------------------------------------------------------
create table if not exists public.notice_log (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.notice_log enable row level security;

-- ---------------------------------------------------------------------------
-- Configuración de los avisos
-- ---------------------------------------------------------------------------
alter table public.settings
  add column if not exists notice_days int not null default 2 check (notice_days between 0 and 7),
  add column if not exists notice_hour int not null default 9 check (notice_hour between 6 and 22),
  add column if not exists tv_default_days int not null default 5 check (tv_default_days between 1 and 365),
  add column if not exists tv_default_amount int not null default 5000 check (tv_default_amount >= 0);
