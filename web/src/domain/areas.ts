// Admin: areas, their postal codes and the pickup and delivery slots in each.

export type SlotKind = 'henting' | 'levering';

export type Area = { id: string; name: string; postalCodes: string[] };

export type AdminSlot = {
  id: string;
  kind: SlotKind;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  booked: number;
  active: boolean;
};

/** What admin types to add slots: one weekday and time window, repeated for a number of weeks. */
export type SlotForm = { kind: SlotKind; date: string; from: string; to: string; capacity: string; weeks: string };

/** A row for public.time_slots, in the columns admin may insert. */
export type NewSlot = { kind: SlotKind; area_id: string; capacity: number; starts_at: string; ends_at: string };

export const SLOT_KIND_LABEL: Record<SlotKind, string> = { henting: 'Henting', levering: 'Levering' };

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})$/;

export function normalizePostalCode(input: string): string | null {
  const code = input.replace(/\s/g, '');
  return /^[0-9]{4}$/.test(code) ? code : null;
}

/** Uses the browser's clock, which is Oslo for admin, so a week later is the same local hour also across summer time. */
function localTime(date: string, time: string, addDays: number): Date | null {
  const d = DATE.exec(date);
  const t = TIME.exec(time);
  if (!d || !t) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + addDays, Number(t[1]), Number(t[2]));
}

export function buildSlots(
  form: SlotForm,
  areaId: string,
  now: Date,
): { ok: true; slots: NewSlot[] } | { ok: false; error: string } {
  if (!DATE.test(form.date)) return { ok: false, error: 'Velg en dato.' };
  const capacity = Number(form.capacity);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 50) return { ok: false, error: 'Plasser må være mellom 1 og 50.' };
  const weeks = Number(form.weeks);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 12) return { ok: false, error: 'Velg hvor mange uker.' };

  const slots: NewSlot[] = [];
  for (let week = 0; week < weeks; week++) {
    const start = localTime(form.date, form.from, week * 7);
    const end = localTime(form.date, form.to, week * 7);
    if (!start || !end) return { ok: false, error: 'Velg start- og sluttid.' };
    if (end <= start) return { ok: false, error: 'Sluttid må være etter starttid.' };
    if (start <= now) return { ok: false, error: 'Velg en dato fram i tid.' };
    slots.push({ kind: form.kind, area_id: areaId, capacity, starts_at: start.toISOString(), ends_at: end.toISOString() });
  }
  return { ok: true, slots };
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null;
}

function str(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Expected string in ${key}`);
  return value;
}

function num(row: Row, key: string): number {
  const value = row[key];
  if (typeof value !== 'number') throw new Error(`Expected number in ${key}`);
  return value;
}

function date(row: Row, key: string): Date {
  const parsed = new Date(str(row, key));
  if (Number.isNaN(parsed.getTime())) throw new Error(`Expected date in ${key}`);
  return parsed;
}

export function parseArea(value: unknown): Area {
  if (!isRow(value)) throw new Error('Expected area row');
  const codes = value['area_postal_codes'];
  if (!Array.isArray(codes)) throw new Error('Expected postal codes');
  return {
    id: str(value, 'id'),
    name: str(value, 'name'),
    postalCodes: codes
      .map((c: unknown) => {
        if (!isRow(c)) throw new Error('Expected postal code row');
        return str(c, 'postal_code');
      })
      .sort(),
  };
}

export function parseAdminSlot(value: unknown): AdminSlot {
  if (!isRow(value)) throw new Error('Expected slot row');
  const kind = value['kind'];
  if (kind !== 'henting' && kind !== 'levering') throw new Error('Invalid slot kind');
  const active = value['is_active'];
  if (typeof active !== 'boolean') throw new Error('Expected is_active');
  return {
    id: str(value, 'id'),
    kind,
    startsAt: date(value, 'starts_at'),
    endsAt: date(value, 'ends_at'),
    capacity: num(value, 'capacity'),
    booked: num(value, 'booked'),
    active,
  };
}
