/**
 * MoneyWindows — when the money has run out, over the map and over the inside
 * of any building: below zero (a loan with one click, before it becomes a
 * spiral), and the end of the game after BANKRUPT_MONTHS of that.
 */

import { useEffect, useState } from 'react';
import { BANKRUPT_MONTHS, guide, LOAN_RATE, MAX_LOAN, useCityWindow, useGame, useGameSnapshot, useGuide, useMonthlyCosts, useSave } from '../sim';
import { usd } from './CityCard';
import { saveToFile } from './download';
import { usePause } from './Guide';

export function MoneyWindows() {
  const { money, bankrupt } = useGameSnapshot();
  const { begun, won } = useGuide(), other = useCityWindow();
  const below = money < 0;
  const [open, setOpen] = useState(false);
  // (Once each time it goes below zero; gone by itself when it is back.)
  useEffect(() => setOpen(below), [below]);
  const debt = open && below && begun && !won && !other;
  if (!bankrupt && !debt) return null;
  return <div className="ui ctw">{bankrupt ? <Bankrupt /> : <Debt onClose={() => setOpen(false)} />}</div>;
}

function Debt({ onClose }: { onClose: () => void }) {
  usePause();
  const game = useGame(), { money, loan, negMonths } = useGameSnapshot();
  const costs = useMonthlyCosts(), more = game.rescueLoan(costs);
  return (
    <div className="ui-over">
      <div className="ui-over__box">
        <div className="ui-over__title">📉 Elfogyott a pénzed</div>
        <p>
          Az egyenleged <b>{usd(money)}</b>, a havi költséged <b>{usd(costs)}</b>. Mínuszban nem építhetsz, és nem vehetsz járművet.
        </p>
        {guide.over && (
          <p>
            Ha {BANKRUPT_MONTHS} egymás utáni hónap végén mínuszban vagy, csődbe mész{negMonths > 0 ? ` (most: ${negMonths})` : ''}.
          </p>
        )}
        <p className="ui-over__note">
          {more > 0
            ? `A hitel kamata évi ${Math.round(LOAN_RATE * 100)}%, ennél havi ${usd((more * LOAN_RATE) / 12)}. Bármikor visszafizetheted a Pénzügyekben (P).`
            : `Több hitelt már nem kapsz (${usd(loan)} / ${usd(MAX_LOAN)}).`}
        </p>
        {more > 0 && (
          <button
            type="button"
            className="is-main"
            onClick={() => {
              game.borrowFor(costs);
              onClose();
            }}
          >
            {usd(more)} hitelt kérek
          </button>
        )}{' '}
        <button type="button" className="is-quiet" onClick={onClose}>
          {more > 0 ? 'Kivárom' : 'Rendben'}
        </button>
      </div>
    </div>
  );
}

/** Game over. */
function Bankrupt() {
  const { newGame, current } = useSave();
  return (
    <div className="ui-over">
      <div className="ui-over__box">
        <div className="ui-over__title">💸 Csőd</div>
        <p>A cég {BANKRUPT_MONTHS} egymást követő hónap végén mínuszban volt, ezért csődbe ment. A játéknak vége.</p>
        <p className="ui-over__note">A mentést elküldheted: abból látszik, hol fogyott el a pénz.</p>
        <button type="button" className="is-quiet" onClick={() => saveToFile(current())}>
          ⬇️ Mentés fájlba
        </button>{' '}
        <button type="button" className="is-main" onClick={() => newGame()}>
          Új játék
        </button>
      </div>
    </div>
  );
}
