// Drives the production bundle in Chromium with real multi-touch.
// Needs Playwright available globally or locally; it is not a project dependency.
// Usage: npm run build && npm run smoke [-- outputDir [duel|garage|run|road|chapters|crowd]]
// Naming a part runs only that section, so they can run side by side.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
}

const out = process.argv[2] ?? 'test-results';
const part = process.argv[3];
if (part && !['duel', 'garage', 'run', 'road', 'chapters', 'crowd'].includes(part)) throw new Error(`Unknown part: ${part}`);
if (!existsSync('dist/index.html')) throw new Error('Run npm run build first.');
mkdirSync(out, { recursive: true });

const server = await preview({ preview: { port: 4179, strictPort: false } });
const url = server.resolvedUrls.local[0];
const browser = await playwright.chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  [${detail}]` : ''}`);
};

const context = await browser.newContext({
  viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(8000);
const problems = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
page.on('request', (r) => { if (!/^(http:\/\/localhost|data:|blob:)/.test(r.url())) problems.push(`external request: ${r.url()}`); });

const cdp = await context.newCDPSession(page);
const fingers = new Map();
const send = (type, points = [...fingers]) => cdp.send('Input.dispatchTouchEvent', {
  type, touchPoints: points.map(([id, p]) => ({ id, x: p.x, y: p.y })),
});
const press = (id, x, y) => { fingers.set(id, { x, y }); return send('touchStart'); };
const drag = (id, x, y) => { fingers.set(id, { x, y }); return send('touchMove'); };
// A touchEnd releases exactly the points it lists, or everything when empty.
const lift = (id) => {
  const point = [id, fingers.get(id)];
  fingers.delete(id);
  return send('touchEnd', fingers.size ? [point] : []);
};
const state = () => page.evaluate(() => window.scrapbreakers());
const centre = (id) => page.evaluate((i) => {
  const r = document.getElementById(i).getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, right: r.right, bottom: r.bottom, left: r.left, top: r.top };
}, id);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const until = async (test, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await state();
    if (test(s)) return s;
    await page.waitForTimeout(40);
  }
  return null;
};

/** How many matching elements stick out of the screen. */
const inside = (selector) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5);
}).length, selector);
/** Pairs of visible elements that cover each other. */
const clashes = (selector) => page.evaluate((q) => {
  const boxes = [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
  let n = 0;
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) n++;
  }));
  return n;
}, selector);

/** A single fight against anything, anywhere. */
const single = async (foe = 'rammer', arena = 'yard') => {
  await page.tap('#duel');
  await page.tap(`#setup-foes [data-id=${foe}]`);
  await page.tap(`#setup-arenas [data-id=${arena}]`);
  await page.tap('#setup-go');
};

