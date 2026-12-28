/**
 * A picture of the screen as the player sees it, without asking for screen
 * sharing: the 3D view from its canvas, and the page (bars, panels, labels)
 * drawn over it. Where the browser doesn't let the page be drawn (Safari),
 * the 3D view alone.
 */

import { addAfterEffect, invalidate } from '@react-three/fiber';

/** The picture is at most this wide (px): small enough to send many. */
const WIDTH = 1600;
/** No frame drawn in this time (ms): go on without the 3D view. */
const PATIENCE = 6000;

/** The 3D view on the screen: an inside is over the map's. */
function view(): HTMLCanvasElement | null {
  const inside = document.querySelector<HTMLCanvasElement>('.fv canvas');
  return inside ?? document.querySelector<HTMLCanvasElement>('#root canvas');
}

/** The 3D view, copied right after a frame is drawn (later its canvas reads empty). */
function shoot(): Promise<HTMLCanvasElement | null> {
  const from = view();
  if (!from?.width) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (c: HTMLCanvasElement | null) => {
      off();
      clearTimeout(timer);
      resolve(c);
    };
    const off = addAfterEffect(() => {
      const k = Math.min(1, WIDTH / from.width);
      const to = document.createElement('canvas');
      to.width = Math.round(from.width * k);
      to.height = Math.round(from.height * k);
      const g = to.getContext('2d');
      if (!g) return done(null);
      g.drawImage(from, 0, 0, to.width, to.height);
      // Nothing was drawn in this round: the next one.
      const middle = g.getImageData(to.width >> 1, to.height >> 1, 1, 1).data;
      if (middle[3] === 0) return invalidate();
      done(to);
    });
    const timer = setTimeout(() => done(null), PATIENCE);
    invalidate();
  });
}

/** The page's styles as text (the picture can't load any file). */
function styles(): string {
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) css += `${rule.cssText}\n`;
    } catch {
      // Another site's: not readable, not needed.
    }
  }
  // (An animation would start from its first, often invisible, frame.)
  return `${css}*,*::before,*::after{animation:none!important;transition:none!important}`;
}

/** The page with the 3D view as a plain image in it, as an SVG. */
function page(scene: string): string {
  const root = document.getElementById('root');
  if (!root) throw new Error('nincs #root');
  const copy = root.cloneNode(true) as HTMLElement;
  const seen = Array.from(root.querySelectorAll<HTMLElement>('*')), made = Array.from(copy.querySelectorAll<HTMLElement>('*'));
  const shown = view();
  seen.forEach((from, i) => {
    const to = made[i];
    if (from instanceof HTMLCanvasElement) {
      const img = document.createElement('img');
      if (from === shown) img.src = scene;
      img.style.cssText = `${from.style.cssText};display:block;width:${from.clientWidth}px;height:${from.clientHeight}px`;
      to.replaceWith(img);
    } else if (from instanceof HTMLInputElement) {
      to.setAttribute('value', from.value);
      if (from.checked) to.setAttribute('checked', '');
    }
    // A copy starts at the top of a scrolled list.
    if (from.scrollTop > 0) for (const c of Array.from(to.children)) (c as HTMLElement).style.transform = `translateY(${-from.scrollTop}px)`;
  });
  copy.querySelectorAll('.bug').forEach((e) => e.remove());
  const w = window.innerWidth, h = window.innerHeight;
  copy.style.cssText = `position:relative;width:${w}px;height:${h}px;overflow:hidden;color-scheme:dark;font:16px serif;${document.documentElement.style.cssText}`;
  const style = document.createElement('style');
  style.textContent = styles();
  copy.prepend(style);
  const body = new XMLSerializer().serializeToString(copy);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${body}</foreignObject></svg>`;
}

const loaded = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('nem rajzolható'));
    img.src = src;
  });

/** The screen as a JPEG (data URL); '' if nothing could be taken. */
export async function takePicture(): Promise<string> {
  const scene = await shoot();
  const bare = scene?.toDataURL('image/jpeg', 0.85) ?? '';
  try {
    // (WebP: where the view is see-through, the page's own background shows.)
    const img = await loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(page(scene?.toDataURL('image/webp', 0.9) ?? ''))}`);
    const k = Math.min(window.devicePixelRatio || 1, WIDTH / window.innerWidth);
    const to = document.createElement('canvas');
    to.width = Math.round(window.innerWidth * k);
    to.height = Math.round(window.innerHeight * k);
    const g = to.getContext('2d');
    if (!g) return bare;
    g.drawImage(img, 0, 0, to.width, to.height);
    return to.toDataURL('image/jpeg', 0.82);
  } catch {
    return bare;
  }
}
