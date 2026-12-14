// The customer's own profile. Address and phone are sensitive (docs/sikkerhet.md): only the
// customer sees their own, and they are never logged or sent in push or SMS.
export type Profile = {
  name: string;
  email: string | null;
  addressLine: string | null;
  postalCode: string | null;
  phone: string | null;
};

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null;
}

function textOrNull(row: Row, key: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(`Expected string or null in ${key}`);
  return value;
}

export function parseProfile(value: unknown, email: string | null): Profile {
  if (!isRow(value)) throw new Error('Expected profile row');
  const name = value['display_name'];
  if (typeof name !== 'string' || name.length === 0) throw new Error('Expected display_name');
  return {
    name,
    email,
    addressLine: textOrNull(value, 'address_line'),
    postalCode: textOrNull(value, 'postal_code'),
    phone: textOrNull(value, 'phone'),
  };
}

/** "KN" for "Kari Nordmann", shown in the round avatar. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

/** "Storgata 1, 4610" from an address row, or null when no street is set. */
export function formatAddress(value: unknown): string | null {
  if (!isRow(value)) throw new Error('Expected address row');
  const line = textOrNull(value, 'address_line');
  if (!line) return null;
  const postal = textOrNull(value, 'postal_code');
  return postal ? `${line}, ${postal}` : line;
}

export type Role = 'kunde' | 'sjafor' | 'admin' | 'renseri';

export function parseRole(value: unknown): Role {
  if (!isRow(value)) throw new Error('Expected profile row');
  const role = value['role'];
  if (role === 'kunde' || role === 'sjafor' || role === 'admin' || role === 'renseri') return role;
  throw new Error('Invalid role');
}

/** In the pilot the founders are both admin and driver, so admins use the driver screens too. */
/** The dry cleaner's screen; admins may open it too. */
export function canUseCleaner(role: Role): boolean {
  return role === 'renseri' || role === 'admin';
}

export function canDrive(role: Role): boolean {
  return role === 'sjafor' || role === 'admin';
}

/** What the customer types on the profile screen. */
export type ProfileForm = { name: string; addressLine: string; postalCode: string; phone: string };
/** What is saved: the same limits as the check constraints on public.profiles. */
export type ProfileUpdate = { name: string; addressLine: string; postalCode: string; phone: string | null };
export type ProfileErrors = Partial<Record<keyof ProfileForm, string>>;

const PHONE = /^\+?[0-9 ]{8,16}$/;
const POSTAL_CODE = /^[0-9]{4}$/;

export function profileForm(profile: Profile): ProfileForm {
  return {
    name: profile.name,
    addressLine: profile.addressLine ?? '',
    postalCode: profile.postalCode ?? '',
    phone: profile.phone ?? '',
  };
}

/** Address and postal code are required: without them we cannot pick up. The phone is optional. */
export function validateProfileForm(
  form: ProfileForm,
): { ok: true; value: ProfileUpdate } | { ok: false; errors: ProfileErrors } {
  const name = form.name.trim();
  const addressLine = form.addressLine.trim();
  const postalCode = form.postalCode.replace(/\s/g, '');
  const phone = form.phone.trim();
  const errors: ProfileErrors = {};
  if (name.length === 0 || name.length > 80) errors.name = 'Skriv inn navnet ditt.';
  if (addressLine.length === 0 || addressLine.length > 200) errors.addressLine = 'Skriv inn adressen din.';
  if (!POSTAL_CODE.test(postalCode)) errors.postalCode = 'Postnummeret har fire sifre.';
  if (phone.length > 0 && !PHONE.test(phone)) errors.phone = 'Skriv mobilnummeret med 8 sifre, gjerne med +47 foran.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, addressLine, postalCode, phone: phone.length > 0 ? phone : null } };
}
