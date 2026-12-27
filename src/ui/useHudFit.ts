/**
 * useHudFit — keeps the whole HUD on screen in any window size.
 *
 * It measures (what fits depends on the money's digits, warnings, fonts …)
 * instead of guessing by window width:
 *   - top row (`data-fit` on it): 0 everything · 1 no key hints · 2 icons
 *     only · 3 the menu goes under the money bar;
 *   - low windows (browser tabs, small laptops): lower buttons (`data-low`).
 *
 * The heights the top row and the bottom take go to the document as
 * `--hud-top` / `--hud-bottom`: panels, the checklist and the build cards
 * stay between them.
 */

import { useLayoutEffect, type RefObject } from 'react';

const LOW = 720;

export function useHudFit(root: RefObject<HTMLElement>, top: RefObject<HTMLElement>, bottom: RefObject<HTMLElement>): void {
  useLayoutEffect(() => {
    const r = root.current, t = top.current, b = bottom.current;
    const bar = t?.firstElementChild;
    if (!r || !t || !b || !bar) return;
    const doc = document.documentElement.style;

    const fitTop = () => {
      for (let k = 0; k <= 3; k++) {
        t.dataset.fit = String(k);
        if (t.scrollWidth <= t.clientWidth) break;
      }
    };
    const place = () => {
      const box = r.getBoundingClientRect();
      doc.setProperty('--hud-top', `${Math.ceil(t.getBoundingClientRect().bottom - box.top)}px`);
      doc.setProperty('--hud-bottom', `${Math.ceil(box.bottom - b.getBoundingClientRect().top)}px`);
    };

    let w = -1, h = -1;
    const ro = new ResizeObserver(() => {
      if (r.clientWidth !== w || r.clientHeight !== h) {
        w = r.clientWidth;
        h = r.clientHeight;
        r.toggleAttribute('data-low', r.clientHeight < LOW);
      }
      fitTop();
      place();
    });
    ro.observe(r);
    ro.observe(bar); // the money's digits, the warning
    ro.observe(b); // the hint line's rows
    return () => ro.disconnect();
  }, [root, top, bottom]);
}
