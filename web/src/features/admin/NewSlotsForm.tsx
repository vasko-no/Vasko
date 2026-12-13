import { useState } from 'react';
import type { FormEvent } from 'react';
import { createSlots } from '../../data/areas';
import { buildSlots, SLOT_KIND_LABEL } from '../../domain/areas';
import type { SlotForm, SlotKind } from '../../domain/areas';

const KINDS: SlotKind[] = ['henting', 'levering'];
const WEEKS = ['1', '2', '4', '8', '12'];

type Props = { areaId: string; onCreated: () => void };

/** One time window on one day, optionally repeated on the same weekday for some weeks. */
export function NewSlotsForm({ areaId, onCreated }: Props) {
  const [form, setForm] = useState<SlotForm>({ kind: 'henting', date: '', from: '17:00', to: '19:00', capacity: '3', weeks: '1' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const set = (key: keyof SlotForm) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = buildSlots(form, areaId, new Date());
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setAdded(false);
    setBusy(true);
    try {
      await createSlots(result.slots);
      setAdded(true);
      onCreated();
    } catch {
      setError('Vi fikk ikke lagret tidene. Prøv igjen om et øyeblikk.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="slot-form" onSubmit={(e) => void submit(e)} noValidate>
      <div className="segmented" role="group" aria-label="Henting eller levering">
        {KINDS.map((k) => (
          <button key={k} type="button" aria-pressed={form.kind === k} onClick={() => set('kind')(k)}>
            {SLOT_KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <label className="assign">
        <span className="assign__label">Dato</span>
        <input className="admin-select" type="date" value={form.date} onChange={(e) => set('date')(e.target.value)} />
      </label>
      <label className="assign">
        <span className="assign__label">Fra</span>
        <input className="admin-select slot-form__time" type="time" value={form.from} onChange={(e) => set('from')(e.target.value)} />
      </label>
      <label className="assign">
        <span className="assign__label">Til</span>
        <input className="admin-select slot-form__time" type="time" value={form.to} onChange={(e) => set('to')(e.target.value)} />
      </label>
      <label className="assign">
        <span className="assign__label">Plasser</span>
        <input
          className="admin-select slot-form__number"
          type="number"
          min={1}
          max={50}
          value={form.capacity}
          onChange={(e) => set('capacity')(e.target.value)}
        />
      </label>
      <label className="assign">
        <span className="assign__label">Gjenta</span>
        <select className="admin-select slot-form__weeks" value={form.weeks} onChange={(e) => set('weeks')(e.target.value)}>
          {WEEKS.map((w) => (
            <option key={w} value={w}>
              {w === '1' ? 'Bare denne dagen' : `Hver uke i ${w} uker`}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="admin-button admin-button--primary" disabled={busy}>
        {busy ? 'Lagrer …' : 'Legg til'}
      </button>
      {added && (
        <p className="muted slot-form__error" role="status">
          Tidene er lagt til.
        </p>
      )}
      {error && (
        <p className="error slot-form__error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
