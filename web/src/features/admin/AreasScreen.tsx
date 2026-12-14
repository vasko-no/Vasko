import { useEffect, useState } from 'react';
import { listAreas } from '../../data/areas';
import type { Area } from '../../domain/areas';
import { AreaPanel } from './AreaPanel';
import { NewAreaForm } from './NewAreaForm';

/** Where we drive: areas, the postal codes in each, and the days and times for pickup and delivery. */
export function AreasScreen() {
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((n) => n + 1);

  useEffect(() => {
    let cancelled = false;
    listAreas()
      .then((next) => {
        if (cancelled) return;
        setAreas(next);
        setError(false);
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <>
      <div className="admin__intro">
        <h1>Områder</h1>
        <p className="muted">Kunden får hentetider når postnummeret står i et område som har tider.</p>
      </div>

      {error && (
        <div className="admin-error">
          <p className="error" role="alert">
            Vi fikk ikke hentet områdene. Prøv igjen om et øyeblikk.
          </p>
          <button type="button" className="admin-button" onClick={reload}>
            Prøv igjen
          </button>
        </div>
      )}

      {areas === null && !error && (
        <div role="status">
          <span className="visually-hidden">Henter områder</span>
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      )}

      {areas !== null && (
        <div className="admin-stack">
          {areas.map((area) => (
            <AreaPanel key={area.id} area={area} onChanged={reload} />
          ))}

          <NewAreaForm areas={areas} onCreated={reload} />
        </div>
      )}
    </>
  );
}
