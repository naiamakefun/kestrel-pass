// The renderer: a painter's-algorithm 3D pass over a 2D canvas. The ground is a mesh of flat-shaded
// quads, the aircraft is a handful of shaded polygons, the gates are rings of line segments, and the
// sky is a gradient. No images, no WebGL, no network: every pixel is arithmetic.

import { AIRPORT, CAMERA, PALETTE, WORLD, MISSION, FONT, MONO } from './config.js';
import { clamp, smoothstep } from './random.js';
import { aircraftAxes, localToWorld, project, projectDir, distanceTo } from './camera.js';
import { terrainHeight } from './terrain.js';

const TAU = Math.PI * 2;
const FOG_START = 2600;

// ---------------------------------------------------------------- colour helpers

function rgbString(r, g, b) {
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

const fogColor = [185, 203, 217];

function fogged(r, g, b, shade, fog) {
  const f = fog * fog * 0.92;
  return rgbString(
    (r * shade) * (1 - f) + fogColor[0] * f,
    (g * shade) * (1 - f) + fogColor[1] * f,
    (b * shade) * (1 - f) + fogColor[2] * f,
  );
}

// ---------------------------------------------------------------- scene setup

/** The flat painted ground: runway, shoulder, markings, apron. Built once, drawn every frame. */
function buildFlatQuads(field) {
  const quads = [];
  const rw = field.runway;
  const rot = (x, z) => ({ x: rw.x + x, z: rw.z + z });
  const push = (x0, z0, x1, z1, color, shade = 1, lift = 0.12) => {
    const a = rot(x0, z0);
    const b = rot(x1, z0);
    const c = rot(x1, z1);
    const d = rot(x0, z1);
    quads.push({
      pts: [
        { x: a.x, y: rw.y + lift, z: a.z },
        { x: b.x, y: rw.y + lift, z: b.z },
        { x: c.x, y: rw.y + lift, z: c.z },
        { x: d.x, y: rw.y + lift, z: d.z },
      ],
      color,
      r: parseInt(color.slice(1, 3), 16),
      g: parseInt(color.slice(3, 5), 16),
      b: parseInt(color.slice(5, 7), 16),
      shade,
      cx: (a.x + c.x) / 2,
      cz: (a.z + c.z) / 2,
    });
  };

  const halfLen = rw.length / 2;
  const halfW = rw.width / 2;
  // Shoulder, then the asphalt on top of it.
  push(-halfW - 5, -halfLen - 6, halfW + 5, halfLen + 6, '#6f6a5e', 1.02);
  push(-halfW, -halfLen, halfW, halfLen, PALETTE.asphalt, 1.0);

  // Threshold bars: eight of them at each end, the way a real strip is painted.
  for (const end of [-1, 1]) {
    const z0 = end < 0 ? -halfLen + 14 : halfLen - 34;
    const z1 = z0 + 20;
    for (let i = 0; i < 8; i++) {
      const cx = -halfW + 4 + i * ((rw.width - 8) / 8) + (rw.width - 8) / 16;
      push(cx - 0.9, z0, cx + 0.9, z1, PALETTE.runwayPaint, 1.05);
    }
    // Aiming point bars, inboard of the thresholds.
    const az0 = end < 0 ? -halfLen + 150 : halfLen - 170;
    for (const sx of [-1, 1]) {
      push(sx * 4.2 - 1.4, az0, sx * 4.2 + 1.4, az0 + 26, PALETTE.runwayPaint, 1.05);
    }
  }
  // Centreline dashes down the middle.
  for (let z = -halfLen + 40; z < halfLen - 40; z += 46) {
    push(-0.75, z, 0.75, z + 24, PALETTE.runwayPaint, 1.08);
  }
  // Edge lines.
  push(-halfW + 1.2, -halfLen, -halfW + 2.1, halfLen, PALETTE.asphaltEdge, 1.1);
  push(halfW - 2.1, -halfLen, halfW - 1.2, halfLen, PALETTE.asphaltEdge, 1.1);

  // Apron in front of the hangar, and the taxi line that joins it to the strip.
  const ap = field.apron;
  push(ap.x - ap.w / 2, ap.z - ap.d / 2, ap.x + ap.w / 2, ap.z + ap.d / 2, '#6a6a68', 0.98);
  push(-6, -halfLen - 10, 6, ap.z + ap.d / 2, '#6a6a68', 0.98);

  return quads;
}

/** Everything static the renderer needs, built once. */
export function createScene(terrain, field, cloudList) {
  return {
    terrain,
    field,
    flat: buildFlatQuads(field),
    clouds: cloudList,
    smokePhase: 0,
  };
}

// ---------------------------------------------------------------- sky

function drawSky(ctx, cam, w, h, t) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.42, PALETTE.skyMid);
  grad.addColorStop(1, PALETTE.skyHorizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // The horizon sits where a point at the camera's own altitude, 9 km out, projects to.
  const flat = { x: cam.forward.x, y: 0, z: cam.forward.z };
  const l = Math.hypot(flat.x, flat.z) || 1;
  const hz = project(cam, { x: cam.pos.x + (flat.x / l) * 9000, y: cam.pos.y, z: cam.pos.z + (flat.z / l) * 9000 });
  const horizon = hz ? hz.y : h / 2;

  // Haze: a soft band sitting on the horizon, so the ridges fade into the sky rather than into a line.
  const haze = ctx.createLinearGradient(0, horizon - h * 0.24, 0, horizon + h * 0.14);
  haze.addColorStop(0, 'rgba(200,214,226,0)');
  haze.addColorStop(0.72, 'rgba(203,216,227,0.55)');
  haze.addColorStop(1, 'rgba(196,209,220,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - h * 0.3, w, h * 0.5);

  // Sun: a warm glow with a tight core, only when it is in front of the camera.
  const sun = projectDir(cam, { x: -0.42, y: 0.24, z: 0.88 });
  if (sun && sun.x > -w * 0.5 && sun.x < w * 1.5 && sun.y > -h * 0.5 && sun.y < h * 1.2) {
    const r = h * 0.9;
    const glow = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, r);
    glow.addColorStop(0, 'rgba(255,243,214,0.85)');
    glow.addColorStop(0.18, 'rgba(255,236,196,0.34)');
    glow.addColorStop(0.5, 'rgba(255,232,190,0.1)');
    glow.addColorStop(1, 'rgba(255,232,190,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, r, 0, TAU);
    ctx.fill();
  }
  return horizon;
}

// ---------------------------------------------------------------- ground

function drawQuad(ctx, cam, q) {
  const a = project(cam, q.pts[0]);
  const b = project(cam, q.pts[1]);
  const c = project(cam, q.pts[2]);
  const d = project(cam, q.pts[3]);
  if (!a || !b || !c || !d) return;
  const minX = Math.min(a.x, b.x, c.x, d.x);
  const maxX = Math.max(a.x, b.x, c.x, d.x);
  const minY = Math.min(a.y, b.y, c.y, d.y);
  const maxY = Math.max(a.y, b.y, c.y, d.y);
  if (maxX < -40 || minX > cam.width + 40 || maxY < -40 || minY > cam.height + 40) return;

  const dist = (a.z + b.z + c.z + d.z) / 4;
  const fog = clamp((dist - FOG_START) / 5200, 0, 1);
  ctx.fillStyle = fogged(q.r, q.g, q.b, q.shade, fog);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  ctx.fill();
  // A hairline of the same colour closes the seams between neighbouring quads.
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

// ---------------------------------------------------------------- objects

function boxPolygons(b, groundY) {
  const { x, z, w, h, d } = b;
  const y0 = groundY;
  const y1 = groundY + h;
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  const z0 = z - d / 2;
  const z1 = z + d / 2;
  return {
    faces: [
      { pts: [{ x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }], shade: 1.16 },
      { pts: [{ x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x0, y: y1, z: z0 }], shade: 0.82 },
      { pts: [{ x: x1, y: y0, z: z1 }, { x: x0, y: y0, z: z1 }, { x: x0, y: y1, z: z1 }, { x: x1, y: y1, z: z1 }], shade: 1.02 },
      { pts: [{ x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x1, y: y1, z: z0 }], shade: 0.94 },
      { pts: [{ x: x0, y: y0, z: z1 }, { x: x0, y: y0, z: z0 }, { x: x0, y: y1, z: z0 }, { x: x0, y: y1, z: z1 }], shade: 0.7 },
    ],
  };
}

function fillPoly(ctx, cam, pts, color, shade, dist) {
  const p = pts.map((q) => project(cam, q));
  if (p.some((v) => !v)) return;
  const c = color.startsWith('#')
    ? [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)]
    : [128, 128, 128];
  ctx.fillStyle = fogged(c[0], c[1], c[2], shade, clamp((dist - FOG_START) / 5200, 0, 1));
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function drawBuilding(ctx, cam, b) {
  const groundY = terrainHeight(b.x, b.z);
  if (b.kind === 'tank') {
    // A tank is a squat cylinder: a body quad and an ellipse cap read as one at this range.
    const top = project(cam, { x: b.x, y: groundY + b.h, z: b.z });
    const base = project(cam, { x: b.x, y: groundY, z: b.z });
    if (!top || !base) return;
    const r = Math.max(1, (top.k * b.r));
    ctx.fillStyle = '#b6b3a8';
    ctx.beginPath();
    ctx.rect(top.x - r, top.y, r * 2, base.y - top.y);
    ctx.fill();
    ctx.fillStyle = '#d6d3c8';
    ctx.beginPath();
    ctx.ellipse(top.x, top.y, r, r * 0.34, 0, 0, TAU);
    ctx.fill();
    return;
  }
  const { faces } = boxPolygons(b, groundY);
  const dist = distanceTo(cam, { x: b.x, y: groundY, z: b.z });
  for (const f of faces) fillPoly(ctx, cam, f.pts, b.color, f.shade, dist);
  if (b.roof) {
    const g = boxPolygons({ ...b, h: b.h + 0.6 }, groundY);
    fillPoly(ctx, cam, g.faces[0].pts, b.roof, 1.2, dist);
  }
  if (b.kind === 'tower') {
    // A lit cab on top of the tower, so the field reads as an airport from the air.
    const cab = boxPolygons({ ...b, x: b.x, z: b.z, w: b.w + 3, d: b.d + 3, h: 2.6 }, groundY + b.h);
    fillPoly(ctx, cam, cab.faces[0].pts, '#2f6f8f', 1.3, dist);
    fillPoly(ctx, cam, cab.faces[3].pts, '#9fd8ea', 1.25, dist);
  }
}

function drawWindsock(ctx, cam, b, t) {
  const groundY = terrainHeight(b.x, b.z);
  const pole = project(cam, { x: b.x, y: groundY + 9, z: b.z });
  const base = project(cam, { x: b.x, y: groundY, z: b.z });
  if (!pole || !base) return;
  ctx.strokeStyle = '#d8d8d8';
  ctx.lineWidth = Math.max(1, pole.k * 0.22);
  ctx.beginPath();
  ctx.moveTo(base.x, base.y);
  ctx.lineTo(pole.x, pole.y);
  ctx.stroke();
  // The sock streams with the wind and flutters a little.
  const drift = Math.sin(t * 2.4) * 0.12 + 0.35;
  const len = pole.k * 5.2;
  ctx.strokeStyle = '#e0642f';
  ctx.lineWidth = Math.max(1.4, pole.k * 0.75);
  ctx.beginPath();
  ctx.moveTo(pole.x, pole.y);
  ctx.lineTo(pole.x + len * Math.cos(drift), pole.y + len * Math.sin(drift) * 0.5);
  ctx.stroke();
  ctx.strokeStyle = '#f2f2f2';
  ctx.lineWidth = Math.max(0.8, pole.k * 0.3);
  ctx.beginPath();
  ctx.moveTo(pole.x + len * 0.35 * Math.cos(drift), pole.y + len * 0.35 * Math.sin(drift) * 0.5);
  ctx.lineTo(pole.x + len * 0.55 * Math.cos(drift), pole.y + len * 0.55 * Math.sin(drift) * 0.5);
  ctx.stroke();
}

/** Runway edge lights: small warm dots every sixty metres, brighter as the light fails. */
function drawRunwayLights(ctx, cam, field) {
  const rw = field.runway;
  const halfLen = rw.length / 2;
  const halfW = rw.width / 2;
  for (let z = -halfLen; z <= halfLen; z += 60) {
    for (const sx of [-1, 1]) {
      const p = project(cam, { x: rw.x + sx * (halfW + 2.6), y: rw.y + 0.7, z: rw.z + z });
      if (!p) continue;
      const r = clamp(p.k * 0.9, 0.6, 5);
      ctx.fillStyle = 'rgba(255,236,190,0.95)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,214,120,0.22)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 3.4, 0, TAU);
      ctx.fill();
    }
  }
}

function drawRing(ctx, cam, stage, index, state, t, active) {
  const center = { x: stage.x, y: stage.y, z: stage.z };
  const dist = distanceTo(cam, center);
  if (dist > 4200) return;
  // The ring faces the pilot: its normal is the horizontal direction from the ring to the camera.
  let nx = cam.pos.x - center.x;
  let nz = cam.pos.z - center.z;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  const rx = -nz;
  const rz = nx;
  const R = MISSION.ringRadius;
  const segs = 36;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const wx = center.x + rx * Math.cos(a) * R;
    const wz = center.z + rz * Math.cos(a) * R;
    const wy = center.y + Math.sin(a) * R;
    const p = project(cam, { x: wx, y: wy, z: wz });
    if (!p) {
      pts.push(null);
      continue;
    }
    pts.push(p);
  }
  const base = stage.done ? PALETTE.ringDone : active ? PALETTE.ring : PALETTE.ringWarn;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // A wide, dim halo under a thin bright core: the gate reads from a long way out.
  for (const pass of [
    { width: 13, alpha: 0.16 },
    { width: 6.5, alpha: 0.4 },
    { width: 2.4, alpha: 0.95 },
  ]) {
    ctx.strokeStyle = base;
    ctx.globalAlpha = pass.alpha;
    ctx.lineWidth = Math.max(1, pass.width * clamp(60 / Math.max(dist, 60), 0.35, 2.2));
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (!p) {
        started = false;
        continue;
      }
      if (!started) {
        ctx.moveTo(p.x, p.y);
        started = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // The gate's number hangs above it.
  const label = project(cam, { x: center.x, y: center.y + R + 26, z: center.z });
  if (label && label.z < 2600) {
    const size = clamp(label.k * 13, 9, 30);
    ctx.font = `600 ${size}px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,14,18,0.5)';
    ctx.fillText(`G${index + 1}`, label.x + 1, label.y + 1);
    ctx.fillStyle = base;
    ctx.fillText(`G${index + 1}`, label.x, label.y);
  }
}

function drawDropZone(ctx, cam, stage, done, t) {
  const gy = terrainHeight(stage.x, stage.z);
  const dist = distanceTo(cam, { x: stage.x, y: gy, z: stage.z });
  if (dist > 4000) return;
  const R = stage.radius;
  const segs = 30;
  ctx.strokeStyle = done ? PALETTE.ringDone : '#f08a4b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const p = project(cam, { x: stage.x + Math.cos(a) * R, y: gy + 1.6, z: stage.z + Math.sin(a) * R });
    if (!p) {
      started = false;
      continue;
    }
    if (!started) {
      ctx.moveTo(p.x, p.y);
      started = true;
    } else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  // Cross hairs through the marker, and a smoke column that tells the wind's story.
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const a = project(cam, { x: stage.x - dx * R * 1.4, y: gy + 1.6, z: stage.z - dz * R * 1.4 });
    const b = project(cam, { x: stage.x + dx * R * 1.4, y: gy + 1.6, z: stage.z + dz * R * 1.4 });
    if (a && b) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 7; i++) {
    const lift = i * 34;
    const drift = lift * 0.5;
    const p = project(cam, { x: stage.x + drift, y: gy + 6 + lift, z: stage.z + drift * 0.4 });
    if (!p) continue;
    const r = clamp(p.k * (10 + i * 4), 2, 90);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    const a = 0.5 - i * 0.055;
    g.addColorStop(0, `rgba(232,228,220,${a})`);
    g.addColorStop(1, 'rgba(232,228,220,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
  }
}

function drawTree(ctx, cam, tree, fog) {
  const p = project(cam, { x: tree.x, y: tree.y + tree.size * 0.5, z: tree.z });
  if (!p) return;
  if (p.z > 2600) return;
  const hgt = p.k * tree.size;
  const wid = hgt * 0.46;
  if (hgt < 1.2) return;
  const dark = tree.tone > 0.5 ? '#2f4a2b' : '#26402a';
  const light = tree.tone > 0.5 ? '#4b6d3c' : '#3d5c37';
  const c = fogged(
    parseInt(dark.slice(1, 3), 16),
    parseInt(dark.slice(3, 5), 16),
    parseInt(dark.slice(5, 7), 16),
    1,
    clamp((p.z - FOG_START) / 5200, 0, 1),
  );
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(p.x, p.y - hgt * 0.62);
  ctx.lineTo(p.x + wid * 0.5, p.y + hgt * 0.38);
  ctx.lineTo(p.x - wid * 0.5, p.y + hgt * 0.38);
  ctx.closePath();
  ctx.fill();
  if (hgt > 9) {
    ctx.fillStyle = fogged(
      parseInt(light.slice(1, 3), 16),
      parseInt(light.slice(3, 5), 16),
      parseInt(light.slice(5, 7), 16),
      1,
      clamp((p.z - FOG_START) / 5200, 0, 1),
    );
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - hgt * 0.62);
    ctx.lineTo(p.x + wid * 0.18, p.y - hgt * 0.1);
    ctx.lineTo(p.x - wid * 0.05, p.y - hgt * 0.05);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCloud(ctx, cam, cloud) {
  const p = project(cam, cloud);
  if (!p) return;
  if (p.z > 9000) return;
  const r = clamp(p.k * cloud.r, 2, 520);
  if (p.x < -r * 2 || p.x > cam.width + r * 2) return;
  for (let i = 0; i < cloud.puffs; i++) {
    const a = (i / cloud.puffs) * TAU + cloud.tone * 3;
    const off = cloud.r * 0.55;
    const q = project(cam, { x: cloud.x + Math.cos(a) * off, y: cloud.y + Math.sin(a * 1.7) * off * 0.2, z: cloud.z + Math.sin(a) * off });
    if (!q) continue;
    const rr = r * (0.72 + ((i * 37) % 10) / 40);
    const g = ctx.createRadialGradient(q.x, q.y - rr * 0.2, rr * 0.1, q.x, q.y, rr);
    const warm = 0.86 + cloud.tone * 0.1;
    g.addColorStop(0, `rgba(${Math.round(250 * warm)},${Math.round(250 * warm)},${Math.round(252 * warm)},0.92)`);
    g.addColorStop(0.62, `rgba(${Math.round(226 * warm)},${Math.round(232 * warm)},${Math.round(240 * warm)},0.5)`);
    g.addColorStop(1, 'rgba(210,220,232,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(q.x, q.y, rr, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- the aircraft

const FUSE = [
  // z from tail to nose, half-width, half-height, centre height
  { z: -3.7, w: 0.06, h: 0.06, y: 0.16 },
  { z: -3.0, w: 0.3, h: 0.42, y: 0.18 },
  { z: -1.4, w: 0.52, h: 0.72, y: 0.12 },
  { z: 0.8, w: 0.6, h: 0.82, y: 0.02 },
  { z: 2.5, w: 0.48, h: 0.7, y: -0.06 },
  { z: 3.6, w: 0.34, h: 0.5, y: -0.12 },
  { z: 4.15, w: 0.06, h: 0.12, y: -0.14 },
];

function aircraftModel(state) {
  const s = state;
  const axis = aircraftAxes(s);
  const P = (lx, ly, lz) => localToWorld(s, axis, lx, ly, lz);
  const polys = [];

  // Fuselage: four strips down each side, shaded by which way they face.
  const sides = [
    { key: 'top', sign: 1, shade: 1.1 },
    { key: 'sideR', sign: 1, shade: 0.9 },
    { key: 'sideL', sign: -1, shade: 0.78 },
    { key: 'bottom', sign: -1, shade: 0.6 },
  ];
  for (let i = 0; i < FUSE.length - 1; i++) {
    const a = FUSE[i];
    const b = FUSE[i + 1];
    polys.push({
      pts: [P(-a.w, a.y + a.h, a.z), P(a.w, a.y + a.h, a.z), P(b.w, b.y + b.h, b.z), P(-b.w, b.y + b.h, b.z)],
      color: '#dfe3e6',
      shade: 1.12,
      z: a.z,
    });
    polys.push({
      pts: [P(a.w, a.y + a.h, a.z), P(a.w, a.y - a.h, a.z), P(b.w, b.y - b.h, b.z), P(b.w, b.y + b.h, b.z)],
      color: '#c3c9ce',
      shade: 0.92,
      z: a.z,
    });
    polys.push({
      pts: [P(-a.w, a.y - a.h, a.z), P(-a.w, a.y + a.h, a.z), P(-b.w, b.y + b.h, b.z), P(-b.w, b.y - b.h, b.z)],
      color: '#c3c9ce',
      shade: 0.72,
      z: a.z,
    });
    polys.push({
      pts: [P(-a.w, a.y - a.h, a.z), P(a.w, a.y - a.h, a.z), P(b.w, b.y - b.h, b.z), P(-b.w, b.y - b.h, b.z)],
      color: '#a8b0b6',
      shade: 0.62,
      z: a.z,
    });
  }

  // Wing: a tapered panel either side, with the dihedral that makes the chase view read as a plane.
  const span = 5.6;
  const dih = 0.34;
  const wing = (sign) => ({
    pts: [
      P(sign * 0.6, 0.62, 0.9),
      P(sign * span, 0.62 + dih, 0.28),
      P(sign * span, 0.62 + dih, -0.62),
      P(sign * 0.6, 0.62, -0.95),
    ],
    color: '#e6eaec',
    shade: sign > 0 ? 1.06 : 0.9,
    z: 0.2,
  });
  polys.push(wing(1), wing(-1));

  // Tailplane and fin.
  polys.push({
    pts: [P(-0.1, 0.2, -3.35), P(2.1, 0.24, -3.5), P(2.1, 0.24, -3.95), P(-0.1, 0.2, -3.8)],
    color: '#e0e4e7',
    shade: 1.0,
    z: -3.5,
  });
  polys.push({
    pts: [P(0.1, 0.2, -3.35), P(-2.1, 0.24, -3.5), P(-2.1, 0.24, -3.95), P(0.1, 0.2, -3.8)],
    color: '#d5dade',
    shade: 0.86,
    z: -3.5,
  });
  polys.push({
    pts: [P(0, 0.4, -3.0), P(0, 1.9, -3.62), P(0, 1.86, -3.98), P(0, 0.4, -3.9)],
    color: '#e8ecee',
    shade: 1.04,
    z: -3.6,
  });

  // Gear legs, when they are down.
  if (s.gear > 0.05) {
    const drop = s.gear;
    polys.push({
      pts: [P(-0.34, -0.7, 1.5), P(-0.24, -0.7, 1.5), P(-0.24, -0.7 - 0.9 * drop, 1.5), P(-0.34, -0.7 - 0.9 * drop, 1.5)],
      color: '#4a4f55',
      shade: 0.9,
      z: 1.5,
    });
    polys.push({
      pts: [P(0.34, -0.7, 1.5), P(0.24, -0.7, 1.5), P(0.24, -0.7 - 0.9 * drop, 1.5), P(0.34, -0.7 - 0.9 * drop, 1.5)],
      color: '#4a4f55',
      shade: 0.9,
      z: 1.5,
    });
    polys.push({
      pts: [P(-0.3, -0.68, 3.2), P(0.3, -0.68, 3.2), P(0.22, -0.68 - 0.8 * drop, 3.2), P(-0.22, -0.68 - 0.8 * drop, 3.2)],
      color: '#4a4f55',
      shade: 0.8,
      z: 3.2,
    });
  }

  return polys.sort((a, b) => a.z - b.z);
}

function drawAircraft(ctx, cam, state, t, mode) {
  if (mode === 'cockpit') {
    // In the cockpit you see the nose and the wings, not the whole aircraft.
    const axis = aircraftAxes(state);
    const nose = localToWorld(state, axis, 0, -0.12, 4.1);
    const p = project(cam, nose);
    if (p) {
      const r = clamp(p.k * 0.5, 1, 60);
      ctx.fillStyle = '#d8dde0';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + r * 0.3, r * 1.5, r * 0.9, 0, 0, TAU);
      ctx.fill();
    }
    return;
  }
  const polys = aircraftModel(state);
  const dist = CAMERA.chaseBack;
  for (const poly of polys) {
    fillPoly(ctx, cam, poly.pts, poly.color, poly.shade, dist);
  }

  // Propeller: a translucent disc with two blades caught at an angle.
  const axis = aircraftAxes(state);
  const hub = localToWorld(state, axis, 0, -0.14, 4.2);
  const ph = project(cam, hub);
  if (ph) {
    const r = ph.k * 1.25;
    const spin = (t * 42) % TAU;
    ctx.fillStyle = 'rgba(240,246,250,0.14)';
    ctx.beginPath();
    ctx.arc(ph.x, ph.y, r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(24,28,32,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (let i = 0; i < 2; i++) {
      const a = spin + i * Math.PI;
      ctx.beginPath();
      ctx.moveTo(ph.x, ph.y);
      ctx.lineTo(ph.x + Math.cos(a) * r * 0.96, ph.y + Math.sin(a) * r * 0.96);
      ctx.stroke();
    }
  }

  // Navigation lights: red to port, green to starboard, with a white strobe on the tail.
  const blink = Math.sin(t * 3.4) > 0.2;
  const wingtip = (sign) => project(cam, localToWorld(state, axis, sign * 5.6, 0.96, 0.0));
  const left = wingtip(-1);
  const right = wingtip(1);
  if (left) {
    ctx.fillStyle = blink ? '#ff5a4a' : 'rgba(255,90,74,0.35)';
    ctx.beginPath();
    ctx.arc(left.x, left.y, 2.2, 0, TAU);
    ctx.fill();
  }
  if (right) {
    ctx.fillStyle = blink ? '#5aff9a' : 'rgba(90,255,154,0.35)';
    ctx.beginPath();
    ctx.arc(right.x, right.y, 2.2, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- cockpit

/** The view from the seat: canopy bow above, pillars either side, glareshield below. */
function drawCockpitFrame(ctx, w, h, state, t) {
  ctx.save();
  ctx.fillStyle = '#14181d';
  // Glareshield.
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h - 0.16 * h);
  ctx.quadraticCurveTo(w * 0.5, h - 0.235 * h, w, h - 0.16 * h);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  // The two pillars, leaning in with the bank.
  const lean = Math.sin(state.roll) * w * 0.02;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    const x0 = side < 0 ? 0 : w;
    const x1 = side < 0 ? w * 0.19 : w * 0.81;
    ctx.moveTo(x0, h);
    ctx.lineTo(x1 + lean, h - 0.14 * h);
    ctx.lineTo(x1 * 0.62 + lean, 0);
    ctx.lineTo(x0, 0);
    ctx.closePath();
    ctx.fill();
  }
  // Canopy bow across the top.
  ctx.beginPath();
  ctx.moveTo(w * 0.14, 0);
  ctx.quadraticCurveTo(w * 0.5, h * 0.12, w * 0.86, 0);
  ctx.lineTo(w * 0.86, -h * 0.05);
  ctx.lineTo(w * 0.14, -h * 0.05);
  ctx.closePath();
  ctx.fill();
  // A hint of the panel's warm interior light under the shield.
  const glow = ctx.createLinearGradient(0, h - 0.16 * h, 0, h);
  glow.addColorStop(0, 'rgba(255,196,120,0.10)');
  glow.addColorStop(1, 'rgba(255,196,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, h - 0.16 * h, w, 0.16 * h);
  ctx.restore();
}

// ---------------------------------------------------------------- the frame

export function renderFrame(ctx, scene, view) {
  const { state, run, mode, t, width, height } = view;
  const cam = view.cam;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);

  drawSky(ctx, cam, width, height, t);

  // Ground: the mesh and the painted airfield in one list, sorted back to front.
  const quads = [];
  for (const cell of scene.terrain.cells) {
    const dx = cell.cx - cam.pos.x;
    const dz = cell.cz - cam.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 5000 * 5000) continue;
    quads.push({ cell, d: d2 });
  }
  for (const q of scene.flat) {
    const dx = q.cx - cam.pos.x;
    const dz = q.cz - cam.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 5000 * 5000) continue;
    quads.push({ cell: q, d: d2, flat: true });
  }
  quads.sort((a, b) => b.d - a.d);
  for (const item of quads) {
    const q = item.flat ? item.cell : item.cell;
    if (item.flat) {
      drawQuad(ctx, cam, q);
    } else {
      drawQuad(ctx, cam, {
        pts: [
          { x: q.x0, y: q.y00, z: q.z0 },
          { x: q.x1, y: q.y10, z: q.z0 },
          { x: q.x1, y: q.y11, z: q.z1 },
          { x: q.x0, y: q.y01, z: q.z1 },
        ],
        r: q.r, g: q.g, b: q.b, shade: q.shade, cx: q.cx, cz: q.cz,
      });
    }
  }

  drawRunwayLights(ctx, cam, scene.field);

  // Everything standing up, sorted by distance from the camera.
  const objects = [];
  for (const b of scene.field.buildings) {
    objects.push({ d: distanceTo(cam, { x: b.x, y: 0, z: b.z }), draw: () => (b.kind === 'windsock' ? drawWindsock(ctx, cam, b, t) : drawBuilding(ctx, cam, b)) });
  }
  for (const tree of scene.terrain.trees) {
    const d = distanceTo(cam, { x: tree.x, y: tree.y, z: tree.z });
    if (d < 2400) objects.push({ d, draw: () => drawTree(ctx, cam, tree) });
  }
  for (const cloud of scene.clouds) {
    objects.push({ d: distanceTo(cam, cloud), draw: () => drawCloud(ctx, cam, cloud) });
  }
  for (let i = 0; i < run.stages.length; i++) {
    const stage = run.stages[i];
    if (stage.kind === 'ring') {
      objects.push({
        d: distanceTo(cam, { x: stage.x, y: stage.y, z: stage.z }),
        draw: () => drawRing(ctx, cam, stage, i, state, t, i === run.index),
      });
    } else if (stage.kind === 'drop') {
      objects.push({
        d: distanceTo(cam, { x: stage.x, y: stage.y, z: stage.z }),
        draw: () => drawDropZone(ctx, cam, stage, stage.done, t),
      });
    }
  }
  objects.sort((a, b) => b.d - a.d);
  for (const o of objects) o.draw();

  drawAircraft(ctx, cam, state, t, mode);
  if (mode === 'cockpit') drawCockpitFrame(ctx, cam.width, cam.height, state, t);

  return cam;
}

export { PALETTE, FONT, MONO, AIRPORT, WORLD };
