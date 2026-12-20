// check-net.mjs — prove the "no network" row the only way that counts: load the game in a real
// browser, fly it a little, and record every request it makes. Anything outside the server's own
// origin, or any failed request, is a failure — the gate reads static files, but a still frame can
// hide a fetch.
// Run: node check-net.mjs [baseUrl]

import { chromium } from '/home/ubuntu/.npm-global/lib/node_modules/playwright/index.mjs';

const base = process.argv[2] ?? 'http://localhost:8101';
const origin = new URL(base).origin;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const requests = [];
const problems = [];
page.on('request', (r) => requests.push(r.url()));
page.on('requestfailed', (r) => problems.push(`requestfailed ${r.url()}`));
page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console.error ${m.text()}`);
});

// Start a sortie and play it, so anything loaded lazily — a font, an atlas, a sound — has its chance.
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__kestrel && window.__kestrel.mode === 'title', null, { timeout: 15000 });
await page.keyboard.press('Enter');           // roster -> briefing
await page.waitForTimeout(300);
await page.keyboard.press('Enter');           // briefing -> sortie
await page.waitForTimeout(300);
await page.keyboard.down('KeyW');             // full throttle
await page.waitForTimeout(3500);
await page.keyboard.down('ArrowDown');        // rotate
await page.waitForTimeout(1500);
await page.keyboard.up('ArrowDown');
await page.keyboard.press('KeyG');            // gear up
await page.waitForTimeout(600);
await page.keyboard.down('ArrowLeft');        // bank
await page.waitForTimeout(900);
await page.keyboard.up('ArrowLeft');
await page.keyboard.up('KeyW');
await page.keyboard.press('KeyC');            // cockpit view
await page.waitForTimeout(600);

const state = await page.evaluate(() => {
  const a = window.__kestrel.aircraft;
  return {
    mode: window.__kestrel.mode,
    simT: Number(window.__kestrel.simT.toFixed(1)),
    airborne: a ? !a.onGround : null,
    ias: a ? Math.round(a.speed * 1.94384) : null,
    altFt: a ? Math.round(a.y * 3.28084) : null,
  };
});

await browser.close();

console.log(`requests: ${requests.length}`);
const byPath = [...new Set(requests.map((u) => u.replace(origin, '')))].sort();
for (const p of byPath) console.log(`  ${p}`);
console.log(`flew: mode=${state.mode} t=${state.simT}s airborne=${state.airborne} ias=${state.ias}kt alt=${state.altFt}ft`);

const offOrigin = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
console.log(offOrigin.length === 0 ? 'off-origin: none' : `off-origin: ${offOrigin.join(', ')}`);
console.log(problems.length === 0 ? 'problems: none' : `problems: ${problems.length}`);
for (const p of problems) console.log(`  ${p}`);

const ok = offOrigin.length === 0 && problems.length === 0 && state.airborne === true;
console.log(ok ? 'PASS: the game flew and loaded nothing from outside its own folder' : 'FAIL');
process.exitCode = ok ? 0 : 1;
