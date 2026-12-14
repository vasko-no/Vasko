import { beforeEach, describe, expect, it, vi } from 'vitest';

const ORDER_ID = '0b6f3c1e-7d2a-4c59-9e8b-3f1a2d4c5e6f';
const CUSTOMER_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

const filters: [string, unknown][] = [];
let servedAnswer: unknown = true;
const row = {
  id: ORDER_ID,
  wash_mode: 'bruksanvisning',
  temperature: null,
  fragrance_free: null,
  pickup_slot_id: 'p',
  delivery_slot_id: 'd',
  placement: 'dor',
  status: 'bestilt',
  created_at: '2026-12-04T12:00:00Z',
};

vi.mock('../lib/supabase', () => {
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => {
      filters.push([column, value]);
      return builder;
    },
    single: () => Promise.resolve({ data: row, error: null }),
  };
  return {
    supabase: {
      auth: { getUser: () => Promise.resolve({ data: { user: { id: CUSTOMER_ID } }, error: null }) },
      from: () => builder,
      rpc: (name: string) => Promise.resolve(name === 'my_area_served' ? { data: servedAnswer, error: null } : { data: null, error: null }),
    },
  };
});

const { getMyOrder, isMyAreaServed } = await import('./orders');

describe('getMyOrder', () => {
  beforeEach(() => {
    filters.length = 0;
  });

  it('filters on the signed-in customer, not only the order id', async () => {
    await getMyOrder(ORDER_ID);
    expect(filters).toContainEqual(['id', ORDER_ID]);
    expect(filters).toContainEqual(['customer_id', CUSTOMER_ID]);
  });

  it('rejects an id that is not a uuid before querying', async () => {
    await expect(getMyOrder('1 or 1=1')).rejects.toThrow();
    expect(filters).toHaveLength(0);
  });
});

describe('isMyAreaServed', () => {
  it('passes on the answer from the database', async () => {
    servedAnswer = false;
    await expect(isMyAreaServed()).resolves.toBe(false);
  });

  it('rejects anything that is not a yes or no', async () => {
    servedAnswer = 'ja';
    await expect(isMyAreaServed()).rejects.toThrow();
  });
});
