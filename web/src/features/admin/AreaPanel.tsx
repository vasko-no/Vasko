import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { addPostalCode, listUpcomingSlots, PostalCodeTakenError, removePostalCode, setSlotActive } from '../../data/areas';
import { normalizePostalCode, SLOT_KIND_LABEL } from '../../domain/areas';
import type { AdminSlot, Area } from '../../domain/areas';
import { slotParts } from '../../domain/format';
import { NewSlotsForm } from './NewSlotsForm';

type Props = { area: Area; onChanged: () => void };

/** One area: which postal codes belong to it, and its upcoming pickup and delivery times. */
export function AreaPanel({ area, onChanged }: Props) {
  const headingId = useId();
  const [slots, setSlots] = useState<AdminSlot[] | null>(null);
  const [slotsFailed, setSlotsFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [actionFailed, setActionFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listUpcomingSlots(area.id)
      .then((next) => {
        if (cancelled) return;
        setSlots(next);
        setSlotsFailed(false);
      })
      .catch(() => !cancelled && setSlotsFailed(true));
    return () => {
      cancelled = true;
    };
  }, [area.id, reload]);

  async function addCode(event: FormEvent) {
    event.preventDefault();
    const postalCode = normalizePostalCode(code);
    if (postalCode === null) {
      setCodeError('Postnummeret har fire sifre.');
      return;
    }
    try {
      await addPostalCode(area.id, postalCode);
      setCode('');
      setCodeError(null);
      onChanged();
    } catch (e) {
      setCodeError(e instanceof PostalCodeTakenError ? 'Postnummeret hører allerede til et område.' : 'Vi fikk ikke lagt det til. Prøv igjen.');
    }
  }

  async function run(action: () => Promise<void>, after: () => void) {
    setActionFailed(false);
    try {
      await action();
      after();
    } catch {
      setActionFailed(true);
    }
  }

  return (
    <section className="admin-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>{area.name}</h2>

      <div className="area-block">
        <h3>Postnumre</h3>
        {area.postalCodes.length === 0 ? (
          <p className="muted">Ingen postnumre ennå. Kunder får bare tider når postnummeret deres står her.</p>
        ) : (
          <ul className="area-codes">
            {area.postalCodes.map((c) => (
              <li key={c}>
                {c}
                <button
                  type="button"
                  aria-label={`Fjern ${c}`}
                  onClick={() => {
                    // Admin only: a plain confirm is enough, since removing it hides the slots for these customers.
                    if (window.confirm(`Fjerne ${c} fra ${area.name}? Kunder med dette postnummeret får ikke lenger tider.`)) {
                      void run(() => removePostalCode(c), onChanged);
                    }
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="admin-inline" onSubmit={(e) => void addCode(e)} noValidate>
          <label className="visually-hidden" htmlFor={`${headingId}-kode`}>
            Nytt postnummer
          </label>
          <input
            id={`${headingId}-kode`}
            className="admin-select slot-form__number"
            inputMode="numeric"
            maxLength={5}
            placeholder="4610"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={codeError !== null}
          />
          <button type="submit" className="admin-button">
            Legg til postnummer
          </button>
        </form>
        {codeError && (
          <p className="error" role="alert">
            {codeError}
          </p>
        )}
      </div>

      <div className="area-block">
        <h3>Hente- og leveringstider</h3>
        {slotsFailed && (
          <p className="error" role="alert">
            Vi fikk ikke hentet tidene. Prøv igjen om et øyeblikk.
          </p>
        )}
        {slots !== null && slots.length === 0 && <p className="muted">Ingen kommende tider. Legg til under.</p>}
        {slots !== null && slots.length > 0 && (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption className="visually-hidden">Kommende tider i {area.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Dag</th>
                  <th scope="col">Tid</th>
                  <th scope="col">Type</th>
                  <th scope="col">Bestilt</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Endre</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {slots.map((s) => {
                  const when = slotParts(s);
                  return (
                    <tr key={s.id} className={s.active ? undefined : 'slot--closed'}>
                      <th scope="row">
                        {when.weekday} {when.date}
                      </th>
                      <td>{when.hours}</td>
                      <td>{SLOT_KIND_LABEL[s.kind]}</td>
                      <td>
                        {s.booked} av {s.capacity}
                      </td>
                      <td>{s.active ? 'Åpen' : 'Stengt'}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-button"
                          aria-label={`${s.active ? 'Steng' : 'Åpne'} ${SLOT_KIND_LABEL[s.kind].toLowerCase()} ${when.weekday} ${when.date} ${when.hours}`}
                          onClick={() => void run(() => setSlotActive(s.id, !s.active), () => setReload((n) => n + 1))}
                        >
                          {s.active ? 'Steng' : 'Åpne'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <NewSlotsForm areaId={area.id} onCreated={() => setReload((n) => n + 1)} />
      </div>

      {actionFailed && (
        <p className="error" role="alert">
          Vi fikk ikke lagret endringen. Prøv igjen om et øyeblikk.
        </p>
      )}
    </section>
  );
}
