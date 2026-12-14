import { supabase } from '../lib/supabase';
import { parseDeviation, parseOrderBox } from '../domain/cleaner';
import type { Deviation, OrderBox } from '../domain/cleaner';

// The box number and the cleaner's progress on one order. Read straight from orders, so RLS decides:
// the driver sees their own assigned orders, admin sees all (20261214140100).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getOrderBox(orderId: string): Promise<OrderBox> {
  if (!UUID.test(orderId)) throw new Error('Invalid order id');
  const { data, error } = await supabase
    .from('orders')
    .select('box_number, cleaner_received_at, cleaner_ready_at')
    .eq('id', orderId)
    .single();
  if (error) throw error;
  return parseOrderBox(data);
}

/** Admin only (RLS): the deviations the cleaner reported on the order. */
export async function listOrderDeviations(orderId: string): Promise<Deviation[]> {
  if (!UUID.test(orderId)) throw new Error('Invalid order id');
  const { data, error } = await supabase
    .from('order_deviations')
    .select('kind, comment, reported_at')
    .eq('order_id', orderId)
    .order('reported_at');
  if (error) throw error;
  return data.map(parseDeviation);
}
