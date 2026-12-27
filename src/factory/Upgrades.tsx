/** The upgrades one can buy for an inside (sim/upgrades.ts), as rows of its card. */

import { play } from '../audio/engine';
import { useGame, useGameSnapshot } from '../sim';
import type { Upgrade } from '../sim/upgrades';

export function Upgrades<K extends string>({ all, has, buy }: { all: Readonly<Record<K, Upgrade>>; has: ReadonlySet<K>; buy: (k: K) => void }) {
  const game = useGame();
  useGameSnapshot();
  return (
    <div className="fv-ups">
      {(Object.keys(all) as K[]).map((k) => {
        const u = all[k];
        return (
          <div key={k} title={u.hint}>
            <span>
              {u.icon} {u.label}
            </span>
            {has.has(k) ? (
              <i>✅ megvan</i>
            ) : (
              <button
                type="button"
                disabled={!game.canAfford(u.cost)}
                onClick={() => {
                  if (!game.spend(u.cost)) return;
                  buy(k);
                  play('levelUp', { gain: 0.6 });
                }}
              >
                + ${u.cost.toLocaleString('hu-HU')}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
