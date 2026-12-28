/**
 * The 🐞 button at the left edge, over every view (key: comma): it takes a
 * picture and writes down where the player is; the player adds a note. The
 * number under it opens the list, which can be downloaded as one file.
 */

import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { alertCenter, CHAPTERS, guide, TOOLS, useCity, useGame, useInteriorStore, useSave, useTerrainStore, useTransport, type GameSpeed } from '../sim';
import { cameraEye } from '../render/cameraFocus';
import { useQuality } from '../render/quality';
import { takePicture } from './picture';
import { pack, placeOf, writeFile, type Report } from './report';
import { shelf } from './shelf';
import './bugReports.css';

/** The last errors of the program (most bugs that stop something leave one). */
const errors: string[] = [];
const noteError = (what: string) => {
  errors.push(`${new Date().toLocaleTimeString('hu-HU')} ${what}`.slice(0, 400));
  if (errors.length > 5) errors.shift();
};
window.addEventListener('error', (e) => noteError(`${e.message} @ ${e.filename.split('/').pop()}:${e.lineno}:${e.colno}`));
window.addEventListener('unhandledrejection', (e) => noteError(String(e.reason)));

/** Everything about the game that helps to find the bug. */
function useFacts(): () => Pick<Report, 'place' | 'facts'> {
  const terrain = useTerrainStore();
  const interiors = useInteriorStore();
  const game = useGame();
  const city = useCity();
  const transport = useTransport();
  const q = useQuality();
  return () => {
    const map = terrain.getMap(), g = game.getSnapshot(), { lines } = transport.getSnapshot();
    const panel = Array.from(document.querySelectorAll('.ui-panel__head span'), (e) => e.textContent).join(', ');
    const alerts = alertCenter.getSnapshot().alerts;
    const facts: Report['facts'] = [
      ['Játékidő', `${new Date(g.dateMs).toISOString().slice(0, 10)}, ${g.speed ? `${g.speed}× sebesség` : 'szünet'}`],
      ['Pénz, lakosok', `$${Math.round(g.money)}, ${city.getSnapshot().population} lakos`],
      ['Járatok', `${lines.length} járat, ${lines.reduce((a, l) => a + l.vehicles, 0)} jármű`],
      ['Eszköz a kézben', TOOLS[g.activeTool].label],
      ...(panel ? [['Nyitott panel', panel] as [string, string]] : []),
      ...(guide.over ? [] : [['Fejezet', CHAPTERS[guide.getSnapshot().chapter]?.title ?? '?'] as [string, string]]),
      ...(alerts.length ? [['Jelzések', alerts.map((a) => a.text).join(' · ')] as [string, string]] : []),
      ...(errors.length ? [['Programhibák', errors.join(' | ')] as [string, string]] : []),
      ['Térkép', `${map.seed}`],
      ['Képernyő', `${window.innerWidth}×${window.innerHeight}, ${window.devicePixelRatio}×, grafika: ${q.preset}`],
      ['Verzió', __VERSION__],
      ['Böngésző', navigator.userAgent],
    ];
    return { place: placeOf(map, interiors.getSnapshot().open, cameraEye), facts };
  };
}

/** The picture with red rings where the player clicked on it. */
async function ringed(picture: string, rings: ReadonlyArray<readonly [number, number]>): Promise<string> {
  if (!rings.length) return picture;
  const img = new Image();
  img.src = picture;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  if (!g) return picture;
  g.drawImage(img, 0, 0);
  for (const [color, width] of [['#ffffff', 0.007], ['#ff2d2d', 0.004]] as const) {
    g.strokeStyle = color;
    g.lineWidth = c.width * width;
    for (const [x, y] of rings) {
      g.beginPath();
      g.arc(x * c.width, y * c.height, c.width * RING, 0, Math.PI * 2);
      g.stroke();
    }
  }
  return c.toDataURL('image/jpeg', 0.85);
}
/** A ring's radius, in picture widths (bugReports.css draws the same). */
const RING = 0.025;

