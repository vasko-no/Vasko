import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs every migration against an in-memory Postgres with a minimal Supabase stub,
// then checks the access rules from ADR 0004 as each role. Synthetic data only.
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

const db = new PGlite();
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const D = '00000000-0000-0000-0000-00000000000d';
const D2 = '00000000-0000-0000-0000-0000000000d2';
const ADM = '00000000-0000-0000-0000-0000000000ad';
const C = '00000000-0000-0000-0000-00000000000c';
const E = '00000000-0000-0000-0000-00000000000e';
const ANON_USER = '00000000-0000-0000-0000-0000000000a0';
const R = '00000000-0000-0000-0000-0000000000f1';

// Like Supabase: anon and authenticated get ALL on new objects in public by default,
// so a migration that forgets to revoke shows up here.
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; grant usage on schema auth to authenticated, anon;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
create publication supabase_realtime;
`);
for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
}
await db.exec(`
insert into auth.users (id, email) values ('${A}','a@test.invalid'),('${B}','b@test.invalid'),('${C}','c@test.invalid'),('${D}','d@test.invalid'),('${D2}','d2@test.invalid'),('${ADM}','adm@test.invalid'),('${E}','e@test.invalid');
insert into auth.users (id, is_anonymous) values ('${ANON_USER}', true);
insert into public.profiles (id, role, display_name, address_line, postal_code, phone) values
 ('${A}','kunde','Kunde A','Testveien 1','0000','+47 00000000'),('${B}','kunde','Kunde B','Testveien 2','0000',null),
 ('${D}','sjafor','Sjåfør 1',null,'0000',null),('${D2}','sjafor','Sjåfør 2',null,null,null),('${ADM}','admin','Admin',null,null,null),
 ('${C}','kunde','Kunde C','Langt unna 1','9999',null),
 ('${E}','kunde','Kunde E','Testveien 5','0000',null)
on conflict (id) do update set role = excluded.role, display_name = excluded.display_name,
  address_line = excluded.address_line, postal_code = excluded.postal_code, phone = excluded.phone;
`);

let pass = 0;
let fail = 0;
const ok = (name, detail = '') => { pass++; console.log('ok  ', name, detail); };
const bad = (name, detail = '') => { fail++; console.log('FAIL', name, detail); };

async function as(uid, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(sql); } finally { await db.exec('reset role;'); }
}
async function expectOk(name, fn) {
  try { const r = await fn(); ok(name); return r; } catch (e) { bad(name, e.message); return undefined; }
}
async function expectErr(name, fn, msg) {
  try { await fn(); bad(name, '(no error)'); } catch (e) {
    if (!msg || e.message.includes(msg)) ok(name, `-> ${e.message}`); else bad(name, e.message);
  }
}
async function expectRows(name, fn, count) {
  try {
    const r = await fn();
    if (r.rows.length === count) ok(name); else bad(name, `expected ${count} rows, got ${r.rows.length}`);
  } catch (e) { bad(name, e.message); }
}
const insertOrder = (pickup, delivery) =>
  `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id) values ('bruksanvisning','${pickup}','${delivery}') returning id`;

// --- Every table is locked down ------------------------------------------------------
const tables = await db.query(`
  select c.relname, c.relrowsecurity,
         has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon_access
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'`);
for (const t of tables.rows) {
  if (t.relrowsecurity && !t.anon_access) ok(`table ${t.relname} has RLS and no anon access`);
  else bad(`table ${t.relname}`, `rls=${t.relrowsecurity} anon=${t.anon_access}`);
}

// --- Areas ---------------------------------------------------------------------------
await expectRows('new auth users get a kunde profile automatically', () => db.query(`select 1 from public.profiles where id='${C}' and role='kunde'`), 1);
await expectRows('anonymous sign-ins get no profile', () => db.query(`select 1 from public.profiles where id='${ANON_USER}'`), 0);
const area = (await expectOk('admin creates area with postal code', () => as(ADM, `with a as (insert into public.areas (name) values ('Testområde') returning id)
  insert into public.area_postal_codes (postal_code, area_id) select '0000', id from a returning area_id`))).rows[0].area_id;
await expectErr('kunde cannot create areas', () => as(A, `insert into public.areas (name) values ('Mitt')`), 'row-level');
await expectOk('kunde can correct own phone', () => as(B, `update public.profiles set phone = '+47 11111111' where id = '${B}'`));
await expectErr('kunde cannot change own role', () => as(B, `update public.profiles set role = 'admin' where id = '${B}'`), 'permission');
await expectRows('kunde cannot change someone else', () => as(B, `update public.profiles set phone = '+47 22222222' where id = '${A}' returning id`), 0);
// The postal code decides the area (my_area), and with it which slots a customer may book.
// Opened up again for the first pilot customers (20261214120000): they type their own postal code.
await expectOk('kunde can set own postal code', () => as(B, `update public.profiles set postal_code = '9999' where id = '${B}'`));
await expectRows('kunde cannot set someone else\'s postal code', () => as(B, `update public.profiles set postal_code = '9999' where id = '${A}' returning id`), 0);
await expectErr('kunde cannot set an invalid postal code', () => as(B, `update public.profiles set postal_code = '12' where id = '${B}'`), 'check');
await expectOk('kunde can move back', () => as(B, `update public.profiles set postal_code = '0000' where id = '${B}'`));
await expectOk('kunde can still correct own address', () => as(B, `update public.profiles set address_line = 'Testveien 2B' where id = '${B}'`));
await expectRows('kunde cannot read settings', () => as(A, `select * from public.app_settings`), 0);

