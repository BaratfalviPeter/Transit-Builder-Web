/**
 * GameUI — the game's overlay UI (replaces the old side panel + HUD):
 *
 *   - top-left bar:   money, date, game speed, the goal, the most urgent contract;
 *   - top-right:      buttons for the side panels, and a menu (☰) for what
 *                     is needed less often;
 *   - bottom dock:    the build tools in groups, and a hint line for the
 *                     active tool (Dock.tsx);
 *   - side panel:     Járatok (opens the network view), Pénzügyek,
 *                     Szerződések, Jelzések, Játék, Dev;
 *   - help:           all keyboard shortcuts (H / ?).
 *
 * Keyboard shortcuts live here too (see KEYS / PANEL_KEYS). They are ignored
 * while typing in a field and while the dev model editor is on.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { RideOpened } from '../town/Lines';
import {
  TOWN_OPENS,
  cityBounds,
  useCity,
  useInteriorStore,
  useTerrainStore,
  BANKRUPT_MONTHS,
  GOAL_POPULATION,
  HALF_POPULATION,
  CHAPTERS,
  alertCenter,
  guide,
  useGuide,
  TOOLS,
  useCitySnapshot,
  useGame,
  useSave,
  selection,
  useSelection,
  useGameSnapshot,
  useTransport,
  useTransportSnapshot,
  useAlerts,
  useContractSnapshot,
  type GameSpeed,
  type ToolId,
} from '../sim';
import { getDev } from '../dev/modelEditorStore';
import { DevTab } from './DevTab';
import { LinesPanel } from './LinesPanel';
import { AlertsPanel, ContractChip, ContractsPanel, Toasts } from './EventsPanel';
import { FinancePanel } from './FinancePanel';
import { Feedback, GamePanel } from './GamePanel';
import { GuideCard, Welcome } from './Guide';
import { Intro } from './Tutorial';
import { IndustryPanel } from './IndustryPanel';
import { setSound, useSoundSettings } from '../audio/soundSettings';
import { StatsWindow } from './StatsWindow';
import { useHudFit } from './useHudFit';
import { Dock } from './Dock';
import { KEYS, TOOL_ICON } from './toolInfo';
import './financePanel.css';
import './gameUI.css';

type Panel = 'lines' | 'economy' | 'contracts' | 'alerts' | 'game' | 'dev';

/** The buttons at the top right (everything else is in MoreMenu). */
const MAIN_PANELS: Array<{ panel: Panel; title: string; short?: string; icon: string; label?: string }> = [
  { panel: 'lines', title: 'Járatok', icon: '🗺️', label: 'J' },
  { panel: 'economy', title: 'Pénzügyek', short: 'Pénz', icon: '💰', label: 'P' },
  { panel: 'contracts', title: 'Szerződések', icon: '📜', label: 'I' },
  { panel: 'alerts', title: 'Jelzések', icon: '🔔' },
];

/**
 * `key`: also match by the typed character — on a Hungarian keyboard the "0"
 * is left of the "1" (code 'Backquote'), not where `Digit0` is.
 */
const PANEL_KEYS: Array<{ code: string; key?: string; label: string; panel: Panel; title: string; icon: string }> = [
  { code: 'KeyJ', label: 'J', panel: 'lines', title: 'Járatok', icon: '🗺️' },
  { code: 'KeyP', label: 'P', panel: 'economy', title: 'Pénzügyek', icon: '💰' },
  { code: 'KeyI', label: 'I', panel: 'contracts', title: 'Szerződések', icon: '📜' },
  { code: 'KeyM', label: 'M', panel: 'game', title: 'Játék', icon: '⚙️' },
  { code: 'Digit0', key: '0', label: '0', panel: 'dev', title: 'Dev', icon: '🛠️' },
];

const SPEEDS: Array<{ speed: GameSpeed; glyph: string; title: string }> = [
  { speed: 0, glyph: '⏸', title: 'Szünet (Szóköz)' },
  { speed: 1, glyph: '▶', title: 'Normál (T)' },
  { speed: 3, glyph: '⏩', title: 'Gyorsított (T)' },
];

function formatDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}. ${m}. ${day}.`;
}

const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('hu-HU')}`;

