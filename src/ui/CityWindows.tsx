/**
 * CityWindows — the city's great moments, over the map and over the inside:
 * the question before it is founded or raised a level (what comes with it,
 * and what it will need from then on), the congratulations after it with the
 * holiday behind them, and what waits beyond the hills.
 */

import { useEffect } from 'react';
import { play } from '../audio/engine';
import { CITY_ITEMS, CITY_LEVELS, ITEMS, TOP_LEVEL, cityBounds, cityWindow, useCity, useCitySnapshot, useCityWindow, useGame, useGameSnapshot, useInteriorStore, useMonthlyCosts, useTerrainStore, useTransportSnapshot, wageRate } from '../sim';
import { DISTRICTS } from '../sim/town';
import { formatPower, usd } from './CityCard';
import { CONFETTI, usePause } from './Guide';

const people = (n: number) => `${n.toLocaleString('hu-HU')} lakos`;

export function CityWindows() {
  const w = useCityWindow();
  const { ready } = useCitySnapshot();
  // (It isn't there any more: another game was loaded.)
  useEffect(() => {
    if (w === 'ask' && !ready) cityWindow.set(null);
  }, [w, ready]);
  if (!w || (w === 'ask' && !ready)) return null;
  return <div className="ui ctw">{w === 'ask' ? <Ask /> : w === 'won' ? <Won /> : <Beyond />}</div>;
}

