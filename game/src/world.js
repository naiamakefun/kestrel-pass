// The airfield and the sky. Everything standing on the plateau is a box with a colour, so the
// renderer can paint it with the same painter's algorithm it uses for the ground; nothing here is an
// image, and nothing is fetched.

import { AIRPORT, WORLD, PALETTE } from './config.js';
import { seeded } from './random.js';
import { terrainHeight } from './terrain.js';

/** The runway as the renderer wants it: a strip with its own painted markings. */
export function airfield() {
  const { x, z, heading, length, width } = AIRPORT;
  return {
    runway: { x, z, heading, length, width, y: AIRPORT.fieldElevation },
    // Threshold bars, centreline dashes and aiming points are painted in runway-local coordinates
    // and turned into quads by the renderer.
    markings: 'runway',
    buildings: [
      { kind: 'hangar', x: -74, z: -168, w: 46, h: 15, d: 34, color: '#8d9299', roof: '#6b7078' },
      { kind: 'tower', x: 62, z: -96, w: 11, h: 21, d: 11, color: '#b9bcc0', roof: '#2f6f8f' },
      { kind: 'tank', x: 72, z: 62, r: 8, h: 11, color: '#c9c6bb' },
      { kind: 'tank', x: 96, z: 62, r: 8, h: 11, color: '#c9c6bb' },
      { kind: 'shed', x: -58, z: 210, w: 22, h: 7, d: 14, color: '#7d7466', roof: '#5d564b' },
      { kind: 'windsock', x: 34, z: 470 },
      { kind: 'windsock', x: -34, z: -470 },
    ],
    apron: { x: -40, z: -150, w: 130, d: 96 },
  };
}

/** Clouds: soft billboards in three layers, seeded so the sky is the same on every run. */
export function clouds(count = 84) {
  const rand = seeded(WORLD.seed + 909);
  const out = [];
  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * 7600;
    const z = (rand() - 0.5) * 7600;
    const layer = rand();
    const y = layer < 0.55 ? 620 + rand() * 260 : layer < 0.85 ? 980 + rand() * 240 : 1320 + rand() * 260;
    const r = 90 + rand() * 190;
    out.push({ x, y, z, r, tone: rand(), puffs: 3 + Math.floor(rand() * 3) });
  }
  return out;
}

/** A strip of water and rock the missions fly over, kept as named landmarks for the briefing text. */
export const LANDMARKS = [
  { name: 'Verdant Spur', x: -2050, z: 1150 },
  { name: 'Amber Lake', x: -1240, z: 820 },
  { name: 'Kestrel Pass', x: -620, z: 1350 },
  { name: 'Cairn Ridge', x: 1900, z: -900 },
  { name: 'Harrow Vale', x: 640, z: -1600 },
];

/** Terrain height at a point, exported here so missions and props agree on the ground. */
export const groundAt = terrainHeight;

export const SKY = {
  sun: { x: -0.42, y: 0.62, z: 0.66 },
  sunColor: PALETTE.sun,
};
