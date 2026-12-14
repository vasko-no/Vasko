-- Two follow-ups to 20261214120000, now that customers type their own address:
--
--   1. my_area_served(): tells the customer whether their own postal code is in an area we drive
--      in, so the time picker can say "we are not in your area yet" instead of promising new
--      times. Only about the caller's own profile; which postal codes we serve is no secret.
--   2. The street address is locked like the postal code while the customer has an open order.
--      The driver reads the address from the profile, so a change could send them somewhere else
--      mid-route without anyone noticing. The customer contacts us if they have moved.
--
-- Revert: drop function public.my_area_served(); drop the trigger profiles_lock_address and the
-- function lock_address_with_open_order(), and recreate profiles_lock_postal_code from
-- 20261214120000. No data changes.

create function public.my_area_served()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.my_area() is not null
$$;

revoke execute on function public.my_area_served() from public, anon;
grant execute on function public.my_area_served() to authenticated;

create function public.lock_address_with_open_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Only the customer's own change is limited; admin corrects it in the dashboard (service role).
  if (new.postal_code is distinct from old.postal_code or new.address_line is distinct from old.address_line)
     and new.id = (select auth.uid())
     and exists (
       select 1 from public.orders o
       where o.customer_id = new.id and o.status not in ('levert', 'avbrutt')
     ) then
    raise exception 'open_order' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.lock_address_with_open_order() from public, anon, authenticated;

drop trigger profiles_lock_postal_code on public.profiles;
drop function public.lock_postal_code_with_open_order();

create trigger profiles_lock_address
  before update of postal_code, address_line on public.profiles
  for each row execute function public.lock_address_with_open_order();
