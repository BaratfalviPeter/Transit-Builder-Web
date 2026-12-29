/** The play time: only while the window is really in use. */
import { describe, expect, it } from 'vitest';
import { formatPlayTime, IDLE_AFTER, PlayTime } from '../src/sim';

describe('játékidő', () => {
  /** `n` seconds; `front`: the window is in front, `busy`: the mouse moves. */
  const world = () => {
    const p = new PlayTime();
    let now = 0;
    p.tick(now, true);
    return {
      p,
      go(n: number, front: boolean, busy: boolean) {
        for (let i = 0; i < n; i++) {
          now += 1000;
          if (busy) p.touch(now);
          p.tick(now, front);
        }
        return p.seconds();
      },
      sleep: (ms: number) => void (now += ms),
    };
  };
  it('háttérben nem számol, előtérben igen', () => {
    const w = world();
    expect(w.go(100, true, true)).toBe(100);
    expect(w.go(500, false, true)).toBe(100);
    expect(w.p.counting()).toBe(false);
    expect(w.go(10, true, true)).toBe(110);
  });
  it('ha két percig semmihez nem nyúlnak, megáll, és az első mozdulatra folytatja', () => {
    const w = world();
    w.go(10, true, true);
    const idle = w.go(3600, true, false);
    expect(idle).toBeLessThanOrEqual(10 + IDLE_AFTER / 1000);
    expect(w.p.counting()).toBe(false);
    expect(w.go(5, true, true)).toBe(idle + 5);
  });
  it('a gép alvása nem számít bele; másik játéknál onnan folytatja', () => {
    const w = world();
    w.go(10, true, true);
    w.sleep(8 * 3_600_000);
    expect(w.go(1, true, true)).toBeLessThanOrEqual(12);
    w.p.set(7200);
    expect(w.go(3, true, true)).toBe(7203);
    w.p.set(undefined);
    expect(w.p.seconds()).toBe(0);
  });
  it('kiírva', () => {
    expect([0, 65, 3600, 11_112].map(formatPlayTime)).toEqual(['0 p 00 mp', '1 p 05 mp', '1 ó 00 p 00 mp', '3 ó 05 p 12 mp']);
  });
});
