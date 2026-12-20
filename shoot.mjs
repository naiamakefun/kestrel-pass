// shoot.mjs — take the entry's screenshots from the running game, exactly as a player sees it.
// The kit wants 3 or 4 images, min short side 480, max long side 1280, under 256 KiB each.
// Name order is cover order: 1-cover.jpg is the game being flown, so it leads.
// Every console error, page error or failed request during a shot fails the run, because a
// screenshot has to show a page that actually ran.
// Run: node shoot.mjs [baseUrl] [outDir]

import { chromium } from '/home/ubuntu/.npm-global/lib/node_modules/playwright/index.mjs';
import { mkdirSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:8101';
const outDir = process.argv[3] ?? './screenshots';
// screenshots/ must hold 3 or 4 images and nothing else — the gate counts every file whose name
// does not start with a dot. The report lives one level up, beside it.
const reportDir = `${outDir}/..`;
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// 1280x720 at deviceScaleFactor 1: the canvas is drawn 1:1, so the file is exactly the frame.
// A scale factor above 1 would double the pixels and break the gate's cap of a 1280 long side.
const VIEW = { width: 1280, height: 720 };
const SCALE = 1;

const scenes = JSON.parse(readFileSync(new URL('./shots.json', import.meta.url), 'utf8'));

const browser = await chromium.launch({ args: ['--no-sandbox', '--font-render-hinting=none'] });
const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SCALE });

const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(`console.error: ${m.text()}`);
});
page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));

const report = [];
for (const scene of scenes) {
  problems.length = 0;
  await page.goto(`${base}/${scene.query}`, { waitUntil: 'networkidle' });
  // The valley is built once at boot; the shot pose is applied before the first frame.
  await page.waitForFunction(() => {
    const boot = document.getElementById('boot');
    return window.__kestrel && boot && boot.classList.contains('hide');
  }, null, { timeout: 15000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(400);

  const state = await page.evaluate(() => {
    const g = window.__kestrel;
    const c = document.getElementById('field');
    const r = c.getBoundingClientRect();
    return {
      mode: g.mode,
      camera: g.camMode,
      simT: Number(g.simT.toFixed(2)),
      canvasCss: `${Math.round(r.width)}x${Math.round(r.height)}`,
      canvasBacking: `${c.width}x${c.height}`,
      aircraft: g.aircraft
        ? {
            ias: Math.round(g.aircraft.speed * 1.94384),
            altFt: Math.round(g.aircraft.y * 3.28084),
            heading: Math.round((((g.aircraft.yaw * 180) / Math.PI) % 360 + 360) % 360),
            gear: Number(g.aircraft.gear.toFixed(2)),
            crashed: g.aircraft.crashed,
          }
        : null,
    };
  });

  const path = `${outDir}/${scene.name}`;
  await page.screenshot({ path, type: 'jpeg', quality: 92 });
  const { size } = statSync(path);

  // Is the canvas actually non-blank? Sample a spread of pixels and require real variance.
  const stats = await page.evaluate(() => {
    const c = document.getElementById('field');
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let min = 255, max = 0, sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4 * 97) {
      const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      min = Math.min(min, v); max = Math.max(max, v); sum += v; n++;
    }
    return { min: Math.round(min), max: Math.round(max), mean: Math.round(sum / n), n };
  });

  report.push({
    name: scene.name,
    query: scene.query,
    bytes: size,
    under256k: size <= 262144,
    viewport: `${VIEW.width}x${VIEW.height}`,
    ...state,
    pixels: stats,
    problems: [...problems],
  });
}

await browser.close();

writeFileSync(`${reportDir}/SHOOT-REPORT.json`, JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.problems.length > 0 || r.under256k === false || r.pixels.max - r.pixels.min < 24);
for (const r of report) {
  const flag = r.problems.length > 0 ? 'PROBLEMS' : r.under256k === false ? 'OVER 256KiB' : 'ok';
  const ac = r.aircraft ? ` ias=${r.aircraft.ias}kt alt=${r.aircraft.altFt}ft hdg=${r.aircraft.heading}` : '';
  console.log(`${r.name.padEnd(14)} ${String(r.bytes).padStart(8)} B  ${flag}  ${r.mode}/${r.camera} t=${r.simT}${ac}  mean=${r.pixels.mean} spread=${r.pixels.min}..${r.pixels.max}`);
  for (const p of r.problems) console.log(`    ${p}`);
}
process.exitCode = bad.length > 0 ? 1 : 0;
