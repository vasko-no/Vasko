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

/** The database default for app_settings.min_processing_hours; deliveries sooner than this are hidden from customers. */
export const MIN_PROCESSING_HOURS = 44;

/** A new pilot area in one go: name, postal codes, one pickup day and one delivery day, repeated weekly. */
export type NewAreaForm = {
  name: string;
  postalCodes: string;
  pickupDate: string;
  pickupFrom: string;
  pickupTo: string;
  deliveryDate: string;
  deliveryFrom: string;
  deliveryTo: string;
  capacity: string;
  weeks: string;
};

export type NewAreaPlan = { name: string; postalCodes: string[]; pickup: SlotForm; delivery: SlotForm };

/** Validates the whole form before anything is saved, so admin does not end up with half an area. */
export function planNewArea(
  form: NewAreaForm,
  existing: Area[],
  now: Date,
): { ok: true; plan: NewAreaPlan } | { ok: false; error: string } {
  const name = form.name.trim();
  if (name.length === 0 || name.length > 80) return { ok: false, error: 'Gi området et navn.' };
  if (existing.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: 'Det finnes allerede et område med det navnet.' };
  }

  const parts = form.postalCodes.split(/[,;\s]+/).filter((p) => p.length > 0);
  if (parts.length === 0) return { ok: false, error: 'Skriv minst ett postnummer.' };
  const postalCodes: string[] = [];
  for (const part of parts) {
    const code = normalizePostalCode(part);
    if (code === null) return { ok: false, error: `«${part}» er ikke et postnummer. Bruk fire siffer.` };
    const owner = existing.find((a) => a.postalCodes.includes(code));
    if (owner) return { ok: false, error: `${code} hører allerede til ${owner.name}.` };
    if (!postalCodes.includes(code)) postalCodes.push(code);
  }

  const common = { capacity: form.capacity, weeks: form.weeks };
  const pickup: SlotForm = { kind: 'henting', date: form.pickupDate, from: form.pickupFrom, to: form.pickupTo, ...common };
  const delivery: SlotForm = { kind: 'levering', date: form.deliveryDate, from: form.deliveryFrom, to: form.deliveryTo, ...common };
  for (const [slot, label] of [[pickup, 'Henting'], [delivery, 'Levering']] as const) {
    const built = buildSlots(slot, '00000000-0000-0000-0000-000000000000', now);
    if (!built.ok) return { ok: false, error: `${label}: ${built.error}` };
  }

  const pickupEnd = localTime(pickup.date, pickup.to, 0);
  const deliveryStart = localTime(delivery.date, delivery.from, 0);
  if (pickupEnd && deliveryStart && deliveryStart.getTime() < pickupEnd.getTime() + MIN_PROCESSING_HOURS * 3_600_000) {
    return { ok: false, error: `Levering må starte minst ${MIN_PROCESSING_HOURS} timer etter at hentingen er ferdig.` };
  }
  return { ok: true, plan: { name, postalCodes, pickup, delivery } };
}
