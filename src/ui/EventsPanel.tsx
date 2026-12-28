/**
 * EventsPanel — what is going on in the company:
 *   - AlertsPanel (🔔): everything that stands or goes wrong (sim/alerts.ts),
 *     each with what to do about it; a click shows the place;
 *   - ContractsPanel (📜): offers and taken contracts (sim/contracts.ts);
 *   - Toasts: the short notices at the top, gone by themselves;
 *   - ContractChip: the most urgent contract in the top bar.
 */

import { useEffect, useRef } from 'react';
import { play } from '../audio/engine';
import { focusCamera } from '../render/cameraFocus';
import {
  alertCenter,
  CLIENT_ICON,
  CLIENT_NAME,
  ITEMS,
  MAX_ACTIVE,
  MAX_REP,
  REP_BONUS,
  useAlerts,
  useContracts,
  useContractSnapshot,
  useGame,
  useGameSnapshot,
  type Contract,
  type Toast,
} from '../sim';
import './events.css';

const usd = (n: number) => `$${Math.round(n).toLocaleString('hu-HU')}`;
const DAY_MS = 86_400_000;
/** Is a taken contract behind its schedule (less done than the share of its time gone)? */
const behind = (c: Contract, now: number) => c.done / c.amount < 1 - (c.until - now) / (c.months * 30.4 * DAY_MS) - 0.12;

