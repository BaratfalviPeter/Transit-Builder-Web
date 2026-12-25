/** The refinery's sounds: its hum by how hard it works, the bubbling tower, the mixer. Only listens. */

import { useEffect } from 'react';
import { useGame, type RefinerySim } from '../sim';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';

export function useRefinerySound(plant: RefinerySim): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.ambience) };
      const run = game.getSpeed() > 0 ? plant.run() : 0;
      hum.loop.place(run > 0.03 ? 0.06 + run * 0.09 : 0, 0, 0.6);
      if (run <= 0.03) return;
      play('refinery', { bus: 'ambience', gain: 0.2 + run * 0.15, pan: 0.05, gap: 2.8 - run });
      if (plant.parts.some((p) => p.kind === 'mixer')) play('clack', { bus: 'ambience', gain: 0.07, pan: 0.4, gap: 2.3 });
    }, 120);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [plant, game]);
}