async function duelChecks() {
  await shot('menu');
  check('starts on Gladiator', (await state()).rig === 'gladiator');
  const hints = [];
  for (const rig of ['gladiator', 'juggernaut', 'gunner', 'magpie']) {
    await page.tap(`[data-rig=${rig}]`);
    hints.push(await page.textContent('#hint'));
  }
  check('control hint changes with the rig', new Set(hints).size === 4);
  check('a rig still to be earned cannot start a run', await page.isDisabled('#fight') && /Beat a boss/.test(hints[3]), hints[3]);
  await page.tap('[data-rig=gladiator]');
  check('the first rigs can', !(await page.isDisabled('#fight')) && await page.locator('#level').isHidden());
  const overflow = await page.evaluate(() => [...document.querySelectorAll('#menu button, #hint, #menu h1, #tagline')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
  }).length);
  check('menu fits 640 x 360', overflow === 0, overflow);
  const cdp = await page.context().newCDPSession(page);
  const app = await cdp.send('Page.getAppManifest');
  // The headless shell cannot judge whether it installs, so check what Chrome asks for: a manifest and icons of the stated size.
  const icons = await page.evaluate(async (from) => Promise.all((from ? (await (await fetch(from)).json()).icons : []).map(async (i) => {
    const pic = await createImageBitmap(await (await fetch(new URL(i.src, from))).blob()).catch(() => null);
    return `${pic?.width}x${pic?.height}` === i.sizes;
  })), app.data ? app.url : null);
  check('has what Chrome needs to install it', app.errors.length === 0 && icons.length === 3 && icons.every(Boolean), JSON.stringify([app.errors, icons]));
  check('sound starts after the first taps', (await state()).sound === 'running', (await state()).sound);
  await page.tap('#open-settings');
  await shot('settings');
  await page.tap('#opt-grip');
  check('extra grip is remembered', await page.evaluate(() => JSON.parse(localStorage.getItem('scrapbreakers.settings')).grip) === true);
  await page.tap('#opt-grip');
  const settings = '#settings .card, #settings button, #settings label';
  check('settings fit 640 x 360', await inside(settings) === 0 && await clashes('#settings button, #settings label, #settings h2, #build') === 0);
  await page.evaluate(() => { window.buzzed = []; navigator.vibrate = (x) => window.buzzed.push(x); });
  await page.tap('#close-settings');

  // Handbrake rig: independent thumbs.
  await page.tap('[data-rig=juggernaut]');
  await page.tap('#duel');
  await page.waitForTimeout(200);
  await shot('setup');
  check('fight setup fits 640 x 360', await inside('#setup button, #setup-note') === 0 && await clashes('#setup button, #setup-note, #setup h3') === 0);
  await page.tap('#setup-go');
  await page.waitForTimeout(700);
  await shot('countdown');
  const primary = await centre('primary');
  const boost = await centre('boost');
  check('touch targets are 76 and 60 px', Math.round(primary.w) >= 76 && Math.round(boost.w) >= 60, `${primary.w}, ${boost.w}`);
  const space = Math.hypot(primary.x - boost.x, primary.y - boost.y) - primary.w / 2 - boost.w / 2;
  check('targets are at least 12 px apart', space >= 12, space.toFixed(1));
  check('controls stay on screen', primary.right <= 640 && primary.bottom <= 360 && boost.bottom <= 360);
  await until((s) => s.phase === 'fight');
  await press(1, 130, 240);
  await drag(1, 130, 180);
  await press(2, primary.x, primary.y);
  check('two thumbs tracked', (await until((s) => s.touches === 2, 1500)) !== null);
  check('brake is held', (await until((s) => s.held.stick && s.held.primary, 1500)) !== null);
  await lift(2);
  check('lifting the action thumb keeps steering', (await until((s) => s.held.stick && !s.held.primary && s.robots[0].speed > 3, 3000)) !== null);
  await press(3, boost.x, boost.y);
  check('boost fires while steering', (await until((s) => s.robots[0].boost > 0 && s.held.stick && s.held.boost, 1500)) !== null);
  await lift(1);
  check('lifting the stick keeps the other thumb', (await until((s) => s.held.boost && !s.held.stick, 1500)) !== null);
  await lift(3);
  check('no stuck touches', (await until((s) => s.touches === 0, 1500)) !== null);

  // Pause, rotation and focus.
  await page.tap('#pause');
  const a = await state();
  await page.waitForTimeout(600);
  const b = await state();
  check('pause freezes the fight', a.mode === 'paused' && a.time === b.time && a.robots[1].x === b.robots[1].x);
  await shot('paused');
  await page.tap('#resume');
  await page.waitForTimeout(250);
  const c = await state();
  check('resume does not jump', c.mode === 'fight' && c.time > b.time && c.time - b.time < 1, (c.time - b.time).toFixed(2));
  await press(1, 130, 240);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForTimeout(300);
  check('portrait pauses and prompts', (await state()).mode === 'paused' && await page.isVisible('#rotate') && (await state()).touches === 0);
  await shot('rotate');
  await page.setViewportSize({ width: 640, height: 360 });
  await page.waitForTimeout(300);
  check('landscape waits for an explicit resume', (await state()).mode === 'paused' && await page.isVisible('#resume'));
  await lift(1);
  await page.tap('#resume');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  check('losing focus pauses', (await state()).mode === 'paused');
  await page.tap('#quit');
  await page.tap('#setup-back');

  // Gunner: tap, then hold and drag.
  await page.tap('[data-rig=gunner]');
  await single();
  await until((s) => s.phase === 'fight' && s.robots.length > 0);
  const gun = await centre('primary');
  await page.waitForTimeout(500);
  await press(4, gun.x, gun.y);
  await lift(4);
  check('gun tap fires one shot', (await until((s) => s.robots[0].ammo === 7, 2000)) !== null, (await state()).robots[0].ammo);
  await press(4, gun.x, gun.y);
  await drag(4, gun.x + 5, gun.y - 45);
  check('gun hold keeps firing', (await until((s) => s.robots[0].ammo <= 5, 5000)) !== null);
  await shot('gunner-aim');
  await lift(4);

  // Lose on purpose, then restart ten times.
  const over = await until((s) => s.mode === 'result', 100000);
  check('taking hits shakes the phone', await page.evaluate(() => window.buzzed.some((x) => Array.isArray(x) && x.length)));
  check('fight reaches a result', over !== null, over ? `${over.time.toFixed(1)} s` : '');
  await page.waitForTimeout(300);
  await shot('result');
  const cut = await page.evaluate(() => {
    const r = document.getElementById('rematch').getBoundingClientRect();
    return r.bottom <= innerHeight && r.right <= innerWidth && r.top >= 0;
  });
  check('Rematch is visible without scrolling', cut);
  await page.tap('#rematch');
  for (let i = 0; i < 9; i++) {
    await page.waitForTimeout(120);
    await page.tap('#pause');
    await page.tap('#quit');
    await page.tap('#setup-go');
  }
  const fresh = await state();
  check('ten restarts leave one clean fight', fresh.phase === 'countdown' && fresh.robots[0].hp === 85 && fresh.time === 0);
  const t0 = await until((s) => s.phase === 'fight');
  const w0 = Date.now();
  await page.waitForTimeout(1500);
  const t1 = await state();
  const rate = (t1.time - t0.time) / ((Date.now() - w0) / 1000);
  check('no second game loop after restarts', rate < 1.15, `${rate.toFixed(2)}x real time`);
  await page.tap('#pause');
  await page.tap('#quit');
  await page.tap('#setup-back');
}

