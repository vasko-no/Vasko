import { boxLabel, CLEANER_STATE_LABEL, cleanerState, describeWash, formatDeadline } from '../../domain/cleaner';
import type { CleanerOrder, CleanerState } from '../../domain/cleaner';

type Props = {
  orders: CleanerOrder[];
  openId: string | null;
  selected: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
  onMarkSelected: () => void;
};

const RANK: Record<CleanerState, number> = { venter: 0, mottatt: 1, klar: 2 };

/** Today's boxes: waiting first, then in progress, then ready. Received boxes can be ticked. */
export function BoxList({ orders, openId, selected, onOpen, onToggle, onMarkSelected }: Props) {
  const sorted = [...orders].sort((a, b) => RANK[cleanerState(a)] - RANK[cleanerState(b)]);
  const selectedCount = orders.filter((o) => selected.has(o.id) && cleanerState(o) === 'mottatt').length;

  return (
    <section className="cleaner-card cleaner-list" aria-labelledby="dagens-esker">
      <div className="cleaner-list__head">
        <h2 id="dagens-esker">Dagens esker</h2>
        {selectedCount > 0 && (
          <div className="cleaner-list__bulk">
            <span>{selectedCount} valgt</span>
            <button type="button" className="cleaner-button" onClick={onMarkSelected}>
              Merk valgte som klar
            </button>
          </div>
        )}
      </div>

      {orders.length === 0 ? (
        <p className="muted cleaner-list__empty">Ingen esker på vei akkurat nå.</p>
      ) : (
        <table className="cleaner-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Velg</span>
              </th>
              <th scope="col">Eske</th>
              <th scope="col">Behandling</th>
              <th scope="col">Klar innen</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((o) => {
              const state = cleanerState(o);
              const label = boxLabel(o.boxNumber);
              return (
                <tr key={o.id} aria-selected={o.id === openId} onClick={() => onOpen(o.id)}>
                  <td>
                    {state === 'mottatt' && (
                      <input
                        type="checkbox"
                        className="cleaner-check"
                        checked={selected.has(o.id)}
                        onChange={() => onToggle(o.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Velg ${label}`}
                      />
                    )}
                  </td>
                  <th scope="row">
                    <button type="button" className="cleaner-row-link" onClick={() => onOpen(o.id)}>
                      {label}
                    </button>
                  </th>
                  <td className="cleaner-table__desc">{describeWash(o.wash)}</td>
                  <td>{formatDeadline(o.readyBy)}</td>
                  <td>
                    <span className="cleaner-badge" data-state={state}>
                      {CLEANER_STATE_LABEL[state]}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
