-- The dry cleaner's reception screen (renseri): scan a Vasko box in, mark it ready, report deviations.
--
-- Data minimisation (sikkerhet.md §1, "Vaskeripartner"): the cleaner sees a box number and the wash
-- choices, never the customer, the address or the slots. It has no RLS access to orders or profiles
-- at all; everything goes through the SECURITY DEFINER functions below, which return only those
-- columns and check the role. Admin may use the same functions, so the founders can open the screen.
--
-- The order status flow is unchanged for driver and customer. Two timestamps record the cleaner's
-- own steps inside levert_renseri: received (scanned in) and ready (washed and packed). Scanning a box
-- that the driver has not marked as delivered yet also moves it to levert_renseri, since it is there.
--
-- "Ready by" is two hours before the delivery slot starts, so the driver can collect it first.
-- The box number (V-1001, V-1002, ...) is shown to the driver, who writes it on the box at pickup.
--
-- Revert: drop the functions, the table order_deviations and the type cleaner_deviation_kind, and the
-- columns box_number, cleaner_received_at, cleaner_ready_at and cleaner_moved_status on orders.
-- Deviations are lost.

alter table public.orders
  add column box_number integer generated always as identity (start with 1001) unique,
  add column cleaner_received_at timestamptz,
  add column cleaner_ready_at timestamptz,
  -- True when the cleaner's scan moved the order from hentet to levert_renseri, so an undo can move it back.
  add column cleaner_moved_status boolean not null default false,
  add constraint orders_cleaner_ready_after_received
    check (cleaner_ready_at is null or cleaner_received_at is not null);

create type public.cleaner_deviation_kind as enum (
  'skade_for_vask',    -- damaged before washing
  'flekk_ikke_borte',  -- stain did not come out
  'funnet_i_lomme',    -- found something in a pocket
  'forsinket',         -- will be late
  'annet'
);

create table public.order_deviations (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  kind public.cleaner_deviation_kind not null,
  comment text check (comment is null or char_length(comment) between 1 and 300),
  reported_by uuid references public.profiles (id) on delete set null default auth.uid(),
  reported_at timestamptz not null default now()
);

-- New identity sequences get Supabase's default grants; clients never need them.
revoke all on sequence public.orders_box_number_seq, public.order_deviations_id_seq from anon, authenticated;

-- NULL-safe role check: a signed-in user without a profile has no role, and that must mean "no".
create function public.is_cleaner_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.my_role() in ('renseri', 'admin'), false)
$$;

create index order_deviations_order_id_idx on public.order_deviations (order_id, reported_at);
create index orders_at_cleaner_idx on public.orders (status) where status in ('hentet', 'levert_renseri');

revoke all on public.order_deviations from anon, authenticated;
grant select on public.order_deviations to authenticated;
alter table public.order_deviations enable row level security;
create policy order_deviations_admin_select on public.order_deviations
  for select to authenticated using (public.my_role() = 'admin');