export function GameUI() {
  const game = useGame();
  const snap = useGameSnapshot();
  const transport = useTransport();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [help, setHelp] = useState(false);
  const [intro, setIntro] = useState(false);
  // The first chapters: what isn't open yet isn't shown.
  const g = useGuide();
  const task = CHAPTERS[g.chapter]?.tasks[g.now];
  const has = (p: Panel) => p !== 'contracts' || guide.over;
  const picked = useSelection();
  const [stats, setStats] = useState(false);
  const { alerts } = useAlerts();
  const { offers } = useContractSnapshot();
  const city = useCitySnapshot();
  // The goal (beta test's end): noted once, the window shown when it happens.
  const [goalWin, setGoalWin] = useState<'half' | 'goal' | null>(null);
  useEffect(() => {
    if (city.population >= GOAL_POPULATION && snap.goalAt === null) {
      game.reachGoal();
      setGoalWin('goal');
    } else if (city.population >= HALF_POPULATION && snap.halfAt === null) {
      game.reachGoal(true);
      setGoalWin('half');
    }
  }, [city.population, snap.goalAt, snap.halfAt, game]);
  // Picking an industry closes the other panels; opening one drops the pick.
  useEffect(() => {
    if (picked) setPanel(null);
  }, [picked]);
  useEffect(() => {
    if (panel) selection.set(null);
  }, [panel]);

  // The Járatok panel IS the network view (and drops the build tool, so map
  // clicks don't build anything meanwhile).
  useEffect(() => {
    transport.setView(panel === 'lines');
    if (panel === 'lines') game.setActiveTool('select');
  }, [panel, transport, game]);

  // A new game starts with empty hands (the tool held may not be open yet) and no panel.
  useEffect(() => {
    if (g.begun) return;
    setPanel(null);
    game.setActiveTool('select');
  }, [g.begun, game]);
  const toggle = (p: Panel) => has(p) && setPanel((cur) => (cur === p ? null : p));
  /** Before the camera is sent somewhere: not from the network view. */
  const showMap = () => setPanel((cur) => (cur === 'lines' ? null : cur));
  const pickTool = (id: ToolId) => {
    if (!guide.allows(id)) {
      alertCenter.toast({ icon: '🔒', text: `${TOOLS[id].label}: egy későbbi fejezetben nyílik meg`, tone: 'warn' });
      return;
    }
    // Building from the network view makes no sense: back to the map.
    setPanel((cur) => (cur === 'lines' && id !== 'select' ? null : cur));
    game.setActiveTool(id);
  };

  // Keyboard shortcuts. One listener for the component's life (it reads the
  // latest handler through a ref): re-subscribing on every render would drop
  // a key whose own effect (e.g. Esc → select tool) re-renders mid-dispatch.
  const onKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  {
    onKeyRef.current = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (getDev().editorOn) return; // the model editor has its own keys
      if (e.code === 'Escape') {
        setHelp(false); // (the canvas drops the tool / route on Esc)
        setStats(false);
        selection.set(null);
        return;
      }
      if (e.code === 'KeyK') {
        setStats((v) => !v);
        return;
      }
      if (e.code === 'KeyH' || e.key === '?') {
        setHelp((h) => !h);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        game.setSpeed(game.getSpeed() === 0 ? 1 : 0);
        return;
      }
      if (e.code === 'KeyT') {
        game.setSpeed(game.getSpeed() === 3 ? 1 : 3);
        return;
      }
      const pk = PANEL_KEYS.find((k) => k.code === e.code || (k.key !== undefined && e.key === k.key));
      if (pk) {
        toggle(pk.panel);
        return;
      }
      const tk = KEYS.find((k) => k.code === e.code);
      if (tk) pickTool(tk.tool);
    };
  }

  const rootRef = useRef<HTMLDivElement>(null), topRef = useRef<HTMLDivElement>(null), bottomRef = useRef<HTMLDivElement>(null);
  useHudFit(rootRef, topRef, bottomRef);

  return (
    <div
      className="ui"
      ref={rootRef}
      // (A button clicked with the mouse must not keep the focus: Space is pause, and its ring looks like a choice.)
      onClick={(e) => e.detail > 0 && (e.target as HTMLElement).closest('button')?.blur()}
    >
      {snap.bankrupt && <Bankrupt />}
      {stats && <StatsWindow onClose={() => setStats(false)} />}
      {goalWin && <GoalReached half={goalWin === 'half'} onClose={() => setGoalWin(null)} />}
      {!goalWin && !intro && !snap.bankrupt && <TownOpened />}
      {!goalWin && !intro && !snap.bankrupt && <RideNews />}
      {intro && <Intro onClose={() => setIntro(false)} />}
      {!g.begun && <Welcome />}
      <GuideCard onShow={() => setPanel(null)} onLines={() => setPanel('lines')} />
      <Toasts onShow={showMap} />
      <div className="ui-top" ref={topRef}>
      {/* Top-left: money, date, speed, goal, contract */}
      <div className="ui-bar">
        <div className={'ui-bar__money' + (snap.money < 0 ? ' is-minus' : '')} title={snap.loan > 0 ? `Egyenleg (hitel: ${money(snap.loan)})` : 'Egyenleg'}>
          {money(snap.money)}
        </div>
        {(snap.money < 0 || snap.negMonths > 0) && !snap.bankrupt && (
          <div
            className="ui-bar__warn"
            title={`Ha ${BANKRUPT_MONTHS} egymást követő hónap végén mínuszban vagy, csődbe mész. Vegyél fel hitelt (Pénzügyek, P), vagy csökkentsd a költségeket.`}
          >
            ⚠ mínusz {snap.negMonths}/{BANKRUPT_MONTHS} hó
          </div>
        )}
        <div className="ui-bar__sep" />
        <div className="ui-bar__date">{formatDate(snap.dateMs)}</div>
        <div className="ui-speed">
          {SPEEDS.map(({ speed, glyph, title }) => (
            <button
              key={speed}
              type="button"
              title={title}
              className={snap.speed === speed ? 'is-active' : ''}
              onClick={() => game.setSpeed(speed)}
            >
              {glyph}
            </button>
          ))}
        </div>
        <div className="ui-bar__sep" />
        <div
          className={'ui-bar__stat ui-bar__goal' + (city.population >= GOAL_POPULATION ? ' is-done' : '')}
          title={`A teszt célja: ${GOAL_POPULATION.toLocaleString('hu-HU')} lakos a városban`}
        >
          🎯 {city.population.toLocaleString('hu-HU')} / {GOAL_POPULATION.toLocaleString('hu-HU')}
        </div>

        <ContractChip onClick={() => setPanel('contracts')} />
      </div>

      {/* Top-right: panel buttons + help */}
      <div className="ui-menu">
        {MAIN_PANELS.filter((k) => has(k.panel)).map((k) => (
          <button
            key={k.panel}
            type="button"
            className={'ui-menu__btn' + (panel === k.panel ? ' is-active' : task?.lines && k.panel === 'lines' ? ' is-next' : '')}
            onClick={() => toggle(k.panel)}
            title={k.label ? `${k.title} (${k.label})` : k.title}
            aria-label={k.title}
          >
            <span aria-hidden>{k.icon}</span>
            <span className="ui-menu__label">{k.short ?? k.title}</span>
            {k.label && <kbd>{k.label}</kbd>}
            {k.panel === 'contracts' && offers.length > 0 && <span className="ui-menu__badge is-info">{offers.length}</span>}
            {k.panel === 'alerts' && alerts.length > 0 && (
              <span className={'ui-menu__badge' + (alerts.some((a) => a.tone === 'bad') ? '' : ' is-info')}>{alerts.length}</span>
            )}
          </button>
        ))}
        <MoreMenu
          active={stats || help || panel === 'game'}
          onStats={() => setStats(true)}
          onGame={() => setPanel('game')}
          onHelp={() => setHelp(true)}
        />
      </div>
      </div>

      {/* Side panel */}
      {panel && (
        <div className={'ui-panel' + (panel === 'dev' ? ' ui-panel--dev' : panel === 'lines' ? ' ui-panel--wide' : '')}>
          <div className="ui-panel__head">
            <span>{panel === 'alerts' ? 'Jelzések' : PANEL_KEYS.find((k) => k.panel === panel)?.title}</span>
            <button type="button" className="ui-panel__close" onClick={() => setPanel(null)} title="Bezárás">
              ✕
            </button>
          </div>
          <div className="ui-panel__body">
            {panel === 'lines' && <LinesPanel />}
            {panel === 'dev' && <DevTab onEditorOn={() => game.setActiveTool('select')} />}
            {panel === 'economy' && <FinancePanel />}
            {panel === 'contracts' && <ContractsPanel />}
            {panel === 'alerts' && <AlertsPanel onShow={showMap} />}
            {panel === 'game' && <GamePanel />}
          </div>
        </div>
      )}

      {/* Industry panel: the picked industry's stops */}
      {picked && !panel && (
        <div className="ui-panel">
          <div className="ui-panel__head">
            <span>Épület</span>
            <button type="button" className="ui-panel__close" onClick={() => selection.set(null)} title="Bezárás (Esc)">
              ✕
            </button>
          </div>
          <div className="ui-panel__body">
            <IndustryPanel anchor={picked} onLines={() => setPanel('lines')} />
          </div>
        </div>
      )}

      {/* Bottom: hint + tool dock */}
      <div className="ui-bottom" ref={bottomRef}>
        <Dock next={(!panel && task?.tool) || null} active={snap.activeTool} money={snap.money} quiet={panel === 'lines'} onPick={pickTool} />
      </div>

      {/* Help: keyboard shortcuts */}
      {help && (
        <div className="ui-help" onClick={() => setHelp(false)}>
          <div className="ui-help__card" onClick={(e) => e.stopPropagation()}>
            <div className="ui-panel__head">
              <span>Gyorsbillentyűk</span>
              <button type="button" className="ui-panel__close" onClick={() => setHelp(false)}>
                ✕
              </button>
            </div>
            <div className="ui-help__tut">
              <button
                type="button"
                onClick={() => {
                  setHelp(false);
                  setIntro(true);
                }}
              >
                📖 Hogyan működik a játék?
              </button>
            </div>
            <div className="ui-help__cols">
              <div>
                <h4>Eszközök</h4>
                {KEYS.filter((k) => guide.allows(k.tool)).map((k) => (
                  <div key={k.code} className="ui-help__row">
                    <kbd>{k.label}</kbd>
                    <span>
                      {TOOL_ICON[k.tool]} {TOOLS[k.tool].label}
                    </span>
                  </div>
                ))}
                <div className="ui-help__row">
                  <kbd>Q</kbd>
                  <span>Raktár forgatása · út: íves / derékszögű</span>
                </div>
                <div className="ui-help__row">
                  <kbd>Esc</kbd>
                  <span>Mégse / vissza a kijelöléshez</span>
                </div>
                <div className="ui-help__row">
                  <kbd>Shift</kbd>
                  <span>Út / sín: csak egyenesen</span>
                </div>
                <div className="ui-help__row">
                  <kbd>Ctrl+Z</kbd>
                  <span>Az utolsó út / sín visszavonása (1 percig)</span>
                </div>
                <div className="ui-help__row">
                  <kbd>V</kbd>
                  <span>+ kattintás egy bányára / fatelepre / gyárra: belépés. Csak azt adják, amit bent kiépítesz</span>
                </div>
              </div>
              <div>
                <h4>Játék</h4>
                <div className="ui-help__row">
                  <kbd>Szóköz</kbd>
                  <span>Szünet / folytatás</span>
                </div>
                <div className="ui-help__row">
                  <kbd>T</kbd>
                  <span>Gyorsítás be / ki</span>
                </div>
                {PANEL_KEYS.map((k) => (
                  <div key={k.code} className="ui-help__row">
                    <kbd>{k.label}</kbd>
                    <span>
                      {k.icon} {k.title}
                    </span>
                  </div>
                ))}
                <div className="ui-help__row">
                  <kbd>K</kbd>
                  <span>📊 Statisztika</span>
                </div>
                <div className="ui-help__row">
                  <kbd>H</kbd>
                  <span>Ez a súgó</span>
                </div>
                <h4>Kamera</h4>
                <div className="ui-help__row">
                  <kbd>W A S D</kbd>
                  <span>Mozgás (nyilakkal is)</span>
                </div>
                <div className="ui-help__row">
                  <kbd>Jobb húzás</kbd>
                  <span>Forgatás</span>
                </div>
                <div className="ui-help__row">
                  <kbd>Görgő</kbd>
                  <span>Közelítés</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Game over: bankrupt (BANKRUPT_MONTHS month-ends in a row below zero). */
function Bankrupt() {
  const save = useSave();
  return (
    <div className="ui-over">
      <div className="ui-over__box">
        <div className="ui-over__title">💸 Csőd</div>
        <p>
          A cég {BANKRUPT_MONTHS} egymást követő hónap végén mínuszban volt, ezért csődbe ment. A játéknak vége.
        </p>
        <button
          type="button"
          onClick={() => save.newGame()}
        >
          Új játék
        </button>
      </div>
    </div>
  );
}

/** The goal reached: the beta test's end (it goes on after). */
/** Once: the city's inside has opened. */
function TownOpened() {
  const { town } = useCity();
  const interiors = useInteriorStore();
  const map = useTerrainStore().getMap();
  useSyncExternalStore(town.subscribe, town.getVersion);
  const box = cityBounds(map);
  if (!town.founded || town.welcomed || !box) return null;
  return (
    <div className="ui-over">
      <div className="ui-over__box ui-over__box--goal">
        <div className="ui-over__title">🏙️ Megnyílt a város!</div>
        <p>
          Elérted a <b>{TOWN_OPENS.toLocaleString('hu-HU')} lakost</b>: innentől bent te építed az utcákat.
        </p>
        <div className="ui-over__figs">
          <span>🏠 A házak és az úti célok maguktól jelennek meg</span>
          <span>🛣️ Az utat te húzod közéjük, a tető színe mutatja, ki hova jár</span>
          <span>🚗 Ha dugóban állnak, nem nő tovább a város</span>
        </div>
        <p className="ui-over__note">Később a Kijelölés (V) eszközzel a városra kattintva jutsz be.</p>
        <button
          type="button"
          onClick={() => {
            town.welcome();
            interiors.open([box.x0, box.z0]);
          }}
        >
          Belépek a városba
        </button>{' '}
        <button type="button" className="is-quiet" onClick={() => town.welcome()}>
          Később
        </button>
      </div>
    </div>
  );
}

/** Buses, trams or the underground may be built from now on (the same inside: TownView). */
function RideNews() {
  const { town } = useCity();
  const interiors = useInteriorStore();
  const open = useSyncExternalStore((l) => interiors.subscribe(l), () => interiors.getSnapshot());
  useSyncExternalStore(town.subscribe, town.getVersion);
  const map = useTerrainStore().getMap();
  const box = cityBounds(map);
  if (open || !town.welcomed || !box) return null;
  return <RideOpened town={town} onEnter={() => interiors.open([box.x0, box.z0])} />;
}

function GoalReached({ half, onClose }: { half: boolean; onClose: () => void }) {
  const snap = useGameSnapshot();
  const { lines } = useTransportSnapshot();
  const start = Date.UTC(1970, 0, 1);
  const at = (half ? snap.halfAt : snap.goalAt) ?? snap.dateMs;
  const d = new Date(at);
  const months = (d.getUTCFullYear() - new Date(start).getUTCFullYear()) * 12 + d.getUTCMonth();
  const vehicles = lines.reduce((a, l) => a + l.vehicles, 0);
  return (
    <div className="ui-over">
      <div className="ui-over__box ui-over__box--goal">
        <div className="ui-over__title">{half ? '🎉 Félúton vagy!' : '🎉 Gratulálunk!'}</div>
        <p>
          A város elérte a <b>{(half ? HALF_POPULATION : GOAL_POPULATION).toLocaleString('hu-HU')} lakost</b>
          {half ? `. A cél ${GOAL_POPULATION.toLocaleString('hu-HU')}: innen már a bent épített busz, villamos és metró viszi tovább.` : ' — ez volt a bétateszt vége. Köszönjük, hogy kipróbáltad!'}
        </p>
        <div className="ui-over__figs">
          <span>📅 {formatDate(at)} ({Math.floor(months / 12)} év {months % 12} hónap)</span>
          <span>💰 Összes bevétel: {money(snap.totalIncome)}</span>
          <span>🏦 Egyenleg: {money(snap.money)}</span>
          <span>
            🚚 {lines.length} járat, {vehicles} jármű
          </span>
        </div>
        <p className="ui-over__note">{half ? 'Utat már csak keveset lehet venni: ha bent dugó van, tedd buszra az embereket.' : 'Írd meg, mi tetszett és mi nem! Ha szeretnéd, játszhatsz tovább.'}</p>
        <button type="button" onClick={onClose}>
          Tovább játszom
        </button>
      </div>
    </div>
  );
}

/** ☰: what is needed less often. */
function MoreMenu({ active, onStats, onGame, onHelp }: { active: boolean; onStats: () => void; onGame: () => void; onHelp: () => void }) {
  const [open, setOpen] = useState(false);
  const { muted } = useSoundSettings();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.code === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', away);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', away);
    };
  }, [open]);
  const item = (icon: string, text: string, key: string | null, run: () => void) => (
    <button
      type="button"
      className="ui-menu__btn"
      onClick={() => {
        setOpen(false);
        run();
      }}
    >
      <span aria-hidden>{icon}</span>
      <span>{text}</span>
      {key && <kbd>{key}</kbd>}
    </button>
  );
  return (
    <div className="ui-more" ref={box}>
      <button type="button" className={'ui-menu__btn' + (open || active ? ' is-active' : '')} onClick={() => setOpen((v) => !v)} aria-expanded={open} title="Mentés, beállítások, statisztika, hang, súgó" aria-label="Menü">
        <span aria-hidden>☰</span>
        <span className="ui-menu__label">Menü</span>
      </button>
      {open && (
        <div className="ui-card ui-more__list">
          {item('⚙️', 'Mentés és beállítások', 'M', onGame)}
          {item('📊', 'Statisztika', 'K', onStats)}
          {item(muted ? '🔇' : '🔊', muted ? 'Hang bekapcsolása' : 'Némítás', null, () => setSound({ muted: !muted }))}
          {item('❔', 'Súgó', 'H', onHelp)}
          <Feedback compact />
        </div>
      )}
    </div>
  );
}
