/**
 * Guide — the first four chapters on the screen (rules: sim/guide.ts):
 *
 *   - `Welcome`: a new game's first window: the chapters, or everything open;
 *   - `GuideCard`: the one thing to do now, at the screen's edge;
 *   - `GuideWin`: a chapter is done: congratulations, its reward, what opened
 *     (over everything, the insides too: often it is won in there).
 */

import { useEffect, useRef, useState } from 'react';
import { play } from '../audio/engine';
import { focusCamera } from '../render/cameraFocus';
import { CHAPTERS, FREE_NEWS, guide, START_MONEY, useGame, useGameSnapshot, useGuide, type GameSpeed, type GuideSnapshot } from '../sim';
import './tutorial.css';
import './guide.css';

const usd = (n: number) => `$${Math.round(n).toLocaleString('hu-HU')}`;
/** Less money than this: a word about the loan. */
const POOR = 2000;

/** The game stands while a window is read. */
export function usePause(): void {
  const game = useGame();
  const resume = useRef<GameSpeed>(1);
  useEffect(() => {
    resume.current = game.getSpeed() || 1;
    game.setSpeed(0);
    return () => game.setSpeed(resume.current);
  }, [game]);
}

/** Glide to where the task is. (An industry's anchor is its corner; the city's place is its middle.) */
function show({ at, chapter, now }: GuideSnapshot): void {
  const half = CHAPTERS[chapter]?.tasks[now]?.at === 'city' ? 0 : 2.5;
  if (at) focusCamera([at[0] + half, at[1] + half]);
}

/** The player has just begun: off to the first task, as soon as it is known where. */
let fly = false;

export function Welcome() {
  const game = useGame();
  usePause();
  const all = START_MONEY + CHAPTERS.reduce((a, c) => a + c.reward, 0);
  return (
    <div className="ui-over">
      <div className="ui-over__box ui-over__box--goal gd-welcome">
        <div className="ui-over__title">👋 Üdv a Transit Builderben!</div>
        <p>
          Szállítási vállalatot vezetsz: utakat építesz, kamionokat indítasz, és az üres telekből <b>megyeszékhely</b> lesz.
        </p>
        <div className="gd-ways">
          <button
            type="button"
            className="gd-way is-main"
            onClick={() => {
              fly = true;
              guide.begin();
            }}
          >
            <b>▶ Kezdjük!</b>
            <span>Négy rövid fejezet, kb. 20–30 perc. Egyszerre csak egy új dolog jön, és minden fejezet végén pénz jár.</span>
            <em>{usd(START_MONEY)} kezdőpénz + jutalmak</em>
          </button>
          <button
            type="button"
            className="gd-way"
            onClick={() => game.reward(guide.skip())}
          >
            <b>🔓 Mindent nyiss meg</b>
            <span>Ismerem már a játékot: legyen minden ipar és eszköz szabad az elejétől.</span>
            <em>{usd(all)} kezdőpénz</em>
          </button>
        </div>
        <p className="ui-over__note">
          <kbd>W A S D</kbd> mozgás · <kbd>Jobb húzás</kbd> forgatás · <kbd>Görgő</kbd> közelítés · <kbd>H</kbd> súgó
        </p>
      </div>
    </div>
  );
}

