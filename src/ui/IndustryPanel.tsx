/**
 * IndustryPanel — opened by clicking an industry (or one of its stops) with
 * the select tool: its level / output, and its stops — each set to take
 * deliveries in, give the products out, or both; with several output stops,
 * how the output is split between them (shares).
 */

import { useSyncExternalStore } from 'react';
import {
  CellType,
  guide,
  useGuide,
  TOWN_OPENS,
  useCity,
  useCitySnapshot,
  MAX_RAIL_TRACKS,
  MAX_TRUCK_BAYS,
  OIL_BAY_PRICE,
  OIL_DEPOT_CAPACITY,
  OIL_TRACK_PRICE,
  isOilLot,
  isRefinery,
  INBOUND_CAPACITY,
  REFINERY_STEPS,
  oilUpgradeProblem,
  selection,
  DEPOT_CAPACITY,
  depotLimit,
  isDepot,
  lineItems,
  useTransport,
  useTransportSnapshot,
  useGame,
  useGameSnapshot,
  FIXED_PRODUCTION,
  LINE_STEPS,
  PLANT_STEPS,
  INDUSTRY_ICON,
  INDUSTRY_NAME,
  ITEMS,
  ACCEPTS,
  stopGivesOut,
  stopKind,
  stopRole,
  stopShare,
  useInteriorStore,
  useProductionVersion,
  useTerrainMap,
  useTerrainStore,
  type Item,
  type LineKind,
  type Side,
  type Station,
  type StopRole,
} from '../sim';
import { CityNeeds, formatPower, growthText } from '../render/CityLabel';
import './industryPanel.css';

const SIDE: Record<Side, string> = { N: 'északi', S: 'déli', W: 'nyugati', E: 'keleti' };
const ROLES: Array<{ role: StopRole; label: string; title: string }> = [
  { role: 'in', label: '⬇ Be', title: 'Csak ide hozzák az alapanyagot (nem visznek el innen semmit)' },
  { role: 'out', label: '⬆ Ki', title: 'Csak innen viszik el a terméket (ide nem rakodnak le)' },
  { role: 'both', label: '⇅ Mindkettő', title: 'Be és ki is' },
];

const stockText = (stock: Partial<Record<Item, number>>) =>
  (Object.keys(stock) as Item[])
    .filter((k) => (stock[k] ?? 0) >= 1)
    .map((k) => `${ITEMS[k].icon} ${Math.floor(stock[k] ?? 0)}`)
    .join('  ');

