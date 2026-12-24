/** The hall's sounds: a low hum by how much is at work, the saws, the packers' press. Only listens. */

import { useEffect } from 'react';
import { isMachine, useGame, type FactoryFloor } from '../sim';
import { audio, play, type Mixer } from '../audio/engine';
import { HumLoop } from '../audio/synth';

export function useFactorySound(floor: FactoryFloor): void {
  const game = useGame();
  useEffect(() => {
    let hum: { m: Mixer; loop: HumLoop } | null = null;
    /** What each machine was working on. */
    const was = new Map<number, number>();
    let shipped = floor.shipped;
    const id = setInterval(() => {
      const m = audio();
      if (!m) return;
      if (hum?.m !== m) hum = { m, loop: new HumLoop(m.ctx, m.bus.ambience) };
      const running = game.getSpeed() > 0;
      let busy = 0;
      for (const p of floor.pieces) {
        if (!isMachine(p.kind)) continue;
        const { work, state } = floor.machine(p.id);
        if (!work || state === 'blocked') continue;
        busy++;
        if (!running || was.get(p.id) === work.id) continue;
        was.set(p.id, work.id);
        const pan = (p.x - 9) / 14;
        if (p.kind === 'saw') play('saw', { bus: 'ambience', gain: 0.3, pan, gap: 1.4 });
        else if (p.kind === 'packer') play('press', { bus: 'ambience', gain: 0.35, pan, gap: 1 });
        else if (p.kind === 'assembler') play('build', { bus: 'ambience', gain: 0.22, pan, gap: 1.2 });
      }
      hum.loop.place(running && busy ? Math.min(0.16, 0.05 + busy * 0.012) : 0, 0, 0.4);
      if (floor.shipped > shipped) play('clack', { bus: 'ambience', gain: 0.5, pan: -0.5, gap: 0.3 });
      shipped = floor.shipped;
    }, 120);
    return () => {
      clearInterval(id);
      hum?.loop.stop();
    };
  }, [floor, game]);
}