// --- Time slots ------------------------------------------------------------------------
const slots = await expectOk('admin creates slots', () => as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('henting', now() + interval '1 day', now() + interval '1 day 2 hours', '${area}'),
  ('levering', now() + interval '3 days', now() + interval '3 days 2 hours', '${area}'),
  ('henting', now() - interval '1 day', now() - interval '23 hours', '${area}'),
  ('levering', now() + interval '2 days', now() + interval '2 days 2 hours', '${area}'),
  ('henting', now() + interval '1 day', now() + interval '1 day 2 hours', '${area}') returning id`));
const [p, d, past, dSoon, p2] = slots.rows.map((r) => r.id);
await as(ADM, `update public.time_slots set capacity = 10 where id = '${d}'`);
await as(ADM, `update public.time_slots set capacity = 2 where id = '${p}'`);
await expectErr('kunde cannot create slots', () => as(A, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values ('henting', now()+interval '1 day', now()+interval '2 days', '${area}')`), 'row-level');
await expectErr('admin cannot set booked directly', () => as(ADM, `update public.time_slots set booked = 0 where id = '${p}'`), 'permission');

// --- Customer orders -----------------------------------------------------------------
const orderA = (await expectOk('kunde A orders (bruksanvisning)', () => as(A, insertOrder(p, d)))).rows[0].id;
await expectOk('kunde A orders (egendefinert)', () => as(A, `insert into public.orders (wash_mode, temperature, fragrance_free, pickup_slot_id, delivery_slot_id) values ('egendefinert',40,true,'${p2}','${d}')`));
await expectErr('one household cannot take two spots in the same pickup slot', () => as(A, insertOrder(p, d)), 'orders_one_open_per_pickup_slot');
await expectRows('the refused order did not keep a spot', () => db.query(`select 1 from public.time_slots where id = '${p}' and booked = 1`), 1);
await expectErr('egendefinert without temperature fails', () => as(A, `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id) values ('egendefinert','${p}','${d}')`), 'check');
await expectErr('kunde cannot set status on insert', () => as(A, `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id, status) values ('bruksanvisning','${p}','${d}','levert')`), 'permission');
await expectErr('kunde cannot spoof customer_id', () => as(A, `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id, customer_id) values ('bruksanvisning','${p}','${d}','${B}')`), 'permission');
await expectErr('past pickup slot rejected', () => as(A, insertOrder(past, d)), 'invalid_pickup_slot');
await expectErr('swapped slots rejected', () => as(A, insertOrder(d, p)), 'invalid_pickup_slot');
await expectErr('driver cannot create order', () => as(D, insertOrder(p, d)), 'row-level');

const orderB = (await expectOk('kunde B orders', () => as(B, insertOrder(p, d)))).rows[0].id;
await expectRows('A sees only own orders', () => as(A, `select id from public.orders`), 2);

// --- Capacity, area and processing time ------------------------------------------------
await expectErr('pickup slot is full when capacity is reached', () => as(E, insertOrder(p, d)), 'slot_full');
await expectRows('full slot is not offered', () => as(E, `select * from public.available_slots('henting') where id = '${p}'`), 0);
// Only "has room", never how many: the exact count would show how many households put laundry out.
await expectRows('slot with room is offered without the exact count', () => as(E, `select * from public.available_slots('henting') where id = '${p2}' and spots_left = 1`), 1);
await expectRows('customers only see slots on their own orders in the table', () => as(E, `select id from public.time_slots`), 0);
await expectRows('A sees the slots of own orders', () => as(A, `select id from public.time_slots`), 3);
await expectErr('postal code is locked while the customer has an open order', () => as(A, `update public.profiles set postal_code = '9999' where id = '${A}'`), 'open_order');
await expectErr('address is locked while the customer has an open order', () => as(A, `update public.profiles set address_line = 'Et annet sted 9' where id = '${A}'`), 'open_order');
await expectOk('name and phone can still be corrected with an open order', () => as(A, `update public.profiles set display_name = 'Kunde A', phone = '+47 00000000', address_line = 'Testveien 1' where id = '${A}'`));
await expectRows('customer in an area is told it is served', () => as(E, `select 1 where public.my_area_served()`), 1);
await expectRows('customer outside every area is told it is not served', () => as(C, `select 1 where public.my_area_served()`), 0);
await expectErr('anon cannot ask whether an area is served', async () => { await db.exec('set role anon'); try { return await db.query('select public.my_area_served()'); } finally { await db.exec('reset role'); } }, 'permission');
await expectOk('admin may still move the postal code (dashboard)', () => db.query(`update public.profiles set postal_code = '0000' where id = '${A}'`));
await expectErr('delivery too soon after pickup is rejected', () => as(A, insertOrder(p, dSoon)), 'delivery_too_soon');
await expectRows('delivery too soon is not offered', () => as(A, `select id from public.available_slots('levering', '${p}')`), 1);
await expectErr('customer outside the area cannot book', () => as(C, insertOrder(p, d)), 'outside_area');
await expectRows('customer outside the area sees no slots', () => as(C, `select * from public.available_slots('levering')`), 0);
await expectErr('anon cannot list slots', async () => {
  await db.exec('set role anon');
  try { await db.query(`select * from public.available_slots('henting')`); } finally { await db.exec('reset role'); }
}, 'permission');
await expectRows('B sees only own profile', () => as(B, `select id from public.profiles`), 1);
await expectErr('kunde cannot update status', () => as(A, `update public.orders set status='levert' where id='${orderA}'`), 'permission');

