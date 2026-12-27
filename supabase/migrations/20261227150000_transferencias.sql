-- Pagos por transferencia con comprobante, medio de pago elegido por reserva y
-- datos del huésped en las reservas/cierres que llegan de Airbnb y Booking.
-- Se puede correr más de una vez.

-- ---------------------------------------------------------------------------
-- Cómo paga (o pagará) el huésped: transferencia | mercadopago | paypal | efectivo | otro
-- ---------------------------------------------------------------------------
alter table public.bookings add column if not exists pay_via text;

-- ---------------------------------------------------------------------------
-- Comprobantes: un pago con status = 'review' espera que lo aprueben en el panel
-- ---------------------------------------------------------------------------
alter table public.payments
  add column if not exists receipt_path text,
  add column if not exists receipt_name text,
  add column if not exists receipt_at timestamptz;

-- Un solo comprobante en revisión por reserva (evita duplicados por doble toque).
create unique index if not exists payments_review_idx on public.payments (booking_id) where status = 'review';

-- Archivos privados: solo el servidor los lee; el huésped sube con un permiso de un solo uso.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprobantes', 'comprobantes', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Datos de la cuenta para transferir (se llenan en Panel → Configuración)
-- ---------------------------------------------------------------------------
alter table public.settings
  add column if not exists transfer_bank text not null default '',
  add column if not exists transfer_account_type text not null default '',
  add column if not exists transfer_account_number text not null default '',
  add column if not exists transfer_holder text not null default '',
  add column if not exists transfer_rut text not null default '',
  add column if not exists transfer_email text not null default '';

-- ---------------------------------------------------------------------------
-- Huésped de una reserva de Airbnb/Booking. Va aparte de external_events porque esa tabla
-- se reescribe en cada sincronización; se enlaza por cabaña + canal + uid del calendario.
-- ---------------------------------------------------------------------------
create table if not exists public.channel_guests (
  id uuid primary key default gen_random_uuid(),
  cabin_id uuid not null references public.cabins(id) on delete cascade,
  channel public.channel not null,
  uid text not null,
  start_date date not null,
  end_date date not null,
  guest_name text not null,
  guest_phone text,
  guest_email text,
  guests int check (guests is null or guests between 1 and 30),
  arrival_time text,
  total int not null default 0,
  amount_paid int not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cabin_id, channel, uid)
);
create index if not exists channel_guests_dates_idx on public.channel_guests (start_date, end_date);
alter table public.channel_guests enable row level security; -- solo el servidor

notify pgrst, 'reload schema';
