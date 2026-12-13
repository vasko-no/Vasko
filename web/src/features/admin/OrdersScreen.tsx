import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { listAdminOrders, listDrivers, PAGE_SIZE } from '../../data/admin';
import { watchAdminOrders } from '../../data/adminLive';
import { FILTER_LABEL, nextCursor } from '../../domain/admin';
import type { AdminDriver, AdminOrderRow, Cursor, OrderFilter } from '../../domain/admin';
import { OrderTable } from './OrderTable';

const FILTERS: OrderFilter[] = ['aapne', 'uten_sjafor', 'alle'];

function toFilter(value: string | null): OrderFilter {
  return FILTERS.find((f) => f === value) ?? 'aapne';
}

/** All orders, filtered and searched in the database, one page at a time. */
export function OrdersScreen() {
  const [params, setParams] = useSearchParams();
  const filter = toFilter(params.get('filter'));
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  // Rows belong to the filter and search they were fetched for; anything else still shows as loading.
  const [loaded, setLoaded] = useState<{ key: string; rows: AdminOrderRow[]; cursor: Cursor | null } | null>(null);
  const [drivers, setDrivers] = useState<AdminDriver[]>([]);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Bumped when an order is placed or changed. Reloads the first page only; the rows on screen
  // stay until the new ones arrive.
  const [changes, setChanges] = useState(0);
  const retry = () => {
    setError(false);
    setAttempt((n) => n + 1);
  };

  // Search when typing pauses, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    // Without the list the table still works: AssignDriver keeps each order's current driver.
    void listDrivers().then(setDrivers, () => setDrivers([]));
  }, [attempt]);

  useEffect(() => watchAdminOrders(() => setChanges((n) => n + 1)), []);

  const key = `${filter}|${query}`;
  const orders = loaded?.key === key ? loaded.rows : null;
  const cursor = loaded?.key === key ? loaded.cursor : null;

  useEffect(() => {
    let cancelled = false;
    listAdminOrders({ filter, search: query })
      .then((rows) => {
        if (cancelled) return;
        setLoaded({ key: `${filter}|${query}`, rows, cursor: nextCursor(rows, PAGE_SIZE) });
        setError(false);
      })
      .catch(() => !cancelled && setError(true));
    return () => {
      cancelled = true;
    };
  }, [filter, query, attempt, changes]);

  const loadMore = async () => {
    if (cursor === null || orders === null) return;
    setLoadingMore(true);
    try {
      const rows = await listAdminOrders({ filter, search: query, cursor });
      setLoaded({ key, rows: [...orders, ...rows], cursor: nextCursor(rows, PAGE_SIZE) });
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  const assigned = (orderId: string, driverId: string | null) => {
    const name = drivers.find((d) => d.id === driverId)?.name ?? null;
    setLoaded((prev) =>
      prev && { ...prev, rows: prev.rows.map((o) => (o.id === orderId ? { ...o, driverId, driverName: name } : o)) },
    );
  };

  return (
    <>
      <div className="admin__intro">
        <h1>Ordre</h1>
      </div>

      <div className="admin-toolbar">
        <div className="segmented" role="group" aria-label="Vis ordre">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={f === filter}
              onClick={() => setParams(f === 'aapne' ? {} : { filter: f }, { replace: true })}
            >
              {FILTER_LABEL[f]}
            </button>
          ))}
        </div>
        <label className="admin-search">
          <span className="visually-hidden">Søk</span>
          <input
            type="search"
            placeholder="Søk på navn eller postnummer"
            value={search}
            maxLength={80}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>

      {error && (
        <div className="admin-error">
          <p className="error" role="alert">
            Vi fikk ikke hentet ordrene. Prøv igjen om et øyeblikk.
          </p>
          <button type="button" className="admin-button" onClick={retry}>
            Prøv igjen
          </button>
        </div>
      )}

      {orders === null ? (
        !error && (
          <div role="status">
            <span className="visually-hidden">Henter ordre</span>
            <div className="skeleton" style={{ height: 240 }} />
          </div>
        )
      ) : orders.length === 0 ? (
        <p className="muted">{query ? 'Ingen ordre passer søket.' : 'Ingen ordre her akkurat nå.'}</p>
      ) : (
        <>
          <OrderTable orders={orders} drivers={drivers} caption={filter === 'aapne' ? 'Åpne ordre' : `Ordre: ${FILTER_LABEL[filter]}`} onAssigned={assigned} />
          {cursor !== null && (
            <button type="button" className="admin-button admin-more" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? 'Henter …' : 'Vis flere'}
            </button>
          )}
        </>
      )}
    </>
  );
}
