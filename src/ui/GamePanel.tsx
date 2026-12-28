/**
 * GamePanel — the side panel's "Játék" tab: save now, when it was last
 * saved (autosave), the game as a file (out and in), starting a new game (with a confirmation step), the
 * settings (graphics, camera, zoom towards the mouse) and feedback.
 */

import { useRef, useState } from 'react';
import { infoOf, readSaveFile, type SaveData, useCitySnapshot, useGameSnapshot, useSave, useTransportSnapshot } from '../sim';
import { choiceLabel, QUALITY_CHOICES, QUALITY_LABEL, setQuality, useQuality, useQualityChoice } from '../render/quality';
import { CAMERA_SENS_MAX, CAMERA_SENS_MIN, setCameraSens, setZoomToCursor, useCameraSens, useZoomToCursor } from '../render/cameraSettings';
import { setSound, useSoundSettings } from '../audio/soundSettings';
import { feedbackUrl } from './feedback';
import { saveToFile } from './download';

const timeOf = (ms: number) =>
  new Date(ms).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function GamePanel() {
  const { saveNow, current, newGame, lastSaved } = useSave();
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const quality = useQuality(), choice = useQualityChoice();
  const camSens = useCameraSens();
  const zoomCursor = useZoomToCursor();

  return (
    <div className="fin">
      <div className="ui-stat">
        <span>Utolsó mentés</span>
        <b>{lastSaved ? timeOf(lastSaved) : '—'}</b>
      </div>
      <button type="button" onClick={() => setFailed(!saveNow())}>
        💾 Mentés most
      </button>
      {failed && <div className="fin__warn">A böngésző nem engedte a mentést (megtelt vagy le van tiltva a tárhely).</div>}
      <SaveFiles />
      <div className="ui-note">
        A játék magától is ment percenként és a lap bezárásakor, ebbe a böngészőbe. Legközelebb innen folytatod. A járművek a betöltés
        után a megállóikból indulnak újra.
      </div>

      <div className="fin__head">⚙️ Beállítások</div>
      <div className="set__row set__row--stack" title="Alacsonyabb fokozat = gyorsabb, kevésbé melegszik a gép (érdemes, ha akad a játék)">
        <span>Grafika</span>
        <div className="set__modes">
          {QUALITY_CHOICES.map((id) => (
            <button key={id} type="button" className={choice === id ? 'is-on' : ''} onClick={() => setQuality(id)}>
              {choiceLabel(id)}
            </button>
          ))}
        </div>
        {choice === 'auto' && <div className="ui-note">Most: {QUALITY_LABEL[quality.preset]}. Ha akadozna a kép, magától könnyebbre vált.</div>}
      </div>
      <label className="set__row" title="Kamera sebessége: WASD mozgatás, forgatás, zoom">
        <span>Kamera</span>
        <input type="range" min={CAMERA_SENS_MIN} max={CAMERA_SENS_MAX} step={0.05} value={camSens} onChange={(e) => setCameraSens(Number(e.target.value))} />
        <b>{Math.round(camSens * 100)}%</b>
      </label>
      <label className="set__check">
        <input type="checkbox" checked={zoomCursor} onChange={(e) => setZoomToCursor(e.target.checked)} />
        Görgővel az egér felé zoomol
      </label>
      <SoundRows />
      <div className="ui-note">A játék sebessége a bal felső sávban állítható (⏸ ▶ ⏩), vagy Szóköz (szünet) és T (gyorsítás).</div>

      <div className="fin__head">💬 Visszajelzés</div>
      <Feedback />

      <div className="fin__head">Új játék</div>
      {!confirm ? (
        <button type="button" onClick={() => setConfirm(true)}>
          🗺️ Új játék (új térkép)
        </button>
      ) : (
        <>
          <div className="fin__warn">Biztos? Az eddigi játék elvész, hacsak előbb le nem mented fájlba.</div>
          <button type="button" onClick={() => saveToFile(current())}>
            ⬇️ Előbb mentés fájlba
          </button>
          <div className="fin__loanrow">
            <button
              type="button"
              onClick={() => {
                newGame();
                setConfirm(false);
              }}
            >
              Igen, új játék
            </button>
            <button type="button" onClick={() => setConfirm(false)}>
              Mégse
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The game as a file: out, and back in (it shows what is in the file first). */
function SaveFiles() {
  const { current, load } = useSave();
  const pick = useRef<HTMLInputElement>(null);
  const [got, setGot] = useState<SaveData | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const open = async (file: File | undefined) => {
    if (!file) return;
    setNote(null);
    const { save, problem } = await file.text().then(readSaveFile, () => ({ save: undefined, problem: 'A fájlt nem sikerült megnyitni.' }));
    setGot(save ?? null);
    if (problem) setNote({ text: problem, bad: true });
  };
  const info = got && infoOf(got);
  return (
    <>
      <div className="fin__loanrow">
        <button type="button" onClick={() => saveToFile(current())} title="Letölti a játékot: eltárolhatod, vagy elküldheted másnak">
          ⬇️ Mentés fájlba
        </button>
        <button type="button" onClick={() => pick.current?.click()} title="Egy korábban letöltött mentés folytatása">
          📂 Betöltés fájlból
        </button>
      </div>
      <input
        ref={pick}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void open(e.target.files?.[0]);
          e.target.value = ''; // (The same file can be chosen again.)
        }}
      />
      {info && (
        <div className="save__got">
          <b>
            {info.date.replace(/-/g, '. ')}. · {info.level}
          </b>
          <span>
            {info.people.toLocaleString('hu-HU')} lakos · ${info.money.toLocaleString('hu-HU')} · mentve: {timeOf(info.savedAt)}
          </span>
          <div className="fin__warn">Ez lép a mostani játékod helyére. Ha az is kell még, előbb mentsd fájlba.</div>
          <div className="fin__loanrow">
            <button
              type="button"
              onClick={() => {
                setNote(load(got) ? { text: '✓ Betöltve, innen folytatod.' } : { text: 'Ezt a mentést nem sikerült betölteni, a mostani játékod megmaradt.', bad: true });
                setGot(null);
              }}
            >
              Betöltöm
            </button>
            <button type="button" onClick={() => setGot(null)}>
              Mégse
            </button>
          </div>
        </div>
      )}
      {note && <div className={note.bad ? 'fin__warn' : 'ui-note'} role="status">{note.text}</div>}
    </>
  );
}

/** Volume sliders + mute. */
function SoundRows() {
  const s = useSoundSettings();
  const row = (key: 'master' | 'effects' | 'vehicles' | 'ambience' | 'music', label: string, title: string) => (
    <label className="set__row set__row--sound" title={title}>
      <span>{label}</span>
      <input type="range" min={0} max={1} step={0.05} value={s[key]} disabled={s.muted} onChange={(e) => setSound({ [key]: Number(e.target.value) })} />
      <b>{Math.round(s[key] * 100)}%</b>
    </label>
  );
  return (
    <>
      <div className="fin__head">{s.muted ? '🔇' : '🔊'} Hang</div>
      <label className="set__check">
        <input type="checkbox" checked={!s.muted} onChange={(e) => setSound({ muted: !e.target.checked })} />
        Hang bekapcsolva
      </label>
      {row('master', 'Hangerő', 'Minden hang együtt')}
      {row('music', 'Zene', 'Nyugodt háttérzene (0%: kikapcsolva)')}
      {row('effects', 'Építés, jelzések', 'Kattintás, építés, bevétel, figyelmeztetés')}
      {row('vehicles', 'Járművek', 'Kamionok, vonatok, sorompó')}
      {row('ambience', 'Környezet', 'Szél, madarak, víz, város, iparágak')}
    </>
  );
}

/** The feedback link (a GitHub issue, pre-filled with the game's state). */
export function Feedback({ compact }: { compact?: boolean }) {
  const g = useGameSnapshot();
  const city = useCitySnapshot();
  const { lines } = useTransportSnapshot();
  const href = feedbackUrl({
    date: new Date(g.dateMs).toISOString().slice(0, 10),
    population: city.population,
    money: g.money,
    lines: lines.length,
    vehicles: lines.reduce((a, l) => a + l.vehicles, 0),
  });
  if (compact)
    return (
      <a className="ui-menu__btn ui-menu__btn--feedback" href={href} target="_blank" rel="noreferrer" title="Hiba vagy ötlet? Írd meg! (GitHub-fiók kell)">
        <span aria-hidden>💬</span>
        <span className="ui-menu__label">Visszajelzés</span>
      </a>
    );
  return (
    <>
      <a className="set__feedback" href={href} target="_blank" rel="noreferrer">
        💬 Hiba vagy ötlet? Írd meg!
      </a>
      <div className="ui-note">Új lapon megnyílik egy GitHub-bejelentés, benne a játék állapotával — csak írd le, mi történt. GitHub-fiók kell hozzá.</div>
    </>
  );
}