export function BugReports() {
  const game = useGame();
  const { current } = useSave();
  const facts = useFacts();
  const [list, setList] = useState<Report[]>([]);
  const [open, setOpen] = useState<'list' | null>(null);
  const [draft, setDraft] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(() => shelf.all().then(setList, () => setError('A böngésző nem engedi a hibák tárolását (privát ablak?).')), []);
  useEffect(() => void refresh(), [refresh]);

  // The game waits while the note is written.
  const speed = useRef<GameSpeed>(0);
  const close = () => {
    setDraft(null);
    setOpen(null);
    setError('');
    if (speed.current) game.setSpeed(speed.current);
    speed.current = 0;
  };
  const pause = () => {
    speed.current = game.getSnapshot().speed;
    game.setSpeed(0);
  };

  const report = async () => {
    if (busy || draft || open) return;
    setBusy(true);
    try {
      // (Read before the game is stopped.)
      const now = { at: Date.now(), note: '', ...facts() };
      const save = JSON.stringify(current());
      pause();
      const [picture, packed] = await Promise.all([takePicture(), pack(save).catch(() => '')]);
      setDraft({ ...now, picture, save: packed });
    } finally {
      setBusy(false);
    }
  };

  const keep = async (note: string, rings: ReadonlyArray<readonly [number, number]>) => {
    if (!draft) return;
    try {
      await shelf.put({ ...draft, note: note.trim(), picture: await ringed(draft.picture, rings) });
      await refresh();
      close();
    } catch {
      setError('Nem sikerült elmenteni: a böngésző tárhelye megtelt vagy le van tiltva.');
    }
  };

  const showing = draft !== null || open !== null;
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (showing) {
      // Nothing of it is for the game behind.
      e.stopImmediatePropagation();
      if (e.code === 'Escape') close();
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (e.code !== 'Comma' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    void report();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, []);

  return (
    <div className="ui bug">
      <div className="ui-card bug-tab">
        <button type="button" onClick={(e) => (e.currentTarget.blur(), void report())} disabled={busy} title="Hiba feljegyzése: kép + hol vagy + megjegyzés (vessző)" aria-label="Hiba feljegyzése">
          {busy ? '⏳' : '🐞'}
        </button>
        {list.length > 0 && (
          <button
            type="button"
            className="bug-tab__count"
            onClick={() => {
              if (showing || busy) return;
              pause();
              setOpen('list');
            }}
            title="A feljegyzett hibák: megnézés, letöltés egy fájlban"
          >
            {list.length}
          </button>
        )}
      </div>
      {draft && <Note draft={draft} error={error} onKeep={keep} onClose={close} />}
      {open === 'list' && <List list={list} error={error} onChange={refresh} onClose={close} />}
    </div>
  );
}

function Note({ draft, error, onKeep, onClose }: { draft: Report; error: string; onKeep: (note: string, rings: Array<[number, number]>) => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [rings, setRings] = useState<Array<[number, number]>>([]);
  const [saving, setSaving] = useState(false);
  // The player pressed the button to write: straight into the note.
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => text.current?.focus(), []);
  const keep = async () => {
    if (saving) return;
    setSaving(true);
    await onKeep(note, rings);
    setSaving(false);
  };
  const ring = (e: MouseEvent<HTMLButtonElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    // (From the keyboard there is no place to mark.)
    if (e.detail === 0) return;
    setRings([...rings, [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]]);
    text.current?.focus();
  };
  return (
    <div className="bug-over">
      <div className="ui-card bug-box">
        <div className="bug-box__head">
          <b>🐞 Mi a gond?</b>
          <span>{draft.place}</span>
        </div>
        {draft.picture ? (
          <button type="button" className="bug-pic" onClick={ring} title="Kattints oda, ahol a hiba van">
            <img src={draft.picture} alt="A képernyő" draggable={false} />
            {rings.map(([x, y], i) => (
              <i key={i} style={{ left: `${x * 100}%`, top: `${y * 100}%` }} />
            ))}
          </button>
        ) : (
          <p className="bug-dim">Képet most nem sikerült készíteni, a többi adat megvan.</p>
        )}
        <div className="bug-dim bug-row">
          <span>Kattints a képen oda, ahol a hiba van: piros karikát kap.</span>
          {rings.length > 0 && (
            <button type="button" className="bug-link" onClick={() => setRings([])}>
              Karikák törlése
            </button>
          )}
        </div>
        <textarea
          ref={text}
          rows={3}
          value={note}
          placeholder="Pl. a kamion átmegy a kerítésen, amikor kifordul"
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void keep()}
        />
        {error && <p className="bug-bad">{error}</p>}
        <div className="bug-row">
          <span className="bug-dim">A játék állása is mellé kerül. A játék addig áll.</span>
          <span className="bug-buttons">
            <button type="button" onClick={onClose}>
              Mégse
            </button>
            <button type="button" className="is-main" disabled={saving} onClick={() => void keep()} title="Ctrl / Cmd + Enter">
              Feljegyzem
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

function download(list: readonly Report[]): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([writeFile(list)], { type: 'text/html' }));
  a.download = `hibak-${new Date().toISOString().slice(0, 10)}-${list.length}db.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

function List({ list, error, onChange, onClose }: { list: Report[]; error: string; onChange: () => Promise<void>; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const drop = async (what: Promise<unknown>) => {
    await what.catch(() => {});
    await onChange();
  };
  return (
    <div className="bug-over">
      <div className="ui-card bug-box">
        <div className="bug-box__head">
          <b>🐞 {list.length ? `${list.length} feljegyzett hiba` : 'Nincs feljegyzett hiba'}</b>
          <button type="button" className="bug-link" onClick={onClose} title="Bezárás (Esc)">
            ✕
          </button>
        </div>
        <div className="bug-list">
          {list.map((r) => (
            <div key={r.at} className="bug-item">
              {r.picture ? <img src={r.picture} alt="" /> : <span />}
              <div>
                <b>{r.note || '(nincs megjegyzés)'}</b>
                <span className="bug-dim">
                  {r.place} · {new Date(r.at).toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </div>
              <button type="button" className="bug-link" onClick={() => void drop(shelf.drop(r.at))} title="Törlés" aria-label="Törlés">
                🗑️
              </button>
            </div>
          ))}
        </div>
        {error && <p className="bug-bad">{error}</p>}
        <div className="bug-row">
          {sure ? (
            <span className="bug-buttons">
              <button type="button" className="is-bad" onClick={() => (setSure(false), void drop(shelf.empty()))}>
                Igen, mind törlöm
              </button>
              <button type="button" onClick={() => setSure(false)}>
                Mégse
              </button>
            </span>
          ) : (
            <button type="button" className="bug-link" disabled={!list.length} onClick={() => setSure(true)}>
              Lista ürítése
            </button>
          )}
          <span className="bug-buttons">
            <button type="button" className="is-main" disabled={!list.length} onClick={() => download(list)}>
              ⬇️ Letöltés egy fájlba
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
