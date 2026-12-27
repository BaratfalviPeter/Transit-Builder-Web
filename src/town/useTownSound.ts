/** The city's sounds: the traffic's murmur by how many cars drive near, horns in a jam, birds. Only listens. */

import { useEffect } from 'react';
import { useGame, type TownSim } from '../sim';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';
import { OX, OZ } from './ground';

export function useTownSound(town: TownSim, look: { x: number; z: number; far: number }): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    let tick = 0, trips = town.trips;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.vehicles) };
      const going = game.getSpeed() > 0, near = Math.min(1, 24 / look.far);
      const cars = town.traffic.cars.filter((c) => c.slot < 0 && Math.hypot(c.pos[0] + OX - look.x, c.pos[2] + OZ - look.z) < look.far * 0.45).length;
      hum.loop.place(going ? Math.min(0.13, cars * 0.008) * near : 0, 0, 0.35);
      if (!going) return;
      tick++;
      const jam = town.traffic.worst();
      if (jam && tick % 37 === 0) play('truckHorn', { bus: 'vehicles', gain: 0.1 * near, pan: 0.3, gap: 4 });
      if (town.trips > trips) play('coin', { bus: 'effects', gain: 0.1 * near, gap: 0.6 });
      trips = town.trips;
      if (tick % 43 === 0) play('bird', { bus: 'ambience', gain: 0.3, pan: ((tick / 43) % 3) * 0.6 - 0.6, gap: 2 });
    }, 130);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [town, game, look]);
}