/** `onShow`: before the camera goes somewhere (the panels close); `onLines`: opens the lines' panel. */
export function GuideCard({ onShow, onLines }: { onShow: () => void; onLines: () => void }) {
  const g = useGuide();
  const game = useGame();
  const { money, loan } = useGameSnapshot();
  const [open, setOpen] = useState(true);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!fly || !g.begun || !g.at) return;
    fly = false;
    show(g);
  }, [g]);
  const c = CHAPTERS[g.chapter], next = CHAPTERS[g.chapter + 1], t = c?.tasks[g.now];
  if (!c || !t || !g.begun) return null;
  return (
    <div className="ui-card gd-card">
      <button type="button" className="gd-head" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <span aria-hidden>{c.icon}</span>
        <b>
          {g.chapter + 1}. fejezet: {c.title}
        </b>
        <span className="gd-dim">{open ? '▾' : '▸'}</span>
      </button>
      <div className="gd-steps" role="img" aria-label={`${g.now} / ${c.tasks.length} kész`}>
        {c.tasks.map((x, i) => (
          <i key={x.id} className={g.done[i] ? 'is-done' : i === g.now ? 'is-now' : ''} title={x.text} />
        ))}
      </div>
      {/* (A new task: the key makes it slide in.) */}
      <div className="gd-task" key={t.id}>
        <b>{t.text}</b>
        {g.count && (
          <div className="gd-count">
            <span>
              <i style={{ width: `${Math.min(1, g.count[0] / g.count[1]) * 100}%` }} />
            </span>
            {`${g.count[0].toLocaleString('hu-HU')} / ${g.count[1].toLocaleString('hu-HU')} ${g.count[2]}`}
          </div>
        )}
        {/* (The question about jumping over takes its place: the card stays short.) */}
        {open && !sure && <p>{g.hint}</p>}
        {open && !sure && money < POOR && <p className="gd-poor">Kevés a pénzed? A Pénz panelen (P) hitelt vehetsz fel{loan > 0 ? ', többet is' : ''}. A fejezetek alatt nem mehetsz csődbe.</p>}
      </div>
      {open && (
        <div className="gd-foot">
          {t.lines && (
            <button type="button" className="tut-btn tut-btn--main" onClick={onLines}>
              🗺️ Járatok
            </button>
          )}
          {!t.lines && g.at && (
            <button
              type="button"
              className="tut-btn tut-btn--main"
              onClick={() => {
                onShow();
                show(g);
              }}
            >
              📍 Mutasd
            </button>
          )}
          <span className="gd-dim">Jutalom: {usd(c.reward)}</span>
          <button type="button" className="gd-skip" onClick={() => setSure(!sure)} aria-expanded={sure}>
            átugrom
          </button>
        </div>
      )}
      {open && sure && (
        <div className="gd-sure">
          <button
            type="button"
            className="tut-btn tut-btn--main"
            onClick={() => {
              setSure(false);
              guide.pass();
            }}
          >
            Csak ezt a fejezetet
          </button>
          <span>{next ? `Jön a ${g.chapter + 2}. fejezet: ${next.title}. A jutalmat így is megkapod.` : 'Ez az utolsó: utána minden nyitva. A jutalmat így is megkapod.'}</span>
          {next && (
            <>
              <button
                type="button"
                className="tut-btn"
                onClick={() => {
                  setSure(false);
                  game.reward(guide.skip());
                }}
              >
                Az összes hátralévőt
              </button>
              <span>Nincs több feladat, minden megnyílik. A jutalmakat megkapod.</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function GuideWin() {
  const g = useGuide();
  return g.won && CHAPTERS[g.chapter] ? <WinWindow key={g.chapter} chapter={g.chapter} passed={!!g.passed} /> : null;
}

export const CONFETTI = Array.from({ length: 26 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  background: ['#ffd25e', '#6cc36a', '#5aa2ff', '#f28b6b', '#c99bf0'][i % 5],
  animationDelay: `${((i * 53) % 90) / 100}s`,
  animationDuration: `${2.2 + ((i * 29) % 12) / 10}s`,
}));

function WinWindow({ chapter, passed }: { chapter: number; passed: boolean }) {
  const game = useGame();
  usePause();
  useEffect(() => {
    if (!passed) play('levelUp', { gain: 0.9 });
  }, [passed]);
  const c = CHAPTERS[chapter], next = CHAPTERS[chapter + 1];
  return (
    <div className="ui gd-front">
      <div className="ui-over">
        <div className="ui-over__box ui-over__box--goal gd-win">
          <div className="gd-confetti" aria-hidden>
            {(passed ? [] : CONFETTI).map((s, i) => (
              <i key={i} style={s} />
            ))}
          </div>
          <div className="gd-win__icon" aria-hidden>
            {c.icon}
          </div>
          <div className="ui-over__title">{passed ? (next ? 'Jöhet a következő!' : 'Vége a fejezeteknek') : 'Gratulálunk!'}</div>
          <p>
            {passed ? 'Átugrottad' : 'Kész'} {chapter ? 'a' : 'az'} {chapter + 1}. fejezet{passed ? 'et' : ''}: <b>{c.title}</b>
          </p>
          <div className="gd-win__money">+{usd(c.reward)}</div>
          <div className="ui-over__figs">
            <b>{next ? `Megnyílt a ${chapter + 2}. fejezet: ${next.title}` : 'Mostantól minden nyitva'}</b>
            {(next?.news ?? FREE_NEWS).map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
          <p className="ui-over__note">{next ? next.about : 'Innen a te céged: építsd úgy, ahogy szeretnéd. A cél: legyen a városod megyeszékhely (5. szint).'}</p>
          <button
            type="button"
            onClick={() => {
              play('coin');
              game.reward(guide.claim());
            }}
          >
            {next ? 'Kérem, jöhet a következő' : 'Kérem, játszom tovább'}
          </button>
        </div>
      </div>
    </div>
  );
}
