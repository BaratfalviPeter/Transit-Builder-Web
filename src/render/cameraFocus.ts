/**
 * cameraFocus — "show me that place": the UI asks for a grid point, the
 * CameraRig glides there (alerts, contracts).
 */

export interface FocusRequest {
  x: number;
  z: number;
}

let pending: FocusRequest | null = null;

/** Glide the camera over the grid point (x, z). */
export function focusCamera(at: readonly [number, number]): void {
  pending = { x: at[0], z: at[1] };
}

/** The rig takes the request (once). */
export function takeFocus(): FocusRequest | null {
  const p = pending;
  pending = null;
  return p;
}

/** What the camera looks at now (grid), for the bug reports. */
export const cameraEye: FocusRequest = { x: 0, z: 0 };
