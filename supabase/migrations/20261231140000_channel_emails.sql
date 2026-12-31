-- Reservas de Airbnb y Booking leídas desde sus correos de confirmación.
-- (Los dos ALTER TYPE van primero: el valor nuevo no se usa en este mismo archivo.)
alter type public.booking_source add value if not exists 'airbnb';
alter type public.booking_source add value if not exists 'booking';

alter table public.bookings
  add column if not exists channel_code text,          -- código de Airbnb (HM…) o número de reserva de Booking
  add column if not exists channel_cabin_id uuid references public.cabins(id), -- cabaña del anuncio en el canal (si después la mueves, sabemos que el canal no la conoce)
  add column if not exists channel_seen_at timestamptz;   -- última vez que la vimos en el calendario de su canal (si desaparece, quizás se canceló)

create unique index if not exists bookings_channel_code_idx
  on public.bookings (source, channel_code) where channel_code is not null;

-- Cómo se llama cada cabaña en los correos de cada canal (nombre del anuncio / habitación)
alter table public.channel_feeds add column if not exists listing_hint text;

-- Correos recibidos (para no procesarlos dos veces y para revisar los que fallen)
create table if not exists public.inbound_emails (
  id uuid primary key default gen_random_uuid(),
  message_id text not null unique,
  received_at timestamptz,
  from_addr text,
  subject text,
  body text,
  channel text,            -- airbnb | booking
  kind text,               -- confirmada | cancelada | modificada | otro
  status text not null default 'pendiente', -- procesado | fallido | ignorado | pendiente
  booking_id uuid references public.bookings(id) on delete set null,
  error text,
  parsed jsonb,
  created_at timestamptz not null default now()
);
create index if not exists inbound_emails_created_idx on public.inbound_emails (created_at desc);
alter table public.inbound_emails enable row level security; -- solo el servidor