// --- Admin assigns, drivers move status through set_order_status() ---------------------
const setStatus = (id, status) => `select public.set_order_status('${id}', '${status}')`;
await expectRows('driver sees no orders before assignment', () => as(D, `select id from public.orders`), 0);
await expectRows('driver cannot assign themselves', () => as(D, `update public.orders set driver_id='${D}' where id='${orderA}' returning id`), 0);
await expectErr('driver cannot set status on unassigned order', () => as(D, setStatus(orderA, 'sett')), 'order_not_found');
await expectErr('admin cannot assign a customer as driver', () => as(ADM, `update public.orders set driver_id='${A}' where id='${orderA}'`), 'assignee_not_driver');
await expectOk('admin assigns A order to driver 1', () => as(ADM, `update public.orders set driver_id='${D}' where id='${orderA}'`));
await expectOk('admin assigns B order to driver 2', () => as(ADM, `update public.orders set driver_id='${D2}' where id='${orderB}'`));
await expectErr('admin cannot set status directly', () => as(ADM, `update public.orders set status='levert' where id='${orderA}'`), 'permission');
await expectRows('driver 1 sees only own order', () => as(D, `select id from public.orders`), 1);
await expectOk('driver marks order as seen', () => as(D, setStatus(orderA, 'sett')));
await expectErr('driver cannot skip steps', () => as(D, setStatus(orderA, 'levert')), 'status_must_move_one_step');
await expectErr('driver cannot go back', () => as(D, setStatus(orderA, 'bestilt')), 'status_must_move_one_step');
await expectErr('driver cannot send null status', () => as(D, `select public.set_order_status('${orderA}', null)`), 'invalid_status');
await expectErr('driver cannot cancel', () => as(D, setStatus(orderA, 'avbrutt')), 'status_must_move_one_step');
await expectErr('other driver cannot touch A order', () => as(D2, setStatus(orderA, 'pa_vei_til_henting')), 'order_not_found');
await expectErr('customer cannot set status', () => as(A, setStatus(orderA, 'pa_vei_til_henting')), 'order_not_found');
await expectErr('driver cannot change wash_mode', () => as(D, `update public.orders set wash_mode='egendefinert' where id='${orderA}'`), 'permission');
await expectErr('nobody can set driver_notified from the app', () => as(ADM, `update public.orders set driver_notified=true where id='${orderA}'`), 'permission');
await expectErr('anon cannot call set_order_status', async () => {
  await db.exec('set role anon');
  try { await db.query(setStatus(orderA, 'levert')); } finally { await db.exec('reset role'); }
}, 'permission');

// --- Driver sees the address only for own stops today ----------------------------------
await expectRows('driver sees no address when stop is not today', () => as(D, `select id from public.profiles where role='kunde'`), 0);
await expectOk('admin moves pickup slot to today', () => as(ADM, `update public.time_slots set
  starts_at = (date_trunc('day', now() at time zone 'Europe/Oslo') + interval '12 hours') at time zone 'Europe/Oslo',
  ends_at = (date_trunc('day', now() at time zone 'Europe/Oslo') + interval '14 hours') at time zone 'Europe/Oslo'
  where id = '${p}'`));
await expectRows('driver sees address and phone for own stop today', () => as(D, `select address_line, phone from public.profiles where role='kunde'`), 1);
await expectRows('driver does not see B address (other driver)', () => as(D, `select id from public.profiles where id='${B}'`), 0);
await expectOk('driver moves one step', () => as(D, setStatus(orderA, 'pa_vei_til_henting')));

// --- Admin ---------------------------------------------------------------------------
await expectOk('admin can correct status backwards', () => as(ADM, setStatus(orderA, 'sett')));
await expectOk('admin can cancel', () => as(ADM, setStatus(orderB, 'avbrutt')));
await expectRows('cancelling gives the spot back', () => db.query(`select 1 from public.time_slots where id = '${p}' and booked = 1`), 1);
await expectOk('admin un-cancels B order', () => as(ADM, setStatus(orderB, 'bestilt')));
await expectRows('un-cancelling takes the spot again', () => db.query(`select 1 from public.time_slots where id = '${p}' and booked = 2`), 1);
await expectOk('admin cancels B order again', () => as(ADM, setStatus(orderB, 'avbrutt')));
await expectRows('driver 2 loses address access when order is cancelled', () => as(D2, `select id from public.profiles where id='${B}'`), 0);

// --- Status history ------------------------------------------------------------------
const events = await as(A, `select status, changed_by from public.order_status_events where order_id='${orderA}' order by id`);
const history = events.rows.map((r) => r.status).join(' -> ');
if (history === 'bestilt -> sett -> pa_vei_til_henting -> sett') ok('A sees own status history', history); else bad('A status history', history);
if (events.rows[1]?.changed_by === D) ok('history records who changed status'); else bad('history changed_by', String(events.rows[1]?.changed_by));
await expectRows('B sees no events for A order', () => as(B, `select * from public.order_status_events where order_id='${orderA}'`), 0);

