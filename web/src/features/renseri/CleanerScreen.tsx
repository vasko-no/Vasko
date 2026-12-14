import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Logo } from '../../components/Logo';
import { RoleSwitch } from '../../components/RoleSwitch';
import { listCleanerOrders, receiveBox, setReady, undoReceive, unsetReady } from '../../data/cleaner';
import { signOut } from '../../data/profile';
import { boxLabel, cleanerCounts, clockTime, parseBoxInput, posText, RESCAN_READY_AFTER_MS, scanMessage } from '../../domain/cleaner';
import type { CleanerOrder } from '../../domain/cleaner';
import { useMyRole } from '../innlogging/useMyRole';
import { BoxDetail } from './BoxDetail';
import { BoxList } from './BoxList';
import { ScanBox } from './ScanBox';
import './renseri.css';

// New boxes arrive when a driver picks up; the cleaner has no realtime access to orders, so poll.
const POLL_MS = 60_000;

type Message = { text: string; undo?: () => Promise<unknown> };

const today = new Intl.DateTimeFormat('nb-NO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Oslo' });

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The dry cleaner's reception (desktop): scan boxes in, mark them ready, report deviations. */
export function CleanerScreen() {
  const navigate = useNavigate();
  const role = useMyRole();
  const [orders, setOrders] = useState<CleanerOrder[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const [dayLabel] = useState(() => today.format(new Date()));

  // Bumped by the timer and when the tab comes back into view.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listCleanerOrders().then(
      (next) => {
        if (cancelled) return;
        setOrders(next);
        setLoadFailed(false);
      },
      () => !cancelled && setLoadFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [tick]);

  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && setTick((n) => n + 1);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  /** After an action: fetch now and return the boxes, so the handler can use them. */
  async function load(): Promise<CleanerOrder[] | null> {
    try {
      const next = await listCleanerOrders();
      setOrders(next);
      setLoadFailed(false);
      return next;
    } catch {
      setLoadFailed(true);
      return null;
    }
  }

  async function act(action: () => Promise<Message | null>) {
    setBusy(true);
    try {
      setMessage(await action());
    } catch {
      setMessage({ text: 'Det gikk ikke akkurat nå. Prøv igjen om et øyeblikk.' });
    } finally {
      setBusy(false);
    }
  }

  function scan(input: string) {
    const boxNumber = parseBoxInput(input);
    setConfirmIds(null);
    if (boxNumber === null) {
      setMessage({ text: 'Skann eska, eller skriv nummeret, for eksempel V-1042.' });
      return;
    }
    void act(async () => {
      const result = await receiveBox(boxNumber);
      const next = await load();
      if (result.id !== null) setOpenId(result.id);
      if (result.outcome === 'received' && result.id !== null) {
        const box = next?.find((o) => o.id === result.id);
        const copied = box ? await copyText(posText(box)) : false;
        const id = result.id;
        const text = copied
          ? scanMessage('received', boxNumber, result.at)
          : `${boxLabel(boxNumber)} mottatt kl. ${result.at ? clockTime(result.at) : ''}. Trykk «Kopier alt» for teksten til kassesystemet.`;
        return { text, undo: async () => undoReceive(id) };
      }
      if (result.outcome === 'already_received' && result.id !== null && result.at !== null) {
        if (Date.now() - result.at.getTime() >= RESCAN_READY_AFTER_MS) {
          setConfirmIds([result.id]);
          return null;
        }
      }
      return { text: scanMessage(result.outcome, boxNumber, result.at) };
    });
  }

  function confirmReady(ids: string[]) {
    void act(async () => {
      const n = await setReady(ids);
      await load();
      setSelected(new Set());
      setConfirmIds(null);
      const label = n === 1 && ids[0] ? `${boxLabel(orders?.find((o) => o.id === ids[0])?.boxNumber ?? 0)} er` : `${n} esker er`;
      return {
        text: `${label} klar for henting kl. ${clockTime(new Date())}. Vasko har fått beskjed.`,
        undo: async () => Promise.all(ids.map((id) => unsetReady(id))),
      };
    });
  }

  function undo(message: Message) {
    if (!message.undo) return;
    const run = message.undo;
    void act(async () => {
      await run();
      await load();
      return { text: 'Endringen er angret.' };
    });
  }

  const counts = cleanerCounts(orders ?? []);
  const open = orders?.find((o) => o.id === openId) ?? orders?.[0] ?? null;
  const confirmLabel =
    confirmIds === null
      ? ''
      : confirmIds.length === 1
        ? `Merk ${boxLabel(orders?.find((o) => o.id === confirmIds[0])?.boxNumber ?? 0)} som klar for henting?`
        : `Merk ${confirmIds.length} esker som klar for henting?`;

  return (
    <div className="cleaner">
      <header className="cleaner__bar">
        <div className="cleaner__brand">
          <Logo />
          <span>Renseri · mottak</span>
        </div>
        <div className="cleaner__bar-end">
          <span className="cleaner__day">{dayLabel}</span>
          {role === 'admin' && <RoleSwitch current="renseri" />}
          <button type="button" className="cleaner__logout" onClick={() => void signOut().then(() => navigate('/logg-inn', { replace: true }))}>
            Logg ut
          </button>
        </div>
      </header>

      <main className="cleaner__main">
        <ScanBox onScan={scan} busy={busy} />

        <section className="cleaner-counts" aria-label="Oversikt i dag">
          <div className="cleaner-card cleaner-count">
            <strong>{counts.venter}</strong>
            <span>På vei</span>
          </div>
          <div className="cleaner-card cleaner-count">
            <strong>{counts.mottatt}</strong>
            <span>Mottatt</span>
          </div>
          <div className="cleaner-card cleaner-count cleaner-count--ready">
            <strong>{counts.klar}</strong>
            <span>Klar for henting</span>
          </div>
        </section>

        {confirmIds !== null && (
          <div className="cleaner-confirm" role="alertdialog" aria-label="Bekreft klar">
            <span>{confirmLabel}</span>
            <div className="cleaner-actions">
              <button type="button" className="cleaner-button cleaner-button--primary" onClick={() => confirmReady(confirmIds)} disabled={busy}>
                Ja, klar
              </button>
              <button type="button" className="cleaner-button" onClick={() => setConfirmIds(null)}>
                Avbryt
              </button>
            </div>
          </div>
        )}

        {message !== null && (
          <div className="cleaner-message" role="status">
            <span>{message.text}</span>
            {message.undo && (
              <button type="button" className="cleaner-button cleaner-button--on-navy" onClick={() => undo(message)} disabled={busy}>
                Angre
              </button>
            )}
          </div>
        )}

        {loadFailed && (
          <p className="error" role="alert">
            Vi fikk ikke hentet eskene. Vi prøver igjen av oss selv om litt.
          </p>
        )}

        {orders === null && !loadFailed && (
          <div role="status">
            <span className="visually-hidden">Henter esker</span>
            <div className="skeleton" style={{ height: 280 }} />
          </div>
        )}

        {orders !== null && (
          <div className="cleaner-columns">
            <BoxList
              orders={orders}
              openId={open?.id ?? null}
              selected={selected}
              onOpen={(id) => {
                setOpenId(id);
                setConfirmIds(null);
              }}
              onToggle={(id) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })
              }
              onMarkSelected={() => setConfirmIds(orders.filter((o) => selected.has(o.id) && o.receivedAt && !o.readyAt).map((o) => o.id))}
            />
            {open && (
              <BoxDetail
                key={open.id}
                order={open}
                onCopy={(text, what) => void copyText(text).then((ok) => setMessage({ text: ok ? `${what} kopiert.` : 'Kunne ikke kopiere. Marker teksten og kopier den selv.' }))}
                onMarkReady={() => setConfirmIds([open.id])}
                onUnsetReady={() =>
                  void act(async () => {
                    await unsetReady(open.id);
                    await load();
                    return { text: `${boxLabel(open.boxNumber)} er satt tilbake til mottatt.` };
                  })
                }
                onDeviationSent={() => setMessage({ text: `Avvik på ${boxLabel(open.boxNumber)} er sendt til Vasko og lagret på ordren.` })}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
