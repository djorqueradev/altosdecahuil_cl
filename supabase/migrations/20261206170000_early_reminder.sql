-- Segundo recordatorio: uno temprano (por defecto 7 días antes) además del de último momento (3 días antes).
alter table public.bookings
  add column if not exists early_reminder_sent_at timestamptz;

alter table public.settings
  add column if not exists email_early_reminders boolean not null default true,
  add column if not exists early_reminder_days int not null default 7 check (early_reminder_days between 4 and 30);

update public.settings set reminder_days = 3 where id = 1;
