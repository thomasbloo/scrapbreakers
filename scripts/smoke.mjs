// Drives the production bundle in Chromium with real multi-touch.
// Needs Playwright available globally or locally; it is not a project dependency.
// Usage: npm run build && npm run smoke [-- outputDir [duel|trial|garage]]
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
if (part && !['duel', 'trial', 'garage'].includes(part)) throw new Error(`Unknown part: ${part}`);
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
  const win = async (broken) => {
    await until((s) => s.phase === 'fight');
    await page.waitForTimeout(400);
    await page.evaluate((b) => window.finishFight(0, b), broken);
  };
  const salvageLayout = '#salvage button, #stats, #salvage-next';
  const salvagePieces = '.offer, #stats, #mounts button, #salvage footer > *, #salvage-note';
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
  check('salvage fits 640 x 360', await inside(salvageLayout) === 0 && await clashes(salvagePieces) === 0);
  await page.tap('[data-offer=scrap]');
  check('looking at an offer commits nothing', (await state()).trial.scrap === 0);
  await page.tap('[data-offer=spikes]');
  await page.tap('#salvage-go');
  s = await state();
  check('fitting is one tap, and the swapped arm is kept', s.trial.fittings[0].part === 'spikes' && s.trial.spares.includes('swing'), JSON.stringify(s.trial.fittings));
  await page.tap('#salvage-undo');
  check('undo puts it back', (await state()).trial.fittings[0].part === 'swing');
  await page.tap('[data-offer=afterburner]');
  await page.tap('#salvage-go');
  await page.waitForTimeout(500);
  await shot('salvage-fitted');

  // The garage between fights: fit the spare, sell something, take it back.
  await page.tap('#salvage-garage');
  await page.waitForTimeout(600);
  await shot('trial-garage');
  check('trial garage fits 640 x 360', await inside('#garage button, #garage-stats, #garage-controls') === 0 && await clashes('.socket, .choice, #garage footer > *, #garage-acts button, #garage-stats, #garage-note') === 0);
  await page.tap('[data-act=fit]');
  s = await state();
  check('the spare goes on the rig', s.trial.spares.length === 0 && s.trial.fittings.length === 3, JSON.stringify(s.trial.fittings));
  await page.tap('[data-slot=rear]');
  await page.tap('[data-act=sell]');
  check('selling pays 40%', (await state()).trial.scrap === 10);
  await page.tap('#garage-undo');
  s = await state();
  check('undo returns the part and the money', s.trial.scrap === 0 && s.trial.fittings.length === 3);
  await page.tap('[data-slot=front]');
  await page.tap('[data-act=off]');
  check('storing keeps the part', (await state()).trial.spares.join() === 'swing');
  await page.tap('#garage-undo');
  await page.tap('#garage-go');
  s = await until((x) => x.phase === 'fight');
  check('fight 2 is the Sidewinder and the parts are fitted', s.enemy === 'sidewinder' && s.trial.index === 1 && s.robots[0].parts.length === 3, s.robots[0].parts.join(' '));
  await page.waitForTimeout(1200);
  await shot('sidewinder');
  await win(1);
  await until((x) => x.mode === 'salvage');
  check('a destroyed saw is not offered', await page.locator('[data-offer=saw]').count() === 0 && await page.isVisible('.gone'));
  await page.tap('[data-offer=plate]');
  check('plate offers every side and storage', await page.locator('#mounts button').count() === 5);
  await page.tap('#mounts [data-mount=right]');
  await page.waitForTimeout(700);
  await shot('salvage-mounts');
  check('salvage still fits with five places to choose from', await inside(salvageLayout) === 0 && await clashes(salvagePieces) === 0);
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
  check('New trial starts clean', s.trial.index === 0 && s.trial.fittings.length === 1 && s.robots[0].hp === 110);
  await until((x) => x.phase === 'fight');
  await page.evaluate(() => window.finishFight(1));
  s = await until((x) => x.mode === 'result');
  check('a loss ends the trial', s?.trial.phase === 'lost');
}

async function garageChecks() {
  await page.tap('[data-rig=gunner]');
  await page.tap('#open-garage');
  await page.waitForTimeout(700);
  await shot('garage');
  const layout = '#garage button, #garage-stats, #garage-controls';
  const pieces = '.socket, .choice, #garage footer > *, #garage-acts button, #garage-stats, #garage-note';
  let bad = 0;
  const seen = new Set();
  for (const slot of ['front', 'rear', 'roof', 'left', 'right']) {
    await page.tap(`[data-slot=${slot}]`);
    for (const choice of await page.locator('.choice').all()) {
      seen.add(await choice.getAttribute('data-part'));
      await choice.tap();
      bad += await inside(layout) + await clashes(pieces);
      bad += await page.evaluate(() => [...document.querySelectorAll('.socket, .choice')].filter((e) => e.scrollWidth > e.clientWidth).length);
    }
  }
  check('all ten parts can be browsed', seen.size === 10, seen.size);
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
  check('a boost drops a mine', (await until((x) => x.mines > 0, 3000)) !== null);
  await lift(4);
  await lift(1);
  await shot('mine');
  await page.evaluate(() => window.finishFight(0));
  await until((x) => x.mode === 'result');
  await page.tap('#change');
  check('the result leads back to the garage with the build kept', await page.isVisible('#garage') && await page.locator('.socket.empty').count() === 2);
  await page.tap('#garage-stock');
  check('Stock restores the original gear', await page.locator('.socket.empty').count() === 4);
  await page.tap('#garage-back');
  check('Back returns to the menu', await page.isVisible('#menu'));
  await page.tap('#duel');
  s = await until((x) => x.robots.length > 0);
  check('a normal duel uses stock gear and one weapon button', s.robots[0].parts.join() === 'roof:cannon' && !(await page.isVisible('#second')));
}

try {
  await page.goto(`${url}?debug&seed=7`);
  await page.waitForSelector('#menu:not([hidden])', { timeout: 30000 });
  await page.waitForTimeout(500);
  if (!part || part === 'duel') await duelChecks();
  if (!part || part === 'garage') await garageChecks();
  if (part === undefined) await page.reload().then(() => page.waitForSelector('#menu:not([hidden])'));
  if (!part || part === 'trial') await trialChecks();
  check('no errors and no external requests', problems.length === 0, problems.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await server.close();
}
console.log(failures ? `${failures} check(s) failed` : 'All smoke checks passed');
process.exit(failures ? 1 : 0);
