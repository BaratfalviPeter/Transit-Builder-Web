/** The city's lines on the screen: their list with vehicles, use and money, and the labels over stops and vehicles. */

import { useMemo, useState } from 'react';
import * as THREE from 'three';
import type { TownSim } from '../sim/town';
import { CROWD, RIDES, TICKET, type Line, type Ride } from '../sim/transit';
import { Pin, type Pins } from '../ui/Pin';
import type { TransitStage } from './TransitStage';
import { wx, wz } from './ground';

const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.round(Math.abs(n)).toLocaleString('hu-HU')}`;

export interface LineActs {
  /** One vehicle more / fewer. */
  cars: (l: Line, n: 1 | -1) => void;
  remove: (l: Line) => void;
  show: (l: Line) => void;
}

export function LinesCard({ town, kind, acts, poor, onClose }: { town: TownSim; kind: Ride; acts: LineActs; poor: (n: number) => boolean; onClose: () => void }) {
  const T = town.transit, lines = [...T.lines].sort((a, b) => Number(b.kind === kind) - Number(a.kind === kind) || a.no - b.no), upkeep = T.upkeep(), last = lines.reduce((a, l) => a + l.last * TICKET, 0);
  const [sure, setSure] = useState(-1);
  return (
    <div className="ui-card fv-report twn-lines">
      <button type="button" className="fv-report__head" onClick={onClose} title="Bezárás (Esc)">
        <b>
          {RIDES[kind].icon} Vonalak
        </b>
        <span>✕</span>
      </button>
      {lines.length === 0 && (
        <p className="fv-tip">
          💡 {kind === 'bus' ? 'Előbb tedd le a megállókat, aztán húzd rájuk a vonalat. Olyan utcára tegyél megállót, ahol sok egyszínű ház áll, a másikat pedig a boltjuk, irodájuk mellé.' : kind === 'tram' ? 'Előbb a megállók, aztán a vonal. Szabad mezőkön fut: hagyj neki sávot az út mellett. A dugó mellett elmegy.' : 'Előbb a lejáratok, aztán a vonal. Messzire érdemes: a folyó és a házak alatt is átmegy.'}
        </p>
      )}
      {lines.map((l) => {
        const R = RIDES[l.kind], use = Math.round(l.use * 100), n = T.runners.filter((v) => v.line === l).length, wait = l.stops.reduce((a, c) => a + T.waitingAt(l.kind, c), 0);
        return (
          <div key={l.id} className="twn-line">
            <button type="button" className="twn-line__name" onClick={() => acts.show(l)} title="Mutasd">
              <i style={{ background: l.color }}>{l.no}</i>
              <b>{R.label}</b>
              <small>{l.stops.length} megálló</small>
            </button>
            <span className="twn-line__cars" title={`${R.icon} Járművek a vonalon · +1: ${money(R.car)}, havi ${money(R.upkeep)}`}>
              <button type="button" aria-label="Eggyel kevesebb" disabled={l.cars <= 1} onClick={() => acts.cars(l, -1)}>
                −
              </button>
              <b>{l.cars}</b>
              <button type="button" aria-label="Eggyel több" disabled={l.cars >= T.maxCars(l) || poor(R.car)} onClick={() => acts.cars(l, 1)}>
                +
              </button>
            </span>
            {l.broken ? (
              <small className="is-bad">⛔ Megszakadt az út a megállói közt</small>
            ) : (
              <small title="Utasok a múlt hónapban · mennyire vannak tele a járművek · milyen sűrűn jönnek">
                👤 {l.last}/hó · {use}% tele · {n ? `${Math.max(1, Math.round(T.headway(l)))} mp-enként` : 'indul…'}
                {wait > CROWD ? ` · ${wait} vár` : ''}
              </small>
            )}
            <button type="button" className="twn-line__off" title={`Megszüntetés: ${money(T.worth(l))} jön vissza (a megállók maradnak)`} onClick={() => (sure === l.id ? acts.remove(l) : setSure(l.id))} onBlur={() => setSure(-1)}>
              {sure === l.id ? `Biztos? +${money(T.worth(l))}` : '🗑️'}
            </button>
          </div>
        );
      })}
      {lines.length > 0 && (
        <div className="fv-sum" title="A jegyek a költségnek csak egy részét hozzák vissza: a haszna az, hogy kevesebb az autó">
          <span>
            🎫 jegyek: {money(last)} · fenntartás: {money(-upkeep)} / hó
          </span>
        </div>
      )}
    </div>
  );
}

/** Over a stop: how many wait there. */
export function StopPin({ pins, town, kind, at, always }: { pins: Pins; town: TownSim; kind: Ride; at: number; always: boolean }) {
  const v = useMemo(() => new THREE.Vector3(wx(at), kind === 'metro' ? 0.7 : 0.55, wz(at)), [at, kind]), n = town.transit.waitingAt(kind, at), idle = !town.transit.lines.some((l) => l.kind === kind && l.stops.includes(at));
  if (!always && n < CROWD) return null;
  return (
    <Pin pins={pins} at={v} className={`twn-stop${n >= CROWD ? ' is-full' : ''}${idle ? ' is-idle' : ''}`}>
      {idle ? 'nincs vonala' : `👤 ${n}`}
    </Pin>
  );
}
/** Over a vehicle: how full it is. */
export function RidePin({ pins, stage, id, n, seats, color }: { pins: Pins; stage: TransitStage; id: number; n: number; seats: number; color: string }) {
  const at = stage.heads.get(id);
  return at ? (
    <Pin pins={pins} at={at} className="twn-ride">
      <i style={{ background: color }} />
      {n} / {seats}
    </Pin>
  ) : null;
}

/** A kind of ride may be built from now on: said once. */
export function RideOpened({ town, onEnter }: { town: TownSim; onEnter: (k: Ride) => void }) {
  const k = town.opened();
  if (!k) return null;
  const R = RIDES[k];
  return (
    <div className="ui-over">
      <div className="ui-over__box ui-over__box--goal">
        <div className="ui-over__title">
          {R.icon} {{ bus: 'Jöhet a busz!', tram: 'Jöhet a villamos!', metro: 'Jöhet a metró!' }[k]}
        </div>
        <p>
          A város elérte a <b>{R.from.toLocaleString('hu-HU')} lakost</b>. {R.hint}
        </p>
        <div className="ui-over__figs">
          <span>🚏 Válaszd ki lent: előbb leteszed a megállókat, aztán megállóról megállóra húzod a vonalat</span>
          <span>👤 Az emberek maguk döntenek: ha így gyorsabb, otthon hagyják az autót</span>
          <span>
            💰 {R.seats} férőhely · {money(R.car)} egy jármű · havi {money(R.upkeep)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            town.openedSeen();
            onEnter(k);
          }}
        >
          Megnézem
        </button>{' '}
        <button type="button" className="is-quiet" onClick={() => town.openedSeen()}>
          Később
        </button>
      </div>
    </div>
  );
}