/** `onShow`: before the camera goes somewhere (the network view closes). */
export function AlertsPanel({ onShow }: { onShow: () => void }) {
  const { alerts } = useAlerts();
  if (!alerts.length)
    return (
      <div className="ev__empty">
        ✅ Minden rendben: semmi nem áll.
        <div className="ui-note">Ide kerül, ha egy üzem alapanyag nélkül marad, egy járat nem talál utat, a vonatok egymásra várnak, dugó van, vagy kevés az áram a városban.</div>
      </div>
    );
  return (
    <>
      {alerts.map((a) => (
        <div key={a.key} className={`ev__alert is-${a.tone}`}>
          <div className="ev__alert-head">
            <span aria-hidden>{a.icon}</span>
            <b>{a.text}</b>
          </div>
          <div className="ev__hint">{a.hint}</div>
          <div className="ev__row">
            {a.at && (
              <button
                type="button"
                onClick={() => {
                  onShow();
                  focusCamera(a.at!);
                }}
              >
                📍 Mutasd
              </button>
            )}
            <button type="button" onClick={() => alertCenter.mute(a.key)} title="Nem szól róla többet, amíg meg nem oldódik (és újra elő nem jön)">
              🔕 Elrejtés
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

function ContractCard({ c, now, onAccept, onDecline }: { c: Contract; now: number; onAccept?: () => void; onDecline?: () => void }) {
  const offer = !!onDecline;
  const item = ITEMS[c.item];
  const days = Math.max(0, Math.ceil((c.until - now) / DAY_MS));
  const share = Math.min(1, c.done / c.amount);
  const late = !offer && behind(c, now);
  return (
    <div className={'ev__contract' + (late ? ' is-urgent' : '')}>
      <div className="ev__contract-head">
        <b>
          {item.icon} {c.amount} {item.label.toLowerCase()}
        </b>
        <span>
          {CLIENT_ICON[c.to]} {CLIENT_NAME[c.to]}
        </span>
        {c.fresh && offer && <span className="ev__tag" title="Ilyet mostanában nem szállítottál: több idő és jóval nagyobb jutalom jár érte">új piac</span>}
      </div>
      {offer ? (
        <div className="ev__facts">
          <span title="Ennyi idő van rá az elfogadástól">
            ⏳ {c.months} hónap <i>(havi {Math.ceil(c.amount / c.months)})</i>
          </span>
          <span className="is-plus" title="A szállítás szokásos ára mellett">+{usd(c.reward)}</span>
          <span className="is-minus" title="Ha nem készülsz el időre">−{usd(c.penalty)}</span>
        </div>
      ) : (
        <>
          <div className="ev__bar" role="progressbar" aria-valuenow={Math.round(share * 100)}>
            <div style={{ width: `${share * 100}%` }} />
          </div>
          <div className="ev__facts">
            <span>
              {Math.floor(c.done)} / {c.amount}
            </span>
            <span className={late ? 'is-minus' : ''} title={late ? 'Ebben az ütemben nem lesz kész időre' : ''}>⏳ {days} nap</span>
            <span className="is-plus" title={`Késésnél kötbér: ${usd(c.penalty)}`}>
              +{usd(c.reward)}
            </span>
          </div>
        </>
      )}
      {offer && (
        <div className="ev__row">
          <button type="button" className="is-main" disabled={!onAccept} onClick={onAccept} title={onAccept ? '' : `Egyszerre legfeljebb ${MAX_ACTIVE} szerződésed lehet`}>
            ✔ Elfogadom
          </button>
          <button type="button" onClick={onDecline}>
            ✕ Nem kell
          </button>
          <span className="ev__dim">még {days} napig áll</span>
        </div>
      )}
    </div>
  );
}

export function ContractsPanel() {
  const board = useContracts();
  const game = useGame();
  const { offers, active, rep, filled, failed } = useContractSnapshot();
  const now = useGameSnapshot().dateMs;
  const room = active.length < MAX_ACTIVE;
  return (
    <>
      <div className="ev__rep" title={`Teljesített szerződés: +1, lejárt: −2 csillag. Csillagonként ${Math.round(REP_BONUS * 100)}%-kal nagyobb jutalmat ajánlanak.`}>
        <span>Hírnév</span>
        <span className="ev__stars">
          {'★'.repeat(rep)}
          <i>{'★'.repeat(MAX_REP - rep)}</i>
        </span>
        <span className="ev__dim">
          {filled} kész · {failed} lejárt
        </span>
      </div>
      <div className="lines__head">
        Vállalt szerződések ({active.length} / {MAX_ACTIVE})
      </div>
      {!active.length && <div className="ui-note">Még nincs. Az elfogadás után minden odaszállított egység beleszámít, a szokásos fizetés mellett.</div>}
      {[...active]
        .sort((a, b) => a.until - b.until)
        .map((c) => (
          <ContractCard key={c.id} c={c} now={now} />
        ))}
      <div className="lines__head">Ajánlatok</div>
      {!offers.length && <div className="ui-note">Most nincs ajánlat. Hónap elején érkeznek, ha már szállítasz valamit.</div>}
      {offers.map((c) => (
        <ContractCard key={c.id} c={c} now={now} onAccept={room ? () => board.accept(c.id, game.getSnapshot().dateMs) : undefined} onDecline={() => board.decline(c.id)} />
      ))}
    </>
  );
}

/** The contract due first, in the top bar. */
export function ContractChip({ onClick }: { onClick: () => void }) {
  const { active } = useContractSnapshot();
  const now = useGameSnapshot().dateMs;
  if (!active.length) return null;
  const c = active.reduce((a, b) => (b.until < a.until ? b : a));
  const days = Math.max(0, Math.ceil((c.until - now) / DAY_MS));
  return (
    <button type="button" className={'ev__chip' + (behind(c, now) ? ' is-urgent' : '')} onClick={onClick} title={`Szerződés: ${c.amount} ${ITEMS[c.item].label.toLowerCase()} ${CLIENT_NAME[c.to]}, még ${days} nap`}>
      📜 {ITEMS[c.item].icon} {Math.floor(c.done)}/{c.amount} · {days} nap
    </button>
  );
}

const TOAST_MS = 8000;

function ToastCard({ t, onShow }: { t: Toast; onShow: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(() => alertCenter.dropToast(t.id), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [t.id]);
  return (
    <button
      type="button"
      className={`ev__toast is-${t.tone}`}
      title={t.at ? 'Kattints: megmutatja, hol' : 'Bezárás'}
      onClick={() => {
        if (t.at) {
          onShow();
          focusCamera(t.at);
        }
        alertCenter.dropToast(t.id);
      }}
    >
      <span aria-hidden>{t.icon}</span> {t.text}
      {t.at && <i aria-hidden>📍</i>}
    </button>
  );
}

export function Toasts({ onShow }: { onShow: () => void }) {
  const { toasts } = useAlerts();
  const heard = useRef(0);
  useEffect(() => {
    const fresh = toasts.filter((t) => t.id > heard.current);
    if (!fresh.length) return;
    heard.current = Math.max(...fresh.map((t) => t.id));
    if (fresh.some((t) => t.tone === 'bad')) play('warn', { gain: 0.35, gap: 2 });
    // (A level up has its own sound: see SoundDriver.)
    else if (fresh.some((t) => t.icon === '📜')) play('coin', { gain: 0.7, gap: 1 });
  }, [toasts]);
  if (!toasts.length) return null;
  return (
    <div className="ev__toasts" role="status">
      {toasts.map((t) => (
        <ToastCard key={t.id} t={t} onShow={onShow} />
      ))}
    </div>
  );
}