// --- Notification outbox ----------------------------------------------------------------
await expectOk('admin moves A order to on the way', () => as(ADM, setStatus(orderA, 'pa_vei_til_kunde')));
await expectOk('admin marks A order delivered', () => as(ADM, setStatus(orderA, 'levert')));
await expectOk('setting delivered again', () => as(ADM, setStatus(orderA, 'pa_vei_til_kunde')).then(() => as(ADM, setStatus(orderA, 'levert'))));
await expectRows('exactly one message per kind, no duplicates', () => db.query(`select kind from public.notifications where order_id='${orderA}' and recipient_id='${A}'`), 2);
await expectErr('customer cannot read the outbox', () => as(A, `select * from public.notifications`), 'permission');
await expectErr('customer cannot claim messages', () => as(A, `select * from public.claim_notifications(10)`), 'permission');
const claimed = await db.query(`select * from public.claim_notifications(10)`);
if (claimed.rows.length === 2) ok('sender claims due messages'); else bad('claim', String(claimed.rows.length));
await expectRows('claimed messages are leased, not handed out twice', () => db.query(`select * from public.claim_notifications(10)`), 0);
const [first, second] = claimed.rows;
await db.query(`select public.complete_notification('${first.id}', true)`);
await db.query(`select public.complete_notification('${second.id}', false)`);
const after = await db.query(`select state, attempts, round(extract(epoch from next_attempt_at - now()) / 60) as wait from public.notifications where id in ('${first.id}', '${second.id}') order by state`);
const states = after.rows.map((r) => `${r.state}:${r.attempts}:${r.wait}`).join(' ');
if (states === 'venter:1:2 sendt:1:2' || states.startsWith('venter:1:2 sendt')) ok('sent is marked, failed retries after 2 minutes', states); else bad('backoff', states);
for (let i = 0; i < 4; i++) {
  await db.query(`update public.notifications set next_attempt_at = now() where id = '${second.id}'`);
  await db.query(`select public.claim_notifications(10)`);
  await db.query(`select public.complete_notification('${second.id}', false)`);
}
await expectRows('gives up after 5 attempts', () => db.query(`select 1 from public.notifications where id='${second.id}' and state='feilet' and attempts=5`), 1);

// --- Driver reminder 45 minutes before pickup -------------------------------------------
const soon = await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('henting', now() + interval '30 minutes', now() + interval '2 hours', '${area}') returning id`);
const pSoon = soon.rows[0].id;
const orderSoon = (await as(A, insertOrder(pSoon, d))).rows[0].id;
await expectRows('no reminder before a driver is assigned', () => db.query(`select public.enqueue_driver_reminders() as n`).then((r) => ({ rows: r.rows.filter((x) => x.n > 0) })), 0);
await as(ADM, `update public.orders set driver_id='${D}' where id='${orderSoon}'`);
const first45 = await db.query(`select public.enqueue_driver_reminders() as n`);
if (first45.rows[0].n === 1) ok('reminder queued 45 minutes before pickup'); else bad('reminder', JSON.stringify(first45.rows));
const second45 = await db.query(`select public.enqueue_driver_reminders() as n`);
if (second45.rows[0].n === 0) ok('reminder is only queued once'); else bad('reminder twice', JSON.stringify(second45.rows));
await expectRows('reminder goes to the driver', () => db.query(`select 1 from public.notifications where order_id='${orderSoon}' and recipient_id='${D}' and kind='sjafor_paminnelse'`), 1);

await expectOk('deleting an order', () => db.query(`delete from public.orders where id = '${orderSoon}'`));
await expectRows('deleting an order frees its spot', () => db.query(`select 1 from public.time_slots where id = '${pSoon}' and booked = 0`), 1);

// --- Time in status (admin insight) --------------------------------------------------------
await expectRows('A sees durations for own order', () => as(A, `select status from public.order_status_durations where order_id='${orderA}' and left_at is not null`), 7);
await expectRows('B sees no durations for A order', () => as(B, `select * from public.order_status_durations where order_id='${orderA}'`), 0);
await expectErr('anon cannot read durations', async () => {
  await db.exec('set role anon');
  try { await db.query('select * from public.order_status_durations'); } finally { await db.exec('reset role'); }
}, 'permission');

// --- Push subscriptions --------------------------------------------------------------
await expectOk('A saves push subscription', () => as(A, `insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/abc','x','y')`));
await expectErr('push endpoint must be a known push service', () => as(A, `insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://evil.example/x','x','y')`), 'check');
await expectRows('B cannot see A push subscription', () => as(B, `select * from public.push_subscriptions`), 0);

// --- Anonymous -----------------------------------------------------------------------
await expectErr('anon sees nothing', async () => {
  await db.exec('set role anon');
  try { await db.query('select * from public.orders'); } finally { await db.exec('reset role'); }
}, 'permission');

// --- Driver stops (today_stops / stop_events) ------------------------------------------------
const dsPickup = (await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('henting', now() + interval '2 hours', now() + interval '4 hours', '${area}') returning id`)).rows[0].id;
const dsDelivery = (await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('levering', now() + interval '50 hours', now() + interval '52 hours', '${area}') returning id`)).rows[0].id;
const orderDS = (await as(A, `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id) values ('bruksanvisning','${dsPickup}','${dsDelivery}') returning id`)).rows[0].id;
await as(ADM, `update public.orders set driver_id='${D}' where id='${orderDS}'`);

