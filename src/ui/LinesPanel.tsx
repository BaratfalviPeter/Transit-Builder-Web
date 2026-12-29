/**
 * LinesPanel — the "Járatok" panel: start a new truck or rail line by
 * clicking stops on the network view, and the table of the lines: where they
 * go, their vehicles, what they brought last month and what is wrong. The
 * worst ones are on top. A row under the mouse stands out on the map; a
 * click opens its details. Opening this panel opens the network view.
 */

import { useState } from 'react';

import {
  guide,
  stopKind,
  stopLabel,
  DEFAULT_WAGONS,
  MAX_WAGONS,
  MIN_WAGONS,
  trainPrice,
  TRUCK_PRICE,
  useGame,
  useGameSnapshot,
  noWayHint,
  type TerrainMap,
  useTerrainMap,
  useTransport,
  useTransportSnapshot,
  type Item,
  type Line,
  type LineKind,
  WAGON_CAPACITY,
  WAGON_PRICE,
  MIN_PAY_FACTOR,
  type LineFigures,
  lineUse,
  isDepot,
  ITEMS,
  lineItems,
  useProductionVersion,
} from '../sim';
import './linesPanel.css';

/** Price of one vehicle of a line (a train: loco + its wagons); of a new line's first one. */
const priceOf = (l: Line): number => (l.kind === 'rail' ? trainPrice(l.wagons ?? DEFAULT_WAGONS) : TRUCK_PRICE);
const PRICE: Record<LineKind, number> = { truck: TRUCK_PRICE, rail: trainPrice(DEFAULT_WAGONS) };
const ICON: Record<LineKind, string> = { truck: '🚚', rail: '🚆' };
const VEHICLE: Record<LineKind, string> = { truck: 'kamion', rail: 'vonat' };

