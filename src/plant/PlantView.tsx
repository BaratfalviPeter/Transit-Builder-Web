/**
 * PlantView — the inside of a power plant over the whole screen: the 3D hall
 * (PlantStage in its own Canvas; the map's Canvas rests meanwhile), the building
 * tools, and a card with the gauge: does it make what the city asks for, and what
 * holds it back. The rules: sim/plant.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import {
  CellType,
  PLANT_STEPS,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type PlantReport,
  type PlantSim,
  type Rot,
} from '../sim';
import { BURNER_LEVEL, FIRES, PARTS, STOKER, TOWER, coalWay, drawPipe, isDriver, isLine, partCorner, partProblem, partsCost, portShut, type Bottleneck, type Fire, type Part, type PartKind, type Placed } from '../sim/plant';
import { PLANT_LEVEL_MW, POWER_PRICE } from '../sim/production';
import { play } from '../audio/engine';
import { HallFrame, Steps, dragTo, money, useHallKeys, type HallCamera, type OnTile, type Tile } from '../factory/hallView';
import { useQuality } from '../render/quality';
import { Pin, type Pins } from '../ui/Pin';
import { COAL_AT, PlantStage, TOWN_AT, labelOver, partOn, worldAt } from './PlantStage';
import { Y_STEAM } from './models';
import { usePlantSound } from './usePlantSound';
import './plant.css';

type Tool = PartKind | 'remove' | null;
const TOOLS: PartKind[] = ['boiler', 'engine', 'turbine', 'generator', 'steam', 'thick', 'water', 'belt', 'tank', 'sofa', 'plant'];
const SHORT: Partial<Record<PartKind, string>> = { thick: 'Vastag cső', sofa: 'Pihenő' };
const mw = (n: number) => `${Math.round(n).toLocaleString('hu-HU')} MW`;

export function PlantView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  return open && map.cells[open[0]][open[1]] === CellType.PowerPlant ? <Hall key={open.join()} anchor={open} /> : null;
}

const VIEW: HallCamera = { target: new THREE.Vector3(0.7, 0.3, 0.7), from: new THREE.Vector3(0.3, 0.66, 0.78).normalize(), far: 33, wide: 1.75 };

// ---------------------------------------------------------------- the view

function Hall({ anchor }: { anchor: readonly [number, number] }) {
  const store = useInteriorStore();
  const prod = store.production;
  const terrain = useTerrainStore();
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const plant = prod.plant(anchor);
  const parts = useSyncExternalStore(plant.subscribe, plant.getParts);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new PlantStage(plant, eco), [plant, eco]);
  const [pins] = useState<Pins>(() => new Set());
  usePlantSound(plant);

  const [tool, setTool] = useState<Tool>(null);
  const [rot, setRot] = useState<Rot>(0);
  const [hover, setHover] = useState<Tile | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [path, setPath] = useState<Tile[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const map = terrain.getMap();
  const level = prod.industry(anchor).level;
  plant.setLevel(level);
  const stops = (map.stations ?? []).filter((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const coal = Math.floor(stops.reduce((a, s) => a + (prod.inboundStock(s.id).ore ?? 0), 0));
  const report = plant.report();
  const sel = parts.find((p) => p.id === picked) ?? null;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);

  // ------------------------------------------------------------ changing the layout
  const pay = (cost: number): boolean => {
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    if (cost > 0) game.spend(cost);
    else if (cost < 0) game.refund(-cost);
    return true;
  };
  /** Put `next` in place if there is money for it. */
  const apply = (next: readonly Part[], sound: 'build' | 'demolish' | 'clack' = 'build'): boolean => {
    if (!pay(partsCost(next) - partsCost(plant.parts))) return false;
    plant.set(next);
    play(sound, { gap: 0.06 });
    return true;
  };
  const undo = () => {
    const cost = plant.undoCost();
    if (cost === null || !pay(cost)) return;
    plant.undo();
    play('demolish', { gain: 0.5 });
  };
  const remove = (p: Part) => apply(plant.parts.filter((x) => x.id !== p.id), 'demolish');
  const turn = (p: Part) => {
    const all = plant.turned(p);
    if (!all) play('warn', { gap: 0.5 });
    else if (apply(all, 'clack')) setPicked(all[all.length - 1].id);
  };

  /** What the tool would build at the cursor, and why it can't. */
  const draft = ((): { ps: Placed[]; why: string | null; cost: number } | null => {
    if (!tool || tool === 'remove' || !(hover || path)) return null;
    let ps: Placed[];
    if (isLine(tool)) ps = drawPipe(plant.parts, tool, path ?? (hover ? [hover] : []));
    else {
      const at = hover ?? [0, 0], [x, z] = partCorner(tool, at[0], at[1], rot);
      ps = [{ kind: tool, x, z, rot }];
    }
    const cost = partsCost(plant.with(ps)) - partsCost(plant.parts);
    const why = ps.map((p) => partProblem(plant.parts, p, level)).find(Boolean) ?? (cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null);
    return { ps, why, cost };
  })();
  const draftKey = draft ? JSON.stringify([draft.ps, draft.why]) : '';
  useEffect(() => {
    const [ps, why] = draftKey ? (JSON.parse(draftKey) as [Placed[], string | null]) : [null, null];
    stage.setGhost(ps, !why);
  }, [stage, draftKey, parts]);
  const doomed = tool === 'remove' ? (parts.find((p) => p.id === over) ?? null) : null;
  useEffect(() => stage.setPick(doomed ?? sel, !!doomed), [stage, doomed, sel]);
  useEffect(() => stage.showGrid(tool !== null), [stage, tool]);
  useEffect(() => stage.setWanted(tool === 'remove' ? null : tool), [stage, tool, parts]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<OnTile<Part>>(() => {});
  /** Pulling lines down by dragging: this kind of them. */
  const wiping = useRef<PartKind | null>(null);
  pointer.current = (kind, tile, part) => {
    if (kind === 'move') {
      setHover((h) => (h && tile && h[0] === tile[0] && h[1] === tile[1] ? h : tile));
      setOver(part?.id ?? null);
      if (path && tile && tool && tool !== 'remove') {
        const next = dragTo(path, tile, (x, z) => !partProblem(plant.parts, { kind: tool, x, z, rot: 0 }, level));
        if (next !== path) setPath(next);
      }
      if (part && wiping.current === part.kind) remove(part);
      return;
    }
    if (kind === 'down') {
      if (tool === 'remove') {
        if (!part) return;
        wiping.current = isLine(part.kind) ? part.kind : null;
        remove(part);
      } else if (tile && tool && isLine(tool) && !partProblem(plant.parts, { kind: tool, x: tile[0], z: tile[1], rot: 0 }, level)) setPath([tile]);
      return;
    }
    if (!tool) setPicked(part?.id ?? null);
    else if (tool !== 'remove' && !isLine(tool)) {
      if (draft && !draft.why) apply(plant.with(draft.ps));
      else play('warn', { gap: 0.5 });
    }
  };
  const release = useRef(() => {});
  release.current = () => {
    wiping.current = null;
    if (!path || !tool || tool === 'remove' || !isLine(tool)) return;
    setPath(null);
    apply(plant.with(drawPipe(plant.parts, tool, path)), 'clack');
  };
  useEffect(() => {
    const up = () => release.current();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  const onTile = useCallback<OnTile<Part>>((k, t, p) => pointer.current(k, t, p), []);

  const seek = useCallback((ray: THREE.Ray) => partOn(ray, plant.parts), [plant]);
  const onFrame = (dt: number, speed: number, u: number) => stage.frame(dt, speed, u, { coal: stops.reduce((a, s) => a + (prod.inboundStock(s.id).ore ?? 0), 0), report: plant.report() });

  // ------------------------------------------------------------ keys
  const pick = (t: Tool) => {
    setPath(null);
    setPicked(null);
    setTool((was) => (was === t ? null : t));
  };
  const back = () => {
    if (path) setPath(null);
    else if (tool) setTool(null);
    else if (sel) setPicked(null);
    else close();
  };
  const rotate = () => (sel && !tool ? turn(sel) : setRot(((rot + 1) % 4) as Rot));
  const keys = useHallKeys({
    undo,
    back,
    turn: rotate,
    clear: () => pick('remove'),
    select: () => pick(null),
    removePicked: () => sel && remove(sel),
    tool: (n) => level >= (PARTS[TOOLS[n]].level ?? 1) && pick(TOOLS[n]),
  });

  /** What the round needs next (while it isn't closed): the tool to take. */
  const next: Tool = report.step === 0 ? 'boiler' : report.step === 1 ? (parts.some((p) => isDriver(p.kind)) ? 'steam' : 'engine') : report.step === 2 ? 'generator' : report.step === 3 ? 'water' : null;
  const spot = report.spot ? report.spot.join() : '';
  const spotAt = useMemo(() => {
    const [x, z] = spot.split(',').map(Number);
    return worldAt(x || 0, z || 0, 2.75);
  }, [spot]);
  const selAt = useMemo(() => (sel ? labelOver(sel) : null), [sel]);

  const tight = draft && !draft.why && draft.ps.length === 1 ? portShut(plant.parts, draft.ps[0]) : null;
  const hint = draft?.why
    ? `⛔ ${draft.why}`
    : tight
      ? `⚠️ ${tight}: hagyj ki egy mezőt a nyílnál · Q: forgatás`
    : tool === 'remove'
      ? 'Bontás: kattints arra, ami nem kell (csöveknél húzhatod is). A teljes árát visszakapod.'
      : tool
        ? `${PARTS[tool].hint.replace(/\.$/, '')}${isLine(tool) || tool === 'plant' ? '' : ' · Q: forgatás'}${draft && draft.cost ? ` · ${draft.cost > 0 ? money(draft.cost) : `visszajár ${money(-draft.cost)}`}` : ''} · Esc: vége`
        : 'Húzás: mozgás · jobb húzás: forgatás · görgő: zoom · kattints egy gépre: mit csinál éppen';

  return (
    <HallFrame
      title="⚡ Az erőmű belseje"
      level={level}
      levelTitle="Az erőmű szintje: azzal nő, hogy sok áramot ad a városnak"
      leaving={leaving}
      close={close}
      scene={{ stage, view: VIEW, onFrame, pins, keys, building: tool !== null, seek: !tool || tool === 'remove' ? seek : null, onTile, height: tool === 'steam' || tool === 'thick' ? Y_STEAM : undefined }}
      labels={
        <>
          {!(report.spot && !tool && !sel && report.spot[0] + report.spot[1] < 11) && (
            <Pin pins={pins} at={COAL_AT} className={report.state === 'nocoal' ? 'is-bad' : ''}>
              ⚫ {coal} szén vár{report.days !== null && report.days < 90 ? ` · kb. ${Math.round(report.days)} napra elég` : ''}
            </Pin>
          )}
          <Pin pins={pins} at={TOWN_AT} className={report.need > 0 && report.mw < report.need * 0.8 ? 'is-bad' : ''}>
            🏙️ {report.need > 0 && report.mw >= 1 ? `a város ${Math.min(100, Math.round((report.mw / report.need) * 100))}%-a kap áramot` : 'innen még nem kap áramot a város'}
          </Pin>
          {report.spot && !tool && !sel && (
            <Pin pins={pins} at={spotAt} className="is-bad">
              ⚠️ {report.why}
            </Pin>
          )}
          {sel && selAt && <PartCard key={sel.id} pins={pins} at={selAt} plant={plant} part={sel} onTurn={() => turn(sel)} onRemove={() => remove(sel)} />}
        </>
      }
      hint={hint}
      bad={!!(draft?.why || tight)}
      tools={TOOLS.map((k, i) => {
        const d = PARTS[k], locked = level < (d.level ?? 1);
        return {
          key: k,
          icon: isLine(k) && k !== 'belt' ? <i className={`pw-pipe is-${k}`} /> : d.icon,
          name: SHORT[k] ?? d.label,
          title: `${d.label}${i < 9 ? ` (${i + 1})` : ''}: ${d.hint}`,
          cost: locked ? `${d.level}. szinttől` : `$${d.cost}${isLine(k) ? ' / mező' : ''}`,
          locked,
          mark: tool === k ? 'on' : next === k ? 'next' : null,
          pick: () => pick(k),
        };
      })}
      rot={rot}
      onTurn={rotate}
      onUndo={plant.undoCost() === null ? null : undo}
      removing={tool === 'remove'}
      onRemove={() => pick('remove')}
    >
      <Report
        r={report}
        plant={plant}
        level={level}
        hasStops={stops.length > 0}
        onHire={(n) => (n < 0 || pay(STOKER.cost)) && plant.hire(n)}
        onTower={() => pay(TOWER.cost) && (plant.buildTower(), play('build'))}
        canPay={(n) => game.canAfford(n)}
      />
    </HallFrame>
  );
}

// ---------------------------------------------------------------- cards

const STATE = { work: '🟢 dolgozik', wait: '🟡 vár', broken: '🔴 nincs bekötve' };

function PartCard({ pins, at, plant, part, onTurn, onRemove }: { pins: Pins; at: THREE.Vector3; plant: PlantSim; part: Part; onTurn: () => void; onRemove: () => void }) {
  const d = PARTS[part.kind], line = isLine(part.kind), machine = !line && part.kind !== 'sofa' && part.kind !== 'plant';
  const u = plant.unit(part);
  let more = '';
  if (part.kind === 'boiler' && u.state !== 'broken') {
    const f = plant.fed(part.id);
    more = ` · ${Math.round(f.now * 30)} szenet kap havonta, ${Math.round(f.most * 30)}-at bírna · ${coalWay(part)} mezőre a széntől`;
  } else if (isDriver(part.kind) && u.state !== 'broken') more = ` · itt legfeljebb ${mw(plant.best(part.id))}`;
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        {d.icon} {d.label}
      </b>
      <small>{machine ? `${STATE[u.state]}${u.why ? `${u.state === 'broken' ? ':' : ' –'} ${u.why}` : ''}${more}` : d.hint}</small>
      <span className="fv-pin__row">
        {!line && part.kind !== 'plant' && (
          <button type="button" onClick={onTurn}>
            🔄 Forgatás
          </button>
        )}
        <button type="button" onClick={onRemove}>
          🧹 Bontás (+${d.cost})
        </button>
      </span>
    </Pin>
  );
}

const STEPS = [
  ['Kazán', 'Tegyél le egy 🔥 kazánt a szénkupac közelébe. Hátul kéri a vizet, elöl adja a gőzt.'],
  ['Gőzgép és gőzcső', 'Kell egy ⚙️ gőzgép, és a kazán elejétől húzz hozzá narancssárga gőzcsövet.'],
  ['Generátor', 'A gőzgép tengelyéhez (a sárga nyílnál) tedd oda a ⚡ generátort, egy vonalba vele.'],
  ['Vízcső', 'A gép oldalától (kék nyíl) vidd vissza a kék vízcsövet a kazán hátuljához: így zárul be a kör.'],
  ['Fűtők', 'Vegyél fel 👷 fűtőket, ők lapátolják a szenet. Egy kazánhoz 2–3 kell.'],
] as const;
const PERKS = [
  [3, '🌀 turbina, vastag gőzcső'],
  [4, '🪨 szénszalag, 🗼 hűtőtorony'],
  [5, '🔥 új égők (a kazánok +25%)'],
] as const;
const TIP: Record<Bottleneck, string> = {
  coal: 'Nincs elég szén: küldj több járatot a bányából.',
  stoker: 'A kazán többet bírna, de lassan etetik: vegyél fel még egy fűtőt, vagy tedd közelebb a szénhez.',
  boiler: 'Kevés a gőz: tegyél mellé még egy kazánt.',
  pipe: 'Van gőz, de nem fér át a csövön: húzz mellé másikat, vagy cseréld vastagra.',
  engine: 'Van gőz, de a gép nem bír többet: kell még egy gép generátorral (vagy turbina).',
};

/** The big gauge once more: dark, green, red. */
function Gauge({ p }: { p: number }) {
  const at = (u: number, r: number) => {
    const a = Math.PI * (1 - u);
    return `${50 + Math.cos(a) * r} ${50 - Math.sin(a) * r}`;
  };
  const arc = (a: number, b: number) => `M ${at(a, 40)} A 40 40 0 0 1 ${at(b, 40)}`;
  return (
    <svg viewBox="0 0 100 58" className="pw-gauge" role="img" aria-label="Gőznyomás">
      <path d={arc(0.01, 0.32)} stroke="#8793a5" />
      <path d={arc(0.35, 0.72)} stroke="#62d98a" />
      <path d={arc(0.75, 0.99)} stroke="#ff7a5c" />
      <g style={{ transform: `rotate(${p * 180}deg)` }}>
        <line x1="54" y1="50" x2="18" y2="50" />
      </g>
      <circle cx="50" cy="50" r="5" />
    </svg>
  );
}

interface ReportProps {
  r: PlantReport;
  plant: PlantSim;
  level: number;
  hasStops: boolean;
  onHire: (n: number) => void;
  onTower: () => void;
  canPay: (n: number) => boolean;
}
function Report({ r, plant, level, hasStops, onHire, onTower, canPay }: ReportProps) {
  const [open, setOpen] = useState(true);
  const ready = r.step >= PLANT_STEPS;
  const next = PERKS.find(([l]) => l > level);
  const top = Math.max(r.need, r.cap, 1);
  const people = (
    <div className="pw-row">
      <span title={`${STOKER.cost} $ felvenni, ${STOKER.wage} $ / hó a bére`}>
        👷 {plant.stokers} fűtő {plant.wages() > 0 && <i>· {money(plant.wages())} / hó</i>}
      </span>
      <span className="pw-btns">
        <button type="button" disabled={plant.stokers < 1} onClick={() => onHire(-1)} title="Egy fűtő elbocsátása">
          −
        </button>
        <button type="button" disabled={!canPay(STOKER.cost)} className={r.step === 4 ? 'is-next' : ''} onClick={() => onHire(1)} title={`Egy fűtő felvétele: ${money(STOKER.cost)}`}>
          + {money(STOKER.cost)}
        </button>
      </span>
    </div>
  );
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{ready ? 'Hogy megy az erőmű?' : 'Rakd össze az erőművet!'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && !ready && (
        <>
          <p className="fv-dim">Szén → gőz → áram, a víz pedig visszamegy a kazánba. Amíg a kör nincs kész, a városnak nincs árama.</p>
          <Steps steps={STEPS} at={r.step} />
          {people}
        </>
      )}
      {open && ready && (
        <>
          <div className="pw-now">
            <Gauge p={r.pressure} />
            <div>
              <span>Termelsz</span>
              <b className={r.state === 'ok' ? '' : 'is-bad'}>{mw(r.mw)}</b>
              <span>A város kér</span>
              <b>{mw(r.need)}</b>
            </div>
          </div>
          <div className="fv-cap" title="Ennyit tudna most ez az erőmű, ha a város ennyit kérne">
            <span>Legfeljebb</span>
            <b>{mw(r.cap)}</b>
            <div>
              <i style={{ width: `${(r.cap / top) * 100}%` }} className={r.cap < r.need ? 'is-slow' : ''} />
            </div>
          </div>
          {r.tank !== null && (
            <div className="fv-cap" title="Ami gőz fölösleges, ide kerül; hidegben ebből pótol">
              <span>🛢️ Gőztartály</span>
              <b>{Math.round(r.tank * 100)}%</b>
              <div>
                <i style={{ width: `${r.tank * 100}%`, background: '#ffb35c' }} />
              </div>
            </div>
          )}
          {(hasStops || r.state !== 'nocoal') && <Advice r={r} />}
          <div className="fv-sum pw-sum">
            <span title="Ennyi áramot ad egész hónapban, ha havonta 1 szenet kap">1 szén = {Math.round(r.perCoal)} MW</span>
            <span>⚫ {Math.round(r.coal)} szén / hó</span>
            <span title={`A város ${POWER_PRICE.toLocaleString('hu-HU')} $-t fizet egy MW-ért havonta`}>💵 +{money(Math.min(r.mw, r.need) * POWER_PRICE)} / hó</span>
          </div>
          {people}
          <div className="pw-row">
            <span>Fűtés</span>
            <span className="pw-btns">
              {(Object.keys(FIRES) as Fire[]).map((f) => (
                <button key={f} type="button" className={plant.fire === f ? 'is-on' : ''} title={FIRES[f].hint} onClick={() => plant.setFire(f)}>
                  {FIRES[f].label}
                </button>
              ))}
            </span>
          </div>
          {level >= TOWER.level && (
            <div className="pw-row">
              <span title={`A turbinák ${Math.round((TOWER.gain - 1) * 100)}%-kal több áramot adnak`}>🗼 Hűtőtorony</span>
              {plant.tower ? (
                <i>kész (+{Math.round((TOWER.gain - 1) * 100)}%)</i>
              ) : (
                <span className="pw-btns">
                  <button type="button" disabled={!canPay(TOWER.cost)} onClick={onTower}>
                    + {money(TOWER.cost)}
                  </button>
                </span>
              )}
            </div>
          )}
        </>
      )}
      {open && (
        <>
          {!hasStops && <p className="fv-tip is-bad">⚠️ Az erőműnek nincs megállója: építs rakodót vagy vasútállomást az oldalára, és hozz szenet a bányából.</p>}
          {next && (
            <p className="fv-dim">
              {next[0]}. szinttől: {next[1]}. Szintlépéshez néhány hónapig átlag {mw(PLANT_LEVEL_MW[level])} áramot adj.
            </p>
          )}
          {level >= BURNER_LEVEL && <p className="fv-dim">🔥 Új égők: a kazánok 25%-kal többet bírnak.</p>}
        </>
      )}
    </div>
  );
}

function Advice({ r }: { r: PlantReport }) {
  if (r.state === 'nocoal') return <p className="fv-tip is-bad">⚠️ {TIP.coal}</p>;
  if (r.valve && r.slow) return <p className="fv-tip is-bad">💨 Fúj a szelep! {TIP[r.slow]}</p>;
  if (r.state === 'short') return <p className="fv-tip is-bad">⚠️ Kevés az áram. {r.slow && TIP[r.slow]}</p>;
  if (r.winterNeed > r.cap && r.tank === null) return <p className="fv-tip">❄️ Télen a város kb. {mw(r.winterNeed)}-ot kér majd: ez kevés lesz. {r.slow && TIP[r.slow]}</p>;
  if (r.outgrown !== null) return <p className="fv-tip">📈 A város nő: kb. {Math.max(1, Math.round(r.outgrown))} hónap múlva kevés lesz ez az erőmű.</p>;
  if (r.mw < 1) return null;
  return <p className="fv-tip">✅ Jól megy, a város megkapja, amit kér.</p>;
}