const win = async (broken = 0) => {
  await until((s) => s.phase === 'fight');
  await page.waitForTimeout(250);
  await page.evaluate((b) => window.finishFight(0, b), broken);
  await until((s) => s.mode !== 'fight');
};
const reload = async () => {
  await page.reload();
  await page.waitForSelector('#menu:not([hidden])', { timeout: 30000 });
};
const run = async () => (await state()).run;
const salvageLayout = '#salvage button, #stats, #salvage-next';
const salvagePieces = '#salvage .offer, #stats, #mounts button, #salvage footer > *, #salvage-note';
const stopFits = async () => await inside('#stop button, #stop-stats, #stop-hull, #stop-title') === 0
  && await clashes('#stop .offer, #stop-title, #stop-sub, #stop-reroll, #stop-mounts button, #buy, #stop footer > *, #stop-note') === 0
  && await page.evaluate(() => [...document.querySelectorAll('#stop .offer')].every((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1));

async function runChecks() {
  await page.tap('[data-rig=gladiator]');
  await page.tap('#fight');
  let s = await state();
  check('a run opens against the Rammer with two targets', s.enemy === 'rammer' && s.parts.length === 2 && await page.locator('.foe-parts div').count() === 2);
  await win(1);
  await page.waitForTimeout(500);
  await shot('salvage');
  s = await state();
  check('a win goes straight to salvage and pays 20', s.mode === 'salvage' && s.run.scrap === 30, s.run.scrap);
  check('a destroyed part is not offered', await page.locator('#salvage .offer').count() === 2 && await page.isVisible('.gone'));
  check('salvage fits 640 x 360', await inside(salvageLayout) === 0 && await clashes(salvagePieces) === 0);
  const offers = JSON.stringify(s.run.offers);
  await reload();
  await shot('menu-saved');
  check('a saved run can be continued from the menu', /Continue run/.test(await page.textContent('#fight')) && await page.isVisible('#new-run'));
  check('menu with a saved run fits', await inside('#menu button, #hint, #menu h1, #tagline') === 0 && await clashes('#menu button, #hint, #menu h1, #tagline') === 0);
  await page.tap('#fight');
  s = await state();
  check('reloading keeps the same reward and pays once', s.mode === 'salvage' && JSON.stringify(s.run.offers) === offers && s.run.scrap === 30);
  await page.tap('[data-offer=scrap]');
  check('looking at an offer commits nothing', (await run()).scrap === 30);
  await page.tap('#salvage-go');
  s = await state();
  check('taking it leads to the road', s.mode === 'stop' && s.run.phase === 'route' && s.run.scrap === 42, s.run.scrap);
  await page.tap('#stop-undo');
  check('undo takes the reward back', (await state()).mode === 'salvage' && (await run()).scrap === 30);
  await page.locator('#salvage .offer').first().tap();
  await page.tap('#salvage-go');
  await page.waitForTimeout(400);
  await shot('route');
  check('the fork shows two fights and fits', await page.locator('#stop .offer').count() === 2 && await stopFits());
  check('the map draws the road and fits', await page.locator('#stop-map .walked').count() === 1 && await inside('#stop-map') === 0 && await clashes('#stop-map, #stop-note, #stop .offer, #stop-title, #stop-sub, #stop footer > *') === 0);
  await page.tap('#stop [data-id="1"]');
  const second = (await run()).encounter;
  await page.tap('#stop-garage');
  await page.waitForTimeout(500);
  await shot('run-garage');
  check('run garage fits 640 x 360', await inside('#garage button, #garage-stats, #garage-controls') === 0
    && await clashes('.socket, #garage .choice, #garage footer > *, #garage-acts button, #garage-stats, #garage-note') === 0);
  await page.tap('[data-slot=front]');
  const before = await run();
  await page.tap('[data-act=sell]');
  check('selling pays 40%', (await run()).scrap > before.scrap && (await run()).fittings.length === before.fittings.length - 1);
  await page.tap('#garage-undo');
  check('undo returns the part and the money', JSON.stringify((await run()).fittings) === JSON.stringify(before.fittings) && (await run()).scrap === before.scrap);
  await page.tap('#garage-go');
  await page.tap('#stop-go');
  s = await until((x) => x.phase === 'fight');
  check('the chosen road leads to the chosen fight and arena', s.enemy === second.foes[0].id && s.arena === second.arena, `${s.enemy} in ${s.arena}`);
  await page.waitForTimeout(600);
  const entry = await run();
  await reload();
  await page.tap('#fight');
  s = await until((x) => x.phase === 'fight');
  check('a fight cut short restarts from its beginning', s.time < 1 && s.run.scrap === entry.scrap && s.run.hp === entry.hp && s.enemy === second.foes[0].id);
  await win();
  await page.tap('[data-offer=scrap]');
  await page.tap('#salvage-go');
  s = await state();
  await page.waitForTimeout(300);
  await shot('shop');
  check('fight 2 leads to the shop', s.run.phase === 'shop' && await page.locator('#stop .offer').count() === 7);
  let bad = 0;
  for (const cell of await page.locator('#stop .offer:not(:disabled)').all()) {
    await cell.tap();
    if (!await stopFits()) bad++;
  }
  check('every shop view fits without overlap', bad === 0, bad);
  await page.locator('#stop .offer').first().tap();
  await shot('shop-part');
  await page.tap('#stop [data-id=tune]');
  await shot('shop-tune');
  check('the weapon can be improved at a stop', await page.locator('#stop-mounts [data-step]').count() === 2 && await stopFits());
  const funds = (await run()).scrap;
  if (!await page.isDisabled('#buy')) {
    await page.tap('#buy');
    check('an upgrade takes the money and offers a choice of two', (await run()).tune.level === 1 && (await run()).scrap < funds && await page.tap('#stop [data-id=tune]') === undefined && await page.locator('#stop-mounts [data-step]').count() === 3 && await stopFits());
    await shot('shop-tune-choice');
    await page.tap('#stop-undo');
    check('undo gives the upgrade back', (await run()).tune.level === 0 && (await run()).scrap === funds);
  }
  await page.tap('#stop-reroll');
  check('new stock asks first', /Swap/.test(await page.textContent('#buy')) && await stopFits());
  await page.locator('#stop .offer').first().tap();
  const purse = (await run()).scrap;
  const price = Number((await page.textContent('#buy')).match(/\d+/)[0]);
  if (price <= purse) {
    await page.tap('#stop-mounts [data-mount=store]');
    await page.tap('#buy');
    check('buying takes the money and gives the part', (await run()).scrap === purse - price && (await run()).spares.length > s.run.spares.length, `${purse} - ${price}`);
    await reload();
    await page.tap('#fight');
    check('reloading the shop keeps the purchase and the shelf', (await run()).scrap === purse - price && await page.locator('#stop .offer:disabled').count() === 1);
  } else check('a part you cannot afford is refused', await page.isDisabled('#buy'));

}

async function roadChecks() {
  await page.tap('[data-rig=gladiator]');
  await page.tap('#fight');
  let s;
  let bad = 0;
  // On to the boss, looking at each kind of stop on the way.
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    s = await state();
    if (s.mode === 'crown') break;
    if (s.mode === 'fight') await win();
    else if (s.mode === 'salvage') {
      if (await inside(salvageLayout) + await clashes(salvagePieces) > 0) {
        bad++;
        await shot(`misfit-salvage-${s.run.fight}`);
      }
      await page.tap('#salvage-go');
    } else {
      if (!seen.has(s.run.phase + s.run.fight)) await shot(`${s.run.phase}-${s.run.fight}`);
      seen.add(s.run.phase + s.run.fight);
      // Take the elite where there is one, so the modifier screen comes up.
      if (s.run.phase === 'route') for (const o of await page.locator('#stop .offer', { hasText: 'Elite' }).all()) await o.tap();
      if (!await stopFits()) {
        bad++;
        await shot(`misfit-${s.run.phase}-${s.run.fight}`);
      }
      await page.tap('#stop-go');
    }
  }
  check('every stop on the way fits', bad === 0, `${[...seen].join(' ')}, ${bad} misfits`);
  check('six wins crown the run', s.mode === 'crown' && s.run.wins === 6 && [...seen].some((x) => x.startsWith('mods')));
  await page.waitForTimeout(200);
  await shot('crown');
  check('crown screen fits', await inside('#crown button, #crown .card') === 0);
  await page.tap('#keep-fighting');
  await page.tap('#salvage-go');
  for (let i = 0; i < 6 && (await run()).phase !== 'route'; i++) await page.tap('#stop-go');
  s = await state();
  check('keeping on opens fight 7', s.run.phase === 'route' && s.run.fight === 7);
  await page.tap('#stop-go');
  await until((x) => x.phase === 'fight');
  await page.evaluate(() => window.finishFight(1));
  s = await until((x) => x.mode === 'result');
  await page.waitForTimeout(200);
  await shot('run-lost');
  check('a loss ends the run and clears the save', s?.run.phase === 'lost' && s.saved === null && await inside('#result button, #figures') === 0);
  check('the winner takes a part and will be back', /took your .* next run/.test(await page.textContent('#reason')), await page.textContent('#reason'));
  check('the best run is announced', await page.isVisible('#new-best'));
  await page.tap('#rematch');
  s = await state();
  check('a new run starts clean', s.run.fight === 1 && s.run.scrap === 10 && s.run.mods.length === 0 && s.run.fittings.length === 1 && s.robots[0].hp === 110);
  await reload();
  check('the record survives a reload', /Best: 6 wins/.test(await page.textContent('#tagline')), await page.textContent('#tagline'));
  check('the boss opened level 2 and the Magpie', await page.isVisible('#level') && /Level 2/.test(await page.textContent('#level')) && !(await page.locator('[data-rig=magpie]').getAttribute('class')).includes('locked'));
  check('the menu still fits', await inside('#menu button, #hint') === 0 && await clashes('#menu .corner button, #level, #menu footer button, .rig') === 0);
  await page.tap('#level');
  check('the level can be changed', /Level 1/.test(await page.textContent('#level')));
  await page.tap('#new-run');
  check('dropping a run asks first', await page.isVisible('#menu') && /Drop/.test(await page.textContent('#new-run')));
  await page.tap('#new-run');
  check('then starts a new one', (await state()).mode === 'fight');
}

