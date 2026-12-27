/** The sky behind the map: three colours blended from top to bottom (one texel wide). */
import * as THREE from 'three';
import type { Sky } from './dayNight';

const ROWS = 64;
/** Where the middle colour lies, from the top. */
const MIDDLE = 0.42;

export class SkyPicture {
  readonly texture: THREE.DataTexture;
  private readonly data = new Uint8Array(ROWS * 4);
  private last = '';

  constructor() {
    this.texture = new THREE.DataTexture(this.data, 1, ROWS);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
  }

  paint(sky: Pick<Sky, 'skyTop' | 'background' | 'skyLow'>): void {
    const [a, b, c] = [sky.skyTop, sky.background, sky.skyLow].map((q) => q.getHex());
    const key = `${a} ${b} ${c}`;
    if (key === this.last) return;
    this.last = key;
    const part = (hex: number, shift: number) => (hex >> shift) & 255;
    for (let i = 0; i < ROWS; i++) {
      const down = 1 - i / (ROWS - 1), u = down < MIDDLE ? down / MIDDLE : (down - MIDDLE) / (1 - MIDDLE);
      const [from, to] = down < MIDDLE ? [a, b] : [b, c];
      for (let k = 0; k < 3; k++) this.data[i * 4 + k] = part(from, 16 - k * 8) * (1 - u) + part(to, 16 - k * 8) * u;
      this.data[i * 4 + 3] = 255;
    }
    this.texture.needsUpdate = true;
  }
}
