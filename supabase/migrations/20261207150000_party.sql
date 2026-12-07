-- Quiénes vienen: adultos, niños y mascotas (guests sigue siendo adultos + niños).
alter table public.bookings
  add column if not exists adults int check (adults is null or adults >= 1),
  add column if not exists children int not null default 0 check (children >= 0),
  add column if not exists pets int not null default 0 check (pets >= 0);