await expectRows('today_stops returns own active stop', () => as(D, `select * from public.today_stops()`), 1);
await expectRows('today_stops returns nothing for a different driver', () => as(D2, `select * from public.today_stops()`), 0);
await expectRows('today_stops returns nothing for a customer', () => as(A, `select * from public.today_stops()`), 0);
await as(D, `select public.set_order_status('${orderDS}', 'sett')`);
await expectRows('stop_events returns events for own order', () => as(D, `select * from public.stop_events('${orderDS}')`), 2);
await expectRows('stop_events returns nothing for another driver\'s order', () => as(D2, `select * from public.stop_events('${orderDS}')`), 0);
await expectRows('admin can call stop_events on any order', () => as(ADM, `select * from public.stop_events('${orderDS}')`), 2);
await as(ADM, `select public.set_order_status('${orderDS}', 'levert')`);
await expectRows('today_stops excludes delivered orders', () => as(D, `select * from public.today_stops()`), 0);

// --- Driver sees personal data only for today's stops (sikkerhet.md §1) ------------------------
// Slots are created in the future (orders require that) and then moved by admin, so the test
// does not depend on the time of day it runs at.
const slotPair = async (pickupOffset, deliveryOffset) => {
  const make = async (kind, offset) => (await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
    ('${kind}', now() + interval '${offset}', now() + interval '${offset}' + interval '2 hours', '${area}') returning id`)).rows[0].id;
  return [await make('henting', pickupOffset), await make('levering', deliveryOffset)];
};
const [laterPickup, laterDelivery] = await slotPair('3 days', '5 days');
const orderLater = (await as(E, insertOrder(laterPickup, laterDelivery))).rows[0].id;
await as(ADM, `update public.orders set driver_id='${D}' where id='${orderLater}'`);

await expectRows('driver cannot read the profile of a customer with only a later stop', () => as(D, `select id from public.profiles where id='${E}'`), 0);
const later = await expectOk('today_stops lists a later stop', () => as(D, `select * from public.today_stops() where id='${orderLater}'`));
const laterRow = later?.rows[0];
if (laterRow && laterRow.customer_name === null && laterRow.address_line === null && laterRow.phone === null
  && laterRow.lat === null && laterRow.lng === null) ok('later stop hides name, address, phone and coordinates');
else bad('later stop hides name, address, phone and coordinates', JSON.stringify(laterRow));
if (laterRow?.postal_code === '0000') ok('later stop still shows postal code for planning');
else bad('later stop still shows postal code for planning', JSON.stringify(laterRow));

const [todayPickup, todayDelivery] = await slotPair('4 days', '6 days');
const orderToday = (await as(E, insertOrder(todayPickup, todayDelivery))).rows[0].id;
await as(ADM, `update public.orders set driver_id='${D}' where id='${orderToday}'`);
await as(ADM, `update public.time_slots set
  starts_at = (date_trunc('day', now() at time zone 'Europe/Oslo') + interval '12 hours') at time zone 'Europe/Oslo',
  ends_at = (date_trunc('day', now() at time zone 'Europe/Oslo') + interval '14 hours') at time zone 'Europe/Oslo'
  where id='${todayPickup}'`);
await expectRows('today stop shows name and address', () => as(D, `select 1 from public.today_stops()
  where id='${orderToday}' and customer_name='Kunde E' and address_line='Testveien 5'`), 1);

await expectErr('customer cannot set own coordinates', () => as(E, `update public.profiles set lat=59.9, lng=10.7 where id='${E}'`), 'permission');

// --- Admin can drive: in the pilot the founders are both admin and driver ----------------------
await expectOk('admin can be assigned as driver', () => as(ADM, `update public.orders set driver_id='${ADM}' where id='${orderLater}'`));
await expectRows('admin sees own stops in today_stops', () => as(ADM, `select id from public.today_stops()`), 1);
await expectRows('driver no longer sees a stop reassigned to admin', () => as(D, `select id from public.today_stops() where id='${orderLater}'`), 0);
await expectErr('admin still cannot assign a customer as driver', () => as(ADM, `update public.orders set driver_id='${A}' where id='${orderLater}'`), 'assignee_not_driver');

// --- Admin overview and orders ------------------------------------------------------------------
for (const [who, uid] of [['driver', D], ['customer', A]]) {
  await expectRows(`${who} gets nothing from admin_day_counts`, () => as(uid, `select * from public.admin_day_counts()`), 0);
  await expectRows(`${who} gets nothing from admin_orders`, () => as(uid, `select * from public.admin_orders('alle')`), 0);
  await expectRows(`${who} gets nothing from admin_order`, () => as(uid, `select * from public.admin_order('${orderToday}')`), 0);
  await expectRows(`${who} gets nothing from admin_drivers`, () => as(uid, `select * from public.admin_drivers()`), 0);
}
await expectErr('anon cannot call admin_orders', async () => {
  await db.exec('set role anon');
  try { await db.query(`select * from public.admin_orders()`); } finally { await db.exec('reset role'); }
}, 'permission');

const counts = (await expectOk('admin gets day counts', () => as(ADM, `select * from public.admin_day_counts()`)))?.rows[0];
const unassignedTruth = (await db.query(`select count(*)::int as n from public.orders where driver_id is null and status not in ('levert','avbrutt')`)).rows[0].n;
if (counts && counts.unassigned === unassignedTruth && counts.pickups >= 1) ok('day counts match the orders');
else bad('day counts match the orders', JSON.stringify({ counts, unassignedTruth }));

const openRows = (await as(ADM, `select status from public.admin_orders()`)).rows;
if (openRows.length > 0 && openRows.every((r) => r.status !== 'levert' && r.status !== 'avbrutt')) ok('admin_orders defaults to open orders');
else bad('admin_orders defaults to open orders', JSON.stringify(openRows));
const noDriverRows = (await as(ADM, `select driver_id from public.admin_orders('uten_sjafor')`)).rows;
if (noDriverRows.length === unassignedTruth && noDriverRows.every((r) => r.driver_id === null)) ok('uten_sjafor lists exactly the unassigned open orders');
else bad('uten_sjafor lists exactly the unassigned open orders', `${noDriverRows.length} vs ${unassignedTruth}`);
const searchRows = (await as(ADM, `select customer_name from public.admin_orders('alle', null, 'kunde e')`)).rows;
if (searchRows.length >= 2 && searchRows.every((r) => r.customer_name === 'Kunde E')) ok('search finds a customer by name, case-insensitive');
else bad('search finds a customer by name, case-insensitive', JSON.stringify(searchRows));
const listColumns = (await as(ADM, `select * from public.admin_orders('alle') limit 1`)).fields.map((f) => f.name);
if (!listColumns.includes('address_line') && !listColumns.includes('phone')) ok('order list leaves out address and phone (data minimisation)');
else bad('order list leaves out address and phone (data minimisation)', listColumns.join(','));

const page1 = (await as(ADM, `select id, pickup_starts_at from public.admin_orders('alle', null, null, null, null, 2)`)).rows;
const last = page1.at(-1);
const page2 = last ? (await as(ADM, `select id from public.admin_orders('alle', null, null, '${last.pickup_starts_at.toISOString()}', '${last.id}', 2)`)).rows : [];
if (page1.length === 2 && page2.length > 0 && !page2.some((r) => page1.some((p) => p.id === r.id))) ok('admin_orders pages without repeating rows');
else bad('admin_orders pages without repeating rows', JSON.stringify({ page1, page2 }));

await expectRows('admin_order shows address and driver for one order', () => as(ADM, `select 1 from public.admin_order('${orderToday}')
  where address_line = 'Testveien 5' and driver_name = 'Sjåfør 1' and wash_mode = 'bruksanvisning'`), 1);

const drivers = (await expectOk('admin lists drivers', () => as(ADM, `select id, role, open_orders from public.admin_drivers()`)))?.rows ?? [];
const ids = drivers.map((r) => r.id);
if ([D, D2, ADM].every((x) => ids.includes(x)) && !ids.includes(A) && (drivers.find((r) => r.id === D)?.open_orders ?? 0) >= 1) {
  ok('admin_drivers lists drivers and admins with open orders, not customers');
} else bad('admin_drivers lists drivers and admins with open orders, not customers', JSON.stringify(drivers));

await expectOk('admin unassigns a driver', () => as(ADM, `update public.orders set driver_id = null where id='${orderToday}'`));
await expectRows('unassigned order shows up under uten_sjafor', () => as(ADM, `select id from public.admin_orders('uten_sjafor') where id='${orderToday}'`), 1);

const halfCursor = (await as(ADM, `select id from public.admin_orders('alle', null, null, '${new Date('2100-01-01').toISOString()}', null, 100)`)).rows;
const allRows = (await as(ADM, `select id from public.admin_orders('alle', null, null, null, null, 100)`)).rows;
if (halfCursor.length === allRows.length) ok('admin_orders treats half a cursor as no cursor');
else bad('admin_orders treats half a cursor as no cursor', `${halfCursor.length} vs ${allRows.length}`);
await expectRows('admin_orders handles a very long search', () => as(ADM, `select id from public.admin_orders('alle', null, '${'kunde e'.padEnd(80, ' ')}${'x'.repeat(5000)}')`), 0);
await expectOk('admin cancels the order', () => as(ADM, setStatus(orderToday, 'avbrutt')));
await expectErr('admin cannot assign a driver to a cancelled order', () => as(ADM, `update public.orders set driver_id='${D}' where id='${orderToday}'`), 'order_closed');

// --- Profile and area rules after opening postal code (20261214120000) ----------------------
await expectErr('kunde cannot add own postal code to an area', () => as(B, `insert into public.area_postal_codes (postal_code, area_id) values ('9999', '${area}')`), 'row-level');
await expectErr('sjafor cannot add a postal code to an area', () => as(D, `insert into public.area_postal_codes (postal_code, area_id) values ('9998', '${area}')`), 'row-level');
await expectRows('kunde cannot read areas', () => as(B, `select id from public.areas`), 0);
await expectRows('kunde cannot read area postal codes', () => as(B, `select postal_code from public.area_postal_codes`), 0);
await expectRows('kunde cannot open or close slots', () => as(B, `update public.time_slots set is_active = false returning id`), 0);
await expectErr('name cannot be blank', () => as(B, `update public.profiles set display_name = '  ' where id = '${B}'`), 'check');
await expectErr('address cannot be blank', () => as(B, `update public.profiles set address_line = ' ' where id = '${B}'`), 'check');
await expectErr('slot capacity has an upper bound', () => as(ADM, `update public.time_slots set capacity = 51 where id = '${p2}'`), 'check');

// --- Dry cleaner (renseri): box number and wash choices only, never who or where ----------------
await db.exec(`insert into auth.users (id, email) values ('${R}','r@test.invalid');
  insert into public.profiles (id, role, display_name) values ('${R}','renseri','Renseriet')
  on conflict (id) do update set role = 'renseri', display_name = 'Renseriet';`);
const cSlots = (await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('henting', now() + interval '1 day', now() + interval '1 day 2 hours', '${area}'),
  ('levering', now() + interval '4 days', now() + interval '4 days 2 hours', '${area}') returning id`)).rows;
