import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Screen } from '../../components/Screen';
import { PrimaryButton } from '../../components/PrimaryButton';
import { Icon } from '../../components/Icon';
import { isMyAreaServed, listAvailableSlots } from '../../data/orders';
import { formatSlot, slotParts } from '../../domain/format';
import type { AvailableSlot } from '../../domain/order';
import { useOrderDraft } from './orderDraft';
import { rejectionMessage } from './submitting';
import './bestilling.css';

// Oppgave A2: tidslukene som bokser. Først listAvailableSlots('henting'), deretter
// listAvailableSlots('levering', pickupSlot.id). Databasen skjuler fulle luker, andre områder og
// leveringer før behandlingstiden er over, så her trengs ingen egen filtrering.
const REFRESH_MS = 30_000;

export function ChooseTimeScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const rawReason = (location.state as { rejectionReason?: string } | null)?.rejectionReason;
  // Validate that the reason is a known code before looking up the message.
  const redirectMessage =
    rawReason === 'slot_full' || rawReason === 'already_booked' || rawReason === 'delivery_too_soon'
      ? rejectionMessage(rawReason)
      : null;
  const { draft, update } = useOrderDraft();
  const { pickupSlot, deliverySlot } = draft;

  const [pickupSlots, setPickupSlots] = useState<AvailableSlot[] | null>(null);
  const [loadedDelivery, setLoadedDelivery] = useState<{ forPickupId: string; slots: AvailableSlot[] } | null>(null);
  const [error, setError] = useState(false);
  // Asked only when there are no pickup slots: is that because we do not drive there yet?
  const [served, setServed] = useState<boolean | null>(null);
  // Bumped to fetch the slots again, so times admin adds show up without a reload.
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    const bump = () => {
      if (document.visibilityState === 'visible') setRefresh((n) => n + 1);
    };
    const timer = window.setInterval(bump, REFRESH_MS);
    document.addEventListener('visibilitychange', bump);
    window.addEventListener('focus', bump);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', bump);
      window.removeEventListener('focus', bump);
    };
  }, []);

  // Delivery slots are only valid when they match the current pickup selection.
  // Deriving here avoids a synchronous setState in an effect.
  const deliverySlots =
    loadedDelivery !== null && loadedDelivery.forPickupId === pickupSlot?.id ? loadedDelivery.slots : null;

  useEffect(() => {
    let cancelled = false;
    listAvailableSlots('henting')
      .then((slots) => { if (!cancelled) { setPickupSlots(slots); setError(false); } })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [refresh]);

  // Primitive dep avoids the exhaustive-deps warning and re-fetches only when the id changes.
  const pickupSlotId = pickupSlot?.id ?? null;
  useEffect(() => {
    if (!pickupSlotId) return;
    let cancelled = false;
    listAvailableSlots('levering', pickupSlotId)
      .then((slots) => {
        if (!cancelled) {
          setLoadedDelivery({ forPickupId: pickupSlotId, slots });
          setError(false);
        }
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [pickupSlotId, refresh]);

  const noPickupSlots = pickupSlots !== null && pickupSlots.length === 0;

  useEffect(() => {
    if (!noPickupSlots) return;
    let cancelled = false;
    // If the check fails, the general "no free times" text is still true enough.
    isMyAreaServed().then((v) => !cancelled && setServed(v), () => !cancelled && setServed(true));
    return () => {
      cancelled = true;
    };
  }, [noPickupSlots]);

  return (
    <Screen
      title="Når henter og leverer vi?"
      subtitle={noPickupSlots ? undefined : 'Du trenger ikke være hjemme. Vi henter posen ved døra.'}
      back="/bestill"
      headerEnd="Steg 2 av 4"
      progress={{ step: 2, total: 4 }}
      action={
        noPickupSlots ? undefined : (
          <PrimaryButton
            disabled={pickupSlot === null || deliverySlot === null}
            onClick={() => navigate('/bestill/plassering')}
          >
            Velg sted for posen
          </PrimaryButton>
        )
      }
    >
      {redirectMessage && (
        <p className="error" role="alert">
          {redirectMessage}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          Noe gikk galt. Prøv igjen om et øyeblikk.
        </p>
      )}

      {noPickupSlots && served === false ? (
        <div className="card empty-card">
          <span className="empty-card__icon">
            <Icon name="calendar" size={28} />
          </span>
          <h2>Vi er ikke i ditt område ennå</h2>
          <p className="muted">
            Sjekk at postnummeret i profilen stemmer. Stemmer det, gir vi deg beskjed når vi kommer dit.
          </p>
          <Link to="/profil" className="link">
            Gå til profilen
          </Link>
        </div>
      ) : noPickupSlots ? (
        <div className="card empty-card">
          <span className="empty-card__icon">
            <Icon name="calendar" size={28} />
          </span>
          <h2>Ingen ledige tider akkurat nå</h2>
          <p className="muted">Alle hentetider er fulle. Vi legger ut nye tider hver uke, så prøv igjen om noen dager.</p>
        </div>
      ) : (
        <>
          <section className="card" aria-labelledby="henting">
            <StepHead number={1} id="henting" title="Henting" text="Velg en ledig tid." />
            <SlotGrid
              label="Hentetid"
              slots={pickupSlots}
              selected={pickupSlot?.id ?? null}
              onSelect={(slot) => update({ pickupSlot: slot, deliverySlot: null })}
            />
          </section>

          {pickupSlot && (
            <section className="card" aria-labelledby="levering">
              <StepHead number={2} id="levering" title="Levering" text="Tidligst er den første dagen du kan få klærne tilbake." />
              <SlotGrid
                label="Leveringstid"
                slots={deliverySlots}
                selected={deliverySlot?.id ?? null}
                onSelect={(slot) => update({ deliverySlot: slot })}
                markFirst
              />
            </section>
          )}

          {pickupSlot && deliverySlot && (
            <div className="info-box chosen">
              <p className="kicker">Du har valgt</p>
              <p>
                <b>Henting:</b> {formatSlot(pickupSlot)}
                <br />
                <b>Levering:</b> {formatSlot(deliverySlot)}
              </p>
            </div>
          )}
        </>
      )}
    </Screen>
  );
}

function StepHead({ number, id, title, text }: { number: number; id: string; title: string; text: string }) {
  return (
    <div className="step-head">
      <span className="step-head__number" aria-hidden="true">
        {number}
      </span>
      <div>
        <h2 id={id}>{title}</h2>
        <p className="muted">{text}</p>
      </div>
    </div>
  );
}

type SlotGridProps = {
  label: string;
  slots: AvailableSlot[] | null;
  selected: string | null;
  onSelect: (slot: AvailableSlot) => void;
  markFirst?: boolean;
};

function SlotGrid({ label, slots, selected, onSelect, markFirst = false }: SlotGridProps) {
  if (slots === null) {
    return (
      <div className="box-grid slot-grid" role="status">
        <span className="visually-hidden">Henter ledige tider</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton" style={{ height: 64 }} />
        ))}
      </div>
    );
  }

  if (slots.length === 0) {
    return <p className="muted">Ingen ledige tider akkurat nå. Vi åpner nye tider jevnlig.</p>;
  }

  return (
    <div className="box-grid slot-grid" role="radiogroup" aria-label={label}>
      {slots.map((slot, index) => {
        const parts = slotParts(slot);
        return (
          <button
            key={slot.id}
            role="radio"
            aria-checked={slot.id === selected}
            aria-label={`${formatSlot(slot)}${markFirst && index === 0 ? ', tidligst' : ''}`}
            className="choice-box"
            onClick={() => onSelect(slot)}
          >
            {markFirst && index === 0 && <span className="choice-box__badge">Tidligst</span>}
            <small>{parts.weekday}</small>
            <b>{parts.date}</b>
            <small>{parts.hours}</small>
          </button>
        );
      })}
    </div>
  );
}