/** Lines calling at this stop (a click shows them), and starting a new one from here. */
function StopLines({ st, onLines }: { st: Station; onLines: () => void }) {
  const map = useTerrainMap();
  const sim = useTransport();
  const { lines } = useTransportSnapshot();
  const here = lines.filter((l) => l.stops.includes(st.id));
  const start = (kind: LineKind) => {
    sim.startDraft(kind);
    sim.addDraftStop(st.id);
    onLines();
  };
  const kinds: LineKind[] = isOilLot(st) || isDepot(st) ? ['truck', 'rail'] : [stopKind(st) === 'rail' ? 'rail' : 'truck'];
  return (
    <>
      <div className="ind__lines">
        {here.map((l) => (
          <button
            key={l.id}
            type="button"
            title="Megmutatja a járatot"
            onClick={() => {
              sim.setFocus(l.id);
              onLines();
            }}
          >
            <i style={{ background: l.color }} /> {l.name}
          </button>
        ))}
        {!here.length && <span className="ind__dim">Még nem jár ide járat.</span>}
      </div>
      <div className="ind__roles">
        {kinds.map((k) => {
          const other = (map.stations ?? []).some((s) => s.id !== st.id && (isDepot(s) || isOilLot(s) || (stopKind(s) === 'rail') === (k === 'rail')));
          return (
            <button key={k} type="button" className="ind__start" disabled={!other} title={other ? '' : 'Előbb építs egy másik megállót oda, ahova vinnéd'} onClick={() => start(k)}>
              {k === 'truck' ? '🚚 Kamionjárat innen' : '🚆 Vonatjárat innen'}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** `onLines`: opens the lines' panel. */
export function IndustryPanel({ anchor, onLines }: { anchor: readonly [number, number]; onLines: () => void }) {
  const map = useTerrainMap();
  const terrain = useTerrainStore();
  const interiors = useInteriorStore();
  const prod = interiors.production;
  useProductionVersion();
  useGuide();
  const oil = (map.stations ?? []).find((s) => isOilLot(s) && s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  if (oil) return <OilDepotPanel st={oil} onLines={onLines} />;
  const depot = (map.stations ?? []).find((s) => isDepot(s) && s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  if (depot) return <DepotPanel st={depot} onLines={onLines} />;
  const type = map.cells[anchor[0]][anchor[1]];
  if (type === CellType.CityCenter) return <CityPanel anchor={anchor} />;
  const locked = guide.lockText(type);
  if (locked)
    return (
      <div className="ind">
        <div className="ind__title">
          {INDUSTRY_ICON[type]} {INDUSTRY_NAME[type] ?? 'Épület'}
        </div>
        <div className="panel__hint">{locked}. Addig a bal oldali feladatok visznek tovább.</div>
      </div>
    );
  const fixed = FIXED_PRODUCTION[type];
  const makes = fixed?.makes ?? fixed?.turns?.to;
  const takes = ACCEPTS[type] ?? [];
  const stops = (map.stations ?? []).filter((s) => s.anchor[0] === anchor[0] && s.anchor[1] === anchor[1]);
  const outs = stops.filter(stopGivesOut);
  const shareSum = outs.reduce((a, s) => a + stopShare(s), 0);
  const st = prod.industry(anchor);
  // (A mine gives what is built in it.)
  const mine = type === CellType.Mine ? prod.mine(map, anchor) : null;
  const below = mine?.report();
  // (And so does a lumber mill.)
  const mill = type === CellType.LumberMill ? prod.mill(map, anchor) : null;
  const wood = mill?.report();
  // (A power plant burns what the city asks power for.)
  const plant = type === CellType.PowerPlant ? prod.plant(anchor).report() : null;
  // (A factory: what its line makes.)
  const line = type === CellType.Factory ? prod.floor(anchor).report(0) : null;
  const perMonth = line ? Math.round(line.goodsOut) : below ? Math.round(below.out) : wood ? Math.round(wood.out) : fixed ? Math.round(fixed.rate * 30) : 0;

  const setRole = (s: Station, role: StopRole) => terrain.setStopRole(s.id, { role });
  const setShare = (s: Station, share: number) => terrain.setStopRole(s.id, { share });

  return (
    <div className="ind">
      <div className="ind__title">
        {INDUSTRY_ICON[type]} {INDUSTRY_NAME[type] ?? 'Épület'}
      </div>
      {makes && (
        <div className="ind__row">
          <span>
            Termel: {ITEMS[makes].icon} {ITEMS[makes].label}
            {fixed?.turns && <> (ebből: {ITEMS[fixed.turns.from].icon} {ITEMS[fixed.turns.from].label})</>}
          </span>
          <span className="ind__dim" title="Ennyit tud most, ha mind elviszed">{perMonth} / hó</span>
        </div>
      )}
      {makes && (
        <div className="ind__row" title="Az utolsó hónapok átlaga. Ami nem fér a megállóba, azt meg sem termeli.">
          <span>🚚 Elszállítva</span>
          <span className="ind__dim">{st.takenAvg !== undefined && st.served !== null ? `${Math.round(st.takenAvg)} / hó (${Math.round(st.served * 100)}%)` : 'még nincs adat'}</span>
        </div>
      )}
      {fixed?.burns && (
        <div className="ind__row">
          <span>⚡ Áramot termel a leszállított szénből</span>
          <span className="ind__dim">{formatPower(prod.plantPower(anchor))}</span>
        </div>
      )}
      {plant && plant.need > 0 && plant.step >= PLANT_STEPS && (
        <div className="ind__row">
          <span>🏙️ A város kér</span>
          <span className="ind__dim">{formatPower(plant.need)}</span>
        </div>
      )}
      {takes.length > 0 && (
        <div className="ind__row">
          <span>
            Átvesz: {takes.filter((i) => i !== 'crushed').map((i) => `${ITEMS[i].icon} ${ITEMS[i].label}`).join(', ')}
          </span>
        </div>
      )}

      {type === CellType.Factory && (
        <button type="button" className="ind__enter" onClick={() => interiors.open(anchor)}>
          <b>🪑 Belépés a gyárba</b>
          <span>{line && line.step >= LINE_STEPS ? `a sorod most ${perMonth} árut ad havonta` : line?.state === 'empty' ? 'még üres: gyártósor nélkül nem termel' : 'a gyártósor még nincs kész: nem termel'}</span>
        </button>
      )}

      {mine && below && (
        <button type="button" className="ind__enter" onClick={() => interiors.open(anchor)}>
          <b>⛏️ Belépés a bányába</b>
          <span>
            {below.state === 'setup'
              ? 'még üres: enélkül nem ad szenet — pár perc alatt kiépítheted'
              : below.months !== null
                ? `a fejtett telepek a mostani elszállítással kb. ${Math.max(1, Math.round(below.months))} hónapig tartanak`
                : below.digging >= 1
                  ? 'még nem viszik el a szenét: addig a földben marad'
                  : 'most nem jön fel szén: nézz le, mi hiányzik'}
          </span>
        </button>
      )}

      {wood && (
        <button type="button" className="ind__enter" onClick={() => interiors.open(anchor)}>
          <b>🌲 Belépés a fatelepre</b>
          <span>
            {wood.state === 'setup'
              ? 'még üres: enélkül nem ad deszkát — pár perc alatt beindíthatod'
              : wood.state === 'dry'
                ? 'elfogyott a vágható fa: nézz be, mi hiányzik'
                : wood.short !== null && wood.short < 12
                  ? `többet vágsz, mint amennyi nő: kb. ${Math.max(1, Math.round(wood.short))} hónapra elég a fa`
                  : `havonta kb. ${perMonth} deszkát ad`}
          </span>
        </button>
      )}

      {plant && (
        <button type="button" className="ind__enter" onClick={() => interiors.open(anchor)}>
          <b>⚡ Belépés az erőműbe</b>
          <span>
            {plant.state === 'setup'
              ? 'még nincs kész: enélkül a városnak nincs árama'
              : plant.state === 'nocoal'
                ? 'nincs szén: hozz a bányából'
                : plant.state === 'short'
                  ? `kevés az áram: legfeljebb ${formatPower(plant.cap)}-ot bír`
                  : `legfeljebb ${formatPower(plant.cap)}-ot bír`}
          </span>
        </button>
      )}

      <div className="ind__head">Megállók</div>
      {stops.length === 0 && <div className="panel__hint">Még nincs megállója: rakj le kamionrakodót (4){guide.allows('station') && ' vagy vasútállomást (3)'} az épület valamelyik oldalára.</div>}
      {stops.map((s) => {
        const role = stopRole(s);
        const out = prod.stationStock(s.id);
        const inb = prod.inboundStock(s.id);
        const pct = shareSum > 0 ? Math.round((stopShare(s) / shareSum) * 100) : 0;
        return (
          <div key={s.id} className="ind__stop">
            <div className="ind__stop-name">
              {stopKind(s) === 'truck' ? '🚚 Kamionrakodó' : '🚉 Vasútállomás'} <span className="ind__dim">· {SIDE[s.side]} oldal</span>
            </div>
            <div className="ind__roles">
              {ROLES.map((r) => (
                <button key={r.role} type="button" title={r.title} className={role === r.role ? 'is-on' : ''} onClick={() => setRole(s, r.role)}>
                  {r.label}
                </button>
              ))}
            </div>
            {makes && stopGivesOut(s) && outs.length > 1 && (
              <div className="ind__share" title="A termék ekkora része kerül ebbe a megállóba">
                <input type="range" min={0} max={100} step={5} value={stopShare(s)} onChange={(e) => setShare(s, Number(e.target.value))} />
                <span>{pct}%</span>
              </div>
            )}
            <div className="ind__stock">
              {stockText(out) && <span title="Elszállításra vár">⬆ {stockText(out)}</span>}
              {stockText(inb) && <span title="Leszállítva, felhasználásra vár">⬇ {stockText(inb)}</span>}
            </div>
            <StopLines st={s} onLines={onLines} />
          </div>
        );
      })}
      {stops.length > 0 && (
        <div className="panel__hint">
          <b>Be</b>: ide hozzák az alapanyagot · <b>Ki</b>: innen viszik el a terméket. Ha több megálló ad ki terméket, a csúszkával állíthatod, melyik
          mennyit kapjon.
        </div>
      )}
    </div>
  );
}

/** The city's: how it does, and the way inside (from TOWN_OPENS inhabitants). */
function CityPanel({ anchor }: { anchor: readonly [number, number] }) {
  const interiors = useInteriorStore();
  const { town } = useCity();
  const city = useCitySnapshot();
  useSyncExternalStore(town.subscribe, town.getVersion);
  const r = town.founded ? town.report() : null;
  const opens = `${TOWN_OPENS.toLocaleString('hu-HU')} lakosnál nyílik meg`;
  return (
    <div className="ind">
      <div className="ind__title">🏙️ Város</div>
      <div className="ind__row">
        <span>👥 {city.population.toLocaleString('hu-HU')} lakos</span>
        <span className="ind__dim">{r ? `${r.homes} ház, ${r.places} úti cél` : opens}</span>
      </div>
      <div className="ind__city">
        <CityNeeds city={city} />
        <div className={`citycard__growth citycard__growth--${city.growth}`}>{growthText(city)}</div>
      </div>
      <button type="button" className="ind__enter" disabled={!r} onClick={() => interiors.open(anchor)}>
        <b>{r ? '🏙️ Belépés a városba' : '🔒 A város belseje'}</b>
        <span>
          {!r
            ? `${opens}: onnantól te építed az utcáit`
            : r.state === 'cut'
              ? `${r.cut} ház nincs bekötve: addig nem nő a város`
              : r.state === 'jam'
                ? 'bedugultak az utcák: addig nem nő a város'
                : `az emberek ${Math.round(r.flow * 100)}%-a odaér, ahova menne`}
        </span>
      </button>
      {town.gifts.length > 0 && <div className="panel__hint">🎁 Negyedévi ajándék vár bent: válassz belőle.</div>}
    </div>
  );
}

/**
 * A freight depot's panel: what's in it, and how much of each kind it takes at
 * most (so that one kind can't fill the room the others share).
 */
function DepotPanel({ st, onLines }: { st: Station; onLines: () => void }) {
  const map = useTerrainMap();
  const terrain = useTerrainStore();
  const prod = useInteriorStore().production;
  useProductionVersion();
  const sim = useTransport();
  const { lines } = useTransportSnapshot();
  const stock = prod.stationStock(st.id);
  const total = Math.floor(prod.stationTotal(st.id));
  const here = lines.filter((l) => l.stops.includes(st.id));
  const items = (Object.keys(ITEMS) as Item[]).filter(
    (i) => (stock[i] ?? 0) >= 1 || st.limits?.[i] !== undefined || here.some((l) => lineItems(map, l).includes(i)),
  );
  const waiting = here.flatMap((l) => sim.fullMarks(l.id)).filter((m) => m.stop === st.id).length > 0;
  return (
    <div className="ind">
      <div className="ind__title">🏬 Raktár</div>
      <div className="ind__row">
        <span>Készlet</span>
        <span className={total >= DEPOT_CAPACITY ? 'ind__warn' : 'ind__dim'}>
          {total} / {DEPOT_CAPACITY}
        </span>
      </div>
      <div className="ind__bar">
        {items.map((i) => (
          <div key={i} title={ITEMS[i].label} style={{ width: `${((stock[i] ?? 0) / DEPOT_CAPACITY) * 100}%`, background: ITEMS[i].color }} />
        ))}
      </div>
      {total >= DEPOT_CAPACITY && <div className="ind__warn">⛔ Tele van: több járat kell, ami elviszi az árut.</div>}
      {total < DEPOT_CAPACITY && waiting && <div className="ind__warn">❗ Van jármű, ami nem tudta mindenét lerakni.</div>}

      <div className="ind__head">Járatok</div>
      <div className="ind__stop">
        <StopLines st={st} onLines={onLines} />
      </div>
      <div className="ind__head">Miből mennyi lehet?</div>
      {items.length === 0 && <div className="panel__hint">Még nem jár ide járat. Ha indítasz egyet, itt állíthatod, miből mennyi férjen be.</div>}
      {items.map((i) => {
        const limit = depotLimit(st, i);
        const n = Math.floor(stock[i] ?? 0);
        return (
          <div key={i} className="ind__stop">
            <div className="ind__row">
              <span className="ind__stop-name">
                {ITEMS[i].icon} {ITEMS[i].label}
              </span>
              <span className={n >= limit ? 'ind__warn' : 'ind__dim'}>most {n}</span>
            </div>
            <div className="ind__share" title="Ebből legfeljebb ennyi lehet a raktárban">
              <input
                type="range"
                aria-label={`${ITEMS[i].label}: legfeljebb`}
                min={0}
                max={DEPOT_CAPACITY}
                step={20}
                value={limit}
                onChange={(e) => terrain.setDepotLimit(st.id, i, Number(e.target.value))}
              />
              <span className="ind__num">max. {limit}</span>
            </div>
            {n > limit && (
              <div className="ind__roles">
                <button type="button" title="Pénzt nem kapsz érte" onClick={() => prod.discard(st.id, i, limit)}>
                  🗑 {n - limit} fölösleges kidobása
                </button>
              </div>
            )}
          </div>
        );
      })}
      <div className="panel__hint">
        A {DEPOT_CAPACITY} hely közös. Ha az egyik áruból kevesebbet engedsz, a többinek mindig marad hely. Ami nem fér be, a járművön marad: az nem áll meg,
        hanem továbbmegy (❗), és ha közben sem lett hely, visszaviszi oda, ahol felrakta.
      </div>
    </div>
  );
}

/**
 * An oil depot's panel: its tanks, and its upgrades — one more truck loading
 * bay / rail loading track at a time (the model is swapped for a bigger one;
 * the lot widens, so there must be free flat land beside it).
 */
function OilDepotPanel({ st, onLines }: { st: Station; onLines: () => void }) {
  const map = useTerrainMap();
  const terrain = useTerrainStore();
  const game = useGame();
  useGameSnapshot(); // the money (can we afford it)
  const interiors = useInteriorStore();
  const prod = interiors.production;
  useProductionVersion();
  const bays = st.bays ?? 2;
  const tracks = st.tracks ?? 1;
  const refinery = isRefinery(st);
  const oil = Math.floor((refinery ? prod.inboundStock(st.id).oil : prod.stationStock(st.id).oil) ?? 0);
  const fuel = Math.floor(prod.stationStock(st.id).fuel ?? 0);
  const inside = refinery ? prod.refine(st.id) : null, work = inside?.report();
  const grow = (b: number, t: number, price: number) => {
    if (oilUpgradeProblem(map, st, b, t) || !game.canAfford(price)) return;
    const next = terrain.upgradeOilDepot(st.id, b, t);
    if (!next) return;
    game.spend(price);
    selection.set([next.anchor[0], next.anchor[1]]); // the lot's corner moved
  };
  const rows = [
    { label: '🚚 Töltőállás (kamion)', n: bays, max: MAX_TRUCK_BAYS, price: OIL_BAY_PRICE, b: bays + 1, t: tracks },
    { label: '🚆 Vágány (vonat)', n: tracks, max: MAX_RAIL_TRACKS, price: OIL_TRACK_PRICE, b: bays, t: tracks + 1 },
  ];
  return (
    <div className="ind">
      <div className="ind__title">{refinery ? '🏭 Finomító' : '🛢️ Olajdepó'}</div>
      {refinery ? (
        <>
          <div className="ind__row" title="Kamionnal / vonattal hozott olaj, feldolgozásra vár">
            <span>Beérkezett olaj</span>
            <span className={oil >= INBOUND_CAPACITY ? 'ind__warn' : 'ind__dim'}>
              🛢️ {oil} / {INBOUND_CAPACITY}
            </span>
          </div>
          <div className="ind__row" title="Elszállításra vár (a város veszi meg)">
            <span>Benzin</span>
            <span className={fuel >= OIL_DEPOT_CAPACITY ? 'ind__warn' : 'ind__dim'}>
              ⛽ {fuel} / {OIL_DEPOT_CAPACITY}
            </span>
          </div>
          {work && work.step >= REFINERY_STEPS && (
            <div className="ind__row" title="Ennyi benzin készül most, havi ütemre számolva">
              <span>Most készül</span>
              <span className={work.state === 'ok' ? 'ind__dim' : 'ind__warn'}>
                {Math.round(work.fuel)} ⛽ / hó{work.waste > 0.01 ? ` · ${Math.round(work.waste * 100)}% elég a fáklyán` : ''}
              </span>
            </div>
          )}
          <button type="button" className="ind__enter" onClick={() => interiors.open(st.anchor)}>
            <b>🗼 Belépés a finomítóba</b>
            <span>
              {!work || work.state === 'setup'
                ? inside?.empty
                  ? 'még üres: enélkül nem készül benzin'
                  : 'még nincs összekötve: nem készül benzin'
                : work.state === 'full'
                  ? 'áll, mert nem fér több benzin: vigyétek a városba'
                  : work.state === 'nooil'
                    ? 'nincs olaj: hozz ide az olajdepóból'
                    : `100 olajból ${Math.round(work.outcome.fuel)} benzint csinál`}
            </span>
          </button>
        </>
      ) : (
        <div className="ind__row">
          <span>Tartályok</span>
          <span className={oil >= OIL_DEPOT_CAPACITY ? 'ind__warn' : 'ind__dim'}>
            🛢️ {oil} / {OIL_DEPOT_CAPACITY}
          </span>
        </div>
      )}
      <div className="ind__head">Járatok</div>
      <div className="ind__stop">
        <StopLines st={st} onLines={onLines} />
      </div>
      <div className="ind__head">Bővítés</div>
      {rows.map((r) => {
        const full = r.n >= r.max;
        const why = full ? null : oilUpgradeProblem(map, st, r.b, r.t);
        const poor = !full && !why && !game.canAfford(r.price);
        return (
          <div key={r.label} className="ind__stop">
            <div className="ind__row">
              <span>{r.label}</span>
              <span className="ind__dots">
                {'●'.repeat(r.n)}
                <span className="ind__dots--off">{'●'.repeat(r.max - r.n)}</span>
              </span>
            </div>
            <div className="ind__roles">
              <button type="button" disabled={full || !!why || poor} onClick={() => grow(r.b, r.t, r.price)}>
                {full ? 'Elérte a maximumot' : `+ 1 · $${r.price.toLocaleString('hu-HU')}`}
              </button>
            </div>
            {why && <div className="ind__dim">{why}</div>}
            {poor && <div className="ind__dim">Nincs elég pénz</div>}
          </div>
        );
      })}
      <div className="panel__hint">
        Több töltőállásnál egyszerre több kamion tölthet, több vágánynál egyszerre több vonat (a vágányokat váltóval kösd össze). A telek kiszélesedik: a kamionos
        oldal az egyik, a vasúti a másik irányba, ott szabad, sík terület kell.
      </div>
    </div>
  );
}

