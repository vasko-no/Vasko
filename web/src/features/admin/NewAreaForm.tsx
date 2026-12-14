import { useState } from 'react';
import type { FormEvent } from 'react';
import { addPostalCode, AreaExistsError, createArea, createSlots, PostalCodeTakenError } from '../../data/areas';
import { buildSlots, planNewArea } from '../../domain/areas';
import type { Area, NewAreaForm as Form } from '../../domain/areas';

const WEEKS = ['1', '2', '4', '8', '12'];

const EMPTY: Form = {
  name: '',
  postalCodes: '',
  pickupDate: '',
  pickupFrom: '17:00',
  pickupTo: '19:00',
  deliveryDate: '',
  deliveryFrom: '17:00',
  deliveryTo: '19:00',
  capacity: '3',
  weeks: '4',
};

type Props = { areas: Area[]; onCreated: () => void };

/** A new pilot area with its postal codes, a pickup day and a delivery day, all in one form. */
export function NewAreaForm({ areas, onCreated }: Props) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const set = (key: keyof Form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const now = new Date();
    const result = planNewArea(form, areas, now);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { plan } = result;
    setError(null);
    setCreated(null);
    setBusy(true);
    let areaId: string | null = null;
    try {
      areaId = await createArea(plan.name);
      for (const code of plan.postalCodes) await addPostalCode(areaId, code);
      const pickup = buildSlots(plan.pickup, areaId, now);
      const delivery = buildSlots(plan.delivery, areaId, now);
      if (!pickup.ok || !delivery.ok) throw new Error('Slots were validated above');
      await createSlots([...pickup.slots, ...delivery.slots]);
      setForm(EMPTY);
      setCreated(plan.name);
    } catch (e) {
      const reason =
        e instanceof AreaExistsError
          ? 'Det finnes allerede et område med det navnet.'
          : e instanceof PostalCodeTakenError
            ? 'Et av postnumrene hører allerede til et annet område.'
            : 'Vi fikk ikke lagret alt. Prøv igjen om et øyeblikk.';
      // Part of it may be saved; the area's panel shows what, and admin can finish it there.
      setError(areaId === null ? reason : `${reason} Området er opprettet, så fullfør det i panelet for ${plan.name}.`);
    } finally {
      setBusy(false);
      onCreated();
    }
  }

  return (
    <form className="admin-panel new-area" onSubmit={(e) => void submit(e)} noValidate>
      <h2>Nytt område</h2>
      <p className="muted">Kundene med disse postnumrene får tidene med en gang.</p>

      <div className="new-area__row">
        <label className="assign">
          <span className="assign__label">Navn</span>
          <input
            className="admin-select"
            placeholder="For eksempel Vågsbygd"
            maxLength={80}
            value={form.name}
            onChange={(e) => set('name')(e.target.value)}
          />
        </label>
        <label className="assign">
          <span className="assign__label">Postnummer</span>
          <input
            className="admin-select"
            placeholder="4621, 4622"
            inputMode="numeric"
            value={form.postalCodes}
            onChange={(e) => set('postalCodes')(e.target.value)}
          />
        </label>
      </div>

      <Day
        title="Hentedag"
        date={form.pickupDate}
        from={form.pickupFrom}
        to={form.pickupTo}
        onDate={set('pickupDate')}
        onFrom={set('pickupFrom')}
        onTo={set('pickupTo')}
      />
      <Day
        title="Leveringsdag"
        date={form.deliveryDate}
        from={form.deliveryFrom}
        to={form.deliveryTo}
        onDate={set('deliveryDate')}
        onFrom={set('deliveryFrom')}
        onTo={set('deliveryTo')}
      />

      <div className="new-area__row">
        <label className="assign">
          <span className="assign__label">Plasser per tid</span>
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
                {w === '1' ? 'Bare denne uka' : `Hver uke i ${w} uker`}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className="muted">Levering må starte minst 44 timer etter at hentingen er ferdig, så renseriet rekker det.</p>

      <button type="submit" className="admin-button admin-button--primary" disabled={busy}>
        {busy ? 'Lagrer …' : 'Opprett område'}
      </button>
      {created && (
        <p className="muted" role="status">
          {created} er opprettet med henting og levering.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

type DayProps = {
  title: string;
  date: string;
  from: string;
  to: string;
  onDate: (v: string) => void;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
};

function Day({ title, date, from, to, onDate, onFrom, onTo }: DayProps) {
  return (
    <fieldset className="new-area__day">
      <legend>{title}</legend>
      <label className="assign">
        <span className="assign__label">Første dato</span>
        <input className="admin-select" type="date" value={date} onChange={(e) => onDate(e.target.value)} />
      </label>
      <label className="assign">
        <span className="assign__label">Fra</span>
        <input className="admin-select slot-form__time" type="time" value={from} onChange={(e) => onFrom(e.target.value)} />
      </label>
      <label className="assign">
        <span className="assign__label">Til</span>
        <input className="admin-select slot-form__time" type="time" value={to} onChange={(e) => onTo(e.target.value)} />
      </label>
    </fieldset>
  );
}