export function LinesPanel() {
  const sim = useTransport();
  const snap = useTransportSnapshot();
  const game = useGame();
  const { money, month, lastMonth, history } = useGameSnapshot();
  /** The line's figures; after loading a game last month's come from the (saved) statistics. */
  const figuresOf = (id: number) => {
    const fig = sim.lineStats(id);
    const h = fig.last ? undefined : history[history.length - 1]?.lines[id];
    if (!h) return fig;
    const last: LineFigures = { ...fig.month, units: h.units, paidW: h.units * (h.speed ?? 1), time: h.held === null ? 0 : 1, held: h.held ?? 0 };
    return { ...fig, last };
  };
  const map = useTerrainMap();
  /** The line whose details are open. */
  const [open, setOpen] = useState<number | null>(snap.focus);
  useProductionVersion(); // (the vehicles' "no room" marks)

  const stopName = (id: number) => {
    const st = map.stations?.find((s) => s.id === id);
    return st ? stopLabel(map, st) : '— (elbontva)';
  };
  const stations = map.stations ?? [];
  const truckStops = stations.filter((s) => s.kind === 'truck' || s.kind === 'depot' || s.kind === 'oil').length;
  const railStops = stations.filter((s) => stopKind(s) === 'rail' || s.kind === 'depot' || s.kind === 'oil').length;

  const draft = snap.draft;
  const kind = snap.draftKind;
  const finish = () => {
    if (!game.canAfford(PRICE[kind])) return;
    if (sim.finishDraft()) game.spend(PRICE[kind], 'vehicles');
  };
  const addVehicle = (l: Line) => {
    if (game.spend(priceOf(l), 'vehicles')) sim.setVehicles(l.id, l.vehicles + 1);
  };
  const removeVehicle = (l: Line) => {
    if (l.vehicles <= 0) return;
    sim.setVehicles(l.id, l.vehicles - 1);
    game.refund(Math.floor(priceOf(l) / 2), 'vehicles');
  };
  const removeLine = (l: Line) => {
    game.refund(Math.floor((priceOf(l) * l.vehicles) / 2), 'vehicles');
    setOpen(null);
    sim.setFocus(null);
    sim.removeLine(l.id);
  };
  // Train length: every train of the line gets (or sells) a wagon.
  const addWagon = (l: Line) => {
    const w = l.wagons ?? DEFAULT_WAGONS;
    if (w >= MAX_WAGONS || !game.spend(WAGON_PRICE * l.vehicles, 'vehicles')) return;
    sim.setWagons(l.id, w + 1);
  };
  const removeWagon = (l: Line) => {
    const w = l.wagons ?? DEFAULT_WAGONS;
    if (w <= MIN_WAGONS) return;
    sim.setWagons(l.id, w - 1);
    game.refund(Math.floor((WAGON_PRICE * l.vehicles) / 2), 'vehicles');
  };

  const pick = (id: number) => {
    const next = open === id ? null : id;
    setOpen(next);
    sim.setFocus(next);
  };
  // No way first, then by what they brought (it changes with the month: the rows don't jump about).
  const rows = snap.lines
    .map((l) => {
      const fig = figuresOf(l.id), books = lastMonth ?? month;
      // (Started since the last month's end: nothing to say yet.)
      const known = books.lineIncome[l.id] !== undefined || books.lineCost[l.id] !== undefined;
      const profit = known ? (books.lineIncome[l.id] ?? 0) - (books.lineCost[l.id] ?? 0) : null;
      const full = sim.fullMarks(l.id)[0];
      const noRoute = snap.noRoute.includes(l.id);
      return { l, fig, profit, noRoute, state: stateOf(map, l, fig, profit, noRoute, snap.stalled.includes(l.id), full ? `${ITEMS[full.item].icon} ${stopName(full.stop)}` : null) };
    })
    .sort((a, b) => Number(b.noRoute) - Number(a.noRoute) || (a.profit ?? 0) - (b.profit ?? 0) || a.l.id - b.l.id);
  const sum = rows.reduce((a, r) => a + (r.profit ?? 0), 0);

  const newButton = (k: LineKind, enough: boolean, why: string) => (k === 'truck' || guide.allows('rail')) && (
    <button
      type="button"
      className="panel__tool"
      onClick={() => sim.startDraft(k)}
      disabled={!enough}
      title={enough ? '' : why}
    >
      <span className="panel__tool-icon" aria-hidden>
        {ICON[k]}
      </span>
      <span className="panel__tool-label">{k === 'truck' ? 'Új kamionjárat' : 'Új vonatjárat'}</span>
      <span className="panel__tool-cost">${PRICE[k]}</span>
    </button>
  );

  return (
    <div className="lines">
      {!draft && snap.lines.length > 0 && (
        <div className="lines__view" role="group" aria-label="Térkép">
          <button type="button" className={snap.traffic ? '' : 'is-on'} onClick={() => sim.setTraffic(false)}>
            🗺️ Vonalak
          </button>
          <button type="button" className={snap.traffic ? 'is-on' : ''} onClick={() => sim.setTraffic(true)} title="Hol állnak a járművek: zöld = folyamatos, sárga = lassul, piros = dugó">
            🚦 Forgalom
          </button>
        </div>
      )}
      {!draft && snap.traffic && (
        <div className="lines__legend">
          halad <i /> dugó
        </div>
      )}
      {!draft && (
        <>
          <div className="lines__new">
            {newButton('truck', truckStops >= 2, 'Előbb építs legalább két kamionrakodót vagy raktárt')}
            {newButton('rail', railStops >= 2, 'Előbb építs legalább két vasútállomást vagy raktárt')}
          </div>
          {truckStops < 2 && railStops < 2 && (
            <div className="panel__hint">Járathoz legalább két megálló kell (rakodó / vasútállomás / raktár), és út vagy sín köztük.</div>
          )}
        </>
      )}

      {draft && (
        <div className="lines__draft">
          <div className="lines__draft-title">
            {kind === 'truck' ? 'Új kamionjárat — kattints a rakodókra / raktárakra / olajdepókra sorban' : 'Új vonatjárat — kattints a vasútállomásokra / raktárakra / olajdepókra sorban'}
          </div>
          <ol className="lines__stops">
            {draft.map((id, i) => (
              <li key={i}>{stopName(id)}</li>
            ))}
          </ol>
          {draft.length < 2 && <div className="panel__hint">Legalább két megálló kell. A járat a végén visszafordul az elsőhöz.</div>}
          {kind === 'rail' && (
            <div className="panel__hint">
              A vonat nem tolat: a végállomásokon <b>fordítóhurok</b> kell (vagy körpálya). Több vonathoz kitérő vagy második vágány kell.
            </div>
          )}
          <div className="lines__row">
            <button type="button" disabled={draft.length < 2 || money < PRICE[kind]} onClick={finish}>
              ✔ Kész (1 {VEHICLE[kind]}, ${PRICE[kind]})
            </button>
            <button type="button" onClick={() => sim.cancelDraft()}>
              ✕ Mégse
            </button>
          </div>
        </div>
      )}

      {!draft && rows.length > 0 && (
        <>
          <div className="lines__sum">
            <span>
              {rows.length} járat · {rows.reduce((a, r) => a + r.l.vehicles, 0)} jármű
            </span>
            <span>
              {lastMonth ? 'múlt hónapban' : 'ebben a hónapban eddig'}{' '}
              <b className={sum < 0 ? 'is-minus' : 'is-plus'}>{usd(sum)}</b>
            </span>
          </div>
          <div className="lines__cols" aria-hidden>
            <span>Járat</span>
            <span>Járművek</span>
            <span>{lastMonth ? 'Múlt hó' : 'Eddig'}</span>
            <span>Hogy megy?</span>
          </div>
        </>
      )}
      {!draft && rows.map(({ l, fig, profit, state }) => (
        <div key={l.id} className={'lines__item' + (open === l.id ? ' is-open' : '')} onMouseEnter={() => sim.setFocus(l.id)} onMouseLeave={() => sim.setFocus(open)}>
          <div className="lines__line">
            <button type="button" className="lines__what" aria-expanded={open === l.id} onClick={() => pick(l.id)}>
              <span className="lines__dot" style={{ background: l.color }} />
              <b>{l.name}</b>
              <span className="lines__route">{l.stops.map(stopName).join(' → ')}</span>
            </button>
            <span className="lines__count">
              <button type="button" onClick={() => removeVehicle(l)} disabled={l.vehicles <= 0} title={`Egy ${VEHICLE[l.kind]} eladása (½ ár vissza)`}>
                −
              </button>
              <span>
                {ICON[l.kind]} {l.vehicles}
              </span>
              <button type="button" onClick={() => addVehicle(l)} disabled={money < priceOf(l)} title={`Új ${VEHICLE[l.kind]} ($${priceOf(l)})`}>
                +
              </button>
            </span>
            <b className={'lines__profit ' + (profit === null ? '' : profit < 0 ? 'is-minus' : 'is-plus')} title="Bevétel mínusz üzemeltetés">
              {profit === null ? 'új' : usd(profit)}
            </b>
            <button type="button" className={`lines__state is-${state.tone}`} title={state.hint} onClick={() => pick(l.id)}>
              {state.text}
            </button>
          </div>
          {open === l.id && (
            <div className="lines__more">
              {state.hint && !sim.fullMarks(l.id).length && <div className={state.tone === 'bad' ? 'lines__full' : 'lines__tip'}>{state.hint}</div>}
              {sim.fullMarks(l.id).map((m) => {
                const depot = map.stations?.some((s) => s.id === m.stop && isDepot(s));
                return (
                  <div
                    key={`${m.stop} ${m.item}`}
                    className="lines__full"
                    title={
                      depot
                        ? 'A jármű nem áll meg, továbbmegy. Vigyen el több árut onnan egy járat, vagy a raktárra kattintva állítsd be, miből mennyi legyen.'
                        : 'A jármű nem áll meg, továbbmegy a maradékkal. Ide több érkezik, mint amennyit fel tud dolgozni.'
                    }
                  >
                    ❗ Nincs hely: {ITEMS[m.item].icon} {ITEMS[m.item].label} — {stopName(m.stop)}
                  </div>
                );
              })}
              <LineStatsRow
                fig={fig}
                income={(lastMonth ?? month).lineIncome[l.id] ?? 0}
                cost={lastMonth ? (lastMonth.lineCost[l.id] ?? 0) : null}
                last={!!lastMonth}
              />
              <LineUseRow fig={fig} />
              <label
                className="lines__check"
                title="A jármű a felrakodó megállóban (ahol a gyár / bánya terméke vár) addig áll, amíg meg nem telik. Raktárban és lerakodó megállóban nem vár."
              >
                <input type="checkbox" checked={!!l.fullLoad} onChange={(e) => sim.setFullLoad(l.id, e.target.checked)} />
                ⏳ Csak tele induljon
              </label>
              <LineCargo line={l} items={lineItems(map, l)} onSet={(item, on) => sim.setCarries(l.id, item, on)} />
              {l.kind === 'rail' && (
                <div className="lines__row" title="Vonathossz: kocsik száma vonatonként (a vonatok a következő megállójukban veszik fel / adják le)">
                  <span>
                    🚃 {l.wagons ?? DEFAULT_WAGONS} kocsi · {(l.wagons ?? DEFAULT_WAGONS) * WAGON_CAPACITY} egység
                  </span>
                  <button type="button" onClick={() => removeWagon(l)} disabled={(l.wagons ?? DEFAULT_WAGONS) <= MIN_WAGONS} title="Egy kocsival rövidebb (½ ár vissza)">
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => addWagon(l)}
                    disabled={(l.wagons ?? DEFAULT_WAGONS) >= MAX_WAGONS || money < WAGON_PRICE * l.vehicles}
                    title={`Egy kocsival hosszabb ($${WAGON_PRICE} vonatonként)`}
                  >
                    +
                  </button>
                </div>
              )}
              <div className="lines__row">
                <button type="button" className="lines__del" onClick={() => removeLine(l)} title="A járművek ½ árát visszakapod">
                  🗑 Járat törlése
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
      {!draft && <details className="lines__help">
        <summary>Hogyan keres pénzt egy járat?</summary>
        A járművek felrakják, amit egy későbbi megálló átvesz, és ott leadják. Fizetés leszállításkor: minél messzebbre és minél
        értékesebb árut viszel, annál több; a lassú (dugóban, jelzőnél, raktárban álló) szállítmány kevesebbet ér (menetidő, min.{' '}
        {Math.round(MIN_PAY_FACTOR * 100)}%). A vonat drága (mozdony + kocsik), de sokat visz (kocsinként {WAGON_CAPACITY} egység) és gyors; a hossza
        járatonként állítható ({MIN_WAGONS}–{MAX_WAGONS} kocsi). A peronnál hosszabb vonat hátul kilóg.
      </details>}
    </div>
  );
}

/** Which kinds of cargo the line's vehicles load (nothing to choose with only one). */
function LineCargo({ line, items, onSet }: { line: Line; items: Item[]; onSet: (item: Item, on: boolean) => void }) {
  if (items.length < 2 && !line.skip?.length) return null;
  return (
    <div className="lines__cargo" title="Amit kikapcsolsz, azt ez a járat nem rakja fel (oda és vissza sem)">
      <span>Viszi:</span>
      {items.map((i) => {
        const on = !line.skip?.includes(i);
        return (
          <button key={i} type="button" aria-pressed={on} className={on ? 'is-on' : ''} onClick={() => onSet(i, !on)}>
            {ITEMS[i].icon} {ITEMS[i].label}
          </button>
        );
      })}
    </div>
  );
}

interface LineState {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
  hint: string;
}
type Fig = { month: LineFigures; last: LineFigures | null };
// (After loading a game last month's figures lack these: this month's so far.)
const useOf = (fig: Fig) => (fig.last && lineUse(fig.last)) ?? lineUse(fig.month);
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** How a line does, in a word or two: the most important thing, and what to do about it. */
function stateOf(map: TerrainMap, line: Line, fig: Fig, profit: number | null, noRoute: boolean, stalled: boolean, full: string | null): LineState {
  const v = VEHICLE[line.kind], use = useOf(fig);
  if (noRoute)
    return {
      tone: 'bad',
      text: 'nincs út!',
      hint: line.kind === 'rail' ? 'Nincs sín a megállók között, vagy hiányzik a fordítóhurok.' : noWayHint(map, line.stops),
    };
  if (stalled) return { tone: 'bad', text: 'foglalt pálya', hint: 'A vonatok egymásra várnak: építs kitérőt vagy második vágányt.' };
  if (!line.vehicles) return { tone: 'warn', text: `nincs ${v}`, hint: 'Vegyél bele legalább egyet a + gombbal.' };
  if (full) return { tone: 'bad', text: 'nincs hely', hint: `Nem fér be: ${full}. Ide több érkezik, mint amennyi elfogy.` };
  if (use && use.held > 0.25) return { tone: 'warn', text: `dugó ${pct(use.held)}`, hint: `Az idejük ${pct(use.held)}-át dugóban töltik: nézd meg a Forgalom nézetet. Új ${v} csak rontana rajta.` };
  if (use && use.wait > 0.35 && line.vehicles > 1) return { tone: 'warn', text: 'sokat vár', hint: `Sokat várnak rakományra: kevesebb ${v} is elvinné.` };
  if (use && use.load < 0.5 && !line.fullLoad) return { tone: 'warn', text: 'félig üres', hint: `Félig üresen járnak: kapcsold be, hogy csak tele induljon, vagy vegyél ki egy ${v === 'vonat' ? 'vonatot' : 'kamiont'}.` };
  if (profit !== null && profit < 0) return { tone: 'warn', text: 'veszteséges', hint: `Többe kerül, mint amennyit hoz: kevés az áru, vagy túl sok a ${v}.` };
  return { tone: 'ok', text: 'rendben', hint: '' };
}

/** How well its vehicles are used. */
function LineUseRow({ fig }: { fig: Fig }) {
  const use = useOf(fig);
  if (!use) return null;
  return (
      <div className="lines__stats-grid lines__use" title="A járművek kihasználtsága">
        <span title="Átlagosan mennyire vannak megrakva, amikor visznek valamit">🧱 rakomány {pct(use.load)}</span>
        <span title="A megtett út mekkora részén vannak üresen (oda-vissza járatnál 50% a természetes)">↩ üresen {pct(1 - use.loaded)}</span>
        {use.wait >= 0.01 && (
          <span title="Az idő mekkora részében várnak arra, hogy megteljenek" className={use.wait > 0.35 ? 'is-minus' : ''}>
            ⏳ vár {pct(use.wait)}
          </span>
        )}
      </div>
  );
}

const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('hu-HU')}`;

/** A line's month: income / cost / profit, units delivered, time pay, share of time held up. */
function LineStatsRow({
  fig,
  income,
  cost,
  last,
}: {
  fig: { month: LineFigures; last: LineFigures | null };
  income: number;
  cost: number | null;
  last: boolean;
}) {
  const f = (last ? fig.last : null) ?? fig.month;
  const speed = f.units > 0 ? Math.round((f.paidW / f.units) * 100) : null;
  const held = f.time > 0 ? Math.round((f.held / f.time) * 100) : null;
  return (
    <div className="lines__stats">
      <div className="lines__stats-head">{last ? 'Múlt hónap' : 'Ebben a hónapban eddig'}</div>
      <div className="lines__stats-grid">
        <span title="Bevétel a szállításokból">💰 {usd(income)}</span>
        {cost !== null && <span title="Üzemeltetés (járművek)">− {usd(cost)}</span>}
        {cost !== null && (
          <b className={income - cost < 0 ? 'is-minus' : 'is-plus'} title="Nyereség">
            = {usd(income - cost)}
          </b>
        )}
      </div>
      <div className="lines__stats-grid">
        <span title="Leszállított egység">📦 {Math.round(f.units)}</span>
        {speed !== null && (
          <span title="Menetidő: a lassú szállítmány kevesebbet ér (100% = teljes ár)" className={speed < 75 ? 'is-minus' : ''}>
            ⏱ {speed}%
          </span>
        )}
        {held !== null && (
          <span
            title="Az idő hány százalékában álltak a járművek (forgalom, jelző, sorompó, teli raktárudvar). A hálózati nézetben piros derengés jelzi, hol."
            className={held > 25 ? 'is-minus' : ''}
          >
            🚦 állt {held}%
          </span>
        )}
      </div>
    </div>
  );
}
