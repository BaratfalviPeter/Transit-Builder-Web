/**
 * Dock — the build tools at the bottom: a few groups (toolInfo.ts), and the
 * open one's tools as cards above them. Until one is picked the cards say
 * what each is for; while building only their name and price stay, so that
 * the map is seen. Above it all: how to use the active tool.
 */

import { useEffect, useState } from 'react';
import { TOOLS, guide, isInterchangeTool, useGuide, type ToolId } from '../sim';
import { ABOUT, GROUPS, HINT, KEY_OF, PER_CELL, TOOL_ICON } from './toolInfo';

const price = (id: ToolId) => {
  const { cost } = TOOLS[id];
  return `$${cost.toLocaleString('hu-HU')}${isInterchangeTool(id) ? '-tól' : PER_CELL.has(id) ? ' / mező' : ''}`;
};

/** `next`: the tool for the guide's task (it glows); `quiet`: no hint (the lines' panel is open: the map needs the room). */
export function Dock({ next, active, money, quiet, onPick }: { next: ToolId | null; active: ToolId; money: number; quiet: boolean; onPick: (id: ToolId) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  useGuide();
  const groups = GROUPS.map((g) => ({ ...g, tools: g.tools.filter((id) => guide.allows(id)) })).filter((g) => g.tools.length);
  const group = groups.find((g) => g.id === open);
  const glow = (on: boolean) => (on && next !== active ? ' is-next' : '');
  const building = !!group?.tools.includes(active);

  // A tool picked by its key opens its group; dropping the tool closes it.
  useEffect(() => {
    setMore(false);
    setOpen((cur) => {
      const has = GROUPS.filter((g) => g.tools.includes(active));
      return has.find((g) => g.id === cur)?.id ?? has[0]?.id ?? null;
    });
  }, [active]);
  useEffect(() => {
    if (!open || building) return;
    const onKey = (e: KeyboardEvent) => e.code === 'Escape' && setOpen(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, building]);

  const toggle = (id: string) => {
    if (open !== id) setOpen(id);
    else if (building) onPick('select');
    else setOpen(null);
  };
  const single = (id: ToolId) => (
    <button type="button" className={'ui-group' + (active === id && !open ? ' is-active' : glow(id === next))} onClick={() => (setOpen(null), onPick(id))} title={`${TOOLS[id].label} (${KEY_OF[id]}): ${ABOUT[id]}`}>
      <kbd>{KEY_OF[id]}</kbd>
      <span className="ui-group__icon" aria-hidden>
        {TOOL_ICON[id]}
      </span>
      <span>{TOOLS[id].label}</span>
    </button>
  );
  const hint = HINT[active];
  return (
    <>
      {(building || (!group && !quiet)) && (
        <div className="ui-hint">
          <span>
            <b>{TOOLS[active].label}:</b> {hint.text}
          </span>
          {hint.keys && (
            <span className="ui-hint__keys">
              {hint.keys.map(([key, what]) => (
                <span key={key}>
                  <kbd>{key}</kbd> {what}
                </span>
              ))}
            </span>
          )}
          {hint.more && (
            <button type="button" className="ui-hint__more" aria-expanded={more} onClick={() => setMore((v) => !v)}>
              {more ? 'kevesebb' : 'részletek'}
            </button>
          )}
          {more && <span className="ui-hint__text">{hint.more}</span>}
        </div>
      )}
      {group && (
        <div className="ui-card ui-tray" key={group.id} data-slim={building || undefined} role="group" aria-label={group.title}>
          {group.tools.map((id) => (
            <button
              key={id}
              type="button"
              className={'ui-tool' + (active === id ? ' is-active' : glow(id === next)) + (money < TOOLS[id].cost ? ' is-poor' : '')}
              onClick={() => onPick(id)}
              title={`${TOOLS[id].label}: ${ABOUT[id]}`}
            >
              <span className="ui-tool__icon" aria-hidden>
                {TOOL_ICON[id]}
              </span>
              <span className="ui-tool__label">{TOOLS[id].label}</span>
              {KEY_OF[id] && <kbd>{KEY_OF[id]}</kbd>}
              <span className="ui-tool__cost">{price(id)}</span>
              <span className="ui-tool__about">{ABOUT[id]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="ui-dock">
        {single('select')}
        <div className="ui-dock__sep" />
        {groups.map((g) => (
          <button
            key={g.id}
            type="button"
            className={'ui-group' + (open === g.id ? (building ? ' is-active' : ' is-open') : glow(!!next && g.tools.includes(next)))}
            onClick={() => toggle(g.id)}
            aria-expanded={open === g.id}
            title={g.tools.map((id) => TOOLS[id].label).join(' · ')}
          >
            <span className="ui-group__icon" aria-hidden>
              {g.icon}
            </span>
            <span>{g.title}</span>
          </button>
        ))}
        <div className="ui-dock__sep" />
        {single('bulldoze')}
      </div>
    </>
  );
}
