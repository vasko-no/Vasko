import { beforeEach, describe, expect, it, vi } from 'vitest';

const ORDER_ID = '0b6f3c1e-7d2a-4c59-9e8b-3f1a2d4c5e6f';
const calls: [string, unknown][] = [];
let answer: unknown = [];

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve({ data: answer, error: null });
    },
  },
}));

const { receiveBox, reportDeviation, setReady } = await import('./cleaner');

describe('cleaner calls', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('scans a box by number and reads the outcome', async () => {
    answer = [{ id: ORDER_ID, outcome: 'received', at: '2026-12-15T09:12:00Z' }];
    await expect(receiveBox(1042)).resolves.toEqual({ id: ORDER_ID, outcome: 'received', at: new Date('2026-12-15T09:12:00Z') });
    expect(calls).toEqual([['cleaner_receive', { p_box_number: 1042 }]]);
  });

  it('refuses order ids that are not uuids before calling the database', async () => {
    await expect(setReady([ORDER_ID, 'x'])).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('sends an empty comment as none', async () => {
    answer = null;
    await reportDeviation(ORDER_ID, 'forsinket', '   ');
    expect(calls).toEqual([['cleaner_report_deviation', { p_order_id: ORDER_ID, p_kind: 'forsinket', p_comment: null }]]);
  });
});
