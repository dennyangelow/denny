-- Всяка промяна на поръчка отбелязва кога е станала (админът тегли само промените).
-- Пусни веднъж в Supabase → SQL Editor. Не изтрива и не променя съществуващи данни.
create or replace function public.touch_order_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists orders_touch_updated_at on public.orders;
create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function public.touch_order_updated_at();
