/**
 * useHudFit — keeps the whole HUD on screen in any window size.
 *
 * It measures (what fits depends on the money's digits, warnings, fonts …)
 * instead of guessing by window width:
 *   - top row (`data-fit` on it): 0 everything · 1 no key hints · 2 icons
 *     only · 3 the menu goes under the money bar;
 *   - dock: the tool buttons get narrower (`--tool-w`), below TOOL_MIN they
 *     go to two rows (`data-rows="wrap"`);
 *   - low windows (browser tabs, small laptops): lower buttons (`data-low`).
 *
 * The heights the top row and the bottom take go to the document as
 * `--hud-top` / `--hud-bottom`: panels, the checklist and the build cards
 * stay between them.
 */

import { useLayoutEffect, type RefObject } from 'react';

const TOOL_MAX = 74;
const TOOL_MIN = 56;
/** Two rows of tools: buttons a row, the gaps and padding beside them. */
const ROW = 11;
const ROW_REST = 90;
const LOW = 720;

export function useHudFit(root: RefObject<HTMLElement>, top: RefObject<HTMLElement>, bottom: RefObject<HTMLElement>): void {
  useLayoutEffect(() => {
    const r = root.current, t = top.current, b = bottom.current;
    const dock = b?.querySelector<HTMLElement>('.ui-dock');
    const bar = t?.firstElementChild;
    if (!r || !t || !b || !dock || !bar) return;
    const doc = document.documentElement.style;

    const fitTop = () => {
      for (let k = 0; k <= 3; k++) {
        t.dataset.fit = String(k);
        if (t.scrollWidth <= t.clientWidth) break;
      }
    };
    const fitDock = () => {
      r.toggleAttribute('data-low', r.clientHeight < LOW);
      const n = dock.querySelectorAll('.ui-tool').length;
      // Everything but the buttons (gaps, separators, padding), measured in one row.
      dock.dataset.rows = 'one';
      dock.style.setProperty('--tool-w', `${TOOL_MAX}px`);
      const rest = dock.scrollWidth + (dock.offsetWidth - dock.clientWidth) - n * TOOL_MAX;
      const w = Math.floor(((b.clientWidth - rest) / n) * 10) / 10;
      if (w >= TOOL_MIN) {
        dock.style.setProperty('--tool-w', `${Math.min(TOOL_MAX, w)}px`);
        return;
      }
      // Two rows; still too narrow: they wrap on by themselves.
      const w2 = Math.max(TOOL_MIN, Math.min(TOOL_MAX, Math.floor((b.clientWidth - ROW_REST) / ROW)));
      dock.dataset.rows = 'wrap';
      dock.style.setProperty('--tool-w', `${w2}px`);
      dock.style.setProperty('--dock-w', `${ROW * w2 + ROW_REST}px`);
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
        fitDock();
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
