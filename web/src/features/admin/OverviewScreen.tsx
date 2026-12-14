import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { getDayCounts, listAdminOrders, listDrivers } from '../../data/admin';
import { watchAdminOrders } from '../../data/adminLive';
import type { AdminDriver, AdminOrderRow, DayCounts } from '../../domain/admin';
import { OrderTable } from './OrderTable';

type Data = { counts: DayCounts; drivers: AdminDriver[]; unassigned: AdminOrderRow[] };

const today = new Intl.DateTimeFormat('nb-NO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Oslo' });

/** The day at a glance: what happens today, what still needs a driver, and how each driver is doing. */
export function OverviewScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState(false);
  const [dayLabel] = useState(() => today.format(new Date()));
  const missingHeading = useRef<HTMLHeadingElement>(null);
  // Bumped by "Prøv igjen", after an assignment and when an order is placed or changed, so the counts follow.
  const [attempt, setAttempt] = useState(0);
  const load = () => setAttempt((n) => n + 1);

  useEffect(() => watchAdminOrders(() => setAttempt((n) => n + 1)), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getDayCounts(), listDrivers(), listAdminOrders({ filter: 'uten_sjafor' })])
      .then(([counts, drivers, unassigned]) => {
        if (cancelled) return;
        setData({ counts, drivers, unassigned });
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
        <h1>Oversikt</h1>
        <p className="muted">{dayLabel}</p>
      </div>

      {error && (
        <div className="admin-error">
          <p className="error" role="alert">
            Vi fikk ikke hentet oversikten. Prøv igjen om et øyeblikk.
          </p>
          <button type="button" className="admin-button" onClick={load}>
            Prøv igjen
          </button>
        </div>
      )}

      {data === null ? (
        !error && (
          <div className="admin-stats" role="status">
            <span className="visually-hidden">Henter oversikten</span>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton" style={{ height: 104 }} />
            ))}
          </div>
        )
      ) : (
        <>
          <dl className="admin-stats">
            <div className="admin-stat">
              <dt>Hentes i dag</dt>
              <dd>{data.counts.pickups}</dd>
            </div>
            <div className="admin-stat">
              <dt>Leveres i dag</dt>
              <dd>{data.counts.deliveries}</dd>
            </div>
            <div className="admin-stat" data-attention={data.counts.unassigned > 0}>
              <dt>Mangler sjåfør</dt>
              <dd>{data.counts.unassigned}</dd>
            </div>
            <div className="admin-stat">
              <dt>Åpne ordre</dt>
              <dd>{data.counts.openOrders}</dd>
            </div>
          </dl>

          <section className="admin-section" aria-labelledby="mangler">
            <div className="admin-section__head">
              <h2 id="mangler" tabIndex={-1} ref={missingHeading}>
                Mangler sjåfør
              </h2>
              {data.unassigned.length > 0 && (
                <Link to="/admin/ordre?filter=uten_sjafor" className="link">
                  Se alle
                </Link>
              )}
            </div>
            {data.unassigned.length === 0 ? (
              <p className="muted">Alle åpne ordre har en sjåfør.</p>
            ) : (
              <OrderTable
                orders={data.unassigned}
                drivers={data.drivers}
                caption="Ordre som mangler sjåfør"
                // Assigned orders leave this list; reload so the counts follow, and keep keyboard
                // focus in the section instead of losing it with the row.
                onAssigned={() => {
                  missingHeading.current?.focus();
                  load();
                }}
              />
            )}
          </section>

          <section className="admin-section" aria-labelledby="sjaforer">
            <h2 id="sjaforer">Sjåfører</h2>
            <div className="admin-table-wrap">
            <table className="admin-table" role="table">
              <caption className="visually-hidden">Sjåfører i dag</caption>
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">Navn</th>
                  <th scope="col" role="columnheader">Stopp i dag</th>
                  <th scope="col" role="columnheader">Levert i dag</th>
                  <th scope="col" role="columnheader">Åpne ordre</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {data.drivers.map((d) => (
                  <tr role="row" key={d.id}>
                    <th scope="row" role="rowheader">
                      {d.name}
                      {d.role === 'admin' && <span className="muted"> · admin</span>}
                    </th>
                    <td role="cell" data-label="Stopp i dag">{d.todayStops}</td>
                    <td role="cell" data-label="Levert i dag">{d.doneToday}</td>
                    <td role="cell" data-label="Åpne ordre">{d.openOrders}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
