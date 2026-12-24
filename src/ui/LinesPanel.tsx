/**
 * LinesPanel — the side panel's "Járatok" tab: start a new truck or rail
 * line by clicking stops on the network view, and manage the lines
 * (vehicles ±, delete). Opening this tab opens the network view on the map.
 */

import {
  stopKind,
  stopLabel,
  DEFAULT_WAGONS,
  MAX_WAGONS,
  MIN_WAGONS,
  trainPrice,
  TRUCK_PRICE,
  useGame,
  useGameSnapshot,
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

  const newButton = (k: LineKind, enough: boolean, why: string) => (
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
          <i style={{ background: '#35c46a' }} /> halad <i style={{ background: '#ffd23f' }} /> lassul <i style={{ background: '#ff3b30' }} /> dugó
        </div>
      )}
      {!draft && (
        <>
          {newButton('truck', truckStops >= 2, 'Előbb építs legalább két kamionrakodót vagy raktárt')}
          {newButton('rail', railStops >= 2, 'Előbb építs legalább két vasútállomást vagy raktárt')}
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

      {snap.lines.length > 0 && <div className="lines__head">Járatok</div>}
      {snap.lines.map((l) => (
        <div key={l.id} className="lines__item">
          <div className="lines__name">
            <span className="lines__dot" style={{ background: l.color }} />
            {ICON[l.kind]} {l.name}
            {snap.noRoute.includes(l.id) && (
              <span className="lines__warn" title={l.kind === 'rail' ? 'Nincs sín, vagy hiányzik a fordítóhurok' : 'A rakodónak és a raktárnak a behajtójához ÉS a kihajtójához is kell út'}>
                nincs út!
              </span>
            )}
            {snap.stalled.includes(l.id) && (
              <span className="lines__warn" title="A vonatok egymásra várnak: építs kitérőt vagy második vágányt">
                foglalt pálya
              </span>
            )}
          </div>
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
          <div className="lines__route">{l.stops.map(stopName).join(' → ')} ↺</div>
          <LineStatsRow
            fig={figuresOf(l.id)}
            income={(lastMonth ?? month).lineIncome[l.id] ?? 0}
            cost={lastMonth ? (lastMonth.lineCost[l.id] ?? 0) : null}
            last={!!lastMonth}
          />
          <LineUseRow line={l} fig={figuresOf(l.id)} />
          <div className="lines__row">
            <span>
              {ICON[l.kind]} {l.vehicles}
            </span>
            <button type="button" onClick={() => removeVehicle(l)} disabled={l.vehicles <= 0} title={`Egy ${VEHICLE[l.kind]} eladása (½ ár vissza)`}>
              −
            </button>
            <button type="button" onClick={() => addVehicle(l)} disabled={money < priceOf(l)} title={`Új ${VEHICLE[l.kind]} ($${priceOf(l)})`}>
              +
            </button>
            <button type="button" className="lines__del" onClick={() => removeLine(l)} title={`Járat törlése (a járművek ½ árát visszakapod)`}>
              🗑
            </button>
          </div>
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
        </div>
      ))}
      <div className="panel__hint">
        A járművek felrakják, amit egy későbbi megálló átvesz, és ott leadják. Fizetés leszállításkor: minél messzebbre és minél
        értékesebb árut viszel, annál több; a lassú (dugóban, jelzőnél, raktárban álló) szállítmány kevesebbet ér (menetidő, min.{' '}
        {Math.round(MIN_PAY_FACTOR * 100)}%). Az ipar nő, ha elviszed, amit termel, és visszaesik, ha nem. A vonat drága (mozdony + kocsik), de sokat visz (kocsinként {WAGON_CAPACITY} egység) és gyors; a hossza
        járatonként állítható ({MIN_WAGONS}–{MAX_WAGONS} kocsi). A peronnál hosszabb vonat hátul kilóg.
      </div>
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

/** How well its vehicles are used, and what to do about it. */
function LineUseRow({ line, fig }: { line: Line; fig: { month: LineFigures; last: LineFigures | null } }) {
  // (After loading a game last month's figures lack these: this month's so far.)
  const use = (fig.last && lineUse(fig.last)) ?? lineUse(fig.month);
  if (!use) return null;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const v = VEHICLE[line.kind];
  const tip =
    use.held > 0.25
      ? `Sokat állnak a forgalomban: nézd meg a Forgalom nézetet; új ${v} csak rontana rajta.`
      : use.wait > 0.35 && line.vehicles > 1
        ? `Sokat várnak rakományra: kevesebb ${v} is elvinné.`
        : use.load < 0.5
          ? line.fullLoad
            ? null
            : `Félig üresen járnak: „Csak tele induljon”, vagy kevesebb ${v}.`
          : null;
  return (
    <>
      <div className="lines__stats-grid lines__use" title="A járművek kihasználtsága">
        <span title="Átlagosan mennyire vannak megrakva, amikor visznek valamit">🧱 rakomány {pct(use.load)}</span>
        <span title="A megtett út mekkora részén vannak üresen (oda-vissza járatnál 50% a természetes)">↩ üresen {pct(1 - use.loaded)}</span>
        {use.wait >= 0.01 && (
          <span title="Az idő mekkora részében várnak arra, hogy megteljenek" className={use.wait > 0.35 ? 'is-minus' : ''}>
            ⏳ vár {pct(use.wait)}
          </span>
        )}
      </div>
      {tip && <div className="lines__tip">💡 {tip}</div>}
    </>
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
            title="Az idő hány százalékában álltak a járművek (forgalom, jelző, sorompó, teli raktárudvar). A hálózati nézetben piros kör jelzi, hol."
            className={held > 25 ? 'is-minus' : ''}
          >
            🚦 állt {held}%
          </span>
        )}
      </div>
    </div>
  );
}
