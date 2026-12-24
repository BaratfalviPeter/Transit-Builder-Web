/** The plant's sounds: the hum of the machines by how much they give, the engines' puffing, the stokers' shovels. Only listens. */

import { useEffect } from 'react';
import { useGame, type PlantSim } from '../sim';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';

export function usePlantSound(plant: PlantSim): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.ambience) };
      const cap = plant.capacity(), run = cap > 0 && game.getSpeed() > 0 ? Math.min(1, plant.power() / cap) : 0;
      hum.loop.place(run > 0.02 ? 0.07 + run * 0.1 : 0, 0, 0.6);
      if (run <= 0.02) return;
      if (plant.parts.some((p) => p.kind === 'engine')) play('press', { bus: 'ambience', gain: 0.12 + run * 0.1, pan: 0.1, gap: 1.5 - run * 0.7 });
      if (plant.stokers > 0) play('clack', { bus: 'ambience', gain: 0.16, pan: -0.4, gap: 2.1 });
    }, 120);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [plant, game]);
}
