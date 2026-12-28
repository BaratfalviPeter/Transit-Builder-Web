import { describe, expect, it } from 'vitest';
import { pack, placeOf, readFile, unpack, writeFile, type Report } from '../src/report/report';
import { CellType, TerrainStore } from '../src/sim';

const report = (at: number, more: Partial<Report> = {}): Report => ({ at, note: '', place: 'Nagy térkép (1, 2)', facts: [['Pénz', '$5']], picture: 'data:image/jpeg;base64,/9j/4AAQ', save: 'abc', ...more });

describe('hibanapló', () => {
  it('a fájlból minden visszaolvasható, bármit is írt a játékos', () => {
    const nasty = 'átmegy </script><script id="reports">[]</script> & "így" <img id="kep-1" alt="" src="x"> \\u003c\nmásodik sor 🐞';
    const all = [report(1, { note: nasty, facts: [['<b>', nasty]] }), report(2, { picture: '' }), report(3, { note: 'jó', picture: 'data:image/jpeg;base64,BBBB' })];
    const html = writeFile(all);
    expect(readFile(html)).toEqual(all);
    expect(html).not.toContain('átmegy </script>');
    expect(() => readFile('<html></html>')).toThrow();
  });

  it('a mentés kicsomagolva ugyanaz', async () => {
    const text = JSON.stringify({ a: 'őű🐞'.repeat(20_000) }), packed = await pack(text);
    expect(packed.length).toBeLessThan(text.length / 10);
    expect(await unpack(packed)).toBe(text);
  });

  it('megmondja, hol járt a játékos', () => {
    const map = new TerrainStore({ seed: 3 }).getMap();
    const find = (t: CellType) => {
      for (let x = 0; x < map.size; x++) for (let z = 0; z < map.size; z++) if (map.cells[x][z] === t) return [x, z] as const;
      throw new Error('nincs');
    };
    const mill = find(CellType.LumberMill), city = find(CellType.CityCenter);
    expect(placeOf(map, mill, { x: 0, z: 0 })).toBe(`A fatelep belseje (${mill.join(', ')})`);
    expect(placeOf(map, city, { x: 0, z: 0 })).toContain('A város belseje');
    expect(placeOf(map, null, { x: mill[0] + 1.2, z: mill[1] + 1 })).toBe(`Nagy térkép, a közelben: Fatelep (${mill[0] + 1}, ${mill[1] + 1})`);
    // (The camera can look past the edge.)
    expect(placeOf(map, null, { x: -60, z: 400 })).toBe('Nagy térkép (-60, 400)');
  });
});
