-- Pagos en partes: link de pago con abono (p. ej. 50%) o total, y saldo después.
-- Cada pago queda como una fila: así una reserva puede tener abono + saldo por Mercado Pago
-- (y reembolsos repartidos) sin mezclar órdenes. bookings.amount_paid sigue siendo la suma.

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  amount integer not null,                         -- CLP (negativo solo en correcciones manuales)
  kind text not null default 'other',              -- deposit | full | balance | manual | adjust
  method text not null default 'mercadopago',      -- mercadopago | transferencia | efectivo | …
  status text not null default 'pending',          -- pending | paid | failed
  mp_order_id text unique,
  mp_payment_id text,
  refunded integer not null default 0,
  note text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists payments_booking_idx on public.payments (booking_id, created_at);
alter table public.payments enable row level security; -- solo el servidor (service role) la usa

-- Abono propuesto para esta reserva (null = el link solo ofrece el total / el saldo).
alter table public.bookings add column if not exists deposit_amount integer;

-- Configuración: % de abono sugerido y horas que se guardan las fechas esperando el pago del link.
alter table public.settings add column if not exists deposit_percent integer not null default 50;
alter table public.settings add column if not exists payment_link_hours integer not null default 24;
