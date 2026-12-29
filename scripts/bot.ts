/**
 * An automatic player for checking the balance: builds a usual network
 * (mill → factory → city, a second mill → city, mine → power plant) with the
 * game's own tools and prices, then buys trucks / expands month by month.
 *   npm run bot -- <seeds, e.g. 3,4,5> [days] [starting money] [quiet] [nocontracts] [notown] [guide]
 * With `guide` it plays the first four chapters (guide.ts), building PACE days after each opens, as a newcomer would.
 * It plays the inside of the city too (a mayor who joins everything; with `notown` it never opens),
 * and raises the city a level as soon as it may and has the money.
 */
import * as S from '../src/sim';
import { Mayor } from '../tests/helpers/mayor';

type P = [number, number];
const [seeds = '3,4,5', days = '900', money = '50000', ...flags] = process.argv.slice(2);
const quiet = flags.includes('quiet');
const { CellType } = S;
/** Days (= seconds at the normal speed) a newcomer takes to build what a chapter asks for. */
const PACE = 300;
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function play(seed: number, DAYS: number, start: number): string {
  const terrain = new S.TerrainStore({ seed });
  const game = new S.GameState(start);
  const sim = new S.TransportSim();
  const prod = new S.ProductionSim();
  const city = new S.CityDevelopment(terrain.getMap());
  let q = seed * 97 + 5;
  const rng = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const board = new S.ContractBoard(rng);
  const alerts = new S.AlertCenter();
  let day = 0;
  const log = (...x: unknown[]) => quiet || console.log(`  ${day}. nap`, ...x);

  // ---- building, as the player would
  const all = (t: S.CellType) => {
    const out: P[] = [];
    terrain.getMap().cells.forEach((r, x) => r.forEach((c, z) => c === t && out.push([x, z])));
    return out;
  };
  const near = (list: P[], to: readonly number[]) => [...list].sort((a, b) => dist(a, to) - dist(b, to));
  const last = () => (terrain.getMap().stations ?? []).at(-1)!;
  const pay = (n: number, cat?: 'vehicles') => game.spend(n, cat) || (log('nincs rá pénz', n), false);
  const stop = (at: P, to: readonly number[]): S.Station | null => {
    const sides = (['N', 'S', 'W', 'E'] as const).map((s) => ({ s, d: dist(S.stationGeom(at, s, 0, true).track[2], to) })).sort((a, b) => a.d - b.d);
    for (const { s } of sides) if (terrain.buildStation(at, s, 'truck', 0)) return pay(S.TOOLS.truckstop.cost) ? last() : null;
    return null;
  };
  const cityStop = (to: readonly number[]): S.Station | null => {
    const spots: Array<{ s: S.Side; a: P; d: number }> = [];
    for (const s of ['N', 'S', 'W', 'E'] as const)
      for (let k = 0; k < terrain.getMap().size; k++) {
        const a = S.cityAnchor(terrain.getMap(), s, k);
        if (a && !S.stationProblem(terrain.getMap(), a, s, 0, true)) spots.push({ s, a, d: dist(S.stationGeom(a, s, 0, true).track[2], to) });
      }
    for (const { s, a } of spots.sort((p, r) => p.d - r.d)) if (terrain.buildStation(a, s, 'truck', 0)) return pay(S.TOOLS.truckstop.cost) ? last() : null;
    return null;
  };
  const planned = (a: readonly number[], b: readonly number[]) => {
    const plan = new S.PathPlan();
    plan.drawBegin(terrain.getMap(), { x: a[0], z: a[1] }, CellType.Road);
    plan.drawTo(terrain.getMap(), { x: b[0], z: b[1] });
    return plan.getSnapshot();
  };
  const road = (a: P, b: P) => {
    const r = planned(a, b);
    if (r.blocked) return log('nincs út:', r.why);
    if (pay(S.planCost(terrain.getMap(), r, 'main'))) terrain.buildPath(r.previewPath, 'main', r.spans);
  };
  const lines: Array<{ id: number; from: S.Station; to: S.Station; name: string }> = [];
  const connect = (a: S.Station | null, b: S.Station | null, name: string) => {
    if (!a || !b) return log('nem fér ki:', name);
    // Both ends of both yards.
    for (const [i, j] of [[5, 0], [0, 5]]) road(S.geomOf(a).track[i] as P, S.geomOf(b).track[j] as P);
    sim.startDraft('truck');
    sim.addDraftStop(a.id);
    sim.addDraftStop(b.id);
    if (!pay(S.TRUCK_PRICE, 'vehicles')) return sim.cancelDraft();
    const l = sim.finishDraft()!;
    sim.setFullLoad(l.id, true);
    lines.push({ id: l.id, from: a, to: b, name });
    log('új járat:', name, 'pénz', Math.round(game.getMoney()));
  };

  const cc = all(CellType.CityCenter);
  const mid = [cc.reduce((a, c) => a + c[0], 0) / cc.length, cc.reduce((a, c) => a + c[1], 0) / cc.length];
  const factories = near(all(CellType.Factory), mid);
  const [plant, plantB] = near(all(CellType.PowerPlant), mid);
  const plants: P[] = [plant as P];
  const mines = near(all(CellType.Mine), plant);
  const mills = all(CellType.LumberMill);
  const used = new Set<string>();
  const mill = (to: readonly number[]) => {
    const m = near(mills.filter((x) => !used.has(String(x))), to)[0];
    if (m) used.add(String(m));
    return m ?? null;
  };
  let f1 = null as S.Station | null, sCity = null as S.Station | null, p1 = null as S.Station | null;
  let firstMill = null as S.Station | null, goodsOut = null as S.Station | null;
  const openGoods = () => {
    // (In the chapters the first mill serves both.)
    const m1 = (firstMill?.anchor as P | undefined) ?? mill(factories[0])!;
    f1 = stop(factories[0], m1);
    connect(firstMill ?? stop(m1, factories[0]), f1, 'fatelep → gyár');
    sCity ??= cityStop(factories[0]);
    // (A yard of its own for what goes out: the lorries with planks don't stand in its way.)
    const out = stop(factories[0], mid) ?? f1;
    if (f1 && out && out !== f1) {
      terrain.setStopRole(f1.id, { role: 'in' });
      terrain.setStopRole(out.id, { role: 'out' });
    }
    goodsOut = out;
    connect(out, sCity, 'gyár → város');
  };
  const openCoal = () => {
    p1 = stop(plant, mines[0]);
    connect(stop(mines[0], plant), p1, 'bánya → erőmű');
  };
  const guided = flags.includes('guide'), guide = new S.Guide();
  if (!guided) {
    openGoods();
  }
  /** Inside a mine: the easiest seam first, more when it is taken away, new ground when the coal runs low. */
  let mineSpent = 0;
  prod.onInside = (e) => {
    if (e.money) game.earn(e.money);
    if ('quiet' in e && e.quiet) return;
    log(e.icon, e.text);
  };
  /** How big a mine / a mill is to be (0–4): one step more when most of what it gives is taken away. */
  const sizes = new Map<string, { size: number; since: number }>();
  const sizeOf = (at: P) => sizes.get(String(at))?.size ?? 1;
  const judge = () => {
    for (const at of [...mines, ...mills] as P[]) {
      const { served } = prod.industry(at), s = sizes.get(String(at)) ?? { size: 1, since: 0 };
      if (served === null) continue;
      s.since++;
      if (s.since >= 3 && s.size < 4 && served >= 0.7) Object.assign(s, { size: s.size + 1, since: 0 });
      sizes.set(String(at), s);
    }
  };
  const mineAt = (at: P) => {
    const m = prod.mine(terrain.getMap(), at), r = m.report();
    const want = [12, 18, 26, 34, 45][sizeOf(at)], low = r.digging < 2 * r.out || !r.out;
    const digging = [...m.galleries.values()].some((g) => g.miner > 0 && g.len < g.goal);
    if (digging || (r.out >= want * 0.8 && !low)) return;
    if (r.left - r.digging < 100 && game.getMoney() > S.territoryPrice(m.owned) + 4000) {
      game.spend(S.territoryPrice(m.owned));
      mineSpent += S.territoryPrice(m.owned);
      m.buyTerritory();
      log('új terület a bányában');
    }
    const goal = low ? want + r.out : want, cost = m.settlePrice(goal);
    if (cost > game.getMoney()) return;
    game.spend(cost);
    mineSpent += cost;
    m.settle(goal);
    if (cost) log('bánya kiépítve', cost, 'bér / hó', m.wages());
  };

  /** Inside a factory: a line for the planks it gets, a bigger one when they pile up. */
  let lineSpent = 0, saving = false;
  const lineAt = (at: P) => {
    const f = prod.floor(at), want = f.pieces.length && prod.planksAt(terrain.getMap(), at) < 60 ? 0 : f.pieces.length ? 32 : 16;
    const cost = f.settlePrice(want);
    if (want === 32 && !cost)
      for (const k of ['robots', 'forklift'] as const)
        if (!saving && !f.upgrades.has(k) && game.getMoney() > S.FACTORY_UPGRADES[k].cost + 2000) {
          game.spend(S.FACTORY_UPGRADES[k].cost);
          lineSpent += S.FACTORY_UPGRADES[k].cost;
          f.buyUpgrade(k);
          log('fejlesztés a gyárban:', S.FACTORY_UPGRADES[k].label);
          return;
        }
    if (!want || cost > game.getMoney()) return;
    if (cost) game.spend(cost);
    lineSpent += cost;
    f.settle(want);
    if (cost) log('gyártósor', cost);
  };
  if (!guided) lineAt(factories[0]);

  /** Inside a lumber mill: people, machines and land (more when the wood runs short). */
  let millSpent = 0, expansions = 0;
  const millAt = (at: P) => {
    const m = prod.mill(terrain.getMap(), at), r = m.report();
    const want = [14, 16, 24, 34, 45][sizeOf(at)];
    if (r.step === 4 && Math.min(r.cut, r.haul, r.line, r.grow) >= want * 0.95) return;
    const cost = m.settlePrice(want);
    // (A bigger one only when what it makes is taken away, and money is left for the trucks.)
    if (cost > game.getMoney() - (r.step === 4 ? 2500 : 0) || lines.some((l) => String(l.from.anchor) === String(at) && prod.stationTotal(l.from.id) > 90)) return;
    if (cost) game.spend(cost);
    millSpent += cost;
    m.settle(want);
    if (cost) log('fatelep kiépítve', cost, 'bér / hó', m.wages(), 'parcella', m.owned.length);
  };
  const millsUsed = () => [...used].map((k) => k.split(',').map(Number) as P);
  millsUsed().forEach(millAt);

  /** Inside the power plant: a bigger one before the city outgrows it. */
  let plantSpent = 0;
  const plantAt = (at: P = plant as P) => {
    const p = prod.plant(at), r = p.report();
    let want = Math.max(400, Math.min(3700, (Math.max(750, city.powerDemand()) * 1.35) / plants.length));
    if (r.step === 5 && r.cap >= want) return;
    // New burners cost less than the bigger one.
    const { cost: burn } = S.PLANT_UPGRADES.burners;
    if (r.cap > 2500 && !p.upgrades.has('burners') && p.settlePrice(want) > burn && game.getMoney() > burn + 1500) {
      game.spend(burn);
      plantSpent += burn;
      p.buyUpgrade('burners');
      log('fejlesztés az erőműben: bírja', Math.round(p.capacity()), 'MW');
      return;
    }
    // (Too dear all at once: a smaller step.)
    if (want > 2200 && r.cap < 2000 && p.settlePrice(want) > game.getMoney() - 1500) want = 2200;
    // (A newcomer's first one is the smallest that works.)
    if (r.step < 5 && (guided || p.settlePrice(want) > game.getMoney())) want = 400;
    const cost = p.settlePrice(want);
    saving = !!cost && r.step === 5 && r.cap < (city.powerDemand() * 1.05) / plants.length;
    if (!cost || cost > game.getMoney() - (r.step === 5 ? 1500 : 0)) return;
    saving = false;
    game.spend(cost);
    plantSpent += cost;
    p.settle(want);
    log('erőmű kiépítve', cost, 'bírja', Math.round(p.capacity()), 'MW');
  };
  const openPlanks = () => {
    const m2 = guided ? (guide.placeOf(terrain.getMap(), 'mill') as P) : mill(mid);
    if (m2) used.add(String(m2));
    const gate = m2 && (cityStop(m2) ?? sCity);
    const yard = m2 && stop(m2, mid);
    connect(yard, gate, 'fatelep → város');
    if (guided) [sCity, firstMill] = [gate, yard];
    millsUsed().forEach(millAt);
  };
  if (!guided) openPlanks();
  // The chapters: what each opens is built at its start.
  const OPENING = [openPlanks, () => (openGoods(), millsUsed().forEach(millAt), lineAt(factories[0])), () => {}, () => (openCoal(), mineAt(mines[0]), plantAt())];
  let chapterAt = 0, opened = false;
  const follow = () => {
    if (!guided || guide.over) return;
    guide.update({ map: terrain.getMap(), transport: sim, production: prod, city: city.getSnapshot(), town: city.town });
    const g = guide.getSnapshot();
    if (!opened && day - chapterAt >= PACE) {
      opened = true;
      // (The card says so, too: a loan, if it is short of money.)
      if (g.chapter && game.getMoney() < 7000) game.borrow();
      OPENING[g.chapter]();
    }
    if (!g.won) return;
    const pays = guide.claim();
    game.reward(pays);
    log(`— ${g.chapter + 1}. fejezet kész, jutalom ${pays}, pénz ${Math.round(game.getMoney())}`);
    chapterAt = day;
    opened = false;
  };

  let lastExp = 0, mine2 = false;
  const expand = () => {
    const m = expansions === 0 ? mill(factories[0]) : null;
    if (m) connect(stop(m, factories[0]), f1, '3. fatelep → gyár');
    else if (expansions === 1 && factories[1]) {
      const f2 = stop(factories[1], mid);
      connect(f2, cityStop(factories[1]) ?? sCity, '2. gyár → város');
      lineAt(factories[1]);
      const m4 = mill(factories[1]);
      if (m4) connect(stop(m4, factories[1]), f2, '4. fatelep → 2. gyár');
    } else return;
    expansions++;
    lastExp = day;
  };

  /** Petrol, from the second level on: rig → pipe → depot → refinery → city. */
  let oilSpent = 0, worksSize = 1, works = null as number | null;
  const lot = (kind: 'oil' | 'refinery', to: readonly number[], far: readonly number[], way: readonly number[]): S.Station | null => {
    const map = terrain.getMap(), spots: Array<{ x: number; z: number; rot: 0 | 1 | 2 | 3; d: number }> = [];
    for (let x = 2; x < map.size - 9; x++)
      for (let z = 2; z < map.size - 9; z++) {
        const d = dist([x + 3, z + 3], to) + 0.3 * dist([x + 3, z + 3], far);
        if (d < 60 && (kind === 'oil' || dist([x + 3, z + 3], to) > 14)) for (const rot of [0, 1, 2, 3] as const) spots.push({ x, z, rot, d });
      }
    for (const { x, z, rot } of spots.sort((a, b) => a.d - b.d)) if (!S.oilDepotProblem(map, x, z, rot) && terrain.buildOilDepot(x, z, rot, kind)) {
      if (!planned(S.oilStub(last()), way).blocked) return last();
      const [a, b] = S.oilStub(last());
      terrain.bulldoze(a, b);
    }
    return null;
  };
  const openOil = () => {
    const rig = S.rigAnchor(terrain.getMap()), shore = S.rigShore(terrain.getMap());
    if (!rig || !shore) return;
    const from = game.getMoney(), gate = cityStop(shore) ?? sCity!, door = S.geomOf(gate).track[0];
    const depot = lot('oil', shore, mid, door), plant = depot && lot('refinery', S.oilCenter(depot), mid, S.oilStub(depot));
    if (!depot || !plant) return log('nem fér ki az olaj');
    const edge = S.oilCells(depot).map((c) => [c.x, c.z] as P).sort((a, b) => dist(a, rig) - dist(b, rig))[0];
    terrain.layPipe(S.pipePath([rig[0], rig[1]], edge));
    if (!S.pipedDepots(terrain.getMap()).includes(depot.id)) log('a cső nem ér oda');
    pay(S.TOOLS.oildepot.cost + S.TOOLS.refinery.cost + 2500);
    const inside = prod.refine((works = plant.id));
    pay(inside.settlePrice(1));
    inside.settle(1);
    const yard = S.geomOf(gate).track;
    for (const [a, b] of [[S.oilStub(depot), S.oilStub(plant)], [S.oilStub(plant), yard[0]], [S.oilStub(plant), yard[5]]] as P[][]) road(a, b);
    for (const [a, b, name] of [[depot, plant, 'olajdepó → finomító'], [plant, gate, 'finomító → város']] as const) {
      sim.startDraft('truck');
      sim.addDraftStop(a.id);
      sim.addDraftStop(b.id);
      if (!pay(S.TRUCK_PRICE, 'vehicles')) return sim.cancelDraft();
      lines.push({ id: sim.finishDraft()!.id, from: a, to: b, name });
    }
    oilSpent = from - game.getMoney();
    log('⛽ olaj:', oilSpent);
  };

  // ---- the game (what the drivers do in the browser)
  let jam = -1, bonus = 0, low = Infinity;
  /** The day each level was reached; what the next one was short of, in days. */
  const reached: number[] = [];
  let lacks: Record<string, number> = {};
  const told = new Map<string, number>();
  sim.onDeliver = (item, n, to) => {
    const c = S.clientOf(terrain.getMap(), to, item);
    if (c) board.delivered(item, n, c);
    if (c === 'city') guide.delivered(item, n);
  };
  board.onSettle = (c, ok) => {
    const n = ok ? c.reward : -c.penalty;
    bonus += n;
    game.settleContract(n);
    log(ok ? 'szerződés kész:' : 'szerződés lejárt:', c.amount, c.item, '→', c.to, `${Math.round(c.done)}/${c.amount}`, n);
  };
  /** Put by for the next big thing: the level itself, or the petrol it needs. */
  const put = (c: S.CitySnapshot) => (c.ready ? S.CITY_LEVELS[c.level + 1].price : c.level >= 2 && !oilSpent ? 16000 : 0);
  const mayor = new Mayor(city.town, true);
  let townSpent = 0, townPay = 0;
  city.town.till = { has: () => game.getMoney() - 2000, take: (n) => (n > 0 ? void game.spend(n) : game.refund(-n)) };
  let month = new Date(game.getSnapshot().dateMs).getUTCMonth();
  for (day = 1; day <= DAYS; day++) {
    for (let i = 0; i < 20; i++) {
      prod.tick(0.05, terrain.getMap());
      sim.tick(0.05, terrain.getMap(), prod, (a, id) => game.earn(a, id), city);
    }
    for (let i = 0; i < 4; i++) game.tickClock(0.25);
    const now = game.getSnapshot().dateMs;
    prod.setNeed(city.powerDemand(), city.winterShare(), now);
    city.setPower(prod.powerSupply());
    if (!flags.includes('notown')) {
      if (city.town.founded) city.town.welcome();
      const map = terrain.getMap(), sides = (map.stations ?? []).filter((s) => map.cells[s.anchor[0]][s.anchor[1]] === CellType.CityCenter).map((s) => s.side);
      city.setSides([...new Set(sides)] as Parameters<typeof city.setSides>[0]);
      for (let i = 0; i < 10; i++) city.town.tick(0.1);
      const pay = city.town.takePay();
      townPay += pay;
      game.earn(pay);
      // (No line and little else while it saves up for the power plant: without power the city doesn't grow anyway.)
      mayor.purse = saving ? 0 : Math.max(0, game.getMoney() - 12000 - put(city.getSnapshot()));
      if (city.town.founded && day % 4 === 0 && game.getMoney() > (saving ? 14500 : 8000)) mayor.work();
      if (mayor.spent > townSpent) game.spend(mayor.spent - townSpent);
      townSpent = mayor.spent;
    }
    city.advance(1, now);
    for (const [line, amount] of city.takeDue()) game.earn(amount, line);
    board.advance(now);
    follow();
    const c = city.getSnapshot();
    for (const k of c.next?.checks ?? []) if (!k.ok && c.holiday === null) lacks[k.id] = (lacks[k.id] ?? 0) + 1;
    const price = S.CITY_LEVELS[c.level + 1]?.price ?? 0;
    if (c.ready && game.getMoney() < price + 5000) lacks.pénz = (lacks.pénz ?? 0) + 1;
    if (c.ready && game.getMoney() >= price + (price ? 5000 : 0) && (!guided || guide.getSnapshot().chapter > 1) && (!price || game.spend(price)) && city.rise()) {
      reached.push(day);
      log(`🎉 ${c.level + 1}. szint, ${price} $ · addig hiányzott (nap):`, JSON.stringify(lacks));
      lacks = {};
      if (!guided && !c.level) {
        openCoal();
        mineAt(mines[0]);
        plantAt();
      }
    }
    // (Three weeks are enough to join what is new.)
    if (city.getSnapshot().holiday !== null && city.getSnapshot().holiday! < S.HOLIDAY_DAYS - 25) {
      // (A new district wants its streets first; without the money for them it tries again tomorrow.)
      if (city.town.districts) mayor.prepare(city.town.districts > 1 && game.getMoney() > 25_000);
      city.startLife();
    }
    alerts.update(day, S.findProblems({ map: terrain.getMap(), transport: sim, production: prod, city: c, history: game.getSnapshot().history }));
    for (const t of alerts.getSnapshot().toasts) {
      told.set(t.text, (told.get(t.text) ?? 0) + 1);
      log('⚠', t.text);
      alerts.dropToast(t.id);
    }
    // Trucks standing for 2 months in a row: a gridlock.
    const stuck = sim.allTrucks().filter((t) => t.blocked > 60);
    if (stuck.length && jam < 0) {
      jam = day;
      log('BEDUGULT:', stuck.map((t) => `${t.id}. kamion (${t.lineId}. járat)`).join(', '));
    } else if (!stuck.length) jam = -1;
    if (game.getSnapshot().bankrupt) {
      log('CSŐD');
      break;
    }
    const m = new Date(now).getUTCMonth();
    if (m === month) continue;
    month = m;
    const lineCost: Record<number, number> = {};
    let running = 0;
    for (const l of sim.getSnapshot().lines) running += lineCost[l.id] = S.runningOf(l, sim.dirtShare(l.id));
    game.closeMonth({ upkeep: S.upkeepOf(terrain.getMap()).reduce((a, i) => a + i.cost, 0) + city.town.transit.upkeep() + city.town.upkeep(), running, wages: prod.wages(city.getSnapshot().level), power: prod.powerBill(), lineCost, learning: guided && !guide.over });
    prod.closeMonth();
    judge();
    sim.closeMonth();
    board.closeMonth(now, terrain.getMap());
    const books = game.getSnapshot().lastMonth!;
    const rec: S.MonthRecord['lines'] = {};
    for (const l of sim.getSnapshot().lines) rec[l.id] = { income: books.lineIncome[l.id] ?? 0, cost: lineCost[l.id], units: sim.lineStats(l.id).last?.units ?? 0, speed: null, held: null };
    game.pushHistory({ month: 0, cat: books.cat, money: game.getMoney(), lines: rec, population: c.population, powerSupply: 0, powerDemand: 0, sat: { goods: null, plank: null, power: null } });
    low = Math.min(low, game.getMoney());

    if (guided && !guide.over && !quiet) log(`  ${guide.getSnapshot().chapter + 1}. fejezet, pénz ${Math.round(game.getMoney())} lakos ${c.population}, építkezés ${Math.round((c.site?.done ?? 1) * 100)}% · bevétel ${Math.round(books.cat.income)} · fenntartás ${Math.round(books.cat.upkeep)} jármű ${Math.round(books.cat.running)} bér ${Math.round(books.cat.wages)} építés ${Math.round(books.cat.build + books.cat.vehicles)} · deszka / áru ${Math.round(c.rate.plank ?? 0)} / ${Math.round(c.rate.goods ?? 0)}`);

    // ---- the player's month
    if (!flags.includes('nocontracts') && (!guided || guide.over)) {
      const { avg } = board.exportState();
      for (const o of board.getSnapshot().offers) if (o.amount / o.months <= 1.3 * (avg[`${o.item}>${o.to}`] ?? 0)) board.accept(o.id, now);
    }
    const short = (...ids: string[]) => c.next?.checks.some((k) => ids.includes(k.id) && !k.ok) ?? false;
    for (const l of lines) {
      const L = sim.getSnapshot().lines.find((x) => x.id === l.id)!;
      // Planks pile up at a factory: no more trucks for them, and one less when it is nearly full (they would only stand in its yard).
      const pile = factories.some((f) => String(f) === String(l.to.anchor)) ? prod.planksAt(terrain.getMap(), l.to.anchor) : 0;
      if (pile > 200 && L.vehicles > 1) sim.setVehicles(l.id, L.vehicles - 1);
      if (pile > 100) continue;
      const dark = l.to === p1 && prod.plant(plant).report().state === 'nocoal';
      if (prod.stationTotal(l.from.id) >= (dark ? 12 : 40) && L.vehicles < 10 && (S.lineUse(sim.lineStats(l.id).last ?? sim.lineStats(l.id).month)?.held ?? 0) < 0.25 && game.getMoney() > (saving && l.to !== p1 ? (c.level > 2 ? 14500 : 6000) : saving || dark || (l.name.includes('finomító') && short('fuel')) ? 2500 : 6000) && pay(S.TRUCK_PRICE, 'vehicles')) sim.setVehicles(l.id, L.vehicles + 1);
    }
    if (!mine2 && short('power') && c.level && day > 200 && game.getMoney() > 10000) {
      mine2 = true;
      connect(stop(mines[1], plant), p1, '2. bánya → erőmű');
      mineAt(mines[1]);
    }
    for (const { anchor } of prod.mineList()) mineAt(anchor);
    millsUsed().forEach(millAt);
    if (plants.length === 1 && plantB && mines[2] && c.population > 5200 && game.getMoney() > 45000) {
      plants.push(plantB as P);
      connect(stop(mines[2], plantB), stop(plantB, mines[2]), 'bánya → 2. erőmű');
      mineAt(mines[2]);
    }
    if (works !== null && short('fuel') && c.level >= 3)
      for (const size of [2, 3] as const) {
        const inside = prod.refine(works), cost = inside.settlePrice(size);
        if (cost && game.getMoney() > cost + 8000 && size > worksSize) {
          pay(cost);
          inside.settle(size);
          worksSize = size;
          break;
        }
      }
    if (p1) for (const p of plants) plantAt(p);
    if (f1) lineAt(factories[0]);
    if (expansions > 1) lineAt(factories[1]);
    if (guided && !guide.over) continue;
    if (!oilSpent && c.level >= 2 && !saving && game.getMoney() > 26000) openOil();
    if ((short('goods', 'plank') || c.population > 2500) && day - lastExp > 120 && !saving && game.getMoney() > 12000 + (oilSpent ? 0 : put(c))) expand();
    if (!quiet && Math.round(day / 30) % 4 === 0) {
      const sat = Object.fromEntries(Object.entries(c.satisfaction ?? {}).map(([k, v]) => [k, Math.round(v * 100)]));
      log('pénz', Math.round(game.getMoney()), 'lakos', c.population, `${c.level}. szint, ${Math.round(c.next?.days ?? 0)} napja jó, hiányzott`, JSON.stringify(lacks), JSON.stringify(sat), 'kamionok', sim.getSnapshot().lines.map((l) => l.vehicles).join(), 'bevétel', books.cat.income, 'költség', Math.round(books.cat.upkeep + books.cat.running));
      const f = prod.floor(factories[0]), r = f.report(prod.planksAt(terrain.getMap(), factories[0]));
      log('gyár:', r.state, 'deszka vár', Math.round(prod.planksAt(terrain.getMap(), factories[0])), 'áru vár', goodsOut ? prod.stationTotal(goodsOut.id) : 0, 'be / ki havonta', Math.round(r.planksIn), Math.round(r.goodsOut), 'bírja', Math.round(r.slow ? r.cap[r.slow] : 0), 'fatelepek szintje', [...used].map((m) => prod.industry(m.split(',').map(Number) as P).level).join());
      const e = prod.plant(plant).report();
      log('erőmű:', e.state, Math.round(e.mw), '/', Math.round(e.need), 'MW, bírja', Math.round(e.cap), 'szén / hó', Math.round(e.coal), 'készlet', p1 ? Math.round(prod.inboundStock(p1.id).ore ?? 0) : 0);
      const town = city.town.report();
      if (city.town.founded) log('a város belseje:', town.state, 'célba ér', Math.round(town.flow * 100), '%, bezárt', town.shut, 'költött', townSpent + city.town.value, 'hozott', Math.round(townPay));
      log('kihasználtság', sim.getSnapshot().lines.map((l) => { const u = S.lineUse(sim.lineStats(l.id).last ?? sim.lineStats(l.id).month); return u ? `${l.id}: ${[u.load, u.loaded, u.wait, u.held].map((v) => Math.round(v * 100)).join('/')}` : `${l.id}: –`; }).join('  '));
    }
  }
  const s = board.getSnapshot();
  return `${seed}. térkép: szintek a(z) ${reached.join(' / ')}. napon · a végén ${city.getSnapshot().population} lakos, $${Math.round(game.getMoney())}, legkevesebb $${Math.round(low)}, ${game.getSnapshot().bankrupt ? `CSŐD a(z) ${day}. napon` : 'nincs csőd'}${jam >= 0 ? `, BEDUGULVA a(z) ${jam}. naptól` : ''} · a belsejére $${townSpent + city.town.value} (utak $${city.town.value}), onnan $${Math.round(townPay)}, vonalak ${city.town.transit.lines.map((l) => `${l.kind}×${l.cars}`).join(' ')} · szerződés ${s.filled} kész / ${s.failed} lejárt, $${bonus} · bányák $${mineSpent} · fatelepek $${millSpent} · gyártósor $${lineSpent} · erőmű $${plantSpent} · olaj $${oilSpent} · jelzés ${[...told.values()].reduce((a, b) => a + b, 0)}`;
}

for (const s of seeds.split(',')) console.log(play(Number(s), Number(days), Number(money)));
