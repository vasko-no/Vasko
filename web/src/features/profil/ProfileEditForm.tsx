import { useState } from 'react';
import type { FormEvent } from 'react';
import { PrimaryButton } from '../../components/PrimaryButton';
import { PostalCodeLockedError, updateMyProfile } from '../../data/profile';
import { profileForm, validateProfileForm } from '../../domain/profile';
import type { Profile, ProfileErrors, ProfileForm } from '../../domain/profile';

type Props = {
  profile: Profile;
  onSaved: (profile: Profile) => void;
  /** Absent the first time, when the address is still missing and there is nothing to go back to. */
  onCancel?: () => void;
};

export function ProfileEditForm({ profile, onSaved, onCancel }: Props) {
  const [form, setForm] = useState<ProfileForm>(() => profileForm(profile));
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const set = (key: keyof ProfileForm) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = validateProfileForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSaveError(null);
    setBusy(true);
    try {
      await updateMyProfile(result.value);
      onSaved({ ...profile, ...result.value });
    } catch (e) {
      setSaveError(
        e instanceof PostalCodeLockedError
          ? 'Du har en bestilling som ikke er levert ennå, så adressen og postnummeret kan ikke endres nå. Ta kontakt hvis du har flyttet.'
          : 'Vi fikk ikke lagret endringene. Prøv igjen om et øyeblikk.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card profile__form" onSubmit={(e) => void submit(e)} noValidate>
      <Field label="Navn" value={form.name} onChange={set('name')} error={errors.name} autoComplete="name" maxLength={80} />
      <Field
        label="Adresse"
        value={form.addressLine}
        onChange={set('addressLine')}
        error={errors.addressLine}
        autoComplete="street-address"
        placeholder="Gate og husnummer"
        maxLength={200}
      />
      <Field
        label="Postnummer"
        value={form.postalCode}
        onChange={set('postalCode')}
        error={errors.postalCode}
        autoComplete="postal-code"
        inputMode="numeric"
        maxLength={5}
      />
      <Field
        label="Mobil"
        hint="Valgfritt"
        value={form.phone}
        onChange={set('phone')}
        error={errors.phone}
        autoComplete="tel"
        type="tel"
      />

      {saveError && (
        <p className="error" role="alert">
          {saveError}
        </p>
      )}
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? 'Lagrer …' : 'Lagre'}
      </PrimaryButton>
      {onCancel && (
        <button type="button" className="link profile__cancel" onClick={onCancel}>
          Avbryt
        </button>
      )}
      <p className="muted profile__intro">E-posten er innloggingen din. Ta kontakt med oss hvis den skal endres.</p>
    </form>
  );
}

type FieldProps = {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  autoComplete: string;
  placeholder?: string;
  inputMode?: 'numeric';
  maxLength?: number;
  type?: 'tel';
};

function Field({ label, hint, value, onChange, error, ...input }: FieldProps) {
  const errorId = `profil-${input.autoComplete}-feil`;
  return (
    <label className="field">
      <span>
        {label}
        {hint && <span className="profile__hint"> · {hint}</span>}
      </span>
      <input
        {...input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error !== undefined}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <span id={errorId} className="error profile__error">
          {error}
        </span>
      )}
    </label>
  );
}
