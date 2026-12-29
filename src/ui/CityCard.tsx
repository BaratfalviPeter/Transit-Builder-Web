/**
 * CityCard — how far the city is to its next level (or to being founded):
 * what it asks for, for how many days it has had all of it, and the button.
 * On the card over the map, on the city's panel and inside the city; sized in
 * em, so it fits all three. Rules: sim/CityDevelopment.ts.
 */

import { play } from '../audio/engine';
import { CITY_ITEMS, CITY_LEVELS, ITEMS, STEADY_DAYS, cityWindow, guide, useGuide, type CityCheck, type CityDevelopment, type CitySnapshot } from '../sim';
import './cityCard.css';

const n0 = (n: number) => Math.round(n).toLocaleString('hu-HU');
export const usd = (n: number) => `${n < 0 ? '−' : ''}$${n0(Math.abs(n))}`;

/** MW → "1,25 GW" / "800 MW". */
export function formatPower(mw: number): string {
  return mw >= 1000 ? `${(mw / 1000).toLocaleString('hu-HU', { maximumFractionDigits: 2 })} GW` : `${Math.round(mw)} MW`;
}

const CHECK = {
  power: { icon: '⚡', label: 'Áram', title: 'Az áramnak, amit a város kér, legalább ennyi részét adják az erőművek' },
  trips: { icon: '🚗', label: 'Odaérnek', title: 'Akik bent el akarnak jutni valahova, azoknak legalább ennyi része odaér. Akinek a háza nincs bekötve, az sehova nem ér oda' },
} as const;

/** One thing the next level asks for: "🛒 Áru ▓▓▓░ 42 / 50". (`now` is rounded down: what looks enough is enough.) */
export function CheckRow({ c, founded }: { c: CityCheck; founded: boolean }) {
  const share = c.id === 'power' || c.id === 'trips';
  const { icon, label, title } = share ? CHECK[c.id as 'power' | 'trips'] : { ...ITEMS[c.id as keyof typeof ITEMS], title: founded ? 'Ennyi jöjjön belőle havonta' : 'Ennyi kell belőle az építkezéshez. A kiszállítást így is kifizetik.' };
  const show = (n: number) => (share ? `${Math.floor(n * 100 + 0.01)}%` : n0(Math.floor(n + 0.5)));
  return (
    <div className={`cty__row${c.ok ? ' is-ok' : ''}`} title={title}>
      <span>
        {icon} {label}
      </span>
      <span className="cty__bar">
        <i style={{ width: `${Math.min(1, c.now / c.need) * 100}%` }} />
      </span>
      <span className="cty__num">
        {show(c.now)} / {show(c.need)}
        {!share && founded && <small> / hó</small>}
      </span>
      <span className="cty__tick">{c.ok ? '✓' : ''}</span>
    </div>
  );
}

/** One thing the new district must have before life can begin. */
function PlanRow({ icon, label, now, need, title }: { icon: string; label: string; now: number; need: number; title: string }) {
  if (!need) return null;
  return (
    <div className={`cty__row${now >= need ? ' is-ok' : ''}`} title={title}>
      <span>
        {icon} {label}
      </span>
      <span className="cty__bar">
        <i style={{ width: `${Math.min(1, now / need) * 100}%` }} />
      </span>
      <span className="cty__num">
        {now} / {need}
      </span>
      <span className="cty__tick">{now >= need ? '✓' : ''}</span>
    </div>
  );
}

/** Five steps: the levels it has got to. */
export function LevelSteps({ level }: { level: number }) {
  return (
    <div className="cty__steps" title={CITY_LEVELS.slice(1).map((l, i) => `${i + 1}. ${l.name}: ${n0(l.people)} lakos`).join('\n')}>
      {CITY_LEVELS.slice(1).map((l, i) => (
        <i key={l.name} className={i < level ? 'is-on' : i === level ? 'is-next' : ''} />
      ))}
    </div>
  );
}
export const levelName = (level: number): string => (level ? `${level}. szint · ${CITY_LEVELS[level].name}` : 'Ide jön a városod');

