-- Precios por noche puestos desde el calendario del panel: ganan sobre cualquier temporada.
alter table public.rates add column if not exists source text not null default 'temporada'; -- 'temporada' | 'calendario'
create index if not exists rates_calendar_idx on public.rates (cabin_id, start_date) where source = 'calendario';

create or replace function public.night_price(p_cabin uuid, p_date date)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.price_per_night from public.rates r
      where (r.cabin_id = p_cabin or r.cabin_id is null)
        and p_date >= r.start_date and p_date < r.end_date
      order by (r.source = 'calendario') desc, (r.cabin_id is null), r.start_date desc
      limit 1),
    (select c.price_per_night from public.cabins c where c.id = p_cabin)
  )
$$;
