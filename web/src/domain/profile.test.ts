import { describe, expect, it } from 'vitest';
import { canDrive, canUseCleaner, formatAddress, initials, parseProfile, parseRole, profileForm, validateProfileForm } from './profile';

describe('parseProfile', () => {
  it('reads the customer profile row', () => {
    const profile = parseProfile(
      { display_name: 'Kari Nordmann', address_line: 'Storgata 1', postal_code: '4610', phone: '+47 400 00 000' },
      'kari@example.no',
    );
    expect(profile).toEqual({
      name: 'Kari Nordmann',
      email: 'kari@example.no',
      addressLine: 'Storgata 1',
      postalCode: '4610',
      phone: '+47 400 00 000',
    });
  });

  it('allows missing address and phone', () => {
    const profile = parseProfile({ display_name: 'Kari', address_line: null, postal_code: null, phone: null }, null);
    expect(profile.addressLine).toBeNull();
    expect(profile.email).toBeNull();
  });

  it('rejects a row without a name', () => {
    expect(() => parseProfile({ address_line: null }, null)).toThrow();
  });
});

describe('initials', () => {
  it('uses the first letter of the first and last name', () => {
    expect(initials('Kari Nordmann')).toBe('KN');
  });

  it('uses one letter for a single name', () => {
    expect(initials('kari')).toBe('K');
  });
});

describe('formatAddress', () => {
  it('joins street and postal code', () => {
    expect(formatAddress({ address_line: 'Storgata 1', postal_code: '4610' })).toBe('Storgata 1, 4610');
  });

  it('is null when no street is set', () => {
    expect(formatAddress({ address_line: null, postal_code: '4610' })).toBeNull();
  });
});

describe('parseRole', () => {
  it('accepts the three roles', () => {
    expect(parseRole({ role: 'kunde' })).toBe('kunde');
    expect(parseRole({ role: 'sjafor' })).toBe('sjafor');
    expect(parseRole({ role: 'admin' })).toBe('admin');
    expect(parseRole({ role: 'renseri' })).toBe('renseri');
  });

  it('rejects anything else', () => {
    expect(() => parseRole({ role: 'superuser' })).toThrow();
    expect(() => parseRole(null)).toThrow();
  });
});

describe('canDrive', () => {
  it('lets drivers and admins use the driver screens, since the founders do both in the pilot', () => {
    expect(canDrive('sjafor')).toBe(true);
    expect(canDrive('admin')).toBe(true);
    expect(canDrive('kunde')).toBe(false);
    expect(canDrive('renseri')).toBe(false);
  });

  it('lets the dry cleaner and admins use the cleaner screen', () => {
    expect(canUseCleaner('renseri')).toBe(true);
    expect(canUseCleaner('admin')).toBe(true);
    expect(canUseCleaner('sjafor')).toBe(false);
    expect(canUseCleaner('kunde')).toBe(false);
  });
});

describe('validateProfileForm', () => {
  const valid = { name: '  Marcus Flores ', addressLine: ' Storgata 1 ', postalCode: '4610', phone: '+47 400 00 000' };

  it('trims and returns what the database stores', () => {
    expect(validateProfileForm(valid)).toEqual({
      ok: true,
      value: { name: 'Marcus Flores', addressLine: 'Storgata 1', postalCode: '4610', phone: '+47 400 00 000' },
    });
  });

  it('accepts a postal code typed with spaces', () => {
    const result = validateProfileForm({ ...valid, postalCode: ' 46 10 ' });
    expect(result.ok && result.value.postalCode).toBe('4610');
  });

  it('lets the phone number be empty', () => {
    const result = validateProfileForm({ ...valid, phone: '  ' });
    expect(result.ok && result.value.phone).toBeNull();
  });

  it('asks for name, address and postal code in Norwegian when they are missing', () => {
    expect(validateProfileForm({ name: ' ', addressLine: '', postalCode: '', phone: '' })).toEqual({
      ok: false,
      errors: {
        name: 'Skriv inn navnet ditt.',
        addressLine: 'Skriv inn adressen din.',
        postalCode: 'Postnummeret har fire sifre.',
      },
    });
  });

  it('rejects what the database would reject', () => {
    const result = validateProfileForm({ name: 'x'.repeat(81), addressLine: 'y'.repeat(201), postalCode: '461', phone: '12345' });
    expect(result.ok ? [] : Object.keys(result.errors).sort()).toEqual(['addressLine', 'name', 'phone', 'postalCode']);
  });
});

describe('profileForm', () => {
  it('fills the form from the profile, with empty text for what is not set', () => {
    expect(profileForm({ name: 'Test Kunde', email: null, addressLine: null, postalCode: '4610', phone: null })).toEqual({
      name: 'Test Kunde',
      addressLine: '',
      postalCode: '4610',
      phone: '',
    });
  });
});
