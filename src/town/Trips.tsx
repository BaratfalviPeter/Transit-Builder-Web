/** "Közlekedés": how long people take to each place and why (sim/townTrips.ts), and the pages on how the city works (Guide pages). Reasons only, never advice. */

import { useEffect, useRef, useState } from 'react';
import { KINDS, type TownSim } from '../sim/town';
import { tripsOf, type NoRide, type Trip, type Trips } from '../sim/townTrips';
import { GUIDE, MIXED_GUIDE, PLANNED_GUIDE } from './guidePages';

/** Reckoned once a second, not with every picture. */
const EVERY = 1000;
export function useTrips(town: TownSim): Trips {
  const [trips, set] = useState(() => tripsOf(town));
  useEffect(() => {
    set(tripsOf(town));
    const id = setInterval(() => set(tripsOf(town)), EVERY);
    return () => clearInterval(id);
  }, [town]);
  return trips;
}

const NO_RIDE: Readonly<Record<NoRide, string>> = {
  none: 'nincs még vonal',
  near: 'túl közel van hozzá',
  place: 'nincs megálló a célnál',
  home: 'nincs megálló a házaknál',
  apart: 'nem köti össze vonal',
  broken: 'megszakadt a vonal',
};
const secs = (n: number) => `${Math.round(n)} mp`;

function Share({ car, small }: { car: number; small?: boolean }) {
  const c = Math.round(car * 100);
  return (
    <div className={`trp-share${small ? ' is-small' : ''}`} title="Akik mostanában tényleg odaértek (nagyjából az elmúlt két hónapban)">
      {c > 0 && <i className="is-car" style={{ flexGrow: c }}>🚗 {small || c < 25 ? '' : 'Autóval '}{c}%</i>}
      {c < 100 && <i className="is-line" style={{ flexGrow: 100 - c }}>🚌{small ? '' : '🚋'} {100 - c}%</i>}
    </div>
  );
}

/** The parts of a time side by side; `most`: the time that fills the width. */
function Parts({ parts, most, tone }: { parts: Array<[string, number, string?]>; most: number; tone: 'car' | 'line' }) {
  const all = parts.reduce((a, p) => a + p[1], 0);
  return (
    <div className={`trp-parts is-${tone}`} style={{ width: `${(all / most) * 100}%` }}>
      {parts.map(([name, n, look]) => Math.round(n) > 0 && (
        <i key={name} className={look} style={{ flexGrow: n }} title={`${name}: ${secs(n)}`}>
          <span>{name} {Math.round(n)}</span>
        </i>
      ))}
    </div>
  );
}