-- The boxes on their way to or at the cleaner, soonest deadline first.
create function public.cleaner_orders()
returns table (
  id uuid,
  box_number integer,
  wash_mode public.wash_mode,
  temperature smallint,
  fragrance_free boolean,
  status public.order_status,
  received_at timestamptz,
  ready_at timestamptz,
  ready_by timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.box_number, o.wash_mode, o.temperature, o.fragrance_free, o.status,
    o.cleaner_received_at, o.cleaner_ready_at, de.starts_at - interval '2 hours'
  from public.orders o
  join public.time_slots de on de.id = o.delivery_slot_id
  where o.status in ('hentet', 'levert_renseri')
    and public.is_cleaner_or_admin()
  order by de.starts_at, o.box_number
$$;

-- Scan a box in. The outcome tells the screen what to say; other roles always get not_found.
create function public.cleaner_receive(p_box_number integer)
returns table (id uuid, outcome text, at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.orders;
begin
  if not public.is_cleaner_or_admin() then
    return query select null::uuid, 'not_found'::text, null::timestamptz;
    return;
  end if;
  select * into o from public.orders
  where box_number = p_box_number and status in ('hentet', 'levert_renseri')
  for update;
  if o.id is null then
    return query select null::uuid, 'not_found'::text, null::timestamptz;
  elsif o.cleaner_ready_at is not null then
    return query select o.id, 'ready'::text, o.cleaner_ready_at;
  elsif o.cleaner_received_at is not null then
    return query select o.id, 'already_received'::text, o.cleaner_received_at;
  else
    update public.orders
    set cleaner_received_at = now(), status = 'levert_renseri', cleaner_moved_status = (o.status = 'hentet')
    where orders.id = o.id;
    return query select o.id, 'received'::text, now();
  end if;
end;
$$;

-- Undo a scan made by mistake, as long as the box is not marked ready. If the scan moved the order
-- to levert_renseri, it goes back to hentet (and the status trigger logs that). Returns 1 if undone.
create function public.cleaner_undo_receive(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.is_cleaner_or_admin() then
    return 0;
  end if;
  update public.orders
  set cleaner_received_at = null,
    status = case when cleaner_moved_status then 'hentet'::public.order_status else status end,
    cleaner_moved_status = false
  where id = p_order_id and status = 'levert_renseri'
    and cleaner_received_at is not null and cleaner_ready_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Mark received boxes as washed and ready for the driver. Returns how many changed.
create function public.cleaner_set_ready(p_order_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.is_cleaner_or_admin() or cardinality(p_order_ids) > 200 then
    return 0;
  end if;
  update public.orders set cleaner_ready_at = now()
  where id = any (p_order_ids) and status = 'levert_renseri'
    and cleaner_received_at is not null and cleaner_ready_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- "Ready" pressed by mistake: back to received, while the box is still at the cleaner.
create function public.cleaner_unset_ready(p_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.is_cleaner_or_admin() then
    return 0;
  end if;
  update public.orders set cleaner_ready_at = null
  where id = p_order_id and status = 'levert_renseri' and cleaner_ready_at is not null;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Report a deviation on a box at the cleaner. Admin reads them on the order.
create function public.cleaner_report_deviation(p_order_id uuid, p_kind public.cleaner_deviation_kind, p_comment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_cleaner_or_admin() or not exists (
    select 1 from public.orders where id = p_order_id and status in ('hentet', 'levert_renseri')
  ) then
    raise exception 'order_not_found';
  end if;
  if (select count(*) from public.order_deviations where order_id = p_order_id) >= 20 then
    raise exception 'too_many_deviations';
  end if;
  insert into public.order_deviations (order_id, kind, comment)
  values (p_order_id, p_kind, nullif(btrim(p_comment), ''));
end;
$$;

-- The deviations on one box, for the cleaner's own screen.
create function public.cleaner_deviations(p_order_id uuid)
returns table (kind public.cleaner_deviation_kind, comment text, reported_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.kind, d.comment, d.reported_at
  from public.order_deviations d
  join public.orders o on o.id = d.order_id
  where d.order_id = p_order_id
    and o.status in ('hentet', 'levert_renseri')
    and public.is_cleaner_or_admin()
  order by d.reported_at
$$;

revoke execute on function public.is_cleaner_or_admin() from public, anon, authenticated;
revoke execute on function public.cleaner_orders(), public.cleaner_receive(integer), public.cleaner_undo_receive(uuid),
  public.cleaner_set_ready(uuid[]), public.cleaner_unset_ready(uuid),
  public.cleaner_report_deviation(uuid, public.cleaner_deviation_kind, text), public.cleaner_deviations(uuid)
  from public, anon;
grant execute on function public.cleaner_orders(), public.cleaner_receive(integer), public.cleaner_undo_receive(uuid),
  public.cleaner_set_ready(uuid[]), public.cleaner_unset_ready(uuid),
  public.cleaner_report_deviation(uuid, public.cleaner_deviation_kind, text), public.cleaner_deviations(uuid)
  to authenticated;
