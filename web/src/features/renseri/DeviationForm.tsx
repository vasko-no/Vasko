import { useState } from 'react';
import type { FormEvent } from 'react';
import { DEVIATION_KINDS, DEVIATION_LABEL } from '../../domain/cleaner';
import type { DeviationKind } from '../../domain/cleaner';

type Props = { label: string; onSend: (kind: DeviationKind, comment: string) => Promise<void>; onClose: () => void };

export function DeviationForm({ label, onSend, onClose }: Props) {
  const [kind, setKind] = useState<DeviationKind | null>(null);
  const [comment, setComment] = useState('');
  const [missingKind, setMissingKind] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (kind === null) {
      setMissingKind(true);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await onSend(kind, comment);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cleaner-deviation" onSubmit={(e) => void submit(e)} noValidate>
      <fieldset>
        <legend>Meld avvik på {label}</legend>
        {DEVIATION_KINDS.map((k) => (
          <label key={k} className="cleaner-radio">
            <input
              type="radio"
              name="avvik"
              checked={kind === k}
              onChange={() => {
                setKind(k);
                setMissingKind(false);
              }}
            />
            {DEVIATION_LABEL[k]}
          </label>
        ))}
      </fieldset>
      <label htmlFor="avvik-tekst" className="cleaner-field-label">
        Kommentar (valgfritt)
      </label>
      <input
        id="avvik-tekst"
        className="cleaner-input"
        value={comment}
        maxLength={300}
        onChange={(e) => setComment(e.target.value)}
        placeholder="For eksempel hull i ermet på blå genser"
      />
      {missingKind && (
        <p className="error" role="alert">
          Velg hva slags avvik det gjelder.
        </p>
      )}
      {failed && (
        <p className="error" role="alert">
          Vi fikk ikke sendt avviket. Prøv igjen om et øyeblikk.
        </p>
      )}
      <div className="cleaner-actions">
        <button type="submit" className="cleaner-button cleaner-button--primary" disabled={busy}>
          Send til Vasko
        </button>
        <button type="button" className="cleaner-button cleaner-button--quiet" onClick={onClose}>
          Avbryt
        </button>
      </div>
    </form>
  );
}
