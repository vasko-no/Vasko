import { beforeEach, describe, expect, it, vi } from 'vitest';

const CUSTOMER_ID = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const calls: { update?: unknown; eq?: [string, unknown] }[] = [];
// Rows the update "changed"; RLS makes an update of someone else's row return none.
let updatedRows: unknown[] = [{ id: CUSTOMER_ID }];
let updateError: { message: string } | null = null;

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: CUSTOMER_ID } }, error: null }) },
    from: () => ({
      update: (values: unknown) => ({
        eq: (column: string, value: unknown) => {
          calls.push({ update: values, eq: [column, value] });
          return { select: () => Promise.resolve({ data: updateError ? null : updatedRows, error: updateError }) };
        },
      }),
    }),
  },
}));

const { PostalCodeLockedError, updateMyProfile } = await import('./profile');

describe('updateMyProfile', () => {
  beforeEach(() => {
    calls.length = 0;
    updatedRows = [{ id: CUSTOMER_ID }];
    updateError = null;
  });

  it('says so when the postal code is locked by an open order', async () => {
    updateError = { message: 'open_order' };
    await expect(
      updateMyProfile({ name: 'Marcus Flores', addressLine: 'Storgata 1', postalCode: '4610', phone: null }),
    ).rejects.toBeInstanceOf(PostalCodeLockedError);
  });

  it('updates only the caller and only the fields the customer may change', async () => {
    await updateMyProfile({ name: 'Marcus Flores', addressLine: 'Storgata 1', postalCode: '4610', phone: null });
    expect(calls).toEqual([
      {
        update: { display_name: 'Marcus Flores', address_line: 'Storgata 1', postal_code: '4610', phone: null },
        eq: ['id', CUSTOMER_ID],
      },
    ]);
  });

  it('fails when the database changed no row', async () => {
    updatedRows = [];
    await expect(
      updateMyProfile({ name: 'Marcus Flores', addressLine: 'Storgata 1', postalCode: '4610', phone: null }),
    ).rejects.toThrow();
  });
});
