import { supabase } from '../lib/supabase';
import { parseAdminSlot, parseArea } from '../domain/areas';
import type { AdminSlot, Area, NewSlot } from '../domain/areas';

// Admin: areas, postal codes and slots. RLS lets only admins read or change these tables
// (20261129180000); these functions only shape the request and validate what comes back.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireUuid(id: string, what: string): void {
  if (!UUID.test(id)) throw new Error(`Invalid ${what}`);
}

/** The postal code is already in an area (primary key on area_postal_codes). */
export class PostalCodeTakenError extends Error {}

export async function listAreas(): Promise<Area[]> {
  const { data, error } = await supabase.from('areas').select('id, name, area_postal_codes(postal_code)').order('name');
  if (error) throw error;
  return data.map(parseArea);
}

/** An area with that name exists already (unique name). */
export class AreaExistsError extends Error {}

/** Returns the new area's id. */
export async function createArea(name: string): Promise<string> {
  const { data, error } = await supabase.from('areas').insert({ name }).select('id').single();
  if (error?.code === '23505') throw new AreaExistsError();
  if (error) throw error;
  const id: unknown = data.id;
  if (typeof id !== 'string') throw new Error('Expected area id');
  requireUuid(id, 'area id');
  return id;
}

export async function addPostalCode(areaId: string, postalCode: string): Promise<void> {
  requireUuid(areaId, 'areaId');
  const { error } = await supabase.from('area_postal_codes').insert({ area_id: areaId, postal_code: postalCode });
  if (error?.code === '23505') throw new PostalCodeTakenError();
  if (error) throw error;
}

export async function removePostalCode(postalCode: string): Promise<void> {
  const { error } = await supabase.from('area_postal_codes').delete().eq('postal_code', postalCode);
  if (error) throw error;
}

/** Slots in the area that have not ended yet, in time order. */
export async function listUpcomingSlots(areaId: string): Promise<AdminSlot[]> {
  requireUuid(areaId, 'areaId');
  const { data, error } = await supabase
    .from('time_slots')
    .select('id, kind, starts_at, ends_at, capacity, booked, is_active')
    .eq('area_id', areaId)
    .gte('ends_at', new Date().toISOString())
    .order('starts_at');
  if (error) throw error;
  return data.map(parseAdminSlot);
}

export async function createSlots(slots: NewSlot[]): Promise<void> {
  slots.forEach((s) => requireUuid(s.area_id, 'area_id'));
  const { error } = await supabase.from('time_slots').insert(slots);
  if (error) throw error;
}

/** Closing a slot hides it from customers; orders already in it keep it. Slots are never deleted. */
export async function setSlotActive(slotId: string, active: boolean): Promise<void> {
  requireUuid(slotId, 'slotId');
  const { error } = await supabase.from('time_slots').update({ is_active: active }).eq('id', slotId);
  if (error) throw error;
}
