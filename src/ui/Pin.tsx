/** Labels pinned over places of a 3D scene that has its own Canvas (the insides of the industries). */

import { useEffect, useRef, type ReactNode } from 'react';
import * as THREE from 'three';

export type Pins = Set<{ el: HTMLElement; at: THREE.Vector3 }>;

/** `at` must stay the same object while the place does. */
export function Pin({ pins, at, children, className = '' }: { pins: Pins; at: THREE.Vector3; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const pin = { el: ref.current, at };
    pins.add(pin);
    return () => void pins.delete(pin);
  }, [pins, at]);
  return (
    <div ref={ref} className={`fv-pin ${className}`}>
      {children}
    </div>
  );
}

const p = new THREE.Vector3();
/** Every frame, after the camera has moved. */
export function placePins(pins: Pins, camera: THREE.Camera, size: { width: number; height: number }, shown: boolean): void {
  for (const { el, at } of pins) {
    p.copy(at).project(camera);
    el.style.transform = `translate(-50%, -100%) translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px)`;
    el.style.opacity = shown ? '1' : '0';
  }
}
