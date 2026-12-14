import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Screen } from '../../components/Screen';
import { isMyAreaServed } from '../../data/orders';
import { getMyProfile, signOut } from '../../data/profile';
import { initials } from '../../domain/profile';
import type { Profile } from '../../domain/profile';
import { ProfileEditForm } from './ProfileEditForm';
import './profil.css';

type State = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; profile: Profile };

// The team creates the accounts (ADR 0004). The customer fills in and corrects name, address,
// postal code and phone; the e-mail is the login and is changed by us.
export function ProfileScreen() {
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [signOutFailed, setSignOutFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  // Whether admin has added the customer's postal code to an area. Null until known, or when no postal code.
  const [served, setServed] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((profile) => {
        if (cancelled) return;
        setState({ kind: 'ready', profile });
        // A new customer has no address yet; ask for it straight away.
        if (needsAddress(profile)) setEditing(true);
        if (profile.postalCode !== null) checkServed(() => cancelled);
      })
      .catch(() => !cancelled && setState({ kind: 'error' }));
    return () => {
      cancelled = true;
    };
  }, []);

  // A failed check says nothing: better no message than a wrong "we are not there".
  function checkServed(isCancelled: () => boolean = () => false) {
    isMyAreaServed().then(
      (v) => !isCancelled() && setServed(v),
      () => !isCancelled() && setServed(null),
    );
  }

  async function handleSignOut() {
    try {
      await signOut();
      navigate('/logg-inn', { replace: true });
    } catch {
      setSignOutFailed(true);
    }
  }

  return (
    <Screen nav="profil">
      {state.kind === 'loading' && (
        <div role="status" className="profile__head">
          <span className="visually-hidden">Laster profilen din</span>
          <div className="skeleton profile__avatar" />
          <div className="skeleton" style={{ width: 180, height: 32 }} />
        </div>
      )}

      {state.kind === 'error' && (
        <p className="error" role="alert">
          Vi fikk ikke vist profilen din akkurat nå. Prøv igjen om et øyeblikk.
        </p>
      )}

      {state.kind === 'ready' && (
        <>
          <div className="profile__head">
            <span className="profile__avatar" aria-hidden="true">
              {initials(state.profile.name)}
            </span>
            <h1>{state.profile.name}</h1>
            <span className="pill profile__badge">Grunnleggermedlem</span>
          </div>

          {editing ? (
            <>
              {needsAddress(state.profile) && (
                <p className="profile__intro">Fyll inn adressen din, så vet vi hvor vi skal hente og levere.</p>
              )}
              <ProfileEditForm
                profile={state.profile}
                onSaved={(profile) => {
                  setState({ kind: 'ready', profile });
                  setEditing(false);
                  setSaved(true);
                  setServed(null);
                  if (profile.postalCode !== null) checkServed();
                }}
                onCancel={needsAddress(state.profile) ? undefined : () => setEditing(false)}
              />
            </>
          ) : (
            <>
              <dl className="card profile__details">
                <Row label="E-post" value={state.profile.email} />
                <Row label="Mobil" value={state.profile.phone} />
                <Row label="Adresse" value={state.profile.addressLine} />
                <Row label="Postnummer" value={state.profile.postalCode} />
              </dl>
              {served === false && (
                <div className="card profile__not-served" role="status">
                  <h2>Vi er ikke i ditt område ennå</h2>
                  <p className="muted">
                    Vasko har dessverre ikke startet henting og levering på postnummer {state.profile.postalCode}{' '}
                    ennå. Sjekk at postnummeret stemmer. Stemmer det, gir vi deg beskjed når vi kommer dit.
                  </p>
                </div>
              )}
              {saved && (
                <p className="muted profile__intro" role="status">
                  Endringene er lagret.
                </p>
              )}
              <button
                type="button"
                className="link profile__edit"
                onClick={() => {
                  setSaved(false);
                  setEditing(true);
                }}
              >
                Endre opplysningene
              </button>
            </>
          )}
        </>
      )}

      {signOutFailed && (
        <p className="error" role="alert">
          Vi fikk ikke logget deg ut. Prøv igjen om et øyeblikk.
        </p>
      )}
      {/* One action while editing: Lagre. */}
      {!editing && (
        <button type="button" className="button-secondary" onClick={() => void handleSignOut()}>
          Logg ut
        </button>
      )}
    </Screen>
  );
}

function needsAddress(profile: Profile): boolean {
  return profile.addressLine === null || profile.postalCode === null;
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="profile__row">
      <dt>{label}</dt>
      <dd>{value ?? 'Ikke satt'}</dd>
    </div>
  );
}
