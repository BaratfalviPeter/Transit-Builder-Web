/** The pages of "Hogyan működik?": how the city really works. Every number comes from the rules themselves. */

import type { ReactNode } from 'react';
import { AVENUE_FROM, BACK_DAYS, RAZE_FINE, HEAT_UP, HOME_LEVELS, KINDS, PLACE_KINDS, PLACE_SIZES, SHELF, SHUT, VAN_LOAD, carsOf, patience } from '../sim/town';
import { RING_MAX } from '../sim/townTraffic';
import { NATURES, WHO, WHO_KINDS, boards, type Nature } from '../sim/townPeople';
import { DWELL, FED_UP, HOLD_MAX, PARKING, PARTY, RIDES, TOO_NEAR, WALK_FAR, rides } from '../sim/transit';

export interface GuidePage {
  title: string;
  lead: string;
  picture: ReactNode;
  facts: Array<[string, ReactNode]>;
}

// ------------------------------------------------------------ what the pictures are made of
const INK = '#3a3f47', RED = KINDS.market.color, BLUE = KINDS.office.color, GOLD = KINDS.works.color, GREEN = KINDS.school.color, LILA = KINDS.cinema.color;
const T = ({ x, y, children, fill = INK, size = 13, anchor = 'middle' }: { x: number; y: number; children: ReactNode; fill?: string; size?: number; anchor?: 'start' | 'middle' }) => (
  <text x={x} y={y} fill={fill} fontSize={size} textAnchor={anchor}>
    {children}
  </text>
);
const Pic = ({ children }: { children: ReactNode }) => (
  <svg className="gdp-pic" viewBox="0 0 642 214" aria-hidden="true">
    {children}
  </svg>
);
const Road = ({ d }: { d: string }) => (
  <>
    <path d={d} stroke="#cdb48d" strokeWidth={32} fill="none" strokeLinecap="round" />
    <path d={d} stroke="#efe7d8" strokeWidth={26} fill="none" strokeLinecap="round" />
  </>
);
const House = ({ x, y, color, k = 1 }: { x: number; y: number; color: string; k?: number }) => (
  <g transform={`translate(${x},${y}) scale(${k})`}>
    <rect x={-22} y={-14} width={44} height={30} fill="#fbf3df" />
    <path d="M-28-13L0-36 28-13Z" fill={color} />
    <rect x={-6} y={0} width={12} height={16} fill="#7a5a40" />
  </g>
);
const Shop = ({ x, y, color, icon }: { x: number; y: number; color: string; icon: string }) => (
  <g transform={`translate(${x},${y})`}>
    <rect x={-50} y={-28} width={100} height={62} rx={4} fill="#fbf3df" />
    <rect x={-56} y={-38} width={112} height={17} rx={4} fill={color} />
    <T x={0} y={14} size={25}>{icon}</T>
  </g>
);
const Auto = ({ x, y, color }: { x: number; y: number; color: string }) => (
  <g transform={`translate(${x},${y})`}>
    <rect x={-13} y={-6} width={26} height={11} rx={4} fill={color} />
    <path d="M-7-6L-4-12H5L9-6Z" fill={color} />
    <circle cx={-7} cy={5} r={3} fill="#2b2f38" />
    <circle cx={7} cy={5} r={3} fill="#2b2f38" />
  </g>
);
const Stop = ({ x, color }: { x: number; color: string }) => (
  <>
    <rect x={x - 2} y={126} width={4} height={30} fill="#2b2f38" />
    <circle cx={x} cy={122} r={9} fill={color} />
  </>
);
const Man = ({ x, color }: { x: number; color: string }) => (
  <g transform={`translate(${x},154)`}>
    <circle cy={-13} r={4} fill="#e8b98f" />
    <rect x={-4} y={-9} width={8} height={13} rx={3} fill={color} />
  </g>
);
const Dots = ({ x, y, n, bears = 99, color }: { x: number; y: number; n: number; bears?: number; color: string }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <circle key={i} cx={x + (i % 5) * 14} cy={y + Math.floor(i / 5) * 14} r={5} fill={i >= bears ? '#e8503c' : color} />
    ))}
  </>
);
const Heat = ({ x, share, icon, label, n }: { x: number; share: number; icon: string; label: string; n: number }) => {
  const round = 2 * Math.PI * 30;
  return (
    <>
      <circle cx={x} cy={74} r={30} fill="#fffcf4" stroke={LILA} strokeWidth={9} />
      <circle cx={x} cy={74} r={30} fill="none" stroke="#e8503c" strokeWidth={9} strokeDasharray={`${round * share} ${round}`} transform={`rotate(-90 ${x} 74)`} />
      <T x={x} y={83} size={25}>{icon}</T>
      <Dots x={x - 28} y={130} n={n} bears={patience(1)} color={LILA} />
      <T x={x} y={184}>{label}</T>
    </>
  );
};