function Ask() {
  usePause();
  const game = useGame(), dev = useCity(), city = useCitySnapshot();
  const { money } = useGameSnapshot();
  const interiors = useInteriorStore();
  const planned = !dev.town.founded || dev.town.districts > 0;
  const box = cityBounds(useTerrainStore().getMap());
  const up = CITY_LEVELS[city.level + 1], was = dev.needsWith(city.population), then = dev.needsWith(Math.max(city.population, up.people));
  const short = up.price - money, pay = interiors.production.wages(city.level);
  const costs = useMonthlyCosts(city.level + 1), left = money - up.price;
  const go = () => {
    if (up.price && !game.spend(up.price)) return;
    if (!dev.rise()) return;
    play('goal');
    if (city.level + 1 >= TOP_LEVEL) game.reachGoal();
    dev.town.welcome();
    if (box) interiors.open([box.x0, box.z0]);
    cityWindow.set('won');
  };
  return (
    <div className="ui-over">
      <div className="ui-over__box">
        <div className="ctw__small">{city.level ? `${city.level}. szint → ${city.level + 1}. szint` : 'Minden megvan'}</div>
        <div className="ui-over__title">
          {up.icon} {city.level ? up.name : 'Megalapítod a várost?'}
        </div>
        <div className="ctw__opens">
          <span>👥 {people(up.people)}</span>
          {up.opens.map((o) => (
            <span key={o}>{o}</span>
          ))}
        </div>
        <table className="ctw__then">
          <tbody>
            {CITY_ITEMS.map((it) => (
              <tr key={it}>
                <td>
                  {ITEMS[it].icon} {ITEMS[it].label}, amennyit teljes áron vesz
                </td>
                <td>
                  {city.level ? `${was.items[it]} → ` : ''}
                  <b>{then.items[it]} / hó</b>
                </td>
              </tr>
            ))}
            <tr>
              <td>⚡ Áram, amennyit kér</td>
              <td>
                {city.level ? `${formatPower(was.power)} → ` : ''}
                <b>{formatPower(then.power)}</b>
              </td>
            </tr>
            {pay > 0 && wageRate(city.level + 1) > wageRate(city.level) && (
              <tr>
                <td>👷 Bérek a telepeken</td>
                <td>
                  {usd(pay)} → <b>{usd(interiors.production.wages(city.level + 1))} / hó</b>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {city.level > 0 && short <= 0 && (
          <div className={`ctw__left${left < costs ? ' is-low' : ''}`}>
            {left < costs && '⚠ '}Marad <b>{usd(left)}</b>, a havi költséged <b>{usd(costs)}</b> lesz.
          </div>
        )}
        <p className="ui-over__note">
          {planned && city.level > 0 ? `🗺️ Megnyílik: ${DISTRICTS[city.level + 1]}. Üres terület: az ünnep alatt te tervezed meg az utcáit. Addig a város nem kér semmit, és amit viszel, azt kifizeti.` : 'Utána ünnep jön: addig a város nem kér semmit, van időd felkészülni. Amit viszel, azt közben is kifizeti.'}
        </p>
        <button type="button" className="is-main" disabled={short > 0} onClick={go}>
          {short > 0 ? `Még ${usd(short)} hiányzik` : up.price ? `Mehet: ${usd(up.price)}` : 'Mehet!'}
        </button>{' '}
        <button type="button" className="is-quiet" onClick={() => cityWindow.set(null)}>
          Még várok
        </button>
      </div>
    </div>
  );
}

function Won() {
  const { level } = useCitySnapshot(), planned = useCity().town.districts > 0, l = CITY_LEVELS[level], last = level >= TOP_LEVEL;
  useEffect(() => play('levelUp', { gain: 0.9 }), []);
  return (
    <div className="ui-over is-clear">
      <div className="gd-confetti" aria-hidden>
        {CONFETTI.map((s, i) => (
          <i key={i} style={{ ...s, animationDuration: '3.4s' }} />
        ))}
      </div>
      <div className="ui-over__box">
        <div className="ctw__small">
          {level}. szint · {l.name}
        </div>
        <div className="ui-over__title">{last ? '🏆 Kész a megye!' : '🎉 Gratulálunk!'}</div>
        <p>
          {level === 1 ? 'Lett egy városod! ' : last ? 'A városod megyeszékhely lett: ez volt a játék célja, és elérted. ' : `A városod ${l.name.toLowerCase()} lett. `}
          Beköltözött <b>{people(l.people)}</b>.
        </p>
        {last ? (
          <Figures />
        ) : (
          <div className="ctw__opens">
            {l.opens.map((o) => (
              <span key={o}>{o}</span>
            ))}
          </div>
        )}
        <p className="ui-over__note">{last ? 'És a dombokon túl? Más megyék is várnak… hamarosan.' : planned ? 'Ünnepel a város, te pedig tervezel: utcákat és síneket az új részre, a zászlókhoz is. A házak utána, az utcáid köré épülnek.' : 'Ünnepel a város: közben nyugodtan építheted az utcákat. Ha készen állsz, indítsd el az életet.'}</p>
        <button type="button" className="is-main" onClick={() => cityWindow.set(null)}>
          {last ? 'Tovább játszom' : 'Ünnepeljünk!'}
        </button>{' '}
        {last && (
          <button type="button" className="is-quiet" onClick={() => cityWindow.set('beyond')}>
            Mi van a dombokon túl?
          </button>
        )}
      </div>
    </div>
  );
}
/** How the player got here. */
function Figures() {
  const snap = useGameSnapshot();
  const { lines } = useTransportSnapshot();
  const d = new Date(snap.goalAt ?? snap.dateMs), months = (d.getUTCFullYear() - 1970) * 12 + d.getUTCMonth();
  return (
    <div className="ui-over__figs">
      <span>
        📅 {Math.floor(months / 12)} év {months % 12} hónap alatt
      </span>
      <span>💰 Összes bevétel: {usd(snap.totalIncome)}</span>
      <span>🏦 Egyenleg: {usd(snap.money)}</span>
      <span>
        🚚 {lines.length} járat, {lines.reduce((a, l) => a + l.vehicles, 0)} jármű
      </span>
    </div>
  );
}

/** The counties round this one: grey as yet. (x, z of the middle, in the picture's units.) */
const COUNTIES: ReadonlyArray<readonly [number, number, string]> = [[104, 58, '🌾'], [200, 40, '⛰️'], [298, 58, '🌊'], [340, 140, '🏜️'], [298, 220, '⚙️'], [200, 236, '🍇'], [104, 220, '🌲'], [60, 140, '🔬']];
function Beyond() {
  usePause();
  return (
    <div className="ui-over">
      <div className="ui-over__box">
        <div className="ctw__small">Hamarosan</div>
        <div className="ui-over__title">🗺️ A dombokon túl</div>
        <svg className="ctw__far" viewBox="0 0 400 276" role="img" aria-label="A te megyéd körül más, még zárt megyék">
          <rect width="400" height="276" fill="#2a2f3d" />
          {COUNTIES.map(([x, y, icon], i) => (
            <g key={icon}>
              <path d={blob(x, y, 48, 38, i)} fill="#4a5060" stroke="#2a2f3d" strokeWidth="5" />
              <text x={x} y={y - 2} textAnchor="middle" fontSize="22" opacity="0.4">
                {icon}
              </text>
              <text x={x} y={y + 20} textAnchor="middle" fontSize="14">
                🔒
              </text>
            </g>
          ))}
          <path d={blob(200, 138, 62, 46, 9)} fill="#8fb364" stroke="#f0b53c" strokeWidth="4" />
          <text x="200" y="140" textAnchor="middle" fontSize="28">
            🏆
          </text>
          <text x="200" y="162" textAnchor="middle" fontSize="13" fontWeight="700" fill="#1d2a12">
            A te megyéd
          </text>
        </svg>
        <p>Egyszer sínt húzhatsz majd a szomszéd megyékbe is. A város 6. szintjéhez olyan áru kell, ami csak ott terem.</p>
        <p className="ui-over__note">Ez még készül. A te megyéd nélküle is kész, és tovább játszhatsz benne.</p>
        <button type="button" className="is-main" onClick={() => cityWindow.set(null)}>
          Rendben
        </button>
      </div>
    </div>
  );
}
/** An uneven round shape. */
function blob(x: number, y: number, w: number, h: number, seed: number): string {
  const pts = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2, r = 1 + 0.12 * Math.sin(seed * 3.7 + i * 2.3);
    return `${(x + Math.cos(a) * w * r).toFixed(1)},${(y + Math.sin(a) * h * r).toFixed(1)}`;
  });
  return `M${pts.join('L')}Z`;
}
