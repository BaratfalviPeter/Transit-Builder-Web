/**
 * FactoryView — the inside of a factory over the whole screen: the 3D hall
 * (FactoryStage in its own Canvas; the map's Canvas rests meanwhile), the
 * building tools, and a card telling how the line does and what holds it back.
 * What is built and how it runs: sim/factory.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import {
  CellType,
  MACHINES,
  PIECES,
  PORT,
  LINE_STEPS,
  STATION_CAPACITY,
  cornerFor,
  costOf,
  isMachine,
  pieceProblem,
  portOf,
  stopGivesOut,
  useGame,
  useGameSnapshot,
  useInteriorSnapshot,
  useInteriorStore,
  useProductionVersion,
  useTerrainStore,
  type FactoryFloor,
  type FloorReport,
  type MachineKind,
  type Piece,
  type PieceKind,
  type Rot,
} from '../sim';
import { play } from '../audio/engine';
import { useQuality } from '../render/quality';
import { Pin, type Pins } from '../ui/Pin';
import { BAY_AT, FactoryStage, PLANKS_AT, labelOver, pieceOn, worldAt } from './FactoryStage';
import { HallFrame, Steps, dragTo, money, useHallKeys, type HallCamera, type OnTile, type Tile } from './hallView';
import { useFactorySound } from './useFactorySound';

type Tool = PieceKind | 'remove' | null;
type Draft = Omit<Piece, 'id'>;
const TOOLS = Object.keys(PIECES) as PieceKind[];
const SHORT: Partial<Record<PieceKind, string>> = { sofa: 'Pihenő', lamp: 'Lámpa' };

export function FactoryView() {
  const { open } = useInteriorSnapshot();
  const map = useTerrainStore().getMap();
  return open && map.cells[open[0]][open[1]] === CellType.Factory ? <Hall key={open.join()} anchor={open} /> : null;
}

const VIEW: HallCamera = { target: new THREE.Vector3(-0.2, 0.3, 0.8), from: new THREE.Vector3(0.55, 0.62, 0.6).normalize(), far: 32, wide: 1.65 };

// ---------------------------------------------------------------- laying belts

const dirOf = (a: readonly [number, number], b: readonly [number, number]): Rot => (b[0] > a[0] ? 0 : b[1] > a[1] ? 1 : b[0] < a[0] ? 2 : 3);

/** Belts along `path`; its last one turns towards what it can feed there. */
function beltsOn(floor: FactoryFloor, path: ReadonlyArray<[number, number]>, rot: Rot): Draft[] {
  const n = path.length, [x, z] = path[n - 1];
  let last: Rot = n > 1 ? dirOf(path[n - 2], path[n - 1]) : rot;
  if (n === 1) for (const p of floor.pieces) if (isMachine(p.kind) && portOf(p, 1).join() === `${x},${z}`) last = p.rot;
  if (Math.abs(x - PORT[0]) + Math.abs(z - PORT[1]) === 1) last = dirOf([x, z], PORT);
  for (const p of floor.pieces) if (isMachine(p.kind) && portOf(p, -1).join() === `${x},${z}`) last = p.rot;
  return path.map((t, i) => ({ kind: 'belt', x: t[0], z: t[1], rot: i < n - 1 ? dirOf(t, path[i + 1]) : last }));
}

// ---------------------------------------------------------------- the view