const small = carsOf(1), big = carsOf(HOME_LEVELS);
const num = (n: number) => n.toLocaleString('hu-HU');
const chance = (won: number) => Math.round(rides(won) * 100);
const row = (name: string, f: (r: (typeof RIDES)['bus']) => ReactNode) => (
  <tr>
    <td>{name}</td>
    <td>{f(RIDES.bus)}</td>
    <td>{f(RIDES.tram)}</td>
    <td>{f(RIDES.metro)}</td>
  </tr>
);

const Plot = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x},${y})`}>
    <rect x={-20} y={-17} width={40} height={34} fill="#e6ecc4" stroke="#c98a4b" strokeWidth={2} strokeDasharray="5 4" />
  </g>
);

const PLAN: GuidePage = {
  title: 'Hogyan épül az új városrész?',
  lead: 'Szintlépéskor üres terület nyílik. Az ünnep alatt te húzod meg az utcákat, a házak utána épülnek melléjük.',
  picture: (
    <Pic>
      <Road d="M20 107H470" />
      {[60, 115, 170, 225, 280, 335].map((x) => <Plot key={x} x={x} y={66} />)}
      {[60, 170, 280].map((x) => <Plot key={x} x={x} y={150} />)}
      <House x={115} y={152} color={RED} k={0.8} />
      <House x={225} y={152} color={GOLD} k={0.8} />
      <House x={335} y={152} color={BLUE} k={0.8} />
      <rect x={490} y={64} width={130} height={86} fill="#efe6c8" stroke={GREEN} strokeWidth={4} />
      <rect x={552} y={14} width={4} height={92} fill="#8a7a60" />
      <path d="M556 16H604V44H556Z" fill={GREEN} />
      <T x={555} y={176} size={14}>🎒 ide iskola jön</T>
    </Pic>
  ),
  facts: [
    ['🚩', 'A zászló mutatja, hova épül majd a nagy épület. Mindegyikhez vezessen út.'],
    ['🏠', 'A karók mutatják, hova épülhet ház: az utcák mellé, magától bekötve. Hogy melyik milyen színű lesz, az csak az ünnep után derül ki.'],
    ['▶️', 'Akkor indíthatod el az életet, ha elég a házhely, és minden zászló be van kötve. Az ünnep magától nem jár le.'],
    ['🎟️', 'Az ünnep alatt nincs jegybevétel, és a következő szint sem halad. Amit a városba viszel, azt kifizeti.'],
    ['🌳', `Sugárút: két út, köztük szabad sáv, ${num(AVENUE_FROM)} lakostól. Utca csak ott keresztezi, ahol te átvezeted. A közepén fák nőnek, vagy villamos jár.`],
    ['💾', 'A korábban elkezdett városokban a házak továbbra is maguktól, bárhol bukkannak fel.'],
  ],
};

export const GUIDE: readonly GuidePage[] = [
  {
    title: 'Ki indul el, és mikor?',
    lead: 'Minden ház a saját színű helyekre küldi a lakóit: több ház, nagyobb forgalom.',
    picture: (
      <Pic>
        <Road d="M150 150H470" />
        <House x={110} y={110} color={LILA} />
        <House x={110} y={186} color={LILA} k={0.8} />
        <Shop x={535} y={120} color={LILA} icon="🎬" />
        <Auto x={250} y={150} color={LILA} />
        <rect x={440} y={20} width={190} height={34} rx={17} fill="#fffcf4" />
        <T x={456} y={42} size={16} anchor="start">🎬</T>
        <Dots x={492} y={37} n={4} color={LILA} />
        <T x={552} y={42} size={12} anchor="start">4-en várnak</T>
        <path d="M430 46C330 46 220 56 146 84" stroke={LILA} strokeWidth={2.5} strokeDasharray="6 5" fill="none" />
        <path d="M140 87l13 1-6-11z" fill={LILA} />
        <T x={285} y={46}>„Jöjjön valaki!”</T>
      </Pic>
    ),
    facts: [
      ['🎨', <span key="k" className="gdp-kinds">{PLACE_KINDS.map((k) => <span key={k}><i style={{ background: KINDS[k].color }} />{KINDS[k].roof} tető → {KINDS[k].icon} {KINDS[k].label.toLowerCase()}</span>)}</span>],
      ['🏠', 'Nagyobb házból többen mennek. Ha több ilyen színű hely is van, elosztják, és a nagyobbra többen jutnak.'],
      ['❗', 'Akinek a háza nincs bekötve, az is menne, de nem ér oda: ez is rontja az „Odaérnek” százalékot.'],
      ['🚗', `A legközelebbi olyan házból indul autó, ahol áll szabad. Egy ház ${small} autóval kezd, a legnagyobbnak ${big} van.`],
      ['👪', `Egy autó egy ${PARTY} fős társaság. A megállóban ezért látsz helyette három embert.`],
      ['🔁', 'Az autó leparkol, aztán hazamegy. Amíg úton van, abból a házból eggyel kevesebb tud indulni.'],
    ],
  },
  {
    title: 'Autó vagy busz?',
    lead: 'Indulás előtt összevetik a kettőt, és nagyobb eséllyel a gyorsabbat választják.',
    picture: (
      <>
        <div className="gdp-box">
          <div>🚗 Autóval</div>
          <div className="trp-parts is-car">
            <i style={{ flexGrow: 6 }}><span>vezetés</span></i>
            <i className="is-jam" style={{ flexGrow: 28 }}><span>állás a dugóban</span></i>
            <i className="is-dark" style={{ flexGrow: 11 }}><span>parkolás</span></i>
          </div>
          <div>🚌 Busszal, villamossal, metróval</div>
          <div className="trp-parts is-line" style={{ width: '71%' }}>
            <i className="is-dark" style={{ flexGrow: 6 }}><span>séta</span></i>
            <i style={{ flexGrow: 15 }}><span>várakozás</span></i>
            <i style={{ flexGrow: 11 }}><span>utazás</span></i>
          </div>
        </div>
        <p className="gdp-sub">Száz emberből ennyi száll fel, ha így…</p>
        <div className="gdp-odds">
          {([[-10, '10 mp-cel lassabb'], [-5, '5 mp-cel lassabb'], [0, 'ugyanannyi'], [5, '5 mp-cel gyorsabb'], [10, '10 mp-cel gyorsabb']] as const).map(([won, label]) => (
            <div key={won}>
              <b>{chance(won)}</b>
              <div><i style={{ width: `${chance(won)}%` }} /></div>
              <small>{label}</small>
            </div>
          ))}
        </div>
      </>
    ),
    facts: [
      ['🅿️', `A beállás és a parkolás minden autóútra rátesz ${PARKING} mp-et, dugó nélkül is.`],
      ['🏠', 'Házanként más a gyorsabb. Mindig az száll fel, akinek a háza jól fekszik a vonalhoz: ezért lehet népszerű a busz akkor is, ha átlagban lassabb.'],
      ['🚗', 'Ha épp nem tud autó indulni, pár naponta újra összevetik: olyankor is többen szállnak fel.'],
      ['🚏', 'Aki tömegközlekedéssel megy, helyette nem indul autó.'],
      ['⏱️', 'Amennyi idő két jármű közt eltelik, átlagosan annak a felét várják.'],
    ],
  },
  {
    title: 'Miért nem szállnak buszra?',
    lead: 'Ezek közül elég egy, és autóval mennek. A villamosra és a metróra ugyanez igaz.',
    picture: (
      <Pic>
        <circle cx={120} cy={112} r={80} fill="#199e70" opacity={0.2} />
        <circle cx={120} cy={112} r={80} fill="none" stroke="#199e70" strokeWidth={2.5} strokeDasharray="7 6" />
        <Road d="M60 172H610" />
        <House x={112} y={118} color={GREEN} />
        <T x={120} y={24} fill="#12694b">{WALK_FAR} mező</T>
        <Stop x={174} color="#2fa39a" />
        <Man x={188} color="#4a5568" />
        <Man x={200} color="#8a5a44" />
        <T x={214} y={126} fill="#12694b" anchor="start">ide elsétálnak</T>
        <Stop x={370} color="#9aa1ad" />
        <T x={370} y={104} fill="#8b3f1f">ez már messze van</T>
        <g transform="translate(440,170)">
          <rect x={-26} y={-17} width={52} height={22} rx={4} fill="#2fa39a" />
          {[-20, -8, 4, 16].map((k) => <rect key={k} x={k} y={-13} width={8} height={8} rx={1} fill="#e9f4f4" />)}
          <circle cx={-14} cy={5} r={4} fill="#2b2f38" />
          <circle cx={14} cy={5} r={4} fill="#2b2f38" />
        </g>
        <Shop x={555} y={112} color={GREEN} icon="🎒" />
      </Pic>
    ),
    facts: [
      ['🚏', <><b>Nincs megálló a közelben:</b> a háztól és a céltól is legfeljebb {WALK_FAR} mezőt sétálnak.</>],
      ['🗺️', <><b>Nem oda megy a vonal:</b> olyan helyhez kell vinnie, amelyik a ház színének megfelel. Legfeljebb kétszer szállnak át.</>],
      ['⏳', <><b>Sokat kell várni,</b> vagy tele van a jármű. {FED_UP} mp után feladják.</>],
      ['📏', <><b>Közel van a cél:</b> {TOO_NEAR} mezőn belülre mindig autóval mennek. Végig gyalog senki nem megy.</>],
      ['🚗', <b key="q">Autóval egyszerűen gyorsabb.</b>],
    ],
  },
  {
    title: 'Mitől lesz dugó?',
    lead: 'Az út két kereszteződés közt sokat elbír. A sor a kereszteződésnél kezdődik.',
    picture: (
      <Pic>
        <Road d="M20 107H622" />
        <Road d="M321 0V214" />
        {[40, 75, 110, 145, 180, 215, 250, 285].map((x, i) => <Auto key={x} x={x} y={115} color={[RED, BLUE, GOLD][i % 3]} />)}
        <Auto x={321} y={60} color={BLUE} />
        <Auto x={322} y={30} color={RED} />
        <Auto x={400} y={115} color={GOLD} />
        <Auto x={520} y={115} color={RED} />
        <rect x={300} y={86} width={42} height={42} rx={6} fill="none" stroke={RED} strokeWidth={3} strokeDasharray="6 4" />
        <T x={150} y={82} fill="#8b3f1f">nekik várni kell</T>
        <T x={480} y={82} fill="#12694b">itt már szabad az út</T>
      </Pic>
    ),
    facts: [
      ['✚', 'Kereszteződésbe csak az hajt be, akinek a túloldalon is van helye. A többi megáll előtte.'],
      ['🎨', 'Minden szín máshova tart. Ahol sok szín útja keresztezi egymást, ott várnak a legtöbbet.'],
      ['🚦', `A lámpa felváltva engedi az irányokat. A körforgalomban folyamatosan mennek, de egyszerre legfeljebb ${RING_MAX} autó fér bele.`],
      ['🏠', 'Ha valahol nagyon hosszú a sor, arra már nem indulnak el: otthon várnak, és a helyen gyűlnek a pöttyök.'],
      ['🚌', 'A busz ugyanebben a sorban áll. Ha megáll az út, a busz is lassabb lesz.'],
    ],
  },
  {
    title: 'Busz, villamos, metró',
    lead: 'Miben más a három, és mennyit számít nekik a dugó?',
    picture: (
      <table>
        <thead>
          <tr>
            <th />
            <th>🚌 Busz</th>
            <th>🚋 Villamos</th>
            <th>🚇 Metró</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Hol jár?</td><td>az utcán, az autók közt</td><td>saját sínen</td><td>a föld alatt, egyenesen</td></tr>
          <tr><td>A dugóban</td><td className="is-bad">áll, mint az autók</td><td className="is-so">csak ott vár, ahol utat keresztez</td><td className="is-good">nem érinti</td></tr>
          {row('Hányan férnek rá?', (r) => r.seats)}
          <tr><td>Milyen gyors?</td><td>mint egy autó</td><td>kicsit lassabb</td><td>{num(RIDES.metro.speed / RIDES.bus.speed)}-szor gyorsabb</td></tr>
          {row('Két megálló közt', (r) => `legalább ${r.apart} mező`)}
          {row('Mikortól?', (r) => `${num(r.from)} lakos`)}
        </tbody>
      </table>
    ),
    facts: [
      ['⏱️', 'Két jármű közt annyi idő telik el, amennyi egy teljes kör ideje osztva a járművek számával.'],
      ['🚏', `Minden megálló megállít, ${num(DWELL)} mp-re.`],
      ['↔️', `Aki túl közel ért az előtte járóhoz, tovább áll a megállóban, legfeljebb ${HOLD_MAX} mp-ig, hogy egyenletesen járjanak. Ha egy másik busznak kell a hely, nem vár tovább.`],
      ['🔁', 'Átszállni ott lehet, ahol két vonal megállója 2 mezőnél közelebb van egymáshoz.'],
    ],
  },
  {
    title: 'Honnan van áru a piacon?',
    lead: 'A furgonok hordják a kaputól a polcokra. A többi helynek nem kell áru.',
    picture: (
      <Pic>
        <Road d="M110 140H500" />
        <rect x={40} y={70} width={16} height={80} fill="#b5683c" />
        <rect x={90} y={70} width={16} height={80} fill="#b5683c" />
        <rect x={34} y={56} width={78} height={18} rx={3} fill="#2f7f5f" />
        <T x={73} y={46}>kapu</T>
        <T x={73} y={190} size={19}>📦 📦 📦</T>
        <g transform="translate(270,138)">
          <rect x={-24} y={-20} width={32} height={24} rx={2} fill="#fffaf0" />
          <path d="M8-12H20L26-3V4H8Z" fill="#3f8f6b" />
          <circle cx={-14} cy={5} r={4} fill="#2b2f38" />
          <circle cx={16} cy={5} r={4} fill="#2b2f38" />
        </g>
        <T x={270} y={104}>{VAN_LOAD} áru</T>
        <rect x={506} y={88} width={100} height={60} rx={4} fill="#fbf3df" />
        <path d="M500 90Q556 48 612 90Z" fill={RED} />
        {[0, 1, 2, 3, 4].map((k) => <rect key={k} x={518 + k * 16} y={112} width={11} height={11} fill={k < 2 ? '#c98a4b' : '#e6dcc6'} />)}
        <T x={556} y={176}>polc: {SHELF} áru fér rá</T>
      </Pic>
    ),
    facts: [
      ['🗺️', 'A kapukhoz annyi áru jön, amennyire jól ellátod a várost a nagy térképen.'],
      ['🚐', `Egy furgon akkor indul, ha összegyűlt ${VAN_LOAD} áru, és van szabad furgon. A legüresebb piachoz megy.`],
      ['🚗', 'A furgon is áll a dugóban.'],
      ['🧺', 'Minden vásárló elvisz 1 árut. Ha üres a polc, senki nem indul oda, de a piac emiatt nem zár be.'],
    ],
  },
  {
    title: 'Mikor zár be egy hely?',
    lead: 'Ha túl sokan várnak hiába, túl sokáig.',
    picture: (
      <Pic>
        <Heat x={110} share={0} icon="🎬" n={4} label="néhányan várnak" />
        <Heat x={321} share={0.55} icon="🎬" n={10} label="túl sokan: telik a kör" />
        <Heat x={532} share={1} icon="🔒" n={0} label={`megtelt: ${SHUT} napra bezár`} />
      </Pic>
    ),
    facts: [
      ['🔴', `Egy kis hely ${patience(1)} várakozót tűr el, a közepes ${patience(2)}-et, a nagy ${patience(PLACE_SIZES)}-et. A többi pötty már piros.`],
      ['⏳', `Piros pöttyökkel ${HEAT_UP} nap alatt telik meg a kör. Ha elfogynak, lassan kiürül.`],
      ['🚗', 'Aki már úton van, az nem számít, csak ha dugóban áll.'],
      ['📉', 'Amíg zárva van, az oda igyekvők mind hiába mennének, ezért romlik az „Odaérnek” százalék.'],
    ],
  },
];

/** Where the player plans the districts. */
export const PLANNED_GUIDE: readonly GuidePage[] = [PLAN, ...GUIDE];

/** The same where homes have no colour (sim/townPeople.ts): what is different there is said differently. */
const change = (page: GuidePage, to: Partial<GuidePage>, facts: Record<string, ReactNode> = {}): GuidePage => ({ ...page, ...to, facts: page.facts.map(([icon, text]) => [icon, facts[icon] ?? text]) });
export const MIXED_GUIDE: readonly GuidePage[] = [
  {
    title: 'Kik laknak itt, és hova járnak?',
    lead: 'A házaknak nincs színük: mindenki jár dolgozni, vásárolni, iskolába, moziba, inkább a közelebbi helyre.',
    picture: (
      <table>
        <thead>
          <tr>
            <th>Városrész</th>
            {WHO_KINDS.map((w) => <th key={w}>{WHO[w].icon} {WHO[w].label}</th>)}
            <th>Ide épül</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(NATURES) as Nature[]).map((k) => (
            <tr key={k}>
              <td>{NATURES[k].icon} {NATURES[k].label}</td>
              {WHO_KINDS.map((w) => <td key={w}>{NATURES[k].who[w]}%</td>)}
              <td>{NATURES[k].sites.map((p) => KINDS[p].icon).join(' ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ),
    facts: [
      ['🗺️', 'Minden új városrésznek más a jellege, ezt a játék adja. A gyárnegyedbe sokan járnak, de kevesen laknak ott; a lakótelepről sokan indulnak.'],
      ['🧭', 'A „Ki hova járna?” (M) ívei a városrészek közti nagy áramlást mutatják. Narancs, aki mostanában autóval ment, zöld, aki busszal, villamossal vagy metróval.'],
      ['🏠', 'Ha egy ház fölé viszed az egeret, látod, honnan hova járnak.'],
      ['❗', 'Akit se út, se vonal nem visz oda, az is menne: ez rontja az „Odaérnek” százalékot.'],
      ['🏚️', `Házat csak büntetésért bonthatsz: szintenként ${num(RAZE_FINE)} $. A lakói elköltöznek, és addig nem léphetsz szintet, amíg nem épül nekik új ház (egy kis háznál kb. ${BACK_DAYS} nap).`],
      ['👪', `Egy autó egy ${PARTY} fős társaság. A megállóban ezért látsz helyette három embert.`],
    ],
  },
  change(PLAN, {}, {
    '🚩': 'Az első városrészben az épületek már állnak, de egyetlen utca sincs: azt mind te húzod, a kapuig is. Később zászló mutatja, hova épül a nagy épület.',
    '🏠': 'A karók mutatják, hova épülhet ház: az utcák mellé, magától bekötve.',
    '🌳': `Sugárút: két út, köztük szabad sáv, ${num(AVENUE_FROM)} lakostól. A közepén fák nőnek, buszsáv fut, vagy villamos jár.`,
    '💾': 'Ezek a szabályok egyelőre csak a próbavárosban élnek.',
  }),
  change(GUIDE[1], {
    lead: 'Indulás előtt összevetik a kettőt, de nem mindenki ugyanúgy.',
    picture: (
      <table>
        <thead>
          <tr>
            <th>Százból ennyi száll fel, ha a tömegközlekedés…</th>
            {WHO_KINDS.map((w) => <th key={w}>{WHO[w].icon} {WHO[w].label}</th>)}
          </tr>
        </thead>
        <tbody>
          {([[-15, '15 mp-cel lassabb'], [-8, '8 mp-cel lassabb'], [0, 'ugyanannyi'], [8, '8 mp-cel gyorsabb'], [15, '15 mp-cel gyorsabb']] as const).map(([won, label]) => (
            <tr key={won}>
              <td>{label}</td>
              {WHO_KINDS.map((w) => <td key={w}>{Math.round(boards(w, won) * 100)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    ),
  }, {
    '🏠': 'Akinek nincs autója, mindig felszáll, ha van mire. Ha nincs, elvitetik magukat, és ugyanúgy egy autó megy velük.',
  }),
  change(GUIDE[2], {}, { '🗺️': <><b>Nem oda megy a vonal:</b> oda kell vinnie, ahova épp mennének. Legfeljebb kétszer szállnak át.</> }),
  change(GUIDE[3], {}, {
    '🎨': 'Ahol két nagy áramlás útja keresztezi egymást, ott várnak a legtöbbet.',
    '🚌': 'A busz ugyanebben a sorban áll. Kivéve a buszsávot egy sugárút közepén: ott csak a keresztező utcáknál kell várnia.',
  }),
  ...GUIDE.slice(4),
];