const cOrder = (await as(E, `insert into public.orders (wash_mode, temperature, fragrance_free, pickup_slot_id, delivery_slot_id)
  values ('egendefinert', 40, true, '${cSlots[0].id}', '${cSlots[1].id}') returning id, box_number`)).rows[0];
if (Number(cOrder.box_number) >= 1001) ok('orders get a box number from 1001'); else bad('orders get a box number from 1001', String(cOrder.box_number));
await expectRows('a box that is not picked up yet is not at the cleaner', () => as(R, `select id from public.cleaner_orders() where id = '${cOrder.id}'`), 0);
await expectOk('admin marks the order picked up', () => as(ADM, setStatus(cOrder.id, 'hentet')));

await expectRows('renseri cannot read orders directly', () => as(R, `select id from public.orders`), 0);
await expectRows('renseri cannot read customer profiles', () => as(R, `select id from public.profiles where id <> '${R}'`), 0);
await expectErr('renseri cannot change order status', () => as(R, setStatus(cOrder.id, 'levert_renseri')), 'order_not_found');
await expectErr('renseri cannot update orders directly', () => as(R, `update public.orders set cleaner_ready_at = now() where id = '${cOrder.id}'`), 'permission');
await expectErr('admin cannot set cleaner times directly either', () => as(ADM, `update public.orders set cleaner_ready_at = now() where id = '${cOrder.id}'`), 'permission');

