/**
 * React bindings of the contracts (contracts.ts) and the alerts (alerts.ts):
 * the shared ContractBoard and `EventDriver`, which feeds both from the
 * simulation — deliveries, days, month ends — and books the contracts' and
 * the money from the mines and the lumber mills.
 */

import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { alertCenter, findProblems } from './alerts';
import { ContractBoard, clientOf, type ContractSnapshot } from './contracts';
import { INDUSTRY_ICON, INDUSTRY_NAME, ITEMS } from './interior';
import { useCity } from './useCityDevelopment';
import { useGame } from './useGameState';
import { useInteriorStore } from './useInterior';
import { useTerrainStore } from './useTerrain';
import { useTransport } from './useTransport';

const Ctx = createContext<ContractBoard | null>(null);

export function ContractProvider({ children }: { children: ReactNode }) {
  const board = useMemo(() => new ContractBoard(), []);
  return createElement(Ctx.Provider, { value: board }, children);
}

export function useContracts(): ContractBoard {
  const b = useContext(Ctx);
  if (!b) throw new Error('useContracts must be used within a <ContractProvider>');
  return b;
}

export function useContractSnapshot(): ContractSnapshot {
  const b = useContracts();
  return useSyncExternalStore(b.subscribe, b.getSnapshot);
}

const DAY_MS = 86_400_000;
const monthOf = (ms: number) => {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

export function EventDriver(): null {
  const board = useContracts();
  const game = useGame();
  const terrain = useTerrainStore();
  const transport = useTransport();
  const production = useInteriorStore().production;
  const city = useCity();

  useEffect(() => {
    transport.onDeliver = (item, n, to) => {
      const client = clientOf(terrain.getMap(), to, item);
      if (client) board.delivered(item, n, client);
    };
    board.onSettle = (c, ok) => {
      game.settleContract(ok ? c.reward : -c.penalty);
      const what = `${c.amount} ${ITEMS[c.item].label.toLowerCase()}`;
      alertCenter.toast(
        ok
          ? { icon: '📜', text: `Szerződés teljesítve (${what}): +$${c.reward.toLocaleString('hu-HU')}`, tone: 'good' }
          : { icon: '📜', text: `Lejárt szerződés (${what}): kötbér $${c.penalty.toLocaleString('hu-HU')}`, tone: 'bad' },
      );
    };
    // (Only the very first one is news; later the menu button's number tells.)
    board.onOffer = () => {
      const { filled, failed, active, offers } = board.getSnapshot();
      if (filled + failed + active.length + offers.length === 0) alertCenter.toast({ icon: '📜', text: 'Megjött az első szerződésajánlat (I): jutalom, ha időre szállítasz', tone: 'good' });
    };
    // What the miners find, and the oak of the mills, is money; what goes wrong inside is news.
    production.onInside = (e, anchor) => {
      if (e.money) game.earn(e.money);
      if ('quiet' in e && e.quiet) return;
      alertCenter.toast({ icon: e.icon, text: e.text, tone: e.tone, at: [anchor[0] + 2.5, anchor[1] + 2.5] });
    };
    return () => {
      transport.onDeliver = null;
      production.onInside = null;
      board.onSettle = board.onOffer = null;
    };
  }, [board, game, terrain, transport, production]);

  useEffect(() => {
    let date = game.getSnapshot().dateMs;
    /** Industry levels at the last month's end (their changes are news). */
    const levels = new Map<string, number>();
    return game.subscribe(() => {
      const now = game.getSnapshot().dateMs;
      if (now === date) return;
      const step = monthOf(now) - monthOf(date);
      // Only the clock running on counts; a jump (a save loaded, a new game) starts over from there.
      const jump = now < date || now - date > 5 * DAY_MS;
      date = now;
      if (jump) {
        levels.clear();
        return;
      }
      const map = terrain.getMap();
      board.advance(now);
      if (step === 1) board.closeMonth(now, map);
      for (const s of map.stations ?? []) {
        const type = map.cells[s.anchor[0]][s.anchor[1]];
        const name = INDUSTRY_NAME[type];
        if (!name || s.kind === 'depot' || s.kind === 'oil' || s.kind === 'refinery') continue;
        const key = String(s.anchor);
        const { level } = production.industry(s.anchor);
        const was = levels.get(key);
        levels.set(key, level);
        if (was === undefined || was === level) continue;
        const at = [s.anchor[0] + 2.5, s.anchor[1] + 2.5] as const;
        alertCenter.toast(
          level > was
            ? { icon: INDUSTRY_ICON[type] ?? '🏭', text: `${name}: ${level}. szint — többet termel`, tone: 'good', at }
            : { icon: INDUSTRY_ICON[type] ?? '🏭', text: `${name}: visszaesett a(z) ${level}. szintre`, tone: 'warn', at },
        );
      }
      alertCenter.update(Math.floor(now / DAY_MS), findProblems({ map, transport, production, city: city.getSnapshot(), town: city.town, history: game.getSnapshot().history }));
    });
  }, [board, game, terrain, transport, production, city]);
  return null;
}