/** The later chapters, reached by moving a saved run down the road. */
async function chapterChecks() {
  await page.tap('[data-rig=gladiator]');
  await page.tap('#fight');
  await win();
  const jump = async (fight) => {
    await page.evaluate((n) => {
      const s = JSON.parse(localStorage.getItem('scrapbreakers.run'));
      localStorage.setItem('scrapbreakers.run', JSON.stringify({ ...s, fight: n, wins: n, used: { saw: 400, swing: 300, cannon: 200, mines: 20 } }));
    }, fight);
    await reload();
    await page.tap('#fight');
    await page.tap('#salvage-go');
    for (let i = 0; i < 4 && (await run()).phase !== 'route'; i++) await page.tap('#stop-go');
  };
  for (const [fight, boss, robots, arena] of [[12, 'crane', 2, 'foundry'], [15, 'roadtrain', 4, 'switchyard'], [18, 'champion', 2, 'grand']]) {
    await jump(fight - 1);
    await page.waitForTimeout(250);
    await shot(`route-${fight}`);
    check(`the road to the ${boss} fits`, await stopFits() && (await run()).fight === fight, await page.textContent('#stop-sub'));
    await page.tap('#stop-go');
    await until((x) => x.phase === 'fight');
    const s = await state();
    check(`the ${boss} waits in the ${arena}`, s.robots.length === robots && s.arena === arena && (await run()).encounter.foes[0].id === boss);
    if (boss === 'champion') check('it wears what was used most', s.parts.slice(0, 2).map((p) => p.part).join() === 'saw,swing', s.parts.map((p) => p.part).join());
    await page.waitForTimeout(1200);
    await shot(boss);
    await win();
    const { mode } = await state();
    if (boss === 'roadtrain') check('halfway down a chapter there is no crown', mode === 'salvage');
    else {
      await page.waitForTimeout(200);
      await shot(`crown-${fight}`);
      check('the end of a chapter asks whether to stop, and fits', mode === 'crown' && await inside('#crown button, #crown .card') === 0, await page.textContent('#crown-line'));
      await page.tap('#keep-fighting');
    }
    check('salvage fits', await inside(salvageLayout) + await clashes(salvagePieces) === 0);
  }
  await page.tap('#salvage-go');
  for (let i = 0; i < 6 && (await run()).phase !== 'route'; i++) await page.tap('#stop-go');
  await shot('endless');
  check('then the endless circuit', (await run()).fight === 19 && /Endless/.test(await page.textContent('#stop-sub')) && await stopFits());
}

