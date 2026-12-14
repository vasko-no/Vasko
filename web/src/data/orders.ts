import { supabase } from '../lib/supabase';
import { isDraftComplete } from '../domain/order';
import { toOrderRejection } from '../domain/order';
import type { AvailableSlot, Order, OrderDraft, OrderRejection, TimeSlot } from '../domain/order';
import { parseAvailableSlot, parseOrder, parseTimeSlot } from '../domain/parse';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The order id comes from the URL; never pass anything else on to queries or realtime filters. */
export function isOrderId(id: string): boolean {
  return UUID.test(id);
}

const ORDER_COLUMNS = 'id, wash_mode, temperature, fragrance_free, pickup_slot_id, delivery_slot_id, placement, status, created_at';

export class OrderRejectedError extends Error {
  readonly reason: OrderRejection;

  constructor(reason: OrderRejection) {
    super(reason);
    this.reason = reason;
  }
}

/** Person A: called from the summary screen. Returns the new order id, or throws OrderRejectedError. */
export async function createOrder(draft: OrderDraft): Promise<string> {
  if (!isDraftComplete(draft)) throw new Error('Draft is not complete');
  const { preferences } = draft;
  const { data, error } = await supabase
    .from('orders')
    .insert({
      wash_mode: preferences.washMode,
      temperature: preferences.washMode === 'egendefinert' ? preferences.temperature : null,
      fragrance_free: preferences.washMode === 'egendefinert' ? preferences.fragranceFree : null,
      pickup_slot_id: draft.pickupSlot.id,
      delivery_slot_id: draft.deliverySlot.id,
      placement: draft.placement,
    })
    .select('id')
    .single();
  if (error) throw new OrderRejectedError(toOrderRejection(error.message));
  return String(data.id);
}

/**
 * Person B: the home screen. Filters on the caller explicitly, because RLS also lets
 * admins and drivers read other customers' orders, which must never show as "Din bestilling".
 */
export async function listMyOrders(): Promise<Order[]> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_COLUMNS)
    .eq('customer_id', auth.user.id)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map(parseOrder);
}

/** Person B: "Følg bestillingen". Filters on the caller for the same reason as listMyOrders. */
export async function getMyOrder(id: string): Promise<Order> {
  if (!isOrderId(id)) throw new Error('Invalid order id');
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_COLUMNS)
    .eq('id', id)
    .eq('customer_id', auth.user.id)
    .single();
  if (error) throw error;
  return parseOrder(data);
}

/** Person B: live updates on "Følg bestillingen". Returns an unsubscribe function. */
export function subscribeToOrder(id: string, onChange: (order: Order) => void): () => void {
  if (!isOrderId(id)) throw new Error('Invalid order id');
  const channel = supabase
    .channel(`order-${id}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${id}` }, (payload) =>
      onChange(parseOrder(payload.new)),
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Whether the customer's own postal code is in an area we drive in. */
export async function isMyAreaServed(): Promise<boolean> {
  const { data, error } = await supabase.rpc('my_area_served');
  if (error) throw error;
  if (typeof data !== 'boolean') throw new Error('Expected a boolean');
  return data;
}

/**
 * Person A: the time-slot boxes for the customer's area that still have room.
 * For delivery, pass the chosen pickup slot so only slots after the processing time are returned.
 */
export async function listAvailableSlots(kind: TimeSlot['kind'], pickupSlotId?: string): Promise<AvailableSlot[]> {
  if (pickupSlotId !== undefined && !UUID.test(pickupSlotId)) throw new Error('Invalid pickupSlotId');
  const { data, error } = await supabase.rpc('available_slots', {
    p_kind: kind,
    ...(pickupSlotId ? { p_pickup_slot_id: pickupSlotId } : {}),
  });
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error('Expected a list of slots');
  return data.map(parseAvailableSlot);
}

export async function getSlots(ids: string[]): Promise<TimeSlot[]> {
  const { data, error } = await supabase.from('time_slots').select('id, kind, starts_at, ends_at').in('id', ids);
  if (error) throw error;
  return data.map(parseTimeSlot);
}
