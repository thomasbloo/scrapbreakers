// Drives the production bundle in Chromium with real multi-touch.
// Needs Playwright available globally or locally; it is not a project dependency.
// Usage: npm run build && npm run smoke [-- outputDir [duel|trial]]
// Naming a part runs only that half, so the two can run side by side.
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
if (part && part !== 'duel' && part !== 'trial') throw new Error(`Unknown part: ${part}`);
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

async function duelChecks() {
  await shot('menu');
  check('starts on Gladiator', (await state()).rig === 'gladiator');
  const hints = [];
  for (const rig of ['gladiator', 'juggernaut', 'gunner']) {
    await page.tap(`[data-rig=${rig}]`);
    hints.push(await page.textContent('#hint'));
  }
  check('control hint changes with the rig', new Set(hints).size === 3);
  const overflow = await page.evaluate(() => [...document.querySelectorAll('#menu button, #hint, #menu h1')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5;
  }).length);
  check('menu fits 640 x 360', overflow === 0, overflow);

  // Handbrake rig: independent thumbs.
  await page.tap('[data-rig=juggernaut]');
  await page.tap('#duel');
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

  // Gunner: tap, then hold and drag.
  await page.tap('[data-rig=gunner]');
  await page.tap('#duel');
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
    await page.tap('#duel');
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
}

async function trialChecks() {
  // A whole trial: salvage, preview, mount choice, undo, broken parts, summary.
  const inside = (selector) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5);
  }).length, selector);
  const win = async (broken) => {
    await until((s) => s.phase === 'fight');
    await page.waitForTimeout(400);
    await page.evaluate((b) => window.finishFight(0, b), broken);
  };
  await page.tap('[data-rig=gladiator]');
  await page.tap('#fight');
  let s = await state();
  check('trial opens against the Rammer with two targets', s.enemy === 'rammer' && s.parts.length === 2 && await page.locator('#foe-parts div').count() === 2);
  await win(0);
  s = await until((x) => x.mode === 'salvage');
  check('a win goes straight to salvage', s !== null);
  await page.waitForTimeout(700);
  await shot('salvage');
  check('both surviving parts and scrap are offered', await page.locator('.offer').count() === 3);
  check('salvage fits 640 x 360', await inside('#salvage button, #stats, #salvage-next') === 0);
  await page.tap('[data-offer=scrap]');
  check('looking at an offer commits nothing', (await state()).trial.scrap === 0);
  await page.tap('[data-offer=spikes]');
  await page.tap('#salvage-go');
  check('fitting is one tap', (await state()).trial.fittings.length === 1);
  await page.tap('#salvage-undo');
  check('undo takes it off again', (await state()).trial.fittings.length === 0);
  await page.tap('[data-offer=spikes]');
  await page.tap('#salvage-go');
  await page.waitForTimeout(500);
  await shot('salvage-fitted');
  await page.tap('#salvage-go');
  s = await until((x) => x.phase === 'fight');
  check('fight 2 is the Sidewinder and the part is fitted', s.enemy === 'sidewinder' && s.trial.index === 1 && s.trial.fittings[0].part === 'spikes');
  await page.waitForTimeout(1200);
  await shot('sidewinder');
  await win(1);
  await until((x) => x.mode === 'salvage');
  check('a destroyed saw is not offered', await page.locator('[data-offer=saw]').count() === 0 && await page.isVisible('.gone'));
  await page.tap('[data-offer=plate]');
  check('plate offers its free mounts', await page.locator('#mounts button').count() === 3);
  await page.tap('#mounts [data-mount=right]');
  await page.waitForTimeout(700);
  await shot('salvage-mounts');
  await page.tap('#salvage-go');
  await page.tap('#salvage-go');
  s = await until((x) => x.phase === 'fight');
  check('fight 3 is the Mauler', s.enemy === 'mauler');
  await page.waitForTimeout(900);
  await shot('mauler');
  await win(0);
  s = await until((x) => x.mode === 'result');
  await page.waitForTimeout(200);
  check('third win ends the trial', s?.trial.phase === 'won' && await page.textContent('#verdict') === 'Trial won');
  check('trial summary fits', await inside('#result button, #figures') === 0);
  await shot('trial-won');
  await page.tap('#rematch');
  s = await state();
  check('New trial starts clean', s.trial.index === 0 && s.trial.fittings.length === 0 && s.robots[0].hp === 110);
  await until((x) => x.phase === 'fight');
  await page.evaluate(() => window.finishFight(1));
  s = await until((x) => x.mode === 'result');
  check('a loss ends the trial', s?.trial.phase === 'lost');
}

try {
  await page.goto(`${url}?debug`);
  await page.waitForSelector('#menu:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(500);
  if (part !== 'trial') await duelChecks();
  if (part !== 'duel') await trialChecks();
  check('no errors and no external requests', problems.length === 0, problems.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `${failures} check(s) failed` : 'All smoke checks passed');
process.exit(failures ? 1 : 0);
