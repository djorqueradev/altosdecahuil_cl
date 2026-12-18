-- "Marcar limpia" en el panel. Sin marcas, una cabaña se da por limpia cuando llega la siguiente reserva.
create table if not exists public.cabin_cleanings (
  id uuid primary key default gen_random_uuid(),
  cabin_id uuid not null references public.cabins(id) on delete cascade,
  cleaned_at timestamptz not null default now(),
  note text
);
create index if not exists cabin_cleanings_idx on public.cabin_cleanings (cabin_id, cleaned_at desc);
alter table public.cabin_cleanings enable row level security; -- solo el servidor
