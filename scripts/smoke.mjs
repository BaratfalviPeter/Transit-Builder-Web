// Smoke test: opens the built game (dist/) in a real browser — does it start,
// do the panels open, does a saved game load, are there errors on the console?
//   npm run build && npm run smoke        (screenshots: renders/smoke/)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { preview } from 'vite';

const save = gunzipSync(readFileSync(new URL('../tests/fixtures/save-v1.json.gz', import.meta.url))).toString();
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
async function factory(page) {
  const view = await enterIndustry(page, 'Factory', 'Belépés a gyárba', 'a gyár belseje');
  if (!view) return;
  // (A used one works in an old save, the others wait to be built in.)
  check(await view.getByText(/Hogy megy a sor|Rakd össze a gyártósort/).waitFor({ timeout: 90_000 }).then(() => true, () => false), 'a gyár kártyája');
  await page.waitForTimeout(8000);
  await page.screenshot({ path: `${out}factory.png` });
  await back(view, 'a gyár belseje');
}

async function play(name, stored) {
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
  await page.getByText('Kihagyás').first().click({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const clock = () => page.evaluate(() => document.querySelector('.ui')?.textContent?.match(/19\d\d\. \d\d\. \d\d\./)?.[0]);
  await page.keyboard.press('t'); // fast
  const before = await clock();
  await page.waitForFunction((d) => !document.querySelector('.ui')?.textContent?.includes(d), before, { timeout: 60_000 }).catch(() => {});
  check(before && (await clock()) !== before, `telik az idő (${before} → ${await clock()})`);
  for (const [key, title] of [['j', 'Járatok'], ['p', 'Pénzügyek'], ['i', 'Szerződések'], ['m', 'Játék']]) {
    await page.keyboard.press(key);
    const panel = page.locator('.ui-panel');
    check(await panel.first().waitFor({ timeout: 20_000 }).then(() => true, () => false), `panel: ${title}`);
    if (key === 'j' && stored) check((await page.locator('.lines__item').count()) > 0, 'a mentett járatok megvannak');
    await page.keyboard.press(key);
  }
  if (stored) await mine(page);
  if (stored) await factory(page);
  if (stored) await mill(page);
  if (stored) await plant(page);
  await page.screenshot({ path: `${out}${stored ? 'save' : 'new'}.png` });
  await page.close();
}

try {
  await play('Új játék');
  await play('Mentett játék', save);
} catch (e) {
  check(false, String(e));
} finally {
  await browser.close();
  server.httpServer.close();
}
console.log(problems.length ? `${problems.length} hiba` : 'Rendben');
process.exit(problems.length ? 1 : 0);
