import { supabase } from '../lib/supabase';
import { formatAddress, parseProfile, parseRole } from '../domain/profile';
import type { Profile, ProfileUpdate, Role } from '../domain/profile';

/** The logged-in customer's own profile. Filters on the caller, because RLS also lets admins and drivers read others. */
export async function getMyProfile(): Promise<Profile> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase
    .from('profiles')
    .select('display_name, address_line, postal_code, phone')
    .eq('id', auth.user.id)
    .single();
  if (error) throw error;
  return parseProfile(data, auth.user.email ?? null);
}

/** The database locks address and postal code while the customer has an open order (20261214130000). */
export class PostalCodeLockedError extends Error {}

/** The customer corrects their own name, address, postal code and phone. RLS limits it to their own row. */
export async function updateMyProfile(update: ProfileUpdate): Promise<void> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase
    .from('profiles')
    .update({
      display_name: update.name,
      address_line: update.addressLine,
      postal_code: update.postalCode,
      phone: update.phone,
    })
    .eq('id', auth.user.id)
    .select('id');
  if (error?.message.includes('open_order')) throw new PostalCodeLockedError();
  if (error) throw error;
  if (data.length !== 1) throw new Error('Profile was not updated');
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/** Only the address, for the summary reminder (data minimisation, docs/sikkerhet.md §8). Null when not set. */
export async function getMyAddress(): Promise<string | null> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase
    .from('profiles')
    .select('address_line, postal_code')
    .eq('id', auth.user.id)
    .single();
  if (error) throw error;
  return formatAddress(data);
}

/** The caller's own role, to choose between the customer and driver screens. The database still decides access. */
export async function getMyRole(): Promise<Role> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  const { data, error } = await supabase.from('profiles').select('role').eq('id', auth.user.id).single();
  if (error) throw error;
  return parseRole(data);
}