async function crowdChecks() {
  await page.tap('[data-rig=juggernaut]');
  const visit = async (foe, arena, wait = 1500) => {
    await single(foe, arena);
    const s = await until((x) => x.phase === 'fight');
    await page.waitForTimeout(wait);
    await shot(`${foe}-${arena}`);
    return s;
  };
  const leave = async () => {
    await page.tap('#pause');
    await page.tap('#quit');
    await page.tap('#setup-back');
  };
  let s = await visit('drones', 'foundry');
  check('three drones take the field in the foundry', s.robots.length === 4 && s.arena === 'foundry');
  check('each opponent has its own row', await page.locator('.foe-row').count() === 3 && await inside('.foe-row, .intent') === 0 && await clashes('.foe-row, #pause, #second, #primary, #boost') === 0);
  await page.evaluate(() => window.finishFight(0));
  s = await until((x) => x.mode === 'result');
  check('the fight ends once all three are down', s !== null && await page.textContent('#verdict') === 'You win', await page.textContent('#reason'));
  await page.tap('#change');
  await page.tap('#setup-back');
  s = await visit('threeway', 'furnace');
  check('a three-way has three robots', s.robots.length === 3);
  await leave();
  s = await visit('harvester', 'yard');
  check('the Harvester shows its two motors, not its drum', await page.locator('.foe-row .foe-parts div').count() === 2);
  await leave();
  s = await visit('courier', 'switchyard');
  check('the Courier fight counts down', s.enemy === 'courier' && /^0:(3|40)/.test(await page.textContent('#time')), await page.textContent('#time'));
  await leave();
  s = await visit('welded', 'sawmill');
  check('a Welder comes with a partner', s.robots.length === 3 && await inside('.foe-row, .intent') === 0);
  await leave();
  for (const [foe, arena] of [['marksman', 'depot'], ['bruiser', 'pit'], ['bulwark', 'containers'], ['torch', 'refinery'], ['cyclone', 'sawmill']]) {
    s = await visit(foe, arena, 700);
    check(`${foe} fights in the ${arena}`, s.enemy === foe && s.arena === arena);
    await leave();
  }
}

