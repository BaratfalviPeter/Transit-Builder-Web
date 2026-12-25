/**
 * RefineryView — the inside of a refinery over the whole screen: the 3D hall
 * (RefineryStage in its own Canvas; the map's Canvas rests meanwhile), the
 * building tools, and a card: what 100 oil turn into, how good the petrol is, and
 * what burns on the flare. The rules: sim/refinery.ts.
 *
 * There is one tool for pipes: what runs in one comes from where it is begun (a
 * coloured arrow, or a pipe that is there already).
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import {
  INBOUND_CAPACITY,
  ITEMS,
  OIL_DEPOT_CAPACITY,
  REFINERY_STEPS,
  STUFF_NAME,
  isRefinery,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type RefineryReport,
  type RefinerySim,
  type Rot,
  type Station,
} from '../sim';
import {
  BURNER_LEVEL,
  CUTS,
  FLOOR_COST,
  GRADES,
  MIN_FLOORS,
  PARTS,
  PIPE_COST,
  REFINERY_LEVEL_FUEL,
  TAP_COST,
  cutOf,
  drawPipe,
  isPipe,
  openings,
  partCorner,
  partProblem,
  partsCost,
  portShut,
  stuffAt,
  yieldOf,
  type Cut,
  type Grade,
  type Part,
  type PartKind,
  type Placed,
  type Stuff,
  type UnitKind,
} from '../sim/refinery';
import { play } from '../audio/engine';
import { HallFrame, Steps, dragTo, money, useHallKeys, type HallCamera, type OnTile, type Tile } from '../factory/hallView';
import { useQuality } from '../render/quality';
import { Pin, type Pins } from '../ui/Pin';
import { FLARE_AT, OIL_AT, RefineryStage, floorAt, labelOver, nextFloorAt, openingOn, partOn, worldAt } from './RefineryStage';
import { PAINT, Y } from './models';
import { useRefinerySound } from './useRefinerySound';
import '../plant/plant.css';
import './refinery.css';

type Tool = UnitKind | 'floor' | 'tap' | 'pipe' | 'remove' | null;
const TOOLS = ['furnace', 'tower', 'floor', 'tap', 'tank', 'pipe', 'mixer', 'cracker', 'lab', 'sofa', 'plant'] as const;
const EXTRA = {
  floor: { label: 'Emelet', icon: '🧱', cost: FLOOR_COST, hint: 'Kattints a toronyra: egy emelettel magasabb lesz, és több benzin jön ugyanannyi olajból' },
  tap: { label: 'Csap', icon: '🚰', cost: TAP_COST, hint: 'Kattints a torony egyik emeletére: onnan engedi ki, ami ott gyűlik' },
  pipe: { label: 'Cső', icon: <i className="rf-pipe" />, cost: PIPE_COST, hint: 'Egy színes nyíltól húzd odáig, ahová menjen. Az azonos színűek kötődnek össze' },
};
const SHORT: Partial<Record<UnitKind, string>> = { tower: 'Torony', sofa: 'Pihenő' };
const isUnit = (t: Tool): t is UnitKind => !!t && t in PARTS;
const pct = (n: number) => `${Math.round(n * 100)}%`;

export function RefineryView() {
  const { open } = useInteriorSnapshot();
  const { stations } = useTerrainStore().getMap();
  const st = open && stations?.find((s) => isRefinery(s) && s.anchor[0] === open[0] && s.anchor[1] === open[1]);
  return st ? <Hall key={st.id} st={st} /> : null;
}

const VIEW: HallCamera = { target: new THREE.Vector3(0.8, 1.5, 0), from: new THREE.Vector3(0.3, 0.56, 0.78).normalize(), far: 35, wide: 1.75 };

// ---------------------------------------------------------------- the view

function Hall({ st }: { st: Station }) {
  const store = useInteriorStore();
  const prod = store.production;
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const plant = prod.refine(st.id);
  const parts = useSyncExternalStore(plant.subscribe, plant.getParts);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new RefineryStage(plant, eco), [plant, eco]);
  const [pins] = useState<Pins>(() => new Set());
  useRefinerySound(plant);

  const [tool, setTool] = useState<Tool>(null);
  const [rot, setRot] = useState<Rot>(0);
  const [hover, setHover] = useState<Tile | null>(null);
  const [over, setOver] = useState<number | null>(null);
  /** What a pipe begun here would carry. */
  const [stuff, setStuff] = useState<Stuff | null>(null);
  /** The floor of the tower the pointer is on. */
  const [floor, setFloor] = useState<number | null>(null);
  const [path, setPath] = useState<Tile[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const level = plant.getLevel();
  const oil = Math.floor(prod.inboundStock(st.id).oil ?? 0), fuel = Math.floor(prod.stationStock(st.id).fuel ?? 0);
  const report = plant.report();
  const sel = parts.find((p) => p.id === picked) ?? null;
  const tower = plant.tower;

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
  const grow = () => {
    if (plant.floorProblem()) play('warn', { gap: 0.5 });
    else apply(plant.withFloor());
  };
  const tap = (cut: Cut, on = true) => apply(plant.withTap(cut, on), 'clack');

  /** What the tool would build at the cursor, and why it can't. */
  const draft = ((): { ps: Placed[]; why: string | null; cost: number } | null => {
    if (tool === 'pipe') {
      if (!stuff || !(path || hover)) return null;
      const ps = drawPipe(plant.parts, stuff, path ?? [hover as Tile]);
      const cost = partsCost(plant.with(ps)) - partsCost(plant.parts);
      return { ps, cost, why: path && cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null };
    }
    if (!isUnit(tool) || !hover) return null;
    const [x, z] = partCorner(tool, hover[0], hover[1], rot);
    const p: Placed = { kind: tool, x, z, rot, ...(tool === 'tower' ? { floors: 1, taps: [] } : {}) };
    const cost = partsCost(plant.with([p])) - partsCost(plant.parts);
    return { ps: [p], cost, why: partProblem(plant.parts, p, level) ?? (cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null) };
  })();
  const shown = draft && (tool !== 'pipe' || path) ? draft : null;
  const draftKey = shown ? JSON.stringify([shown.ps, shown.why]) : '';
  useEffect(() => {
    const [ps, why] = draftKey ? (JSON.parse(draftKey) as [Placed[], string | null]) : [null, null];
    stage.setGhost(ps, !why);
  }, [stage, draftKey, parts]);
  const doomed = tool === 'remove' ? (parts.find((p) => p.id === over) ?? null) : null;
  useEffect(() => stage.setPick(doomed ?? sel, !!doomed), [stage, doomed, sel]);
  useEffect(() => stage.showGrid(tool !== null), [stage, tool]);
  useEffect(() => stage.setWanted(tool === 'pipe', path ? stuff : null), [stage, tool, path, stuff, parts]);
  /** What lets itself out at the floor under the pointer. */
  const tapHere = tool === 'tap' && tower && floor !== null ? cutOf(floor, tower.floors ?? 1) : null;
  const noFloor = tool === 'floor' ? (plant.floorProblem() ?? (game.canAfford(FLOOR_COST) ? null : 'Nincs rá elég pénz')) : null;
  useEffect(() => stage.setPlan(tool === 'floor' ? 'floor' : tapHere, !noFloor), [stage, tool, tapHere, noFloor, parts]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<OnTile<Part>>(() => {});
  /** How high the pointer met what it is on. */
  const met = useRef(0);
  /** Pulling pipes down by dragging: this kind of them. */
  const wiping = useRef<PartKind | null>(null);
  pointer.current = (kind, tile, part) => {
    if (kind === 'move') {
      setHover((h) => (h && tile && h[0] === tile[0] && h[1] === tile[1] ? h : tile));
      setOver(part?.id ?? null);
      setFloor(part?.kind === 'tower' ? floorAt(met.current, part.floors ?? 1) : null);
      if (tool === 'pipe') {
        if (path && stuff && tile) {
          const next = dragTo(path, tile, (x, z) => !partProblem(plant.parts, { kind: stuff, x, z, rot: 0 }, level));
          if (next !== path) setPath(next);
        } else if (!path) setStuff(part && isPipe(part.kind) ? part.kind : tile ? stuffAt(plant.parts, ...tile) : null);
      }
      if (part && wiping.current === part.kind) remove(part);
      return;
    }
    if (kind === 'down') {
      if (tool === 'remove') {
        if (!part) return;
        wiping.current = isPipe(part.kind) ? part.kind : null;
        remove(part);
      } else if (tool === 'pipe') {
        const from = part && isPipe(part.kind) ? part.kind : tile ? stuffAt(plant.parts, ...tile) : null;
        setStuff(from);
        if (from && tile) setPath([tile]);
        else play('warn', { gap: 0.5 });
      }
      return;
    }
    if (!tool) setPicked(part?.id ?? null);
    else if (tool === 'floor') grow();
    else if (tool === 'tap') {
      if (tapHere && !tower?.taps?.includes(tapHere)) tap(tapHere);
      else play('warn', { gap: 0.5 });
    } else if (isUnit(tool)) {
      if (draft && !draft.why) apply(plant.with(draft.ps));
      else play('warn', { gap: 0.5 });
    }
  };
  const release = useRef(() => {});
  release.current = () => {
    wiping.current = null;
    if (!path || !stuff) return;
    setPath(null);
    // (A click on an arrow lays one tile, one on a pipe nothing.)
    if (path.length > 1 || !plant.parts.some((p) => p.kind === stuff && p.x === path[0][0] && p.z === path[0][1])) apply(plant.with(drawPipe(plant.parts, stuff, path)), 'clack');
  };
  useEffect(() => {
    const up = () => release.current();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  const onTile = useCallback<OnTile<Part>>((k, t, p) => pointer.current(k, t, p), []);

  /** What the pointer is on: with a pipe in hand the open ends' arrows and the pipes, else the machines too. */
  const seek = useMemo(() => {
    if (path || isUnit(tool)) return null;
    return (ray: THREE.Ray): Part | null => {
      if (tool === 'pipe') {
        const o = openingOn(ray, openings(plant.parts));
        if (o) return { id: -1, kind: o.stuff, x: o.at[0], z: o.at[1], rot: 0 };
      }
      const hit = partOn(ray, tool === 'pipe' ? plant.parts.filter((p) => isPipe(p.kind)) : tool === 'floor' || tool === 'tap' ? plant.parts.filter((p) => p.kind === 'tower') : plant.parts);
      met.current = hit?.y ?? 0;
      return hit?.part ?? null;
    };
  }, [plant, tool, path]);
  const onFrame = (dt: number, speed: number, u: number) => stage.frame(dt, speed, u, Math.min(1, (prod.inboundStock(st.id).oil ?? 0) / INBOUND_CAPACITY));

  // ------------------------------------------------------------ keys
  const pick = (t: Tool) => {
    setPath(null);
    setStuff(null);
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
  const locked = (t: (typeof TOOLS)[number]) => (isUnit(t) && level < (PARTS[t].level ?? 1) ? (PARTS[t].level as number) : 0);
  const keys = useHallKeys({
    undo,
    back,
    turn: rotate,
    clear: () => pick('remove'),
    select: () => pick(null),
    removePicked: () => sel && remove(sel),
    tool: (n) => !locked(TOOLS[n]) && pick(TOOLS[n]),
  });

  /** The tool to take next, while it isn't ready. */
  const next = ((): Tool => {
    if (report.step >= REFINERY_STEPS) return null;
    if (!parts.some((p) => p.kind === 'furnace')) return 'furnace';
    if (report.step === 0) return 'pipe';
    if (!tower) return 'tower';
    if ((tower.floors ?? 1) < MIN_FLOORS) return 'floor';
    if (report.step === 1) return 'pipe';
    if (!tower.taps?.includes('petrol')) return 'tap';
    return parts.some((p) => p.kind === 'tank') ? 'pipe' : 'tank';
  })();
  const spot = report.spot ? report.spot.join() : '';
  const spotAt = useMemo(() => {
    const [x, z] = spot.split(',').map(Number);
    return worldAt(x || 0, z || 0, 3.1);
  }, [spot]);
  const selAt = useMemo(() => (sel ? labelOver(sel) : null), [sel]);
  const topAt = useMemo(() => (tower ? nextFloorAt(tower) : null), [tower]);
  const fullTank = report.over ? (parts.find((p) => p.kind === 'tank' && plant.tank(p.id)?.stuff === report.over) ?? null) : null;
  const fullAt = useMemo(() => (fullTank ? labelOver(fullTank) : null), [fullTank]);

  const tight = isUnit(tool) && draft && !draft.why ? portShut(plant.parts, draft.ps[0]) : null;
  const say = ((): string => {
    if (draft?.why) return `⛔ ${draft.why}`;
    if (tight) return `⚠️ ${tight}: hagyj ki egy mezőt a nyilaknál · Q: forgatás`;
    if (tool === 'remove') return 'Bontás: kattints arra, ami nem kell (csöveknél húzhatod is). A teljes árát visszakapod.';
    if (tool === 'floor') return noFloor ? `⛔ ${noFloor}` : `${EXTRA.floor.hint} · ${money(FLOOR_COST)} · Esc: vége`;
    if (tool === 'tap') {
      if (!tower) return '⛔ Előbb tedd le a tornyot';
      if (!tapHere) return `${EXTRA.tap.hint} · ${money(TAP_COST)}`;
      return tower.taps?.includes(tapHere) ? `Itt ${STUFF_NAME[tapHere]} gyűlik: ennek már van csapja` : `Itt ${STUFF_NAME[tapHere]} gyűlik · kattints: csap ${money(TAP_COST)}`;
    }
    if (tool === 'pipe') {
      if (path && draft) return `Ebben ${STUFF_NAME[stuff as Stuff]} megy · ${money(draft.cost)} · engedd el ott, ahová menjen`;
      return stuff ? `Innen ${STUFF_NAME[stuff]} indul: nyomd le és húzd oda, ahová menjen` : `${EXTRA.pipe.hint} · ${money(PIPE_COST)} / mező · Esc: vége`;
    }
    if (tool) return `${PARTS[tool].hint.replace(/\.$/, '')}${tool === 'plant' ? '' : ' · Q: forgatás'}${draft?.cost ? ` · ${money(draft.cost)}` : ''} · Esc: vége`;
    return 'Húzás: mozgás · jobb húzás: forgatás · görgő: zoom · kattints egy gépre: mit csinál éppen';
  })();
  const now = tower?.floors ?? 1, gain = (n: number) => `${Math.round(yieldOf(n, parts.some((p) => p.kind === 'lab')).petrol * 100)}%`;

  return (
    <HallFrame
      title="🗼 A finomító belseje"
      level={level}
      levelTitle="A finomító szintje: azzal nő, hogy sok benzint visznek el innen"
      leaving={leaving}
      close={close}
      scene={{ stage, view: VIEW, onFrame, pins, keys, building: tool !== null, seek, onTile, height: path && stuff ? Y[stuff] : undefined }}
      labels={
        <>
          <Pin pins={pins} at={OIL_AT} className={report.state === 'nooil' ? 'is-bad' : ''}>
            🛢️ {oil} olaj vár
          </Pin>
          {report.step >= REFINERY_STEPS && report.waste > 0.01 && (
            <Pin pins={pins} at={FLARE_AT} className={report.waste > 0.25 ? 'is-bad' : ''}>
              🔥 Kárba megy: {pct(report.waste)}
            </Pin>
          )}
          {fullAt && report.over && !tool && !sel && (
            <Pin pins={pins} at={fullAt} className="is-bad">
              Megtelt a {STUFF_NAME[report.over]}!
            </Pin>
          )}
          {tool === 'floor' && topAt && !noFloor && (
            <Pin pins={pins} at={topAt}>
              {now + 1}. emelet: {now + 1 > MIN_FLOORS ? `${gain(now)} → ${gain(now + 1)} benzin` : now + 1 === MIN_FLOORS ? 'innentől működik' : `még ${MIN_FLOORS - now - 1} kell utána`}
            </Pin>
          )}
          {report.spot && !tool && !sel && (
            <Pin pins={pins} at={spotAt} className="is-bad">
              ⚠️ {report.why}
            </Pin>
          )}
          {sel && selAt && <PartCard key={sel.id} pins={pins} at={selAt} plant={plant} part={sel} onTurn={() => turn(sel)} onRemove={() => remove(sel)} onFloor={grow} onTap={tap} />}
        </>
      }
      hint={say}
      bad={!!(draft?.why || tight || noFloor)}
      tools={TOOLS.map((k, i) => {
        const d = isUnit(k) ? PARTS[k] : EXTRA[k], shut = locked(k);
        return {
          key: k,
          icon: d.icon,
          name: (isUnit(k) && SHORT[k]) || d.label,
          title: `${d.label}${i < 9 ? ` (${i + 1})` : ''}: ${d.hint}`,
          cost: shut ? `${shut}. szinttől` : `$${d.cost}${k === 'pipe' ? ' / mező' : ''}`,
          locked: !!shut,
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
      <Report r={report} plant={plant} level={level} oil={oil} fuel={fuel} at={next} />
    </HallFrame>
  );
}

// ---------------------------------------------------------------- cards

interface CardProps {
  pins: Pins;
  at: THREE.Vector3;
  plant: RefinerySim;
  part: Part;
  onTurn: () => void;
  onRemove: () => void;
  onFloor: () => void;
  onTap: (cut: Cut, on: boolean) => void;
}
function PartCard({ pins, at, plant, part, onTurn, onRemove, onFloor, onTap }: CardProps) {
  const d = PARTS[part.kind], u = plant.unit(part), tank = part.kind === 'tank' ? plant.tank(part.id) : null;
  const machine = !isPipe(part.kind) && part.kind !== 'sofa' && part.kind !== 'plant' && part.kind !== 'lab';
  const more = tank ? ` · ${STUFF_NAME[tank.stuff]}, ${pct(tank.full)}` : part.kind === 'tower' ? ` · ${part.floors} emelet` : '';
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        {d.icon} {d.label}
      </b>
      <small>{machine ? `${u.works ? '🟢 működik' : '🔴 nincs bekötve'}${more}${u.why ? ` – ${u.why}` : ''}` : d.hint}</small>
      {part.kind === 'tower' && (
        <span className="fv-pin__row">
          <button type="button" disabled={!!plant.floorProblem()} title={plant.floorProblem() ?? ''} onClick={onFloor}>
            🧱 + Emelet ({money(FLOOR_COST)})
          </button>
        </span>
      )}
      {part.kind === 'tower' && (
        <span className="fv-pin__row">
          {CUTS.map((c) => {
            const on = !!part.taps?.includes(c);
            return (
              <button key={c} type="button" title={on ? `Csap levétele (+${money(TAP_COST)})` : `Csap: ${money(TAP_COST)}`} onClick={() => onTap(c, !on)}>
                <i className="rf-dot" style={{ background: PAINT[c] }} />
                {STUFF_NAME[c]} {on ? '✓' : '+'}
              </button>
            );
          })}
        </span>
      )}
      <span className="fv-pin__row">
        {!isPipe(part.kind) && part.kind !== 'plant' && (
          <button type="button" onClick={onTurn}>
            🔄 Forgatás
          </button>
        )}
        <button type="button" onClick={onRemove}>
          🧹 Bontás (+{money(partsCost([part as Placed]))})
        </button>
      </span>
    </Pin>
  );
}

const STEPS = [
  ['Kemence', 'Tegyél le egy 🔥 kemencét, és húzz hozzá csövet a bal fal csonkjától: ott jön be az olaj.'],
  ['Torony', `Tedd le a 🗼 tornyot, rakj rá legalább ${MIN_FLOORS} emeletet, és vezesd bele a forró olajat (piros nyíl).`],
  ['Benzintartály', 'Kell egy 🚰 csap a torony sárga emeletére, és onnan cső egy 🛢️ tartályba.'],
  ['A kamionokhoz', 'A tartály másik oldalától húzz csövet a jobb fal csonkjáig: onnan viszik el a benzint.'],
] as const;
const PERKS = [
  [2, '🥣 keverő, 5. emelet'],
  [3, '🧪 labor, 6. emelet'],
  [4, '♨️ krakkoló, jó benzin, 7. emelet'],
  [5, '🔥 új égők, prémium benzin, 8. emelet'],
] as const;

function Report({ r, plant, level, oil, fuel, at }: { r: RefineryReport; plant: RefinerySim; level: number; oil: number; fuel: number; at: Tool }) {
  const [open, setOpen] = useState(true);
  const ready = r.step >= REFINERY_STEPS;
  const next = PERKS.find(([l]) => l > level), o = r.outcome, price = ITEMS.fuel.value;
  const mixer = plant.parts.find((p) => p.kind === 'mixer'), mixes = !!mixer && plant.unit(mixer).works;
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{ready ? 'Hogy megy a finomító?' : 'Rakd össze a finomítót!'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && !ready && (
        <>
          <p className="fv-dim">Olaj → forró olaj → a toronyban szétválik → benzin. Amíg ez nincs összekötve, nem készül semmi.</p>
          <Steps steps={STEPS} at={r.step} />
          {at === 'pipe' && <p className="fv-dim">A 〰️ Cső eszközzel a színes nyilaktól indulj.</p>}
        </>
      )}
      {open && ready && (
        <>
          <div className="pw-now">
            <div>
              <span>Készül havonta</span>
              <b className={r.state === 'ok' ? '' : 'is-bad'}>⛽ {Math.round(r.fuel)}</b>
              <span title="Ennyi olajat dolgoz fel most / ennyit bírna">
                {Math.round(r.oil)} olajból · {Math.round(r.cap)}-ot bírna
              </span>
            </div>
          </div>
          <div className="rf-tanks">
            {(['petrol', 'mid', 'heavy', 'cracked'] as const).map(
              (c) =>
                r.tanks[c] !== null && (
                  <span key={c} title={`${STUFF_NAME[c]}: ${pct(r.tanks[c] ?? 0)}`}>
                    <i style={{ height: pct(r.tanks[c] ?? 0), background: PAINT[c] }} />
                    <em>
                      {{ petrol: 'benzin', mid: 'közép', heavy: 'maradék', cracked: 'krakkolt' }[c]}
                      <br />
                      {pct(r.tanks[c] ?? 0)}
                    </em>
                  </span>
                ),
            )}
          </div>
          {mixes && (
            <>
              <div className="rf-grades">
                {(Object.keys(GRADES) as Grade[]).map((g) => {
                  const why = plant.gradeProblem(g);
                  return (
                    <button key={g} type="button" disabled={!!why} className={plant.grade === g ? 'is-on' : ''} title={why ?? GRADES[g].hint} onClick={() => plant.setGrade(g)}>
                      {GRADES[g].label}
                      <small>{why ?? (g === 'plain' ? money(price) : `+${Math.round((GRADES[g].pay - 1) * 100)}% ár`)}</small>
                    </button>
                  );
                })}
              </div>
              <div className="rf-bar" title="Miből áll a kész benzin">
                {(['petrol', 'cracked', 'mid'] as const).map((c) => (
                  <i key={c} style={{ width: pct(o.shares[c]), background: PAINT[c] }} />
                ))}
              </div>
              <div className="rf-key">
                {(['petrol', 'cracked', 'mid'] as const).map(
                  (c) =>
                    o.shares[c] > 0.005 && (
                      <span key={c}>
                        <i className="rf-dot" style={{ background: PAINT[c] }} />
                        {STUFF_NAME[c]} {pct(o.shares[c])}
                      </span>
                    ),
                )}
              </div>
              {plant.grade !== 'plain' && o.best < 0.98 && <p className="fv-dim">Csak {pct(o.best)}-a lesz {GRADES[plant.grade].label.toLowerCase()} benzin: több krakkolt benzin kellene, a többi simának megy.</p>}
            </>
          )}
          <div className="rf-line" title="Ha minden így marad">
            <span>100 olajból</span>
            <b>{Math.round(o.fuel)} benzin</b>
          </div>
          <div className="rf-line" title="A városban, a távolság díja nélkül">
            <span>Egy benzin ára</span>
            <b>{money(price * o.pay)}</b>
          </div>
          <div className="rf-line" title="Ami gáz, vagy aminek nincs helye, a fáklyán ég el">
            <span>Kárba megy</span>
            <b className={o.lost > 30 ? 'is-bad' : ''}>{Math.round(o.lost)}%</b>
          </div>
          <Advice r={r} plant={plant} level={level} fuel={fuel} waiting={oil} />
        </>
      )}
      {open && next && (
        <p className="fv-dim">
          {next[0]}. szinttől: {next[1]}. Szintlépéshez néhány hónapig átlag {REFINERY_LEVEL_FUEL[level]} benzint vigyenek el havonta.
        </p>
      )}
      {open && level >= BURNER_LEVEL && <p className="fv-dim">🔥 Új égők: a kemencék 25%-kal többet bírnak.</p>}
    </div>
  );
}

/** The one thing most worth doing now. */
function Advice({ r, plant, level, fuel, waiting }: { r: RefineryReport; plant: RefinerySim; level: number; fuel: number; waiting: number }) {
  if (r.state === 'full') return <p className="fv-tip is-bad">⚠️ Tele a benzin ({fuel} / {OIL_DEPOT_CAPACITY}): küldj több járművet, ami a városba viszi.</p>;
  if (r.state === 'nooil') return <p className="fv-tip is-bad">⚠️ Nincs olaj: hozz ide az olajdepóból.</p>;
  const { taps = [] } = plant.tower ?? {}, has = (k: PartKind) => plant.parts.some((p) => p.kind === k);
  const n = plant.tower?.floors ?? 1, high = !plant.floorProblem();
  if (r.why) return null;
  if (high) return <p className="fv-tip">🧱 Rakhatsz még egy emeletet a toronyra: {pct(yieldOf(n).petrol)} helyett {pct(yieldOf(n + 1).petrol)} benzin.</p>;
  if (waiting > 60 && r.oil > r.cap * 0.97 && plant.parts.filter((p) => p.kind === 'furnace').length < PARTS.furnace.max!) return <p className="fv-tip">🔥 Gyűlik az olaj, a kemence nem bír többet: tegyél mellé még egyet.</p>;
  if (level >= PARTS.mixer.level! && !(has('mixer') && taps.includes('mid'))) return <p className="fv-tip">🥣 A középpárlat elég: egy keverővel az is a benzinbe megy.</p>;
  if (level >= PARTS.cracker.level! && !(has('cracker') && taps.includes('heavy'))) return <p className="fv-tip">♨️ A maradék elég: egy krakkoló ebből is benzint csinál.</p>;
  return <p className="fv-tip">✅ Jól megy.</p>;
}
