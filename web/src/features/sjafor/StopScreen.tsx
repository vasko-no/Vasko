import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Screen } from '../../components/Screen';
import { PrimaryButton } from '../../components/PrimaryButton';
import { listMyStops, setOrderStatus } from '../../data/driver';
import { isOrderId } from '../../data/orders';
import { ACTION_LABEL, checklist, isToday, nextStatus, stopWindow, taskOf } from '../../domain/driver';
import type { DriverStop } from '../../domain/driver';
import { formatSlot } from '../../domain/format';
import { notifiesCustomer } from '../../domain/order';
import { StopBox } from './StopBox';
// The checklist reuses the step list from "Følg bestillingen".
import '../oversikt/oversikt.css';
import './sjafor.css';

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'not-found' }
  | { kind: 'delivered' }
  | { kind: 'ready'; stop: DriverStop };

// The status cannot be undone by the driver, so the button rests briefly after each step to
// stop a double tap from moving the order twice.
const COOLDOWN_MS = 1000;

const STEP_PREFIX = { done: 'Ferdig: ', current: 'Neste: ', todo: 'Gjenstår: ' } as const;

/** One stop: where, when, the checklist and one button to move the order a step forward. */
export function StopScreen() {
  const navigate = useNavigate();
  const { id } = useParams();
  const validId = id !== undefined && isOrderId(id) ? id : null;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const [saveError, setSaveError] = useState(false);

  // The pilot has a handful of stops per driver, so the list call is cheaper than a second RPC.
  // A stop missing from a list that did load is "not found"; that also hides whether someone
  // else's order exists. A failed call is a connection problem and says so.
  const load = useCallback(async (): Promise<State> => {
    if (validId === null) return { kind: 'not-found' };
    const stop = (await listMyStops()).find((s) => s.id === validId);
    return stop ? { kind: 'ready', stop } : { kind: 'not-found' };
  }, [validId]);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((next) => !cancelled && setState(next))
      .catch(() => !cancelled && setState({ kind: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [load, attempt]);

  useEffect(() => {
    if (!coolingDown) return;
    const timer = setTimeout(() => setCoolingDown(false), COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [coolingDown]);

  const backToRoute = <PrimaryButton onClick={() => navigate('/sjafor')}>Tilbake til dagens rute</PrimaryButton>;

  if (state.kind === 'loading') {
    return (
      <Screen back="/sjafor" backLabel="Dagens rute">
        <div className="skeleton" role="status" style={{ height: 240 }}>
          <span className="visually-hidden">Henter stoppet</span>
        </div>
      </Screen>
    );
  }

  if (state.kind === 'error') {
    return (
      <Screen title="Fikk ikke hentet stoppet" back="/sjafor" backLabel="Dagens rute">
        <p className="error" role="alert">
          Sjekk dekningen og prøv igjen.
        </p>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setState({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        >
          Prøv igjen
        </button>
      </Screen>
    );
  }

  if (state.kind === 'not-found') {
    return (
      <Screen title="Fant ikke stoppet" back="/sjafor" backLabel="Dagens rute" action={backToRoute}>
        <p className="muted">Det kan være levert eller flyttet til en annen sjåfør.</p>
      </Screen>
    );
  }

  if (state.kind === 'delivered') {
    return (
      <Screen title="Levert" back="/sjafor" backLabel="Dagens rute" action={backToRoute}>
        <p className="muted">Stoppet er ferdig. Godt jobbet.</p>
      </Screen>
    );
  }

  const { stop } = state;
  const next = nextStatus(stop.status);
  const today = isToday(stop);
  const busy = saving || coolingDown;

  const advance = async () => {
    if (next === null || busy) return;
    setSaving(true);
    setSaveError(false);
    try {
      await setOrderStatus(stop.id, next);
      // Delivered orders leave today_stops(), so confirm instead of reloading into "not found".
      setState(next === 'levert' ? { kind: 'delivered' } : await load());
      setCoolingDown(true);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      title={today && stop.customerName !== null ? stop.customerName : `Kunde i ${stop.postalCode}`}
      subtitle={taskOf(stop.status)}
      back="/sjafor"
      backLabel="Dagens rute"
      action={
        next !== null && (
          <div className="stop-action">
            <PrimaryButton onClick={() => void advance()} disabled={busy} aria-busy={saving}>
              {saving ? 'Lagrer …' : ACTION_LABEL[stop.status]}
            </PrimaryButton>
            <p className="muted">
              {notifiesCustomer(next) && 'Kunden får et varsel. '}
              Kan ikke angres her. Admin kan sette status tilbake.
            </p>
          </div>
        )
      }
    >
      {saveError && (
        <p className="error" role="alert">
          Det gikk ikke å oppdatere. Sjekk dekningen og prøv igjen.
        </p>
      )}

      <section className="card stop-detail">
        <StopBox orderId={stop.id} status={stop.status} />
        <p className="kicker">{taskOf(stop.status) === 'Levering' ? 'Leveringsvindu' : 'Hentevindu'}</p>
        <p>{formatSlot(stopWindow(stop))}</p>
        {today ? (
          <>
            <p>
              {stop.addressLine}
              <br />
              <span className="muted">{stop.postalCode} · Ved døra</span>
            </p>
            {stop.phone !== null && (
              <a className="button-secondary" href={`tel:${stop.phone.replace(/\s/g, '')}`}>
                Ring kunden
              </a>
            )}
          </>
        ) : (
          <p className="muted">Adresse og telefon vises på selve dagen.</p>
        )}
      </section>

      <ol className="tracking-steps" aria-label="Sjekkliste" aria-live="polite">
        {checklist(stop.status).map((step) => (
          <li key={step.status} data-state={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className="tracking-steps__dot" aria-hidden="true" />
            <span className="tracking-steps__label">
              <span className="visually-hidden">{STEP_PREFIX[step.state]}</span>
              {step.label}
              {step.state === 'current' && (
                <span className="tracking-steps__now" aria-hidden="true">
                  Neste
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </Screen>
  );
}
