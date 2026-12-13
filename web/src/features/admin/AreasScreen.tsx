import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AreaExistsError, createArea, listAreas } from '../../data/areas';
import type { Area } from '../../domain/areas';
import { AreaPanel } from './AreaPanel';

/** Where we drive: areas, the postal codes in each, and the days and times for pickup and delivery. */
export function AreasScreen() {
  const [areas, setAreas] = useState<Area[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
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

  async function addArea(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 80) {
      setNameError('Gi området et navn.');
      return;
    }
    try {
      await createArea(trimmed);
      setName('');
      setNameError(null);
      reload();
    } catch (e) {
      setNameError(e instanceof AreaExistsError ? 'Det finnes allerede et område med det navnet.' : 'Vi fikk ikke lagt til området. Prøv igjen.');
    }
  }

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

          <form className="admin-panel" onSubmit={(e) => void addArea(e)} noValidate>
            <h2>Nytt område</h2>
            <div className="admin-inline">
              <label className="visually-hidden" htmlFor="nytt-omrade">
                Navn på området
              </label>
              <input
                id="nytt-omrade"
                className="admin-select"
                placeholder="For eksempel Vågsbygd"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={nameError !== null}
              />
              <button type="submit" className="admin-button">
                Legg til område
              </button>
            </div>
            {nameError && (
              <p className="error" role="alert">
                {nameError}
              </p>
            )}
          </form>
        </div>
      )}
    </>
  );
}
