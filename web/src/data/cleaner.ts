import { supabase } from '../lib/supabase';
import { parseCleanerOrder, parseDeviation, parseScan } from '../domain/cleaner';
import type { CleanerOrder, Deviation, DeviationKind, ScanOutcome } from '../domain/cleaner';

// The dry cleaner's calls. The database checks the role in every function and returns no customer
// data (20261214140100); these only shape the request and validate what comes back.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(id: string): void {
  if (!UUID.test(id)) throw new Error('Invalid order id');
}

function list(data: unknown): unknown[] {
  if (!Array.isArray(data)) throw new Error('Expected a list');
  return data;
}

function count(data: unknown): number {
  if (typeof data !== 'number') throw new Error('Expected a count');
  return data;
}

export async function listCleanerOrders(): Promise<CleanerOrder[]> {
  const { data, error } = await supabase.rpc('cleaner_orders');
  if (error) throw error;
  return list(data).map(parseCleanerOrder);
}

export async function receiveBox(boxNumber: number): Promise<{ id: string | null; outcome: ScanOutcome; at: Date | null }> {
  if (!Number.isInteger(boxNumber) || boxNumber < 1) throw new Error('Invalid box number');
  const { data, error } = await supabase.rpc('cleaner_receive', { p_box_number: boxNumber });
  if (error) throw error;
  const [row] = list(data);
  return parseScan(row);
}

export async function undoReceive(orderId: string): Promise<boolean> {
  requireUuid(orderId);
  const { data, error } = await supabase.rpc('cleaner_undo_receive', { p_order_id: orderId });
  if (error) throw error;
  return count(data) === 1;
}

/** Returns how many boxes were marked ready. */
export async function setReady(orderIds: string[]): Promise<number> {
  orderIds.forEach(requireUuid);
  const { data, error } = await supabase.rpc('cleaner_set_ready', { p_order_ids: orderIds });
  if (error) throw error;
  return count(data);
}

export async function unsetReady(orderId: string): Promise<boolean> {
  requireUuid(orderId);
  const { data, error } = await supabase.rpc('cleaner_unset_ready', { p_order_id: orderId });
  if (error) throw error;
  return count(data) === 1;
}

export async function reportDeviation(orderId: string, kind: DeviationKind, comment: string): Promise<void> {
  requireUuid(orderId);
  const trimmed = comment.trim().slice(0, 300);
  const { error } = await supabase.rpc('cleaner_report_deviation', {
    p_order_id: orderId,
    p_kind: kind,
    p_comment: trimmed.length > 0 ? trimmed : null,
  });
  if (error) throw error;
}

export async function listDeviations(orderId: string): Promise<Deviation[]> {
  requireUuid(orderId);
  const { data, error } = await supabase.rpc('cleaner_deviations', { p_order_id: orderId });
  if (error) throw error;
  return list(data).map(parseDeviation);
}
