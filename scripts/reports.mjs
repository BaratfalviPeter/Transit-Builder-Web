// Takes a bug report file (🐞 in the game → download) apart: prints the notes, and
// writes each report's picture and saved game to renders/reports/<file>/.
//   npm run reports -- <file.html>
// (To play such a save: put its text in localStorage under "transit-builder:save".)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createServer } from 'vite';

const file = process.argv[2];
if (!file) {
  console.error('Melyik fájl? npm run reports -- <fájl.html>');
  process.exit(1);
}
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const { readFile, unpack } = await vite.ssrLoadModule('/src/report/report.ts');
  const out = join('renders', 'reports', basename(file, '.html'));
  mkdirSync(out, { recursive: true });
  for (const [i, r] of readFile(readFileSync(file, 'utf8')).entries()) {
    console.log(`\n${i + 1}. ${r.place}\n   „${r.note}”`);
    for (const [k, v] of r.facts) console.log(`   ${k}: ${v}`);
    if (r.picture) writeFileSync(join(out, `${i + 1}.jpg`), Buffer.from(r.picture.split(',')[1], 'base64'));
    if (r.save) writeFileSync(join(out, `${i + 1}.save.json`), await unpack(r.save));
  }
  console.log(`\nKépek és mentések: ${out}`);
} finally {
  await vite.close();
}