function Row({ t, most, open, onOpen }: { t: Trip; most: number; open: boolean; onOpen: () => void }) {
  const k = KINDS[t.place.kind], { car, line } = t, wide = (n: number) => ({ width: `${(n / most) * 100}%` });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) root.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <div ref={root} className={`trp-row${open ? ' is-open' : ''}`}>
      <button type="button" className="trp-line" onClick={onOpen} aria-expanded={open}>
        <b>
          {t.place.shut === null ? k.icon : '🔒'} {k.label}
        </b>
        {car ? (
          <span className="trp-time">
            <b>{secs(car.all)}</b>
            <span>
              <i className="is-car" style={wide(car.go + car.park)} />
              <i className="is-jam" style={wide(car.jam)} />
            </span>
          </span>
        ) : (
          <em>{t.homes ? 'nincs út' : 'nincs háza'}</em>
        )}
        {line ? (
          <span className="trp-time">
            <b>{secs(line.all)}</b>
            <span>
              <i className="is-line" style={wide(line.all)} />
            </span>
          </span>
        ) : (
          <em>{t.noRide ? NO_RIDE[t.noRide] : '–'}</em>
        )}
        <span className="trp-more">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="trp-detail">
          <div className="trp-who">
            <span>Ide mostanában</span>
            {t.byCar === null ? <small>még túl kevesen jöttek</small> : <Share car={t.byCar} small />}
          </div>
          {car && (
            <>
              <div>🚗 Autóval <b>{secs(car.all)}</b></div>
              <Parts tone="car" most={Math.max(car.all, line?.all ?? 0)} parts={[['vezetés', car.go], ['dugó', car.jam, 'is-jam'], ['parkolás', car.park, 'is-dark']]} />
            </>
          )}
          {line && (
            <>
              <div>🚌 Tömegközlekedéssel <b>{secs(line.all)}</b></div>
              <Parts tone="line" most={Math.max(car?.all ?? 0, line.all)} parts={[['séta', line.walk, 'is-dark'], ['várakozás', line.wait], ['utazás', line.ride]]} />
            </>
          )}
          {(car || line) && <small>{line ? `Átlag ${t.rides} házból, ahonnan mindkettővel lehet jönni. Közülük ${t.sooner === t.rides ? 'mindegyikből' : t.sooner ? `${t.sooner} házból` : 'egyikből sem'} a tömegközlekedés a gyorsabb.` : `Átlag ${t.roads} házból.`}</small>}
          {t.why.length > 0 && (
            <>
              <b>Miért van így?</b>
              <ul>
                {t.why.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function TripsCard({ town, trips, open, onOpen, onGuide, onClose }: { town: TownSim; trips: Trips; open: number | null; onOpen: (id: number | null) => void; onGuide: () => void; onClose: () => void }) {
  const most = Math.max(40, ...trips.rows.map((t) => Math.max(t.car?.all ?? 0, t.line?.all ?? 0)));
  return (
    <div className="ui-card fv-report trp">
      <div className="trp-head">
        <b>Közlekedés</b>
        <span className="trp-tabs">
          <button type="button" className="is-on">📊 Most</button>
          <button type="button" onClick={onGuide}>📖 Hogyan működik?</button>
        </span>
        <button type="button" className="trp-x" onClick={onClose} title="Bezárás (K)" aria-label="Bezárás">✕</button>
      </div>
      <h4>Ki mivel ment mostanában</h4>
      {trips.byCar === null ? <small>Még túl kevesen indultak el.</small> : <Share car={trips.byCar} />}
      <h4>Mennyi idő odaérni?</h4>
      {trips.rows.length === 0 && <small>Még nincs hova menni a városban.</small>}
      {trips.rows.length > 0 && (
        <div className="trp-line trp-cols">
          <span>Hova</span>
          <span>Autóval</span>
          <span>{town.transit.lock('tram') ? 'Busszal' : town.transit.lock('metro') ? 'Busszal, villamossal' : 'Tömegközlekedéssel'}</span>
          <span />
        </div>
      )}
      {trips.rows.map((t) => (
        <Row key={t.place.id} t={t} most={most} open={open === t.place.id} onOpen={() => onOpen(open === t.place.id ? null : t.place.id)} />
      ))}
      <div className="trp-key">
        <span><i className="is-car" />vezetés, parkolás</span>
        <span><i className="is-jam" />állás a dugóban</span>
        <span><i className="is-line" />séta, várakozás, utazás</span>
      </div>
    </div>
  );
}

export function TownGuide({ town, page, onPage, onClose }: { town: TownSim; page: number; onPage: (n: number) => void; onClose: () => void }) {
  const pages = town.mixed ? MIXED_GUIDE : town.districts ? PLANNED_GUIDE : GUIDE, p = pages[page];
  return (
    <div className="ui-over">
      <div className="gdp" role="dialog" aria-label="Hogyan működik a város?">
        <nav>
          <b>📖 Hogyan működik?</b>
          {pages.map((g, i) => (
            <button key={g.title} type="button" className={i === page ? 'is-on' : ''} onClick={() => onPage(i)}>
              {g.title}
            </button>
          ))}
        </nav>
        <article key={page}>
          <h2>{p.title}</h2>
          <p>{p.lead}</p>
          {p.picture}
          <div className="gdp-facts">
            {p.facts.map(([icon, text], i) => (
              <div key={i}>
                <span>{icon}</span>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </article>
        <button type="button" className="trp-x" onClick={onClose} title="Bezárás (Esc)" aria-label="Bezárás">✕</button>
      </div>
    </div>
  );
}
