import { beforeEach, describe, expect, it, vi } from 'vitest';

const AREA_ID = '0b6f3c1e-7d2a-4c59-9e8b-3f1a2d4c5e6f';
const inserts: [string, unknown][] = [];
let insertError: { code: string } | null = null;

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (values: unknown) => {
        inserts.push([table, values]);
        return Promise.resolve({ error: insertError });
      },
    }),
  },
}));

const { addPostalCode, PostalCodeTakenError } = await import('./areas');

describe('addPostalCode', () => {
  beforeEach(() => {
    inserts.length = 0;
    insertError = null;
  });

  it('adds the postal code to the area', async () => {
    await addPostalCode(AREA_ID, '4610');
    expect(inserts).toEqual([['area_postal_codes', { area_id: AREA_ID, postal_code: '4610' }]]);
  });

  it('says so when the postal code already belongs to an area', async () => {
    insertError = { code: '23505' };
    await expect(addPostalCode(AREA_ID, '4610')).rejects.toBeInstanceOf(PostalCodeTakenError);
  });

  it('refuses an id that is not a uuid', async () => {
    await expect(addPostalCode('x', '4610')).rejects.toThrow();
    expect(inserts).toHaveLength(0);
  });
});
