import { supabase } from '../lib/supabase';

// One order can send several events in a row (insert, then a status change), so wait for the
// burst to settle and reload once.
const SETTLE_MS = 400;

/**
 * Admin: calls onChange when an order is placed or changed, and when the tab comes back into view
 * (events missed while the laptop slept or the connection dropped are not replayed).
 * Realtime applies the orders RLS policies to inserts and updates, so only admins receive every
 * order. Deletes are left out on purpose: Realtime does not filter them by RLS. The payload is
 * ignored and the screens reload through the admin functions. Returns a stop function.
 */
export function watchAdminOrders(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, SETTLE_MS);
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') schedule();
  };

  const channel = supabase
    .channel('admin-orders')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, schedule)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, schedule)
    .subscribe();
  document.addEventListener('visibilitychange', onVisible);

  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    void supabase.removeChannel(channel);
  };
}
