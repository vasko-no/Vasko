import { useEffect, useState } from 'react';
import { getOrderBox, listOrderDeviations } from '../../data/boxes';
import { boxLabel, DEVIATION_LABEL } from '../../domain/cleaner';
import type { Deviation, OrderBox } from '../../domain/cleaner';

const at = new Intl.DateTimeFormat('nb-NO', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Oslo' });

type Props = { orderId: string; version: number };

/** The box number, when the cleaner received it and had it ready, and any deviations it reported. */
export function CleanerPanel({ orderId, version }: Props) {
  const [data, setData] = useState<{ box: OrderBox; deviations: Deviation[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getOrderBox(orderId), listOrderDeviations(orderId)]).then(
      ([box, deviations]) => {
        if (cancelled) return;
        setData({ box, deviations });
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [orderId, version]);

  return (
    <section className="admin-panel" aria-labelledby="renseriet">
      <h2 id="renseriet">Renseriet</h2>
      {failed && <p className="error">Vi fikk ikke hentet status fra renseriet.</p>}
      {data && (
        <>
          <dl className="admin-facts">
            <dt>Eske</dt>
            <dd>{boxLabel(data.box.boxNumber)}</dd>
            <dt>Mottatt</dt>
            <dd>{data.box.receivedAt ? at.format(data.box.receivedAt) : 'Ikke ennå'}</dd>
            <dt>Klar</dt>
            <dd>{data.box.readyAt ? at.format(data.box.readyAt) : 'Ikke ennå'}</dd>
          </dl>
          {data.deviations.length > 0 && (
            <div className="admin-deviations">
              <p className="kicker">Avvik fra renseriet</p>
              <ul>
                {data.deviations.map((d) => (
                  <li key={d.reportedAt.toISOString()}>
                    <b>{DEVIATION_LABEL[d.kind]}</b>
                    {d.comment ? `: ${d.comment}` : ''} <span className="muted">{at.format(d.reportedAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
