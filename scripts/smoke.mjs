// Smoke test: opens the built game (dist/) in a real browser — does it start,
// do the panels open, does a saved game load, are there errors on the console?
//   npm run build && npm run smoke        (screenshots: renders/smoke/)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { PerspectiveCamera, Vector3 } from 'three';
import { createServer, preview } from 'vite';

/** The saved game (its village ready to become a small town), with a refinery put in near the middle of the map (it has none), and where that is. */
async function savedGame() {
  const raw = JSON.parse(gunzipSync(readFileSync(new URL('../tests/fixtures/save-v1.json.gz', import.meta.url))).toString());
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const S = await vite.ssrLoadModule('/src/sim/index.ts');
  const data = S.migrate(raw);
  Object.assign(data.city, { steady: S.STEADY_DAYS, lit: true });
  data.game.money = Math.max(data.game.money, 60_000);
  const terrain = new S.TerrainStore({ seed: 1 });
  terrain.load(S.mapOf(data));
  const n = data.map.size, spots = [];
  for (let x = 1; x < n - 8; x++) for (let z = 1; z < n - 8; z++) spots.push([x, z]);
  const far = ([x, z]) => Math.hypot(x + 3 - n / 2, z + 3 - n / 2);
  const at = spots.sort((a, b) => far(a) - far(b)).find(([x, z]) => terrain.buildOilDepot(x, z, 0, 'refinery'));
  await vite.close();
  if (!at) return { text: JSON.stringify(data), at: null };
  const { map } = S.toSave({ map: terrain.getMap(), lines: [], game: data.game, city: data.city, production: data.production });
  // The same with a city yet to be founded: everything for it is there.
  const plot = { ...data, map, city: { ...data.city, level: 0, people: 0, homes: 0, steady: 0, site: { plank: 200, goods: 100 }, town: undefined } };
  return { text: JSON.stringify({ ...data, map }), plot: JSON.stringify(plot), at: [at[0] + 3 - (n - 1) / 2, at[1] + 2.5 - (n - 1) / 2] };
}
const { text: save, plot, at: refineryAt } = await savedGame();
const out = new URL('../renders/smoke/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const server = await preview({ preview: { port: 4179, strictPort: true }, logLevel: 'error' });
const url = server.resolvedUrls.local[0];
// (A cloud machine's own Chromium, if there is one; else Playwright's.)
const own = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ ...(existsSync(own) ? { executablePath: own } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const check = (ok, what) => {
  console.log(ok ? '  ok  ' : '  HIBA', what);
  if (!ok) problems.push(what);
  return ok;
};

/** Into an industry: its icon floats above it, so clicks go in a line under that. */
async function enterIndustry(page, type, button, name) {
  const enter = page.getByText(button);
  await page.keyboard.press('v');
  const icon = await page.locator(`.bicon__glyph[aria-label="${type}"]`).first().boundingBox();
  if (!icon) return check(false, `${name}: ikon`);
  // (Without a graphics card a frame can take seconds: give the panel time before
  // the next click; the second time round even more.)
  const found = async (wait) => {
    for (const down of [27, 34, 41, 48, 55, 62, 69, 76, 83, 90]) {
      await page.mouse.click(icon.x + icon.width / 2, icon.y + down);
      if (await enter.waitFor({ timeout: wait }).then(() => true, () => false)) return true;
    }
    return false;
  };
  if (!(await found(4000)) && !(await found(12_000))) {
    await page.screenshot({ path: `${out}${type}-missing.png` });
    return check(false, `${name}: panel`);
  }
  await enter.click();
  const view = page.locator('.fv');
  return check(await view.locator('canvas').waitFor({ timeout: 20_000 }).then(() => true, () => false), `${name}: megnyílik`) ? view : null;
}
async function back(view, name) {
  await view.getByText('Vissza a térképre').click();
  check(await view.waitFor({ state: 'detached', timeout: 20_000 }).then(() => true, () => false), `${name}: vissza a térképre`);
}
/** Into a mine: a used one works in an old save, the others wait for their first gallery. */
async function mine(page) {
  const view = await enterIndustry(page, 'Mine', 'Belépés a bányába', 'a bánya belseje');
  if (!view) return;
  check(await view.getByText(/Hogy megy a bánya|Nyisd meg a bányát/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a bánya kártyája');
  check(await view.locator('.fv-pin', { hasText: 'szén' }).first().waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a széntelepek látszanak');
  check((await view.boundingBox())?.width === 1280, 'a bánya az egész képernyőt kitölti');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}mine.png` });
  // (As deep in the mine: the dark behind the view is at its strongest. It must not cover the picture.)
  await page.addStyleTag({ content: '.mnv-deep { opacity: 1 !important }' });
  await bug(page, 'A bánya belseje', 'hibak.html', true);
  await back(view, 'a bánya belseje');
}
async function mill(page) {
  const view = await enterIndustry(page, 'LumberMill', 'Belépés a fatelepre', 'a fatelep belseje');
  if (!view) return;
  check(await view.getByText(/Hogy megy a fatelep|Indítsd be a fatelepet/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a fatelep kártyája');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}mill.png` });
  await back(view, 'a fatelep belseje');
}
async function plant(page) {
  const view = await enterIndustry(page, 'PowerPlant', 'Belépés az erőműbe', 'az erőmű belseje');
  if (!view) return;
  check(await view.getByText(/Hogy megy az erőmű|Rakd össze az erőművet/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'az erőmű kártyája');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}plant.png` });
  await back(view, 'az erőmű belseje');
}
/** The village is raised to a small town: the question, the holiday, life again; then a road and buses are drawn in it. */
async function town(page) {
  const name = 'a város belseje', view = page.locator('.fv'), seen = (what) => what.waitFor({ timeout: 60_000 }).then(() => true, () => false);
  const raise = page.locator('.citycard .cty__go');
  if (!check(await seen(raise), 'a város kártyáján ott a gomb')) return;
  // (Far away the card is tiny.)
  await raise.dispatchEvent('click');
  const box = page.locator('.ctw .ui-over__box');
  check((await seen(box)) && /1\. szint → 2\. szint/i.test(await box.innerText()), 'szintlépés előtt: mi jön, és mennyi kell majd');
  await page.screenshot({ path: `${out}town-ask.png` });
  await box.locator('.is-main').click();
  check(await seen(page.getByText('Gratulálunk!')), 'szintlépés: gratuláció, bent a városban');
  await page.waitForTimeout(5000);
  await page.screenshot({ path: `${out}town-feast.png` });
  await page.getByText('Ünnepeljünk!').click();
  await view.getByText('Kezdődjön az élet!').click();
  check(await seen(view.getByText('A 3. szinthez')), 'az ünnep után: mi kell a következő szinthez');
  check(await seen(page.getByText('Jöhet a busz!')), `${name}: a busz bejelentése`);
  await page.getByText('Később').first().click();
  check(await view.getByText('Hogy megy a város?').waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a város kártyája');
  // Down from the end of the street below the town hall: always free there.
  const camera = new PerspectiveCamera(26, 1280 / 760, 1, 260), far = 42, turn = 0.12, tilt = 0.98;
  camera.position.set(-5 + Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far, 0.5 + Math.cos(turn) * Math.cos(tilt) * far);
  camera.lookAt(-5, 0, 0.5);
  camera.updateMatrixWorld();
  const at = (x, z) => {
    const p = new Vector3(x - 23.5, 0, z - 14.5).project(camera);
    return [((p.x + 1) / 2) * 1280, ((1 - p.y) / 2) * 760];
  };
  // (A slow machine takes long to glide to the opening view: again, until it is there.)
  let cost = '';
  for (let i = 0; i < 12 && !cost; i++) {
    await page.waitForTimeout(4000);
    await page.mouse.move(...at(21, 19));
    await page.mouse.down();
    for (const z of [20, 21, 22]) await page.mouse.move(...at(21, z), { steps: 3 });
    await page.waitForTimeout(1500);
    cost = /Ez az út eddig: \$\d+/.exec(await view.locator('.fv-hint').innerText())?.[0] ?? '';
    await page.mouse.up();
  }
  check(cost, `út rajzolása egérrel, és kiírja az árát (${cost})`);
  // A line of buses along the street below the town hall.
  await view.locator('.fv-tool', { hasText: 'Busz' }).click();
  let line = false;
  // (The first round puts the stops down, the next ones draw the line over them.)
  for (let i = 0; i < 5 && !line; i++) {
    if (i) await view.locator('.twn-steps button').nth(1).click();
    for (const x of [13, 18, 23]) {
      await page.mouse.move(...at(x, 16), { steps: 3 });
      await page.waitForTimeout(400);
      await page.mouse.down();
      await page.mouse.up();
      await page.waitForTimeout(400);
    }
    if (!i) continue;
    await page.keyboard.press('Escape');
    line = await view.locator('.twn-line').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  }
  check(line, 'buszvonal rajzolása egérrel');
  // How people get about: the card, a place opened in it, the pages on how it works.
  await page.keyboard.press('k');
  // (The slowest are on top, those without a road first: the last one has times.)
  await view.locator('.trp-row .trp-line').last().click();
  check(/Autóval \d+ mp/.test((await view.locator('.trp-detail').innerText({ timeout: 10_000 }).catch(() => '')).replace(/\s+/g, ' ')), 'közlekedés: mennyi idő odaérni, és miből áll');
  await page.screenshot({ path: `${out}town-trips.png` });
  await view.locator('.trp-tabs button').nth(1).click();
  const pages = view.locator('.gdp nav button'), titles = new Set();
  for (let i = 0; i < (await pages.count()); i++) {
    await pages.nth(i).click();
    titles.add(await view.locator('.gdp h2').innerText());
  }
  check(titles.size === 8, `közlekedés: a leírás oldalai (${titles.size})`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('k');
  await page.screenshot({ path: `${out}town.png` });
  await back(view, name);
}
/** A city is founded: its first streets are planned in the holiday, and only then life begins. */
async function founding(page) {
  const view = page.locator('.fv'), seen = (what) => what.waitFor({ timeout: 60_000 }).then(() => true, () => false);
  const raise = page.locator('.citycard .cty__go');
  if (!check(await seen(raise), 'városalapítás: ott a gomb')) return;
  await raise.dispatchEvent('click');
  await page.locator('.ctw .is-main').click();
  check(await seen(page.getByText('Gratulálunk!')), 'városalapítás: gratuláció');
  await page.getByText('Ünnepeljünk!').click();
  const start = view.getByText('Kezdődjön az élet!');
  check((await seen(start)) && (await start.isDisabled()), 'tervezés: amíg nincs út a zászlóhoz, nem indul az élet');
  const camera = new PerspectiveCamera(26, 1280 / 760, 1, 260), far = 42, turn = 0.12, tilt = 0.98;
  camera.position.set(-5 + Math.sin(turn) * Math.cos(tilt) * far, Math.sin(tilt) * far, 0.5 + Math.cos(turn) * Math.cos(tilt) * far);
  camera.lookAt(-5, 0, 0.5);
  camera.updateMatrixWorld();
  const at = (x, z) => {
    const p = new Vector3(x - 23.5, 0, z - 14.5).project(camera);
    return [((p.x + 1) / 2) * 1280, ((1 - p.y) / 2) * 760];
  };
  // (Again, until the view has glided to its place.)
  for (let i = 0; i < 12 && (await start.isDisabled()); i++) {
    await page.waitForTimeout(4000);
    await page.mouse.move(...at(24, 16));
    await page.mouse.down();
    for (const z of [17, 18]) await page.mouse.move(...at(24, z), { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
  }
  await page.screenshot({ path: `${out}town-plan.png` });
  if (!check(!(await start.isDisabled()), 'tervezés: út a zászlóhoz, elindítható az élet')) return;
  await start.click();
  check(await seen(view.getByText('A 2. szinthez')), 'az ünnep után: mi kell a 2. szinthez');
  await page.keyboard.press('t');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${out}town-new.png` });
}
/** (Its place on the screen: the camera still stands as at the start.) */
async function refinery(page) {
  const name = 'a finomító belseje', enter = page.getByText('Belépés a finomítóba');
  if (!check(refineryAt, `${name}: hely a térképen`)) return;
  const { width, height } = page.viewportSize();
  const camera = new PerspectiveCamera(50, width / height, 0.1, 2000);
  camera.position.set(90, 90, 90);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  await page.keyboard.press('v');
  let found = false;
  for (const [dx, dz] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [0, 0]]) {
    const p = new Vector3(refineryAt[0] + dx, 0.2, refineryAt[1] + dz).project(camera);
    await page.mouse.click(((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height);
    found = await enter.waitFor({ timeout: 8000 }).then(() => true, () => false);
    if (found) break;
  }
  if (!found) await page.screenshot({ path: `${out}refinery-missing.png` });
  if (!check(found, `${name}: panel`)) return;
  await enter.click();
  const view = page.locator('.fv');
  // (In a save from before it could be entered, it is given ready-made equipment.)
  check(await view.getByText(/Hogy megy a finomító|Rakd össze a finomítót/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a finomító kártyája');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}refinery.png` });
  await back(view, name);
}
async function factory(page) {
  const view = await enterIndustry(page, 'Factory', 'Belépés a gyárba', 'a gyár belseje');
  if (!view) return;
  // (A used one works in an old save, the others wait to be built in.)
  check(await view.getByText(/Hogy megy a sor|Rakd össze a gyártósort/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a gyár kártyája');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}factory.png` });
  await back(view, 'a gyár belseje');
}

/** A new game: the welcome, the first task, and what waits for later. */
async function chapters(page) {
  await page.getByText('Kezdjük!').click({ timeout: 30_000 });
  check(await page.locator('.gd-card', { hasText: 'Építs rakodót a fatelep mellé' }).waitFor({ timeout: 30_000 }).then(() => true, () => false), 'az első feladat kártyája');
  check((await page.locator('.ui-dock .ui-group').count()) === 4, 'az eszköztárban csak az első fejezet eszközei vannak');
  check((await page.locator('.bicon.is-locked').count()) > 0, 'a későbbi iparágakon lakat van');
  await page.getByText('átugrom').click();
  await page.getByText('Csak ezt a fejezetet').click();
  await page.getByText('Kérem, jöhet a következő').click();
  check(await page.locator('.gd-card', { hasText: 'Építs rakodót a gyár mellé' }).waitFor({ timeout: 30_000 }).then(() => true, () => false), 'egy fejezet átugrása: jön a következő, nem marad ki mind');
}

/** A bug report: picture, place, a ring on the picture, a note — and out in a file. */
async function bug(page, where, file, deep = false) {
  const name = `hiba feljegyzése (${where})`, note = `Próba: ${where} </script>`;
  await page.keyboard.press(',');
  const box = page.locator('.bug-box');
  if (!check(await box.waitFor({ timeout: 60_000 }).then(() => true, () => false), name)) return;
  check((await box.innerText()).includes(where), `${name}: tudja, hol vagyok`);
  if (deep) {
    const shades = await box.locator('.bug-pic img').evaluate((img) => {
      const g = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d');
      g.drawImage(img, img.naturalWidth * 0.35, img.naturalHeight * 0.3, img.naturalWidth * 0.3, img.naturalHeight * 0.4, 0, 0, 40, 40);
      const d = g.getImageData(0, 0, 40, 40).data;
      return new Set(Array.from({ length: 1600 }, (_, i) => `${d[i * 4] >> 4},${d[i * 4 + 1] >> 4},${d[i * 4 + 2] >> 4}`)).size;
    });
    check(shades > 12, `${name}: a képen a bánya is látszik (${shades} árnyalat)`);
  }
  await box.locator('.bug-pic').click({ position: { x: 200, y: 120 } });
  // (Letters are the note's, not the game's keys.)
  await box.locator('textarea').fill(note);
  await box.getByText('Feljegyzem').click();
  await box.waitFor({ state: 'detached', timeout: 20_000 });
  if (!file) return;
  await page.locator('.bug-tab__count').click();
  const [got] = await Promise.all([page.waitForEvent('download'), box.getByText('Letöltés egy fájlba').click()]);
  await got.saveAs(`${out}${file}`);
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  const { readFile, unpack } = await vite.ssrLoadModule('/src/report/report.ts');
  const all = readFile(readFileSync(`${out}${file}`, 'utf8')), last = all.at(-1);
  await vite.close();
  check(last.note === note && last.picture.length > 20_000 && JSON.parse(await unpack(last.save)).map.size > 0, `a hibák fájlja: ${all.length} hiba, képpel és mentéssel`);
  for (const [i, r] of all.entries()) writeFileSync(`${out}bug-${i + 1}.jpg`, Buffer.from(r.picture.split(',')[1], 'base64'));
  await page.keyboard.press('Escape');
}

/** The game out to a file and back in; and a file that isn't a save. */
async function files(page) {
  const pick = page.locator('.ui-panel input[type=file]');
  const [got] = await Promise.all([page.waitForEvent('download'), page.getByText('Mentés fájlba').first().click()]);
  const file = `${out}mentes.json`;
  await got.saveAs(file);
  await pick.setInputFiles({ name: 'mas.json', mimeType: 'application/json', buffer: Buffer.from('nem mentés') });
  check(await page.getByText('Ez nem a játék mentése').waitFor({ timeout: 20_000 }).then(() => true, () => false), 'idegen fájlt nem tölt be');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  // Below zero: a loan with one click. Bankrupt: the game can still be saved.
  const load = async (patch) => {
    Object.assign(data.game, patch);
    writeFileSync(file, JSON.stringify(data));
    await pick.setInputFiles(file);
    await page.getByText('Betöltöm').dispatchEvent('click');
  };
  const shown = (text) => page.locator('.ctw').getByText(text).waitFor({ timeout: 20_000 }).then(() => true, () => false);
  if (check(await (await load({ money: -3000, loan: 0, negMonths: 1 }), shown('Elfogyott a pénzed')), 'mínuszban szól az ablak')) {
    await page.screenshot({ path: `${out}debt.png` });
    await page.locator('.ctw').getByText('hitelt kérek').click();
    check(await page.locator('.ctw').waitFor({ state: 'detached', timeout: 20_000 }).then(() => true, () => false), 'a hitel kihúz a mínuszból');
    const usual = page.getByText('Átlagos hónap');
    await page.keyboard.press('p');
    if (await usual.count()) await page.screenshot({ path: `${out}finance.png` });
    await page.keyboard.press('m');
  }
  if (check(await (await load({ money: -9000, negMonths: 6 }), shown('💸 Csőd')), 'csőd ablak')) {
    await page.screenshot({ path: `${out}bankrupt.png` });
    const [kept] = await Promise.all([page.waitForEvent('download'), page.locator('.ctw').getByText('Mentés fájlba').click()]);
    check(JSON.parse(readFileSync(await kept.path(), 'utf8')).game.money === -9000, 'csőd után is lementhető');
  }
  data.game.negMonths = 0;
  data.game.money = 123_456_789;
  writeFileSync(file, JSON.stringify(data));
  await pick.setInputFiles(file);
  await page.getByText('Betöltöm').dispatchEvent('click');
  await page.waitForTimeout(1500);
  check(/123\s45\d/.test(await page.locator('.ui-bar').first().innerText()), 'mentés fájlba, és vissza');
}

async function play(name, stored, only) {
  console.log(name);
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('pageerror', (e) => check(false, `kivétel: ${e.message}`));
  // (Files from other sites, e.g. fonts, may be out of reach: not the game's fault.)
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && check(false, `konzol: ${m.text().slice(0, 300)}`));
  // (No graphics card here: the lightest graphics.)
  await page.addInitScript(() => localStorage.setItem('tb.quality', 'eco'));
  if (stored) await page.addInitScript((s) => localStorage.setItem('transit-builder:save', s), stored);
  await page.goto(url);
  await page.locator('canvas').first().waitFor({ timeout: 60_000 });
  if (!stored) await chapters(page);
  await page.waitForTimeout(1500);
  if (only) {
    await only(page);
    return page.close();
  }
  if (stored) await town(page);
  const clock = () => page.evaluate(() => document.querySelector('.ui')?.textContent?.match(/19\d\d\. \d\d\. \d\d\./)?.[0]);
  await page.keyboard.press('t'); // fast
  const before = await clock();
  await page.waitForFunction((d) => !document.querySelector('.ui')?.textContent?.includes(d), before, { timeout: 60_000 }).catch(() => {});
  check(before && (await clock()) !== before, `telik az idő (${before} → ${await clock()})`);
  // (No contracts during the first chapters.)
  for (const [key, title] of [['j', 'Járatok'], ['p', 'Pénzügyek'], ...(stored ? [['i', 'Szerződések']] : []), ['m', 'Játék']]) {
    await page.keyboard.press(key);
    const panel = page.locator('.ui-panel');
    check(await panel.first().waitFor({ timeout: 20_000 }).then(() => true, () => false), `panel: ${title}`);
    if (key === 'j' && stored) check((await page.locator('.lines__item').count()) > 0, 'a mentett járatok megvannak');
    if (key === 'm' && stored) await files(page);
    await page.keyboard.press(key);
  }
  if (stored) {
    await page.keyboard.press('0');
    const played = page.locator('.dev__played');
    const text = () => played.innerText({ timeout: 20_000 }).catch(() => '');
    const was = await text();
    await page.mouse.move(600, 300);
    await page.waitForTimeout(4000);
    check(/mp$/.test(was) && (await text()) !== was, `a játékidő számol (${was} → ${await text()})`);
    await page.screenshot({ path: `${out}dev.png` });
    // The trial city: a town of its own, and the player's game waits for them.
    const mine = () => page.evaluate(() => JSON.parse(localStorage.getItem('transit-builder:save')).map.seed), seed = await mine();
    const bar = await page.locator('.ui-bar').first().innerText();
    await page.getByText('Próbaváros (csak a belseje)').click();
    check(await page.locator('.fv-top', { hasText: '∞' }).waitFor({ timeout: 60_000 }).then(() => true, () => false), 'próbaváros: végtelen pénzzel nyílik');
    await page.getByText('Vissza a játékodhoz').click();
    await page.locator('.fv').waitFor({ state: 'detached', timeout: 60_000 });
    check((await mine()) === seed && (await page.locator('.ui-bar').first().innerText()).split('\n')[0].slice(0, 4) === bar.slice(0, 4), 'próbaváros után a játék ott folytatódik, ahol volt');
    await page.keyboard.press('0');
  }
  if (stored) await bug(page, 'Nagy térkép');
  if (stored) await refinery(page);
  if (stored) await mine(page);
  if (stored) await factory(page);
  if (stored) await mill(page);
  if (stored) await plant(page);
  await page.screenshot({ path: `${out}${stored ? 'save' : 'new'}.png` });
  await page.close();
}

try {
  await play('Új játék');
  if (plot) await play('Városalapítás', plot, founding);
  await play('Mentett játék', save);
} catch (e) {
  check(false, String(e));
} finally {
  await browser.close();
  server.httpServer.close();
}
console.log(problems.length ? `${problems.length} hiba` : 'Rendben');
process.exit(problems.length ? 1 : 0);
