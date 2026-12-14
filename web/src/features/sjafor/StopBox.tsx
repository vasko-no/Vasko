import { useEffect, useState } from 'react';
import { getOrderBox } from '../../data/boxes';
import { boxLabel, clockTime } from '../../domain/cleaner';
import type { OrderBox } from '../../domain/cleaner';
import type { OrderStatus } from '../../domain/order';

type Props = { orderId: string; status: OrderStatus };

/** The box number to write on the box at pickup, and whether the cleaner has it ready. */
export function StopBox({ orderId, status }: Props) {
  const [box, setBox] = useState<OrderBox | null>(null);

  useEffect(() => {
    let cancelled = false;
    getOrderBox(orderId).then(
      (next) => !cancelled && setBox(next),
      () => !cancelled && setBox(null),
    );
    return () => {
      cancelled = true;
    };
  }, [orderId, status]);

  if (box === null) return null;
  const atCleaner = status === 'hentet' || status === 'levert_renseri';
  return (
    <div className="stop-box">
      <p className="kicker">Eske</p>
      <p className="stop-box__number">{boxLabel(box.boxNumber)}</p>
      <p className="muted">
        {!atCleaner && status !== 'hentet_fra_renseri' && status !== 'pa_vei_til_kunde' && 'Skriv nummeret på eska når du henter.'}
        {atCleaner && (box.readyAt ? `Klar hos renseriet kl. ${clockTime(box.readyAt)}.` : box.receivedAt ? 'Renseriet har tatt imot eska. Ikke klar ennå.' : 'Renseriet har ikke skannet eska ennå.')}
      </p>
    </div>
  );
}