const cRow = (await expectOk('renseri lists boxes on their way', () => as(R, `select * from public.cleaner_orders()`)))?.rows.find((r) => r.id === cOrder.id);
const cCols = cRow ? Object.keys(cRow).sort().join(',') : '';
if (cCols === 'box_number,fragrance_free,id,ready_at,ready_by,received_at,status,temperature,wash_mode') ok('renseri sees no customer, address or slot columns');
else bad('renseri sees no customer, address or slot columns', cCols);
const due = (await db.query(`select (de.starts_at - interval '2 hours') as due from public.orders o join public.time_slots de on de.id = o.delivery_slot_id where o.id = '${cOrder.id}'`)).rows[0].due;
if (cRow && new Date(cRow.ready_by).getTime() === new Date(due).getTime()) ok('ready by is two hours before delivery starts'); else bad('ready by is two hours before delivery starts');
await expectRows('kunde sees nothing at the cleaner', () => as(E, `select id from public.cleaner_orders()`), 0);
await expectRows('sjafor sees nothing at the cleaner', () => as(D, `select id from public.cleaner_orders()`), 0);
await expectRows('admin can open the cleaner screen', () => as(ADM, `select id from public.cleaner_orders() where id = '${cOrder.id}'`), 1);

await expectRows('kunde cannot receive a box', () => as(E, `select 1 from public.cleaner_receive(${cOrder.box_number}) where outcome = 'not_found'`), 1);
await expectRows('unknown box is not found', () => as(R, `select 1 from public.cleaner_receive(999999) where outcome = 'not_found'`), 1);
await expectRows('renseri receives the box', () => as(R, `select 1 from public.cleaner_receive(${cOrder.box_number}) where outcome = 'received' and id = '${cOrder.id}'`), 1);
await expectRows('receiving moves the order to the cleaner', () => db.query(`select 1 from public.orders where id = '${cOrder.id}' and status = 'levert_renseri' and cleaner_received_at is not null`), 1);
await expectRows('the move is logged as the cleaner', () => db.query(`select 1 from public.order_status_events where order_id = '${cOrder.id}' and status = 'levert_renseri' and changed_by = '${R}'`), 1);
await expectRows('a second scan says already received', () => as(R, `select 1 from public.cleaner_receive(${cOrder.box_number}) where outcome = 'already_received'`), 1);
await expectRows('renseri can undo receiving before it is ready', () => as(R, `select public.cleaner_undo_receive('${cOrder.id}') as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 1) })), 1);
await expectRows('undo clears the receive time', () => db.query(`select 1 from public.orders where id = '${cOrder.id}' and cleaner_received_at is null`), 1);
await as(R, `select * from public.cleaner_receive(${cOrder.box_number})`);

await expectRows('kunde cannot mark a box ready', () => as(E, `select public.cleaner_set_ready(array['${cOrder.id}']::uuid[]) as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 0) })), 1);
await expectRows('renseri marks the box ready', () => as(R, `select public.cleaner_set_ready(array['${cOrder.id}']::uuid[]) as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 1) })), 1);
await expectRows('a scan of a ready box says ready', () => as(R, `select 1 from public.cleaner_receive(${cOrder.box_number}) where outcome = 'ready'`), 1);
await expectRows('receiving cannot be undone once ready', () => as(R, `select public.cleaner_undo_receive('${cOrder.id}') as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 0) })), 1);
await expectRows('renseri can set it back to received', () => as(R, `select public.cleaner_unset_ready('${cOrder.id}') as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 1) })), 1);
await as(R, `select public.cleaner_set_ready(array['${cOrder.id}']::uuid[])`);
await expectRows('the driver sees when the box is ready', () => as(ADM, `select 1 from public.orders where id = '${cOrder.id}' and cleaner_ready_at is not null`), 1);

await expectOk('renseri reports a deviation', () => as(R, `select public.cleaner_report_deviation('${cOrder.id}', 'flekk_ikke_borte', 'Flekk på blå genser')`));
await expectErr('a deviation comment has a limit', () => as(R, `select public.cleaner_report_deviation('${cOrder.id}', 'annet', '${'x'.repeat(301)}')`), 'check');
await expectErr('kunde cannot report deviations', () => as(E, `select public.cleaner_report_deviation('${cOrder.id}', 'forsinket', null)`), 'order_not_found');
await expectRows('admin reads the deviation', () => as(ADM, `select 1 from public.order_deviations where order_id = '${cOrder.id}' and reported_by = '${R}'`), 1);
await expectRows('kunde cannot read deviations', () => as(E, `select 1 from public.order_deviations`), 0);
await expectRows('renseri reads deviations only through its own screen', () => as(R, `select 1 from public.order_deviations`), 0);
await expectRows('renseri sees its deviation on the box', () => as(R, `select 1 from public.cleaner_deviations('${cOrder.id}')`), 1);

// A signed-in user without a profile has no role at all; the cleaner functions must treat that as "no".
await expectRows('no-profile user cannot receive a box', () => as(ANON_USER, `select 1 from public.cleaner_receive(${cOrder.box_number}) where outcome = 'not_found'`), 1);
await expectRows('no-profile user cannot mark ready or undo', () => as(ANON_USER, `select public.cleaner_set_ready(array['${cOrder.id}']::uuid[]) + public.cleaner_unset_ready('${cOrder.id}') + public.cleaner_undo_receive('${cOrder.id}') as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 0) })), 1);
await expectErr('no-profile user cannot report deviations', () => as(ANON_USER, `select public.cleaner_report_deviation('${cOrder.id}', 'annet', null)`), 'order_not_found');
await expectRows('no-profile user sees no boxes', () => as(ANON_USER, `select id from public.cleaner_orders()`), 0);
await expectRows('the box sequence is not open to clients', () => db.query(`select 1 where has_sequence_privilege('authenticated', 'public.orders_box_number_seq', 'UPDATE') or has_sequence_privilege('anon', 'public.orders_box_number_seq', 'USAGE')`), 0);

