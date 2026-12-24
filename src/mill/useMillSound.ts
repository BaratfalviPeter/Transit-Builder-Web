/** The mill's sounds: axes, trees falling, the saw, logs tipped into the water, birds. Only listens. */

import { useEffect } from 'react';
import { useGame } from '../sim';
import type { MillSim } from '../sim/mill';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';
import type { MillStage } from './MillStage';

export function useMillSound(mill: MillSim, stage: MillStage, look: { x: number; far: number }): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    let { chops, falls, tips } = stage, planted = mill.planted, tick = 0;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.ambience) };
      const going = game.getSpeed() > 0, near = Math.min(1, 26 / look.far), hall = Math.max(0.35, 1 - Math.abs(look.x - 12) / 34);
      hum.loop.place(going && mill.running ? 0.12 * near * hall : 0, 0.2, 0.4);
      if (!going) return;
      tick++;
      if (mill.running && tick % 11 === 0) play('saw', { bus: 'ambience', gain: 0.3 * near * hall, pan: 0.3, gap: 1 });
      if (stage.chops > chops) play('clack', { bus: 'ambience', gain: 0.2 * near, pan: -0.25, gap: 0.35 });
      if (stage.falls > falls) play('rocks', { bus: 'ambience', gain: 0.4 * near, pan: -0.2, gap: 0.8 });
      if (stage.tips > tips) play('rocks', { bus: 'ambience', gain: 0.32 * near, pan: 0, gap: 1 });
      if (mill.planted > planted) play('dig', { bus: 'ambience', gain: 0.18 * near, pan: -0.3, gap: 0.8 });
      if (tick % 31 === 0) play('bird', { bus: 'ambience', gain: 0.35, pan: ((tick / 31) % 3) * 0.6 - 0.6, gap: 2 });
      ({ chops, falls, tips } = stage);
      planted = mill.planted;
    }, 130);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [mill, stage, game, look]);
}
