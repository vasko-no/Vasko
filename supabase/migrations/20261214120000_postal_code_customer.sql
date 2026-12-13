-- Customers set their own postal code again.
--
-- 20261205000000 made postal_code admin-only, because the postal code decides the customer's area
-- and so which slots they may book. For the first pilot customers we accept that trade-off: they
-- type their whole address themselves in the profile, and admin manages which postal codes belong
-- to which area. A postal code outside every area simply shows no slots. RLS still limits the
-- update to the customer's own row, and the check constraint to four digits.
--
-- Opening it up brings two risks, handled here:
--   1. Orders do not store the area; the driver and admin read the postal code from the profile.
--      A customer with an open order could move it to another area. So the postal code is locked
--      while the customer has an open order (they contact us if they have moved).
--   2. By cycling postal codes a customer could read the exact number of booked spots in every
--      area's slots, which tells how many households put laundry out in each window. So
--      available_slots() now says only that a slot has room (spots_left is always 1).
-- Also: what the profile form requires is checked here too (sikkerhet.md §4), and slot capacity
-- gets the same upper bound as the admin screen. NOT VALID so existing rows are not re-checked.
--
-- Revert: revoke update (postal_code) on public.profiles from authenticated; drop the trigger and
-- function; drop the three constraints; restore available_slots() from 20261129180000. No data changes.

grant update (postal_code) on public.profiles to authenticated;

create function public.lock_postal_code_with_open_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Only the customer's own change is limited; admin corrects it in the dashboard (service role).
  if new.postal_code is distinct from old.postal_code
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

revoke execute on function public.lock_postal_code_with_open_order() from public, anon, authenticated;

create trigger profiles_lock_postal_code
  before update of postal_code on public.profiles
  for each row execute function public.lock_postal_code_with_open_order();

alter table public.profiles
  add constraint profiles_display_name_not_blank check (char_length(btrim(display_name)) >= 1) not valid,
  add constraint profiles_address_line_not_blank
    check (address_line is null or char_length(btrim(address_line)) between 1 and 200) not valid;

alter table public.time_slots
  add constraint time_slots_capacity_max check (capacity between 1 and 50) not valid;

create or replace function public.available_slots(p_kind public.slot_kind, p_pickup_slot_id uuid default null)
returns table (id uuid, kind public.slot_kind, starts_at timestamptz, ends_at timestamptz, spots_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.kind, t.starts_at, t.ends_at, 1
  from public.time_slots t
  where t.kind = p_kind
    and t.is_active
    and t.starts_at > now()
    and t.booked < t.capacity
    and t.area_id = public.my_area()
    and (
      p_pickup_slot_id is null
      or t.starts_at >= (
        select p.ends_at + make_interval(hours => s.min_processing_hours)
        from public.time_slots p, public.app_settings s
        where p.id = p_pickup_slot_id
      )
    )
  order by t.starts_at
$$;