// Undo after a scan that moved the box to the cleaner puts the status back, and the event log shows it.
const uSlots = (await as(ADM, `insert into public.time_slots (kind, starts_at, ends_at, area_id) values
  ('henting', now() + interval '1 day 3 hours', now() + interval '1 day 5 hours', '${area}'),
  ('levering', now() + interval '5 days', now() + interval '5 days 2 hours', '${area}') returning id`)).rows;
const uOrder = (await as(E, `insert into public.orders (wash_mode, pickup_slot_id, delivery_slot_id)
  values ('bruksanvisning', '${uSlots[0].id}', '${uSlots[1].id}') returning id, box_number`)).rows[0];
await as(ADM, setStatus(uOrder.id, 'hentet'));
await as(R, `select * from public.cleaner_receive(${uOrder.box_number})`);
await expectRows('undo of a mistaken scan', () => as(R, `select public.cleaner_undo_receive('${uOrder.id}') as n`).then((r) => ({ rows: r.rows.filter((x) => x.n === 1) })), 1);
await expectRows('undo puts the status back to picked up', () => db.query(`select 1 from public.orders where id = '${uOrder.id}' and status = 'hentet' and cleaner_received_at is null`), 1);
await expectRows('the undo is in the event log', () => db.query(`select 1 from public.order_status_events where order_id = '${uOrder.id}' and status = 'hentet' and changed_by = '${R}'`), 1);
await expectOk('the driver can still deliver it to the cleaner after an undo', () => as(ADM, setStatus(uOrder.id, 'levert_renseri')));
await expectRows('undo after the driver delivered keeps the status', () => as(R, `select * from public.cleaner_receive(${uOrder.box_number})`).then(() => as(R, `select public.cleaner_undo_receive('${uOrder.id}')`)).then(() => db.query(`select 1 from public.orders where id = '${uOrder.id}' and status = 'levert_renseri'`)), 1);
await expectErr('deviations per order have a limit', () => as(R, `select public.cleaner_report_deviation('${uOrder.id}', 'annet', null) from generate_series(1, 21)`), 'too_many_deviations');

await expectOk('admin moves the order on from the cleaner', () => as(ADM, setStatus(cOrder.id, 'hentet_fra_renseri')));
await expectRows('a box that has left the cleaner is gone from its list', () => as(R, `select id from public.cleaner_orders() where id = '${cOrder.id}'`), 0);
await expectRows('renseri cannot report on a box that has left', () => as(R, `select public.cleaner_report_deviation('${cOrder.id}', 'annet', null)`).then(() => ({ rows: [1] })).catch(() => ({ rows: [] })), 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