function Hall({ anchor }: { anchor: readonly [number, number] }) {
  const store = useInteriorStore();
  const prod = store.production;
  const terrain = useTerrainStore();
  const game = useGame();
  const snap = useGameSnapshot();
  const q = useQuality();
  useProductionVersion();
  const floor = prod.floor(anchor);
  const pieces = useSyncExternalStore(floor.subscribe, floor.getPieces);
  const eco = q.preset === 'eco';
  const stage = useMemo(() => new FactoryStage(floor, eco), [floor, eco]);
  const [pins] = useState<Pins>(() => new Set());
  useFactorySound(floor);

  const [tool, setTool] = useState<Tool>(null);
  const [rot, setRot] = useState<Rot>(0);
  const [hover, setHover] = useState<Tile | null>(null);
  const [path, setPath] = useState<Tile[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);

  const map = terrain.getMap();
  const level = prod.industry(anchor).level;
  const stops = (map.stations ?? []).filter((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const planks = Math.floor(prod.planksAt(map, anchor));
  const goods = stops.reduce((a, s) => a + prod.stationTotal(s.id), 0);
  const room = stops.filter(stopGivesOut).length * STATION_CAPACITY;
  const report = floor.report(planks);
  const sel = pieces.find((p) => p.id === picked) ?? null;

  const close = useCallback(() => {
    setLeaving(true);
    setTimeout(() => store.close(), 220);
  }, [store]);
  useEffect(() => {
    if (snap.bankrupt) store.close();
  }, [snap.bankrupt, store]);

  // ------------------------------------------------------------ changing the layout
  /** Put `next` in place if there is money for it. */
  const apply = (next: readonly Piece[], sound: 'build' | 'demolish' | 'clack' = 'build'): boolean => {
    const cost = costOf(next) - costOf(floor.pieces);
    if (cost > 0 && !game.canAfford(cost)) {
      play('warn', { gap: 0.5 });
      return false;
    }
    floor.set(next);
    if (cost > 0) game.spend(cost);
    else game.refund(-cost);
    play(sound, { gap: 0.06 });
    return true;
  };
  const undo = () => {
    const cost = floor.undoCost();
    if (cost === null || (cost > 0 && !game.canAfford(cost))) return;
    floor.undo();
    if (cost > 0) game.spend(cost);
    else game.refund(-cost);
    play('demolish', { gain: 0.5 });
  };
  const remove = (p: Piece) => apply(floor.pieces.filter((x) => x.id !== p.id), 'demolish');
  const turn = (p: Piece) => {
    const all = floor.turned(p);
    if (!all) play('warn', { gap: 0.5 });
    else if (apply(all, 'clack')) setPicked(all[all.length - 1].id);
  };

  /** What the tool would build at the cursor, and why it can't. */
  const draft = ((): { ps: Draft[]; why: string | null; cost: number } | null => {
    if (!tool || tool === 'remove' || !(hover || path)) return null;
    const at = hover ?? [0, 0];
    let ps: Draft[];
    if (tool === 'belt') ps = beltsOn(floor, path ?? [at], rot);
    else {
      const [x, z] = cornerFor(tool, at[0], at[1], rot);
      ps = [{ kind: tool, x, z, rot }];
    }
    const cost = costOf(floor.with(ps)) - costOf(floor.pieces);
    const why = ps.map((p) => pieceProblem(floor.pieces, p, level)).find(Boolean) ?? (cost > 0 && !game.canAfford(cost) ? 'Nincs rá elég pénz' : null);
    return { ps, why, cost };
  })();
  const draftKey = draft ? JSON.stringify([draft.ps, draft.why]) : '';
  useEffect(() => {
    const [ps, why] = draftKey ? (JSON.parse(draftKey) as [Draft[], string | null]) : [null, null];
    stage.setGhost(ps, !why);
  }, [stage, draftKey]);
  const doomed = tool === 'remove' && hover ? floor.at(hover[0], hover[1]) : null;
  useEffect(() => stage.setPick(doomed ?? sel, !!doomed), [stage, doomed, sel]);
  useEffect(() => stage.showGrid(tool !== null), [stage, tool]);

  // ------------------------------------------------------------ pointer
  const pointer = useRef<OnTile<Piece>>(() => {});
  /** Pulling pieces down by dragging. */
  const wiping = useRef(false);
  pointer.current = (kind, tile) => {
    if (kind === 'move') {
      setHover((h) => (h && tile && h[0] === tile[0] && h[1] === tile[1] ? h : tile));
      if (path && tile) {
        const next = dragTo(path, tile, (x, z) => !pieceProblem(floor.pieces, { kind: 'belt', x, z, rot: 0 }, level));
        if (next !== path) setPath(next);
      }
      if (wiping.current && tile) {
        const p = floor.at(tile[0], tile[1]);
        if (p?.kind === 'belt') remove(p);
      }
      return;
    }
    if (!tile) return;
    if (kind === 'down') {
      if (tool === 'belt' && !pieceProblem(floor.pieces, { kind: 'belt', x: tile[0], z: tile[1], rot: 0 }, level)) setPath([tile]);
      else if (tool === 'remove') {
        wiping.current = true;
        const p = floor.at(tile[0], tile[1]);
        if (p) remove(p);
      }
      return;
    }
    if (!tool) setPicked(floor.at(tile[0], tile[1])?.id ?? null);
    else if (tool !== 'belt' && tool !== 'remove') {
      if (draft && !draft.why) apply(floor.with(draft.ps));
      else play('warn', { gap: 0.5 });
    }
  };
  const release = useRef(() => {});
  release.current = () => {
    wiping.current = false;
    if (!path) return;
    const ps = beltsOn(floor, path, rot);
    setPath(null);
    if (apply(floor.with(ps), 'clack')) setRot(ps[ps.length - 1].rot);
  };
  useEffect(() => {
    const up = () => release.current();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  const onTile = useCallback<OnTile<Piece>>((k, t, p) => pointer.current(k, t, p), []);

  const seek = useCallback((ray: THREE.Ray) => pieceOn(ray, floor.pieces), [floor]);
  const onFrame = (dt: number, speed: number, u: number) => stage.frame(dt, speed, u, { planks: prod.planksAt(map, anchor), goods: stops.reduce((a, s) => a + prod.stationTotal(s.id), 0), level });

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
    tool: (n) => level >= (PIECES[TOOLS[n]].level ?? 1) && pick(TOOLS[n]),
  });

  /** What the line needs next (while it isn't complete): the tool to take. */
  const due = LINE[report.step];
  const next: Tool = report.step >= LINE_STEPS ? null : due && !report.count[due] ? due : 'belt';
  const spot = report.spot ? `${report.spot.join()}` : '';
  const spotAt = useMemo(() => {
    const [x, z] = spot.split(',').map(Number);
    return worldAt(x || 0, z || 0, 1.15);
  }, [spot]);
  const selAt = useMemo(() => (sel ? labelOver(sel) : null), [sel]);

  const hint = draft?.why
    ? `⛔ ${draft.why}`
    : tool === 'remove'
      ? 'Bontás: kattints arra, ami nem kell (szalagoknál húzhatod is). A teljes árát visszakapod.'
      : tool
        ? `${PIECES[tool].hint.replace(/\.$/, '')}${tool === 'belt' || tool === 'split' || isMachine(tool) ? ' · Q: forgatás' : ''}${draft && draft.cost ? ` · ${draft.cost > 0 ? money(draft.cost) : `visszajár ${money(-draft.cost)}`}` : ''} · Esc: vége`
        : 'Húzás: mozgás · jobb húzás: forgatás · görgő: zoom · kattints egy gépre: mit csinál éppen';

  return (
    <HallFrame
      title="⚙️ A gyár belseje"
      level={level}
      levelTitle="A gyár szintje: nő, ha elviszed, amit termel"
      leaving={leaving}
      close={close}
      scene={{ stage, view: VIEW, onFrame, pins, keys, building: tool !== null, seek: !tool || tool === 'remove' ? seek : null, onTile }}
      labels={
        <>
          <Pin pins={pins} at={PLANKS_AT}>
            🟫 {planks} deszka vár
          </Pin>
          <Pin pins={pins} at={BAY_AT} className={report.state === 'full' ? 'is-bad' : ''}>
            📦 {Math.floor(goods)} / {room} áru vár
          </Pin>
          {report.spot && !tool && (
            <Pin pins={pins} at={spotAt} className="is-bad">
              ⚠️ {report.why}
            </Pin>
          )}
          {sel && selAt && <PieceCard key={sel.id} pins={pins} at={selAt} floor={floor} piece={sel} onTurn={() => turn(sel)} onRemove={() => remove(sel)} />}
        </>
      }
      hint={hint}
      bad={!!draft?.why}
      tools={TOOLS.map((k, i) => {
        const d = PIECES[k], locked = level < (d.level ?? 1);
        return {
          key: k,
          icon: d.icon,
          name: SHORT[k] ?? d.label,
          title: `${d.label}${i < 9 ? ` (${i + 1})` : ''}: ${d.hint}`,
          cost: locked ? `${d.level}. szinttől` : `$${d.cost}`,
          locked,
          mark: tool === k ? 'on' : next === k ? 'next' : null,
          pick: () => pick(k),
        };
      })}
      rot={rot}
      onTurn={rotate}
      onUndo={floor.undoCost() === null ? null : undo}
      removing={tool === 'remove'}
      onRemove={() => pick('remove')}
    >
      <Report report={report} level={level} hasStops={stops.length > 0} />
    </HallFrame>
  );
}

// ---------------------------------------------------------------- cards

const STATE = { work: '🟢 dolgozik', wait: '🟡 anyagra vár', blocked: '🔴 nem tudja továbbadni' };

function PieceCard({ pins, at, floor, piece, onTurn, onRemove }: { pins: Pins; at: THREE.Vector3; floor: FactoryFloor; piece: Piece; onTurn: () => void; onRemove: () => void }) {
  const d = PIECES[piece.kind], m = isMachine(piece.kind) ? floor.machine(piece.id) : null;
  return (
    <Pin pins={pins} at={at} className="fv-pin--card">
      <b>
        {d.icon} {d.label}
      </b>
      {m && isMachine(piece.kind) && (
        <small>
          {STATE[m.state]} · az idő {Math.round(m.busy * 100)}%-ában · max. {Math.round(floor.rateOf(piece.kind))} deszka / hó
        </small>
      )}
      {!m && <small>{d.hint}</small>}
      <span className="fv-pin__row">
        <button type="button" onClick={onTurn}>
          🔄 Forgatás
        </button>
        <button type="button" onClick={onRemove}>
          🧹 Bontás (+${d.cost})
        </button>
      </span>
    </Pin>
  );
}

const LINE: ReadonlyArray<MachineKind | undefined> = ['saw', 'assembler', 'packer'];
const STEPS = [
  ['Fűrész', 'Tegyél le egy 🪚 fűrészt, és vezesd bele ➡️ szalaggal a deszkát (a hátsó falnál érkezik).'],
  ['Összeszerelő', 'A fűrész után jöjjön a 🦾 összeszerelő: az alkatrészből széket rak össze.'],
  ['Csomagoló', 'A széket vezesd a 📦 csomagolóba.'],
  ['Rakodó', 'A dobozokat vidd szalaggal a 🚚 rakodó görgős asztaláig (a teherautónál).'],
] as const;
const PERKS = [
  [3, '🎨 festőkabin'],
  [4, '🤖 robotok (az összeszerelés 1,5×)'],
  [5, '🚜 targonca (minden gép +25%)'],
] as const;

function Report({ report: r, level, hasStops }: { report: FloorReport; level: number; hasStops: boolean }) {
  const [open, setOpen] = useState(true);
  const name = (k: MachineKind) => `${PIECES[k].icon} ${PIECES[k].label}`;
  const kinds = (Object.keys(MACHINES) as MachineKind[]).filter((k) => r.count[k] > 0);
  const top = Math.max(...kinds.map((k) => r.cap[k]), 1);
  const next = PERKS.find(([l]) => l > level);
  return (
    <div className={`ui-card fv-report${open ? '' : ' is-shut'}`}>
      <button type="button" className="fv-report__head" onClick={() => setOpen(!open)} title={open ? 'Összecsukás' : 'Kinyitás'}>
        <b>{r.step < LINE_STEPS ? 'Rakd össze a gyártósort!' : 'Hogy megy a sor?'}</b>
        <span>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          {r.step < LINE_STEPS ? (
            <>
              <p className="fv-dim">Amíg a deszka nem jut végig a soron, a gyár nem termel.</p>
              <Steps steps={STEPS} at={r.step} />
              <p className="fv-dim">2 deszkából 3 áru lesz, festve 4. A gépet Q-val forgathatod: a nyíl mutatja, merre adja ki.</p>
            </>
          ) : (
            <>
              {kinds.map((k) => (
                <div key={k} className="fv-cap" title={`${r.count[k]} gép, az idő ${Math.round(r.busy[k] * 100)}%-ában dolgozik`}>
                  <span>
                    {name(k)}
                    {r.count[k] > 1 && <i> ×{r.count[k]}</i>}
                  </span>
                  <b>{Math.round(r.cap[k])} deszka / hó</b>
                  <div>
                    <i style={{ width: `${(r.cap[k] / top) * 100}%` }} className={r.slow === k ? 'is-slow' : ''} />
                  </div>
                </div>
              ))}
              <div className="fv-sum">
                {r.goodsOut < 0.5 ? (
                  <span className="fv-dim">Még nem ért a végére semmi.</span>
                ) : (
                  <span>
                    🟫 {r.planksIn.toFixed(0)} deszka → 📦 {r.goodsOut.toFixed(0)} áru / hó
                  </span>
                )}
              </div>
              <Advice r={r} name={name} />
            </>
          )}
          {!hasStops && <p className="fv-tip is-bad">⚠️ A gyárnak nincs megállója: építs rakodót vagy vasútállomást az oldalára, és hozz deszkát.</p>}
          {next && (
            <p className="fv-dim">
              {next[0]}. szinttől: {next[1]}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Advice({ r, name }: { r: FloorReport; name: (k: MachineKind) => string }) {
  const slow = r.slow ? name(r.slow) : '';
  if (r.state === 'missing') return <p className="fv-tip is-bad">⚠️ Hiányzik a sorból: {slow}.</p>;
  if (r.state === 'broken') return <p className="fv-tip is-bad">⚠️ {r.why}.</p>;
  if (r.state === 'full') return <p className="fv-tip is-bad">⚠️ Tele a rakodó: küldj érte több járművet.</p>;
  if (r.state === 'noplank') return <p className="fv-tip">💤 Nincs deszka: a sor a következő szállítmányra vár.</p>;
  // (Nothing has come through yet: nothing to praise.)
  if (r.state === 'ok' && r.goodsOut < 0.5) return null;
  if (r.state === 'slow')
    return (
      <p className="fv-tip">
        💡 Gyűlik a deszka. A leglassabb: {slow}. Tegyél mellé még egyet (elosztóval), így a sor többet bír.
      </p>
    );
  return <p className="fv-tip">✅ Jól megy, a sor bírja a deszkát.</p>;
}
