// The dry cleaner's reception screen. The cleaner sees a box number and the wash choices only:
// never the customer, the address or the time slots (sikkerhet.md §1).
import { ORDER_STATUSES } from './order';
import type { OrderStatus, WashPreferences } from './order';

export type CleanerOrder = {
  id: string;
  boxNumber: number;
  wash: WashPreferences;
  status: OrderStatus;
  receivedAt: Date | null;
  readyAt: Date | null;
  /** Two hours before the delivery slot starts (set in the database). */
  readyBy: Date;
};

export type CleanerState = 'venter' | 'mottatt' | 'klar';
export type ScanOutcome = 'received' | 'already_received' | 'ready' | 'not_found';
export type DeviationKind = 'skade_for_vask' | 'flekk_ikke_borte' | 'funnet_i_lomme' | 'forsinket' | 'annet';
export type Deviation = { kind: DeviationKind; comment: string | null; reportedAt: Date };

export const CLEANER_STATE_LABEL: Record<CleanerState, string> = {
  venter: 'På vei',
  mottatt: 'Mottatt',
  klar: 'Klar for henting',
};

export const DEVIATION_LABEL: Record<DeviationKind, string> = {
  skade_for_vask: 'Skadet før vask',
  flekk_ikke_borte: 'Flekk gikk ikke bort',
  funnet_i_lomme: 'Funnet noe i lomma',
  forsinket: 'Blir forsinket',
  annet: 'Annet',
};
export const DEVIATION_KINDS = Object.keys(DEVIATION_LABEL) as DeviationKind[];

/** A rescan this long after receiving asks whether the box is ready, as in the design. */
export const RESCAN_READY_AFTER_MS = 30 * 60_000;

export function boxLabel(boxNumber: number): string {
  return `V-${boxNumber}`;
}

/** "V-1042", "v1042" and "1042" all mean box 1042. */
export function parseBoxInput(input: string): number | null {
  const match = /^V?-?(\d{1,9})$/i.exec(input.trim());
  return match ? Number(match[1]) : null;
}

export function cleanerState(order: CleanerOrder): CleanerState {
  if (order.readyAt !== null) return 'klar';
  if (order.receivedAt !== null) return 'mottatt';
  return 'venter';
}

export function cleanerCounts(orders: CleanerOrder[]): Record<CleanerState, number> {
  const counts = { venter: 0, mottatt: 0, klar: 0 };
  for (const o of orders) counts[cleanerState(o)]++;
  return counts;
}

export function describeWash(wash: WashPreferences): string {
  if (wash.washMode === 'bruksanvisning') return 'Hverdagsvask, vaskes separat. Følg vaskeanvisningen.';
  return `Hverdagsvask, vaskes separat. ${wash.fragranceFree ? 'Parfymefritt' : 'Vanlig vaskemiddel'}, ${wash.temperature} °C.`;
}

export function washTags(wash: WashPreferences): string[] {
  if (wash.washMode === 'bruksanvisning') return ['Vaskes separat', 'Følg vaskeanvisningen'];
  return ['Vaskes separat', ...(wash.fragranceFree ? ['Parfymefritt'] : []), `${wash.temperature} °C`];
}

/** What the cleaner pastes into the till: the box label as the name, and what to do. */
export function posText(order: CleanerOrder): string {
  return `Vasko – ${boxLabel(order.boxNumber)}\n${describeWash(order.wash)}`;
}

