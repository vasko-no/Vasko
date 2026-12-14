import { useEffect, useId, useState } from 'react';
import { Link, useParams } from 'react-router';
import { getAdminOrder, listDrivers } from '../../data/admin';
import { getStopEvents, setOrderStatus } from '../../data/driver';
import { isOrderId } from '../../data/orders';
import { watchAdminOrders } from '../../data/adminLive';
import { CleanerPanel } from './CleanerPanel';
import { ADMIN_STATUS_LABEL } from '../../domain/admin';
import type { AdminDriver, AdminOrder } from '../../domain/admin';
import type { StopEvent } from '../../domain/driver';
import { formatSlot } from '../../domain/format';
import { ORDER_STATUSES, notifiesCustomer } from '../../domain/order';
import type { OrderStatus } from '../../domain/order';
import { AssignDriver } from './AssignDriver';

type State =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'not-found' }
  | { kind: 'ready'; order: AdminOrder; drivers: AdminDriver[]; events: StopEvent[] };

const changedAt = new Intl.DateTimeFormat('nb-NO', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Oslo',
});

function statusError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('slot_full')) return 'Tidsluken er full, så ordren kan ikke åpnes igjen.';
  return 'Statusen ble ikke lagret. Prøv igjen.';
}

/** One order: details, driver, any status (admin may correct mistakes), cancelling and the history. */
export function OrderScreen() {
  const { id } = useParams();
  const validId = id !== undefined && isOrderId(id) ? id : null;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((n) => n + 1);

  // The driver ticking off a step shows up here, with its history, without reloading the page.
  useEffect(() => watchAdminOrders(() => setAttempt((n) => n + 1)), []);

  useEffect(() => {
    if (validId === null) return;
    let cancelled = false;
    Promise.all([getAdminOrder(validId), listDrivers(), getStopEvents(validId)])
      .then(([order, drivers, events]) => {
        if (cancelled) return;
        setState(order === null ? { kind: 'not-found' } : { kind: 'ready', order, drivers, events });
      })
      .catch(() => !cancelled && setState({ kind: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [validId, attempt]);

  const back = (
    <Link to="/admin/ordre" className="link">
      <span aria-hidden="true">←</span> Alle ordre
    </Link>
  );

  if (validId === null || state.kind === 'not-found') {
    return (
      <>
        {back}
        <h1>Fant ikke ordren</h1>
      </>
    );
  }

  if (state.kind === 'loading') {
    return (
      <>
        {back}
        <div className="skeleton" role="status" style={{ height: 320, marginTop: 'var(--vasko-space-lg)' }}>
          <span className="visually-hidden">Henter ordren</span>
        </div>
      </>
    );
  }

  if (state.kind === 'error') {
    return (
      <>
        {back}
        <div className="admin-error">
          <p className="error" role="alert">
            Vi fikk ikke hentet ordren. Prøv igjen om et øyeblikk.
          </p>
          <button type="button" className="admin-button" onClick={reload}>
            Prøv igjen
          </button>
        </div>
      </>
    );
  }

  const { order, drivers, events } = state;
  const prefs = order.preferences;

  return (
    <>
      {back}
      <div className="admin__intro">
        <h1>{order.customerName}</h1>
        <p className="muted">
          <span className="status-tag" data-status={order.status}>
            {ADMIN_STATUS_LABEL[order.status]}
          </span>{' '}
          Lagt inn {changedAt.format(order.createdAt)}
        </p>
      </div>

      <div className="admin-columns">
        <section className="admin-panel" aria-labelledby="detaljer">
          <h2 id="detaljer">Detaljer</h2>
          <dl className="admin-facts">
            <dt>Adresse</dt>
            <dd>
              {order.addressLine ?? 'Ikke satt'}
              <br />
              <span className="muted">{order.postalCode ?? 'Mangler postnummer'} · Ved døra</span>
            </dd>
            <dt>Telefon</dt>
            <dd>{order.phone ?? 'Ikke satt'}</dd>
            <dt>Henting</dt>
            <dd>{formatSlot({ startsAt: order.pickupStartsAt, endsAt: order.pickupEndsAt })}</dd>
            <dt>Levering</dt>
            <dd>{formatSlot({ startsAt: order.deliveryStartsAt, endsAt: order.deliveryEndsAt })}</dd>
            <dt>Vask</dt>
            <dd>
              {prefs.washMode === 'bruksanvisning'
                ? 'Følg bruksanvisningen'
                : `${prefs.temperature} grader${prefs.fragranceFree ? ', parfymefritt' : ''}`}
            </dd>
          </dl>
        </section>

        <div className="admin-stack">
          <CleanerPanel orderId={order.id} version={attempt} />

          <section className="admin-panel" aria-labelledby="sjafor">
            <h2 id="sjafor">Sjåfør</h2>
            {order.status === 'levert' || order.status === 'avbrutt' ? (
              <p>{order.driverName ?? 'Ingen'}</p>
            ) : (
              <AssignDriver
                orderId={order.id}
                driverId={order.driverId}
                driverName={order.driverName}
                drivers={drivers}
                onAssigned={reload}
                compact
              />
            )}
          </section>

          <StatusPanel key={order.status} order={order} onChanged={reload} />

          <section className="admin-panel" aria-labelledby="historikk">
            <h2 id="historikk">Historikk</h2>
            {events.length === 0 && <p className="muted">Ingen endringer ennå.</p>}
            <ol className="admin-history">
              {events.map((e, i) => (
                <li key={`${e.status}-${i}`}>
                  <span>{ADMIN_STATUS_LABEL[e.status]}</span>
                  <span className="muted">{changedAt.format(e.changedAt)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}

function StatusPanel({ order, onChanged }: { order: AdminOrder; onChanged: () => void }) {
  const selectId = useId();
  const [status, setStatus] = useState<OrderStatus>(order.status);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: OrderStatus) => {
    setSaving(true);
    setError(null);
    try {
      await setOrderStatus(order.id, next);
      setConfirmCancel(false);
      onChanged();
    } catch (e) {
      setError(statusError(e));
    } finally {
      setSaving(false);
    }
  };

  const choices = ORDER_STATUSES.filter((s) => s !== 'avbrutt' || order.status === 'avbrutt');
  // Reopening a delivered or cancelled order puts it back on a route, so say so on the button.
  const reopening = (order.status === 'levert' || order.status === 'avbrutt') && status !== order.status;

  return (
    <section className="admin-panel" aria-labelledby="status">
      <h2 id="status">Status</h2>
      <div className="admin-inline">
        <label htmlFor={selectId} className="visually-hidden">
          Ny status
        </label>
        <select
          id={selectId}
          className="admin-select"
          value={status}
          disabled={saving}
          onChange={(e) => setStatus(e.target.value as OrderStatus)}
        >
          {choices.map((s) => (
            <option key={s} value={s}>
              {ADMIN_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="admin-button admin-button--primary"
          disabled={saving || status === order.status}
          onClick={() => void save(status)}
        >
          {reopening ? 'Åpne ordren igjen' : 'Sett status'}
        </button>
      </div>
      {reopening && <p>Ordren blir åpen igjen, og sjåføren ser den på ruten sin.</p>}
      {status !== order.status && notifiesCustomer(status) && <p className="muted">Kunden får et varsel.</p>}

      {order.status !== 'avbrutt' && order.status !== 'levert' && (
        <div className="admin-cancel">
          {confirmCancel ? (
            <>
              <p>Plassen i tidsluken blir ledig igjen. Kunden ser at ordren er avbrutt.</p>
              <div className="admin-inline">
                <button type="button" className="admin-button admin-button--primary" disabled={saving} onClick={() => void save('avbrutt')}>
                  Avbryt ordren
                </button>
                <button type="button" className="admin-button" disabled={saving} onClick={() => setConfirmCancel(false)}>
                  Behold ordren
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="admin-link-button" onClick={() => setConfirmCancel(true)}>
              Avbryt ordre
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
