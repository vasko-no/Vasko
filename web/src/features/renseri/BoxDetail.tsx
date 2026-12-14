import { useEffect, useState } from 'react';
import { listDeviations, reportDeviation } from '../../data/cleaner';
import {
  boxLabel,
  CLEANER_STATE_LABEL,
  cleanerState,
  clockTime,
  describeWash,
  DEVIATION_LABEL,
  formatDeadline,
  posText,
  washTags,
} from '../../domain/cleaner';
import type { CleanerOrder, Deviation } from '../../domain/cleaner';
import { DeviationForm } from './DeviationForm';

type Props = {
  order: CleanerOrder;
  onCopy: (text: string, what: string) => void;
  onMarkReady: () => void;
  onUnsetReady: () => void;
  onDeviationSent: () => void;
};

function timeText(order: CleanerOrder): string {
  if (order.readyAt) return `klar ${clockTime(order.readyAt)}`;
  if (order.receivedAt) return `mottatt ${clockTime(order.receivedAt)}`;
  return 'ikke mottatt ennå';
}

/** The chosen box: what to do with it, text to copy into the till, ready, and deviations. */
export function BoxDetail({ order, onCopy, onMarkReady, onUnsetReady, onDeviationSent }: Props) {
  const label = boxLabel(order.boxNumber);
  const state = cleanerState(order);
  const [deviations, setDeviations] = useState<Deviation[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listDeviations(order.id).then(
      (next) => !cancelled && setDeviations(next),
      () => !cancelled && setDeviations([]),
    );
    return () => {
      cancelled = true;
    };
  }, [order.id, reload]);

  return (
    <aside className="cleaner-card cleaner-detail" aria-label="Valgt eske">
      <div className="cleaner-detail__head">
        <h1>{label}</h1>
        <span className="cleaner-badge" data-state={state}>
          {CLEANER_STATE_LABEL[state]}
        </span>
      </div>
      <ul className="cleaner-tags" aria-label="Behandling">
        {washTags(order.wash).map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <p className="cleaner-detail__due">
        Klar innen <strong>{formatDeadline(order.readyBy)}</strong> · {timeText(order)}
      </p>

      <dl className="cleaner-copy">
        <CopyRow term="Navn" value={`Vasko – ${label}`} onCopy={() => onCopy(`Vasko – ${label}`, 'Navn')} />
        <CopyRow term="Beskrivelse" value={describeWash(order.wash)} onCopy={() => onCopy(describeWash(order.wash), 'Beskrivelse')} />
      </dl>

      {state === 'mottatt' && (
        <button type="button" className="cleaner-button cleaner-button--primary cleaner-button--wide" onClick={onMarkReady}>
          Merk som klar for henting
        </button>
      )}
      {state === 'klar' && (
        <div className="cleaner-revert">
          <span>Trykket klar ved en feil?</span>
          <button type="button" className="cleaner-button" onClick={onUnsetReady}>
            Sett tilbake til mottatt
          </button>
        </div>
      )}
      <button type="button" className="cleaner-button cleaner-button--wide" onClick={() => onCopy(posText(order), 'Alt')}>
        Kopier alt
      </button>

      {deviations.length > 0 && (
        <div className="cleaner-sent">
          <p className="cleaner-sent__title">Avvik sendt til Vasko</p>
          {deviations.map((d) => (
            <p key={d.reportedAt.toISOString()}>
              {clockTime(d.reportedAt)} · {DEVIATION_LABEL[d.kind]}
              {d.comment ? `: ${d.comment}` : ''}
            </p>
          ))}
        </div>
      )}

      {formOpen ? (
        <DeviationForm
          label={label}
          onClose={() => setFormOpen(false)}
          onSend={async (kind, comment) => {
            await reportDeviation(order.id, kind, comment);
            setFormOpen(false);
            setReload((n) => n + 1);
            onDeviationSent();
          }}
        />
      ) : (
        <button type="button" className="cleaner-link" onClick={() => setFormOpen(true)}>
          Meld avvik
        </button>
      )}
    </aside>
  );
}

function CopyRow({ term, value, onCopy }: { term: string; value: string; onCopy: () => void }) {
  return (
    <div className="cleaner-copy__row">
      <div>
        <dt>{term}</dt>
        <dd>{value}</dd>
      </div>
      <button type="button" className="cleaner-button cleaner-button--soft" onClick={onCopy} aria-label={`Kopier ${term.toLowerCase()}`}>
        Kopier
      </button>
    </div>
  );
}
