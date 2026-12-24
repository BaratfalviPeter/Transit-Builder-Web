/** The mine's sounds: picks on the rock, the skip tipping, water, the alarm. Only listens. */

import { useEffect } from 'react';
import { useGame, type MineSim } from '../sim';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';
import type { MineStage } from './MineStage';

export function useMineSound(mine: MineSim, stage: MineStage): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    let tips = stage.tips, tick = 0;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.ambience) };
      const going = game.getSpeed() > 0, gs = [...mine.galleries.values()];
      const machines = gs.reduce((a, g) => a + g.cutter * 3 + g.fan + g.engine, 0) + mine.pumps * (mine.water > 0.02 ? 2 : 0);
      hum.loop.place(going && mine.running ? Math.min(0.16, 0.03 + machines * 0.01) : 0, 0, 0.4);
      if (!going) return;
      tick++;
      if (mine.alarm && tick % 16 === 1) play('warn', { bus: 'ambience', gain: 0.45, gap: 1 });
      if ((mine.alarm || mine.waterRow() < Infinity) && mine.pumps && tick % 8 === 0) play('pump', { bus: 'ambience', gain: 0.4, gap: 0.6 });
      const at = gs[tick % Math.max(1, gs.length)];
      // Somebody hacks away.
      if (at && !mine.alarm && tick % 5 === 0 && (at.len < at.goal - 1e-6 || (mine.running && at.miner > 0 && mine.face(at)))) play('clack', { bus: 'ambience', gain: 0.22, pan: at.side === 'L' ? -0.5 : 0.4, gap: 0.4 });
      if (stage.tips > tips) play('rocks', { bus: 'ambience', gain: 0.45, pan: -0.15, gap: 1 });
      tips = stage.tips;
    }, 130);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [mine, stage, game]);
}
