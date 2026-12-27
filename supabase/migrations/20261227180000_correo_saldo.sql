-- Correo automático para pagar el saldo: sale el día de llegada, a la hora del check-in.
-- Se puede correr más de una vez.
alter table public.bookings
  add column if not exists balance_sent_at timestamptz;

alter table public.settings
  add column if not exists email_balance boolean not null default true;

notify pgrst, 'reload schema';
