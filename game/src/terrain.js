// The valley. Kestrel Pass is one seeded height field: a river corridor running north–south, two
// mountain ranges either side of it, a lake in the western basin, and a flat plateau in the middle
// for the runway. terrainHeight() is the single source of truth — the mesh, the physics, the trees
// and the smoke all ask the same function, so nothing ever floats or sinks.

import { WORLD, AIRPORT, PALETTE } from './config.js';
import { seeded, fbm, ridge, noise2, clamp, lerp, smoothstep } from './random.js';

/** The centre line of the river corridor at a given z. The valley bends, the ranges follow it. */
function meander(z) {
  return 300 * Math.sin(z * 0.00052) + 150 * Math.sin(z * 0.00165 + 1.3);
}

/** Altitude in metres at a world point. Cheap enough to call per physics step. */
export function terrainHeight(x, z) {
  const seed = WORLD.seed;
  const dx = x - meander(z);
  // 0 on the valley floor, 1 in the ranges east and west.
  const corridor = smoothstep(1000, 2700, Math.abs(dx));
  // And the valley closes off to the north and the south.
  const north = smoothstep(1500, 4300, z);
  const south = smoothstep(-1300, -4300, z);
  const rangeMask = clamp(Math.max(corridor, north * 0.95, south * 0.85), 0, 1);

  let h = 46 + fbm(x * 0.0011, z * 0.0011, 4, seed) * 110;
  h += ridge(x * 0.00052, z * 0.00052, 5, seed + 7) * 1780 * rangeMask;
  h += fbm(x * 0.0042, z * 0.0042, 3, seed + 31) * 62 * (0.3 + rangeMask);

  // The lake: a basin dug west of the field, deep enough that the water line fills it.
  const lakeD = Math.hypot((x + 1240) / 660, (z - 820) / 980);
  h -= 300 * (1 - smoothstep(0.5, 1.2, lakeD));

  // The airfield plateau: flat ground, blended out into the valley floor.
  const d = Math.hypot(x - AIRPORT.x, z - AIRPORT.z);
  const flat = 1 - smoothstep(560, 1500, d);
  h = lerp(h, WORLD.fieldElevation, flat * flat);

  return h;
}

/** The uphill/downhill steepness at a point, as a rise over run. */
export function terrainSlope(x, z, step = 24) {
  const hx = terrainHeight(x + step, z) - terrainHeight(x - step, z);
  const hz = terrainHeight(x, z + step) - terrainHeight(x, z - step);
  return Math.hypot(hx, hz) / (step * 2);
}

/** Rock, grass, sand or snow, chosen by altitude, steepness and a little noise. */
function surfaceColor(x, z, h, slope) {
  const n = noise2(x * 0.01, z * 0.01, 3);
  if (h < WORLD.water + 2.5) return PALETTE.sand;
  if (h > 1150 + n * 180) return slope > 0.62 ? PALETTE.rockDark : PALETTE.snow;
  if (h > 760 + n * 220) return slope > 0.55 ? PALETTE.rockDark : PALETTE.rock;
  if (slope > 0.78) return PALETTE.rockDark;
  if (slope > 0.5) return PALETTE.rock;
  return n > 0.52 ? PALETTE.grassDry : PALETTE.grass;
}

const hexToRgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const rgbCache = new Map();
const rgb = (hex) => {
  let v = rgbCache.get(hex);
  if (!v) rgbCache.set(hex, (v = hexToRgb(hex)));
  return v;
};

/**
 * Build the terrain mesh once at boot: one quad per cell, with its corners, a pre-shaded colour and
 * a radius used for fog and culling. Quads are drawn back to front by the renderer.
 */
export function buildTerrain() {
  const size = WORLD.size;
  const n = WORLD.cells;
  const step = size / n;
  const half = size / 2;
  const seed = WORLD.seed;
  const sun = { x: -0.42, y: 0.72, z: 0.55 }; // low sun from the south-west

  const cells = [];
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      heights[j * (n + 1) + i] = terrainHeight(-half + i * step, -half + j * step);
    }
  }

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x0 = -half + i * step;
      const z0 = -half + j * step;
      const x1 = x0 + step;
      const z1 = z0 + step;
      const h00 = heights[j * (n + 1) + i];
      const h10 = heights[j * (n + 1) + i + 1];
      const h01 = heights[(j + 1) * (n + 1) + i];
      const h11 = heights[(j + 1) * (n + 1) + i + 1];
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const avg = (h00 + h10 + h01 + h11) / 4;
      const water = WORLD.water;

      // Water cells are drawn as one flat surface, so they take the water colour and no slope shade.
      if (avg < water) {
        const depth = clamp((water - avg) / 120, 0, 1);
        const c = rgb(depth > 0.55 ? PALETTE.waterDeep : PALETTE.water);
        cells.push({
          x0, z0, x1, z1,
          y00: water, y10: water, y01: water, y11: water,
          r: c[0], g: c[1], b: c[2],
          shade: 0.96 + depth * 0.06,
          cx, cz, avg: water,
          radius: Math.hypot(cx, cz),
          water: true,
        });
        continue;
      }

      const slope = Math.hypot(h10 - h00, h01 - h00) / step;
      const c = rgb(surfaceColor(cx, cz, avg, slope));
      // A normal from the cell's two diagonals gives the flat-shaded light of the ridge.
      const nx = (h00 - h10) * step * 0.5;
      const nz = (h00 - h01) * step * 0.5;
      const len = Math.hypot(nx, step * step, nz) || 1;
      const lambert = clamp((nx * sun.x + step * step * sun.y + nz * sun.z) / len, 0, 1);
      const shade = 0.52 + 0.62 * lambert;

      cells.push({
        x0, z0, x1, z1,
        y00: h00, y10: h10, y01: h01, y11: h11,
        r: c[0], g: c[1], b: c[2],
        shade,
        cx, cz, avg,
        radius: Math.hypot(cx, cz),
        water: false,
      });
    }
  }

  // Forest: a seeded scatter over the lower slopes, kept off the field and off the cliffs.
  const rand = seeded(seed + 101);
  const trees = [];
  for (let k = 0; k < 9000 && trees.length < 1500; k++) {
    const x = (rand() - 0.5) * size * 0.94;
    const z = (rand() - 0.5) * size * 0.94;
    const h = terrainHeight(x, z);
    if (h < WORLD.water + 8 || h > 820) continue;
    if (Math.hypot(x - AIRPORT.x, z - AIRPORT.z) < 260) continue;
    if (terrainSlope(x, z, 30) > 0.52) continue;
    // Trees gather in stands rather than spreading evenly: a second noise gates them.
    if (noise2(x * 0.0022, z * 0.0022, seed + 55) < 0.42) continue;
    trees.push({ x, z, y: h, size: 15 + rand() * 12, tone: rand() });
  }

  return { cells, trees, step, size, half };
}

/** The nearest tree to a point, for the renderer's distance fade. Trees are bucketed by cell. */
export function buildTreeIndex(trees, size, cell = 400) {
  const map = new Map();
  for (const t of trees) {
    const key = `${Math.floor(t.x / cell)},${Math.floor(t.z / cell)}`;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }
  return { map, cell };
}
