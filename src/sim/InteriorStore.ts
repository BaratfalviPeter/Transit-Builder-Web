/**
 * InteriorStore — the production of all industries (production.ts), and which
 * industry's inside is open on the screen. Observable, pure TypeScript.
 */

import { ProductionSim } from './production';

type Listener = () => void;

export interface InteriorSnapshot {
  /** Anchor of the industry (a factory, a mine or a lumber mill) whose inside is shown, or null (the map is shown). */
  open: readonly [number, number] | null;
}

export class InteriorStore {
  readonly production = new ProductionSim();
  private snap: InteriorSnapshot = { open: null };
  private readonly listeners = new Set<Listener>();

  getSnapshot(): InteriorSnapshot {
    return this.snap;
  }

  open(anchor: readonly [number, number]): void {
    this.publish([anchor[0], anchor[1]]);
  }

  close(): void {
    if (this.snap.open) this.publish(null);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private publish(open: InteriorSnapshot['open']): void {
    this.snap = { open };
    for (const l of this.listeners) l();
  }
}
