import { describe, expect, it } from 'vitest';
import {
  boxLabel,
  cleanerCounts,
  cleanerState,
  clockTime,
  formatDeadline,
  describeWash,
  parseBoxInput,
  parseCleanerOrder,
  parseOrderBox,
  posText,
  scanMessage,
  washTags,
} from './cleaner';
import type { CleanerOrder } from './cleaner';

const ID = '0b6f3c1e-7d2a-4c59-9e8b-3f1a2d4c5e6f';
const row = {
  id: ID,
  box_number: 1042,
  wash_mode: 'egendefinert',
  temperature: 40,
  fragrance_free: true,
  status: 'levert_renseri',
  received_at: '2026-12-15T09:12:00Z',
  ready_at: null,
  ready_by: '2026-12-17T14:00:00Z',
};

function order(changes: Partial<CleanerOrder> = {}): CleanerOrder {
  return { ...parseCleanerOrder(row), ...changes };
}

describe('parseCleanerOrder', () => {
  it('reads a row with only box number and wash choices', () => {
    expect(parseCleanerOrder(row)).toEqual({
      id: ID,
      boxNumber: 1042,
      wash: { washMode: 'egendefinert', temperature: 40, fragranceFree: true },
      status: 'levert_renseri',
      receivedAt: new Date('2026-12-15T09:12:00Z'),
      readyAt: null,
      readyBy: new Date('2026-12-17T14:00:00Z'),
    });
  });

  it('rejects a row without a box number', () => {
    expect(() => parseCleanerOrder({ ...row, box_number: null })).toThrow();
  });
});

describe('parseBoxInput', () => {
  it('accepts the label, with or without dash, and the bare number', () => {
    expect(parseBoxInput('V-1042')).toBe(1042);
    expect(parseBoxInput(' v1042 ')).toBe(1042);
    expect(parseBoxInput('1042')).toBe(1042);
  });

  it('rejects anything else', () => {
    expect(parseBoxInput('')).toBeNull();
    expect(parseBoxInput('ABC')).toBeNull();
    expect(parseBoxInput('V-')).toBeNull();
  });
});

describe('cleanerState', () => {
  it('is waiting until scanned, then received, then ready', () => {
    expect(cleanerState(order({ status: 'hentet', receivedAt: null }))).toBe('venter');
    expect(cleanerState(order({ receivedAt: null }))).toBe('venter');
    expect(cleanerState(order())).toBe('mottatt');
    expect(cleanerState(order({ readyAt: new Date() }))).toBe('klar');
  });
});

describe('cleanerCounts', () => {
  it('counts each state', () => {
    expect(cleanerCounts([order({ receivedAt: null }), order(), order(), order({ readyAt: new Date() })])).toEqual({
      venter: 1,
      mottatt: 2,
      klar: 1,
    });
  });
});

describe('wash text', () => {
  it('describes own choices', () => {
    expect(describeWash(order().wash)).toBe('Hverdagsvask, vaskes separat. Parfymefritt, 40 °C.');
    expect(washTags(order().wash)).toEqual(['Vaskes separat', 'Parfymefritt', '40 °C']);
  });

  it('describes washing after the care label', () => {
    const wash = { washMode: 'bruksanvisning' as const };
    expect(describeWash(wash)).toBe('Hverdagsvask, vaskes separat. Følg vaskeanvisningen.');
    expect(washTags(wash)).toEqual(['Vaskes separat', 'Følg vaskeanvisningen']);
  });

  it('gives the till text with box label and description, and no customer data', () => {
    expect(posText(order())).toBe('Vasko – V-1042\nHverdagsvask, vaskes separat. Parfymefritt, 40 °C.');
    expect(boxLabel(1042)).toBe('V-1042');
  });
});

describe('formatDeadline', () => {
  it('shows a short weekday and time in Oslo', () => {
    expect(formatDeadline(new Date('2026-12-17T14:00:00Z'))).toBe('Tor 15:00');
    expect(clockTime(new Date('2026-12-17T14:05:00Z'))).toBe('15:05');
  });
});

describe('scanMessage', () => {
  const at = new Date('2026-12-15T09:12:00+01:00');

  it('says what happened in Norwegian', () => {
    expect(scanMessage('received', 1042, at)).toBe('V-1042 mottatt kl. 09:12. Teksten er kopiert, lim den inn i kassesystemet.');
    expect(scanMessage('already_received', 1042, at)).toBe('V-1042 er allerede mottatt kl. 09:12. Kryss av når tøyet er ferdig.');
    expect(scanMessage('ready', 1042, at)).toBe('V-1042 er allerede klar for henting siden kl. 09:12.');
    expect(scanMessage('not_found', 1042, null)).toBe('Fant ingen Vasko-eske med nummer V-1042.');
  });
});

describe('parseOrderBox', () => {
  it('reads the box number and the cleaner times', () => {
    expect(parseOrderBox({ box_number: 1042, cleaner_received_at: '2026-12-15T09:12:00Z', cleaner_ready_at: null })).toEqual({
      boxNumber: 1042,
      receivedAt: new Date('2026-12-15T09:12:00Z'),
      readyAt: null,
    });
  });
});
