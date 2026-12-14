import { useId, useState } from 'react';
import type { FormEvent } from 'react';

type Props = { onScan: (input: string) => void; busy: boolean };

/** A scanner types the number and presses Enter, so this is just a text field in a form. */
export function ScanBox({ onScan, busy }: Props) {
  const [value, setValue] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const helpId = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    onScan(value);
    setValue('');
  }

  return (
    <section className="cleaner-card cleaner-scan" aria-label="Skann">
      <div className="cleaner-scan__head">
        <label htmlFor="scan" className="cleaner-scan__label">
          Skann Vasko-eska
        </label>
        <button
          type="button"
          className="cleaner-icon-button"
          aria-expanded={showHelp}
          aria-controls={helpId}
          onClick={() => setShowHelp((s) => !s)}
        >
          <span className="visually-hidden">Vis instruksjoner</span>
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M12 11v6" />
            <circle cx="12" cy="7.5" r="0.9" fill="currentColor" stroke="none" />
          </svg>
        </button>
      </div>
      <form className="cleaner-scan__row" onSubmit={submit}>
        <input
          id="scan"
          className="cleaner-scan__input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="V-1042"
          autoComplete="off"
          autoFocus
          maxLength={12}
        />
        <button type="submit" className="cleaner-button cleaner-button--primary" disabled={busy}>
          Skann
        </button>
      </form>
      {showHelp && (
        <ol id={helpId} className="cleaner-help">
          <li>
            Skann eska når den kommer inn. Den blir <strong>mottatt</strong>, og teksten kopieres.
          </li>
          <li>Lim inn i kassesystemet (Ctrl+V) og skriv ut kvittering som vanlig.</li>
          <li>
            Når tøyet er ferdig pakket: kryss av eskene i listen og trykk <strong>Merk valgte som klar</strong>. Du kan også
            skanne eska igjen.
          </li>
        </ol>
      )}
    </section>
  );
}