const CLOCK = new Intl.DateTimeFormat('nb-NO', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' });
const WEEKDAY = new Intl.DateTimeFormat('nb-NO', { weekday: 'short', timeZone: 'Europe/Oslo' });

/** "15:05" in Oslo time. */
export function clockTime(date: Date): string {
  return CLOCK.format(date);
}

/** "Tor 15:00": the weekday without the dot Intl adds, then the time. */
export function formatDeadline(date: Date): string {
  const day = WEEKDAY.format(date).replace('.', '');
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${clockTime(date)}`;
}

const hhmm = clockTime;

export function scanMessage(outcome: ScanOutcome, boxNumber: number, at: Date | null): string {
  const label = boxLabel(boxNumber);
  const time = at ? hhmm(at) : '';
  switch (outcome) {
    case 'received':
      return `${label} mottatt kl. ${time}. Teksten er kopiert, lim den inn i kassesystemet.`;
    case 'already_received':
      return `${label} er allerede mottatt kl. ${time}. Kryss av når tøyet er ferdig.`;
    case 'ready':
      return `${label} er allerede klar for henting siden kl. ${time}.`;
    case 'not_found':
      return `Fant ingen Vasko-eske med nummer ${label}.`;
  }
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null;
}

function dateOrNull(row: Row, key: string): Date | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Expected date in ${key}`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new Error(`Expected date in ${key}`);
  return parsed;
}

function wash(row: Row): WashPreferences {
  const mode = row['wash_mode'];
  if (mode === 'bruksanvisning') return { washMode: 'bruksanvisning' };
  const temperature = row['temperature'];
  const fragranceFree = row['fragrance_free'];
  if (mode === 'egendefinert' && (temperature === 30 || temperature === 40 || temperature === 60) && typeof fragranceFree === 'boolean') {
    return { washMode: 'egendefinert', temperature, fragranceFree };
  }
  throw new Error('Invalid wash preferences');
}

export function parseCleanerOrder(value: unknown): CleanerOrder {
  if (!isRow(value)) throw new Error('Expected cleaner row');
  const id = value['id'];
  const boxNumber = value['box_number'];
  const status = value['status'];
  if (typeof id !== 'string') throw new Error('Expected id');
  if (typeof boxNumber !== 'number' || !Number.isInteger(boxNumber)) throw new Error('Expected box_number');
  if (typeof status !== 'string' || !(ORDER_STATUSES as readonly string[]).includes(status)) throw new Error('Invalid status');
  const readyBy = dateOrNull(value, 'ready_by');
  if (readyBy === null) throw new Error('Expected ready_by');
  return {
    id,
    boxNumber,
    wash: wash(value),
    status: status as OrderStatus,
    receivedAt: dateOrNull(value, 'received_at'),
    readyAt: dateOrNull(value, 'ready_at'),
    readyBy,
  };
}

export function parseScan(value: unknown): { id: string | null; outcome: ScanOutcome; at: Date | null } {
  if (!isRow(value)) throw new Error('Expected scan row');
  const outcome = value['outcome'];
  if (outcome !== 'received' && outcome !== 'already_received' && outcome !== 'ready' && outcome !== 'not_found') {
    throw new Error('Invalid outcome');
  }
  const id = value['id'];
  if (id !== null && typeof id !== 'string') throw new Error('Expected id');
  return { id, outcome, at: dateOrNull(value, 'at') };
}

export function parseDeviation(value: unknown): Deviation {
  if (!isRow(value)) throw new Error('Expected deviation row');
  const kind = value['kind'];
  if (typeof kind !== 'string' || !DEVIATION_KINDS.includes(kind as DeviationKind)) throw new Error('Invalid kind');
  const comment = value['comment'];
  if (comment !== null && typeof comment !== 'string') throw new Error('Expected comment');
  const reportedAt = dateOrNull(value, 'reported_at');
  if (reportedAt === null) throw new Error('Expected reported_at');
  return { kind: kind as DeviationKind, comment, reportedAt };
}

/** The box on one order, for the driver (to write on the box) and admin (to follow the cleaner). */
export type OrderBox = { boxNumber: number; receivedAt: Date | null; readyAt: Date | null };

export function parseOrderBox(value: unknown): OrderBox {
  if (!isRow(value)) throw new Error('Expected order row');
  const boxNumber = value['box_number'];
  if (typeof boxNumber !== 'number' || !Number.isInteger(boxNumber)) throw new Error('Expected box_number');
  return { boxNumber, receivedAt: dateOrNull(value, 'cleaner_received_at'), readyAt: dateOrNull(value, 'cleaner_ready_at') };
}
