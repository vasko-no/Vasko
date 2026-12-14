import { describe, expect, it } from 'vitest';
import { buildSlots, normalizePostalCode, parseArea, parseAdminSlot, planNewArea } from './areas';

const AREA_ID = '0b6f3c1e-7d2a-4c59-9e8b-3f1a2d4c5e6f';
const NOW = new Date('2026-12-14T10:00:00+01:00');

describe('normalizePostalCode', () => {
  it('accepts four digits, also typed with spaces', () => {
    expect(normalizePostalCode(' 46 10 ')).toBe('4610');
  });

  it('rejects anything else', () => {
    expect(normalizePostalCode('461')).toBeNull();
    expect(normalizePostalCode('46100')).toBeNull();
    expect(normalizePostalCode('abcd')).toBeNull();
  });
});

describe('buildSlots', () => {
  const form = { kind: 'henting' as const, date: '2026-12-15', from: '17:00', to: '19:00', capacity: '3', weeks: '1' };

  it('makes one slot in Oslo time', () => {
    const result = buildSlots(form, AREA_ID, NOW);
    expect(result).toEqual({
      ok: true,
      slots: [
        {
          kind: 'henting',
          area_id: AREA_ID,
          capacity: 3,
          starts_at: new Date('2026-12-15T17:00:00+01:00').toISOString(),
          ends_at: new Date('2026-12-15T19:00:00+01:00').toISOString(),
        },
      ],
    });
  });

  it('repeats the same weekday and hours every week, also across summer time', () => {
    const result = buildSlots({ ...form, date: '2027-03-22', weeks: '2' }, AREA_ID, NOW);
    expect(result.ok && result.slots.map((s) => s.starts_at)).toEqual([
      new Date('2027-03-22T17:00:00+01:00').toISOString(),
      new Date('2027-03-29T17:00:00+02:00').toISOString(),
    ]);
  });

  it('explains in Norwegian what is wrong', () => {
    expect(buildSlots({ ...form, to: '16:00' }, AREA_ID, NOW)).toEqual({ ok: false, error: 'Sluttid må være etter starttid.' });
    expect(buildSlots({ ...form, date: '2026-12-13' }, AREA_ID, NOW)).toEqual({ ok: false, error: 'Velg en dato fram i tid.' });
    expect(buildSlots({ ...form, date: '' }, AREA_ID, NOW)).toEqual({ ok: false, error: 'Velg en dato.' });
    expect(buildSlots({ ...form, capacity: '0' }, AREA_ID, NOW)).toEqual({ ok: false, error: 'Plasser må være mellom 1 og 50.' });
  });
});

describe('parseArea', () => {
  it('reads an area with its postal codes, sorted', () => {
    expect(
      parseArea({ id: AREA_ID, name: 'Vågsbygd', area_postal_codes: [{ postal_code: '4625' }, { postal_code: '4621' }] }),
    ).toEqual({ id: AREA_ID, name: 'Vågsbygd', postalCodes: ['4621', '4625'] });
  });

  it('rejects a row without a name', () => {
    expect(() => parseArea({ id: AREA_ID, area_postal_codes: [] })).toThrow();
  });
});

describe('parseAdminSlot', () => {
  it('reads a slot row', () => {
    expect(
      parseAdminSlot({
        id: AREA_ID,
        kind: 'levering',
        starts_at: '2026-12-15T16:00:00Z',
        ends_at: '2026-12-15T18:00:00Z',
        capacity: 3,
        booked: 1,
        is_active: true,
      }),
    ).toEqual({
      id: AREA_ID,
      kind: 'levering',
      startsAt: new Date('2026-12-15T16:00:00Z'),
      endsAt: new Date('2026-12-15T18:00:00Z'),
      capacity: 3,
      booked: 1,
      active: true,
    });
  });
});

describe('planNewArea', () => {
  const form = {
    name: ' Vågsbygd ',
    postalCodes: '4621, 4622 4621',
    pickupDate: '2026-12-15',
    pickupFrom: '17:00',
    pickupTo: '19:00',
    deliveryDate: '2026-12-17',
    deliveryFrom: '17:00',
    deliveryTo: '19:00',
    capacity: '3',
    weeks: '4',
  };
  const existing = [{ id: AREA_ID, name: 'Lund', postalCodes: ['4631'] }];

  it('plans a pickup and a delivery day with the postal codes', () => {
    const result = planNewArea(form, existing, NOW);
    expect(result.ok && result.plan.name).toBe('Vågsbygd');
    expect(result.ok && result.plan.postalCodes).toEqual(['4621', '4622']);
    expect(result.ok && [result.plan.pickup.kind, result.plan.delivery.kind]).toEqual(['henting', 'levering']);
    expect(result.ok && result.plan.delivery.weeks).toBe('4');
  });

  it('rejects a postal code another area has', () => {
    expect(planNewArea({ ...form, postalCodes: '4631' }, existing, NOW)).toEqual({ ok: false, error: '4631 hører allerede til Lund.' });
  });

  it('rejects a name that exists', () => {
    expect(planNewArea({ ...form, name: 'lund' }, existing, NOW).ok).toBe(false);
  });

  it('rejects no postal codes and bad ones', () => {
    expect(planNewArea({ ...form, postalCodes: ' ' }, existing, NOW)).toEqual({ ok: false, error: 'Skriv minst ett postnummer.' });
    expect(planNewArea({ ...form, postalCodes: '462' }, existing, NOW).ok).toBe(false);
  });

  it('rejects a delivery sooner than the processing time', () => {
    const result = planNewArea({ ...form, deliveryDate: '2026-12-16' }, existing, NOW);
    expect(result).toEqual({ ok: false, error: 'Levering må starte minst 44 timer etter at hentingen er ferdig.' });
  });

  it('names which day is wrong', () => {
    expect(planNewArea({ ...form, deliveryDate: '' }, existing, NOW)).toEqual({ ok: false, error: 'Levering: Velg en dato.' });
  });
});
