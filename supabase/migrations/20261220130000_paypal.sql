-- PayPal (en dólares, con recargo para el huésped) como segunda forma de pago.
-- Cada pago de PayPal es una fila en payments con method = 'paypal'; amount sigue siendo en pesos
-- (lo que se abona a la reserva) y amount_foreign guarda los dólares cobrados (con el recargo).

alter table public.payments add column if not exists paypal_order_id text unique;
alter table public.payments add column if not exists paypal_capture_id text;
alter table public.payments add column if not exists currency text not null default 'CLP';
alter table public.payments add column if not exists amount_foreign numeric(12, 2);
alter table public.payments add column if not exists fx_rate numeric(12, 4);
alter table public.payments add column if not exists surcharge_percent integer;
create index if not exists payments_paypal_pending_idx on public.payments (created_at) where method = 'paypal' and status = 'pending';

alter table public.settings add column if not exists paypal_enabled boolean not null default false;
alter table public.settings add column if not exists paypal_surcharge_percent integer not null default 10;
