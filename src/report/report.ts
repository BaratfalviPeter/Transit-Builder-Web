/**
 * Bug reports: one press writes down where the player is and how the game
 * stands, the player adds a note, and all of them go into one file to send.
 *
 * The file is a web page: open it to look the reports through; `readFile`
 * (and scripts/reports.mjs) takes the data out of it again.
 *
 * Pure TypeScript (the picture: picture.ts, keeping them: shelf.ts).
 */

import { CellType, INDUSTRY_NAME, type TerrainMap } from '../sim';

export interface Report {
  /** When it was pressed (real ms); also its name in the store. */
  at: number;
  /** What the player wrote. */
  note: string;
  /** Where in the game: "Nagy térkép, a Fatelep mellett (40, 62)". */
  place: string;
  /** How things stood: [what, value]. */
  facts: Array<[string, string]>;
  /** The screen (JPEG data URL), or '' if the browser didn't give it. */
  picture: string;
  /** The game as saved then: JSON, gzipped, base64 (`pack`). */
  save: string;
}

/** What stands within this many cells is "beside" the camera's middle. */
const BESIDE = 14;

const INSIDE: Partial<Record<CellType, string>> = {
  [CellType.Factory]: 'A gyár belseje',
  [CellType.Mine]: 'A bánya belseje',
  [CellType.LumberMill]: 'A fatelep belseje',
  [CellType.PowerPlant]: 'Az erőmű belseje',
  [CellType.CityCenter]: 'A város belseje',
};

/** What stands on the map around (x, z): the nearest one's name. */
function nearest(map: TerrainMap, x: number, z: number): string | null {
  let best: string | null = null, far = BESIDE;
  const see = (name: string, cx: number, cz: number) => {
    const d = Math.hypot(cx - x, cz - z);
    if (d < far) [best, far] = [name, d];
  };
  for (let i = Math.max(0, Math.floor(x - BESIDE)); i <= Math.min(map.size - 1, x + BESIDE); i++)
    for (let j = Math.max(0, Math.floor(z - BESIDE)); j <= Math.min(map.size - 1, z + BESIDE); j++) {
      const name = INDUSTRY_NAME[map.cells[i][j]];
      if (name) see(name, i, j);
    }
  for (const s of map.stations ?? []) {
    if (s.kind === 'depot') see('Raktár', s.anchor[0] + 3, s.anchor[1] + 3);
    if (s.kind === 'oil') see('Olajdepó', s.anchor[0] + 3, s.anchor[1] + 3);
    if (s.kind === 'refinery') see('Finomító', s.anchor[0] + 3, s.anchor[1] + 3);
  }
  return best;
}

/** Where the player is: inside `open`, or over the map with the camera on `eye` (grid). */
export function placeOf(map: TerrainMap, open: readonly [number, number] | null, eye: { x: number; z: number }): string {
  if (open) {
    const st = map.stations?.find((s) => s.kind === 'refinery' && s.anchor[0] === open[0] && s.anchor[1] === open[1]);
    return `${st ? 'A finomító belseje' : INSIDE[map.cells[open[0]][open[1]]] ?? 'Belső nézet'} (${open[0]}, ${open[1]})`;
  }
  const x = Math.round(eye.x), z = Math.round(eye.z), by = nearest(map, x, z);
  return `Nagy térkép${by ? `, a közelben: ${by}` : ''} (${x}, ${z})`;
}

// --- The saved game, small -----------------------------------------------

async function through(bytes: Uint8Array, by: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(by)).arrayBuffer());
}

export async function pack(text: string): Promise<string> {
  const bytes = await through(new TextEncoder().encode(text), new CompressionStream('gzip'));
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export async function unpack(packed: string): Promise<string> {
  const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')));
}

// --- The file ------------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const when = (ms: number) => new Date(ms).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' });
const DATA = '<script type="application/json" id="reports">';

const STYLE = `body{margin:0 auto;padding:24px;max-width:1100px;background:#14161d;color:#eceef3;font:15px/1.5 system-ui,sans-serif}
article{margin:0 0 32px;padding:18px;border-radius:14px;background:#1e212b}h1{font-size:24px}h2{margin:0 0 4px;font-size:18px}
img{display:block;width:100%;border-radius:8px}p.note{margin:12px 0;font-size:17px;white-space:pre-wrap}
small{color:#9aa1ad}dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 16px;margin:12px 0 0;font-size:13px}dt{color:#9aa1ad}dd{margin:0;overflow-wrap:anywhere}`;

/** All the reports as one page. The pictures are only in the <img>s, the rest is in the data too. */
export function writeFile(reports: readonly Report[]): string {
  const data = JSON.stringify(reports.map((r) => ({ ...r, picture: '' }))).replace(/</g, '\\u003c');
  const one = (r: Report, i: number) => `<article><h2>${i + 1}. ${esc(r.place)}</h2><small>${esc(when(r.at))}</small>
<p class="note">${esc(r.note) || '<small>(nincs megjegyzés)</small>'}</p>
<img id="kep-${i}" alt="" src="${esc(r.picture)}">
<dl>${r.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></article>`;
  return `<!doctype html>
<html lang="hu"><head><meta charset="utf-8"><title>Hibák: ${reports.length} db</title><style>${STYLE}</style></head><body>
<h1>🐞 ${reports.length} feljegyzett hiba</h1>
${reports.map((r, i) => one(r, i)).join('\n')}
${DATA}${data}</script>
</body></html>
`;
}

/** The reports of such a file. */
export function readFile(html: string): Report[] {
  const from = html.lastIndexOf(DATA);
  if (from < 0) throw new Error('Ez nem hibanapló-fájl');
  const start = from + DATA.length;
  const reports = JSON.parse(html.slice(start, html.indexOf('</script>', start))) as Report[];
  return reports.map((r, i) => ({ ...r, picture: new RegExp(`<img id="kep-${i}" alt="" src="([^"]*)"`).exec(html)?.[1] ?? '' }));
}