async function garageChecks() {
  await page.tap('[data-rig=gunner]');
  await page.tap('#open-garage');
  await page.waitForTimeout(700);
  await shot('garage');
  const layout = '#garage button, #garage-stats, #garage-controls';
  const pieces = '.socket, #garage .choice, #garage footer > *, #garage-acts button, #garage-stats, #garage-note';
  let bad = 0;
  const seen = new Set();
  for (const slot of ['front', 'rear', 'roof', 'left', 'right', 'wheels', 'engine']) {
    await page.tap(`[data-slot=${slot}]`);
    for (const choice of await page.locator('#garage .choice').all()) {
      seen.add(await choice.getAttribute('data-part'));
      await choice.tap();
      bad += await inside(layout) + await clashes(pieces);
      bad += await page.evaluate(() => [...document.querySelectorAll('.socket, #garage .choice')].filter((e) => e.scrollWidth > e.clientWidth).length);
    }
  }
  check('all nineteen parts can be browsed', seen.size === 19, seen.size);
  check('every garage view fits 640 x 360 without overlap', bad === 0, bad);
  const fit = async (slot, name) => {
    await page.tap(`[data-slot=${slot}]`);
    await page.tap(`[data-part=${name}]`);
    await page.tap('[data-act=fit]');
  };
  await fit('left', 'cannon');
  await page.tap('[data-slot=front]');
  await page.tap('[data-part=swing]');
  await page.waitForTimeout(400);
  await shot('garage-refused');
  const why = await page.textContent('#garage-note');
  check('a third weapon button is refused and says what to remove', await page.isDisabled('[data-act=fit]') && /Take off/.test(why), why);
  await fit('rear', 'mines');
  await page.tap('[data-slot=right]');
  await page.tap('[data-part=saw]');
  const over = await page.textContent('#garage-note');
  check('an over-budget part is refused and says what to remove', await page.isDisabled('[data-act=fit]') && /power/.test(over) && /Take off/.test(over), over);
  await page.tap('#garage-go');
  await page.tap('#setup-go');
  let s = await until((x) => x.phase === 'fight');
  check('the test fight uses the build', s.robots[0].parts.length === 3, s.robots[0].parts.join(' '));
  const big = await centre('primary');
  const small = await centre('second');
  const boost = await centre('boost');
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) - a.w / 2 - b.w / 2;
  check('three buttons keep 12 px apart', [gap(big, small), gap(small, boost), gap(big, boost)].every((g) => g >= 12), [gap(big, small), gap(small, boost), gap(big, boost)].map((g) => g.toFixed(0)).join(' '));
  check('fight controls do not cover each other', await clashes('#passive, #second, #pause, #primary .pips') === 0);
  await press(1, 130, 240);
  await drag(1, 130, 180);
  await press(2, big.x, big.y);
  await press(3, small.x, small.y);
  check('stick and both weapons at once', (await until((x) => x.held.stick && x.held.primary && x.held.second, 1500)) !== null);
  await page.waitForTimeout(500);
  await shot('two-weapons');
  await lift(2);
  check('lifting one weapon keeps the other two', (await until((x) => x.held.stick && !x.held.primary && x.held.second, 1500)) !== null);
  await lift(3);
  await press(4, boost.x, boost.y);
  const mined = await until((x) => x.mines > 0, 3000);
  check('a boost drops a mine', mined !== null, mined ? '' : JSON.stringify(await state()));
  await lift(4);
  await lift(1);
  await shot('mine');
  await page.evaluate(() => window.finishFight(0));
  await until((x) => x.mode === 'result');
  await page.tap('#change');
  await page.tap('#setup-back');
  check('the result leads back to the garage with the build kept', await page.isVisible('#garage') && await page.locator('.socket.empty').count() === 4);
  await page.tap('#garage-stock');
  check('Stock restores the original gear', await page.locator('.socket.empty').count() === 6);
  await page.tap('#garage-back');
  check('Back returns to the menu', await page.isVisible('#menu'));
  await page.tap('#duel');
  await page.tap('#setup-go');
  s = await until((x) => x.robots.length > 0);
  check('a normal duel uses stock gear and one weapon button', s.robots[0].parts.join() === 'roof:cannon' && !(await page.isVisible('#second')));
}

try {
  await page.goto(`${url}?debug&seed=7`);
  await page.waitForSelector('#menu:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(500);
  const sections = { duel: duelChecks, garage: garageChecks, run: runChecks, road: roadChecks, chapters: chapterChecks, crowd: crowdChecks };
  for (const [name, checks] of Object.entries(sections)) {
    if (part && part !== name) continue;
    await checks();
    if (!part) await page.reload().then(() => page.waitForSelector('#menu:not([hidden])'));
  }
  check('no errors and no external requests', problems.length === 0, problems.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `${failures} check(s) failed` : 'All smoke checks passed');
process.exit(failures ? 1 : 0);