/** (`dev` is handed over: the card over the map lives in a React root of its own, without the contexts.) */
export function CityProgress({ city, dev }: { city: CitySnapshot; dev: CityDevelopment }) {
  useGuide();
  const { level, site, next, ready, holiday } = city;
  const plan = holiday === null ? null : dev.town.plan();
  if (holiday !== null)
    return (
      <div className="cty">
        <LevelSteps level={level} />
        {plan ? (
          <>
            <div className="cty__cap">{level > 1 ? `Tervezd meg: ${dev.town.titleOf(level)}` : 'Tervezd meg az utcákat'}</div>
            <PlanRow icon="🏠" label="Házhely" now={plan.plots} need={plan.need} title="Az új rész utcái mellett ennyi helyre épülhet ház" />
            {plan.gate !== null && <PlanRow icon="🚐" label="Kapu" now={plan.gate ? 1 : 0} need={1} title="A városkapun jön be az áru: onnan is vezessen út" />}
            <PlanRow icon={plan.gate === null ? '🚩' : '🏢'} label={plan.gate === null ? 'Zászló' : 'Épület'} now={plan.sites.filter((s) => s.joined).length} need={plan.sites.length} title="Ezek a nagy épületek (vagy a helyük): mindegyikhez vezessen út" />
            <p className="cty__note">🎉 Az ünnep addig tart, ameddig szeretnéd. Amit viszel, azt most is kifizeti, de jegybevétel nincs, és a következő szint sem halad.</p>
          </>
        ) : (
          <p className="cty__note">
            🎉 Ünnep van: a város most nem fogyaszt, és nem mérünk semmit. Magától még {holiday} napig tart. Amit viszel, azt most is kifizeti.
          </p>
        )}
        <button
          type="button"
          className="cty__go is-life"
          disabled={plan?.ok === false}
          title={plan?.ok === false ? 'Előbb legyen elég házhely, és vezessen út minden zászlóhoz' : undefined}
          onClick={() => {
            if (dev.startLife()) play('levelUp', { gain: 0.6 });
          }}
        >
          ▶ Kezdődjön az élet!
        </button>
      </div>
    );
  const checks = site?.parts ?? next?.checks;
  if (dev.trial)
    return (
      <div className="cty">
        <LevelSteps level={level} />
        {checks?.map((c) => <CheckRow key={c.id} c={c} founded />)}
        <p className="cty__note">🧪 Pénz, áram és áru mindig van. {dev.town.away > 0 ? `${n0(Math.ceil(dev.town.away))} embernek még nincs új háza: addig nem léphetsz tovább.` : next ? 'A következő szintre bármikor léphetsz.' : 'Ez a legnagyobb szint.'}</p>
        {next && (
          <button
            type="button"
            className="cty__go"
            disabled={dev.town.away > 0}
            title={dev.town.away > 0 ? 'Előbb költözzenek vissza, akiknek lebontottad a házát' : undefined}
            onClick={() => {
              if (!dev.rise()) return;
              dev.town.welcome();
              play('goal');
            }}
          >
            ⬆ {n0(CITY_LEVELS[next.level].people)} lakos ({next.level}. szint)
          </button>
        )}
      </div>
    );
  if (!checks)
    return (
      <div className="cty">
        <LevelSteps level={level} />
        {CITY_ITEMS.map((id) => (
          <CheckRow key={id} founded c={{ id, now: city.rate[id] ?? 0, need: Math.max(1, city.demand[id] ?? 1), ok: (city.rate[id] ?? 0) >= (city.demand[id] ?? 0) }} />
        ))}
        <p className="cty__note" title="A teljes áron megvett mennyiség havonta">
          🏆 Kész a megye! Fent az látszik, mennyit vesz meg havonta teljes áron.
        </p>
        <button type="button" className="cty__go is-far" onClick={() => cityWindow.set('beyond')}>
          🔒 6. szint: ehhez másik megye kell
        </button>
      </div>
    );
  const up = CITY_LEVELS[level + 1], days = Math.floor(next?.days ?? 0), all = checks.every((c) => c.ok);
  return (
    <div className="cty">
      {level > 0 && <LevelSteps level={level} />}
      <div className="cty__cap">{level ? `A ${level + 1}. szinthez (${up.name})` : 'Ennyiből épül fel'}</div>
      {checks.map((c) => (
        <CheckRow key={c.id} c={c} founded={level > 0} />
      ))}
      {!ready && level > 0 && (
        <div className={`cty__days${all ? ' is-ok' : ''}`} title="Mindennek egyszerre kell meglennie. Ha valami elmarad, a napok lassan visszacsúsznak.">
          <span className="cty__bar">
            <i style={{ width: `${(days / STEADY_DAYS) * 100}%` }} />
          </span>
          <span>{all ? `kitart: ${days} / ${STEADY_DAYS} nap` : days ? `megakadt: ${days} / ${STEADY_DAYS} nap` : `ha mind megvan, ${STEADY_DAYS} napig kell tartani`}</span>
        </div>
      )}
      {ready && (
        <button
          type="button"
          className="cty__go"
          onClick={() => {
            play('click');
            cityWindow.set('ask');
          }}
        >
          {level ? `🎉 Város fejlesztése · ${usd(up.price)}` : '🎉 Város alapítása'}
        </button>
      )}
      {!level && !ready && guide.over && <p className="cty__note">Hozz ide deszkát és árut: minden szállítmányt kifizetnek.</p>}
    </div>
  );
}
