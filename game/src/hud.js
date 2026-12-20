// The cockpit furniture: the two tapes, the compass ribbon, the six instruments on the glareshield,
// the gate pointer and the cards at either end of a sortie. It is all canvas drawing, laid out from
// the canvas size, so the same code reads on a laptop and on a wide desktop window.

import { PALETTE, FONT, MONO, AIRCRAFT, MISSION, AIRPORT, CONTROLS, BEST_KEY } from './config.js';
import { clamp } from './random.js';
import { project } from './camera.js';
import { dist3, currentStage, targetOf } from './missions.js';

const TAU = Math.PI * 2;
const KT = 1.94384;   // metres a second to knots
const FT = 3.28084;   // metres to feet

function panel(ctx, x, y, w, h, alpha = 0.9) {
  ctx.fillStyle = `rgba(16,19,24,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,140,160,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,175,195,0.16)';
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 1.5);
  ctx.lineTo(x + w - 8, y + 1.5);
  ctx.stroke();
}

function label(ctx, text, x, y, size = 10, color = PALETTE.muted, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

function digits(ctx, text, x, y, size = 18, color = PALETTE.text, align = 'center') {
  ctx.font = `600 ${size}px ${MONO}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------- tapes

function airspeedTape(ctx, x, y0, y1, speed, w) {
  const h = y1 - y0;
  const mid = (y0 + y1) / 2;
  const kt = speed * KT;
  const pxPerKt = h / 110;
  panel(ctx, x, y0, w, h, 0.82);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 1, y0 + 1, w - 2, h - 2);
  ctx.clip();
  label(ctx, 'IAS KT', x + 6, y0 + 14, 9);
  for (let v = 0; v <= 220; v += 5) {
    const py = mid - (v - kt) * pxPerKt;
    if (py < y0 + 18 || py > y1 - 6) continue;
    const major = v % 20 === 0;
    ctx.strokeStyle = major ? 'rgba(225,235,245,0.85)' : 'rgba(180,196,210,0.45)';
    ctx.lineWidth = major ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 16 : 9), py);
    ctx.lineTo(x + w - 3, py);
    ctx.stroke();
    if (major) digits(ctx, String(v), x + 6, py + 4, 11, PALETTE.text, 'left');
  }
  // Stall band at the bottom of the scale.
  const stallPy = mid - (AIRCRAFT.minSpeed * KT - kt) * pxPerKt;
  ctx.fillStyle = 'rgba(224,85,75,0.5)';
  ctx.fillRect(x + w - 5, Math.min(stallPy, y1), 3, Math.max(0, y1 - stallPy));
  ctx.restore();
  // The readout box sits on the tape's centre line.
  ctx.fillStyle = 'rgba(10,13,17,0.95)';
  ctx.beginPath();
  ctx.roundRect(x - 2, mid - 13, w + 6, 26, 3);
  ctx.fill();
  ctx.strokeStyle = PALETTE.accent;
  ctx.lineWidth = 1;
  ctx.stroke();
  digits(ctx, String(Math.round(kt)), x + w / 2, mid + 6, 17, PALETTE.accent);
}

function altitudeTape(ctx, x, y0, y1, state, w) {
  const h = y1 - y0;
  const mid = (y0 + y1) / 2;
  const ft = state.y * FT;
  const pxPerFt = h / 3600;
  panel(ctx, x, y0, w, h, 0.82);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 1, y0 + 1, w - 2, h - 2);
  ctx.clip();
  label(ctx, 'ALT FT', x + 6, y0 + 14, 9);
  for (let v = -1000; v <= 12000; v += 100) {
    const py = mid - (v - ft) * pxPerFt;
    if (py < y0 + 18 || py > y1 - 6) continue;
    const major = v % 500 === 0;
    ctx.strokeStyle = major ? 'rgba(225,235,245,0.85)' : 'rgba(180,196,210,0.4)';
    ctx.lineWidth = major ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(x + 3, py);
    ctx.lineTo(x + (major ? 15 : 9), py);
    ctx.stroke();
    if (major) digits(ctx, String(v), x + w - 5, py + 4, 10, PALETTE.text, 'right');
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(10,13,17,0.95)';
  ctx.beginPath();
  ctx.roundRect(x - 4, mid - 13, w + 6, 26, 3);
  ctx.fill();
  ctx.strokeStyle = PALETTE.accent;
  ctx.lineWidth = 1;
  ctx.stroke();
  digits(ctx, String(Math.round(ft)), x + w / 2 - 1, mid + 6, 17, PALETTE.accent);

  // Vertical speed, under the altitude box.
  const vs = Math.round(state.vspd * 196.85 / 10) * 10;
  const vsy = y1 + 16;
  panel(ctx, x - 4, vsy, w + 6, 26, 0.85);
  label(ctx, 'V/S', x + 1, vsy + 17, 8);
  digits(ctx, `${vs > 0 ? '+' : ''}${vs}`, x + w / 2 + 2, vsy + 18, 12, vs > 0 ? PALETTE.good : vs < -600 ? PALETTE.warn : PALETTE.text);
}

// ---------------------------------------------------------------- compass

function compassRibbon(ctx, cx, y, w, headingDeg, targetBearing, wind) {
  const h = 26;
  panel(ctx, cx - w / 2, y, w, h, 0.8);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - w / 2 + 2, y + 1, w - 4, h - 2);
  ctx.clip();
  const pxPerDeg = w / 120;
  for (let d = -80; d <= 80; d += 5) {
    let deg = Math.round(headingDeg / 5) * 5 + d;
    const py = cx + (deg - headingDeg) * pxPerDeg;
    if (py < cx - w / 2 || py > cx + w / 2) continue;
    const shown = ((deg % 360) + 360) % 360;
    const major = shown % 30 === 0;
    ctx.strokeStyle = major ? 'rgba(230,240,248,0.9)' : 'rgba(180,196,210,0.45)';
    ctx.lineWidth = major ? 1.4 : 1;
    ctx.beginPath();
    ctx.moveTo(py, y + h - 3);
    ctx.lineTo(py, y + h - (major ? 12 : 7));
    ctx.stroke();
    if (major) {
      const names = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
      digits(ctx, names[shown] ?? String(shown / 10 | 0).padStart(2, '0'), py, y + 12, 10, names[shown] ? PALETTE.warn : PALETTE.text);
    }
  }
  // The gate's bearing, as a bug on the ribbon.
  if (targetBearing !== null) {
    let delta = ((targetBearing - headingDeg + 540) % 360) - 180;
    const py = clamp(cx + delta * pxPerDeg, cx - w / 2 + 6, cx + w / 2 - 6);
    ctx.fillStyle = PALETTE.ring;
    ctx.beginPath();
    ctx.moveTo(py, y + h - 14);
    ctx.lineTo(py - 5, y + h - 6);
    ctx.lineTo(py + 5, y + h - 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  // Heading readout in the middle of the ribbon.
  ctx.fillStyle = 'rgba(10,13,17,0.95)';
  ctx.beginPath();
  ctx.roundRect(cx - 26, y - 1, 52, 16, 3);
  ctx.fill();
  digits(ctx, String(Math.round((headingDeg + 360) % 360)).padStart(3, '0'), cx, y + 12, 13, PALETTE.accent);
}

// ---------------------------------------------------------------- gauges

function bezel(ctx, cx, cy, r, color = 'rgba(150,175,195,0.35)') {
  const g = ctx.createRadialGradient(cx, cy - r * 0.4, r * 0.2, cx, cy, r);
  g.addColorStop(0, '#2a3038');
  g.addColorStop(1, '#14171c');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function attitudeGauge(ctx, cx, cy, r, pitch, roll) {
  bezel(ctx, cx, cy, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2, 0, TAU);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll);
  const off = clamp(pitch * r * 1.6, -r, r);
  // Sky above, ground below, split on the true horizon.
  ctx.fillStyle = '#3f7fb8';
  ctx.fillRect(-r * 2, -r * 2 + off, r * 4, r * 2);
  ctx.fillStyle = '#6b5334';
  ctx.fillRect(-r * 2, off, r * 4, r * 2);
  ctx.strokeStyle = '#f4f7fa';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-r, off);
  ctx.lineTo(r, off);
  ctx.stroke();
  // Pitch ladder.
  ctx.strokeStyle = 'rgba(244,247,250,0.6)';
  ctx.lineWidth = 1;
  for (const d of [-15, -10, -5, 5, 10, 15]) {
    const py = off + d * r * 0.055;
    const len = d % 10 === 0 ? r * 0.5 : r * 0.3;
    ctx.beginPath();
    ctx.moveTo(-len, py);
    ctx.lineTo(len, py);
    ctx.stroke();
  }
  ctx.restore();
  // The aircraft: fixed wings over the dial.
  ctx.strokeStyle = '#f6c453';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy);
  ctx.lineTo(cx - r * 0.18, cy);
  ctx.lineTo(cx - r * 0.1, cy + r * 0.12);
  ctx.moveTo(cx + r * 0.55, cy);
  ctx.lineTo(cx + r * 0.18, cy);
  ctx.lineTo(cx + r * 0.1, cy + r * 0.12);
  ctx.stroke();
  ctx.fillStyle = '#f6c453';
  ctx.beginPath();
  ctx.arc(cx, cy, 1.8, 0, TAU);
  ctx.fill();
}

function needleGauge(ctx, cx, cy, r, value, min, max, text, unit, color = PALETTE.accent, ticks = 8) {
  bezel(ctx, cx, cy, r);
  const a0 = Math.PI * 0.75;
  const a1 = Math.PI * 2.25;
  ctx.strokeStyle = 'rgba(200,214,226,0.6)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i <= ticks; i++) {
    const a = a0 + ((a1 - a0) * i) / ticks;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
    ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
    ctx.stroke();
  }
  const t = clamp((value - min) / (max - min), 0, 1);
  const a = a0 + (a1 - a0) * t;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
  ctx.stroke();
  ctx.fillStyle = '#2a3038';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.6, 0, TAU);
  ctx.fill();
  digits(ctx, text, cx, cy + r * 0.52, Math.max(9, r * 0.36), PALETTE.text);
  label(ctx, unit, cx, cy + r * 0.86, Math.max(7, r * 0.26), PALETTE.muted, 'center');
}

// ---------------------------------------------------------------- the panel

export function drawHud(ctx, view) {
  const { state, run, t, width: w, height: h } = view;
  const mission = run.mission;
  const headingDeg = ((state.yaw * 180) / Math.PI + 360) % 360;
  const target = targetOf(run);
  const targetBearing = (Math.atan2(target.x - state.x, target.z - state.z) * 180) / Math.PI;

  // Top strip: sortie name, compass, score and clock.
  const stripH = 30;
  panel(ctx, 8, 6, w - 16, stripH, 0.72);
  label(ctx, `KESTREL PASS · ${mission.name.toUpperCase()}`, 18, 25, 11, PALETTE.text, 'left', 700);
  label(ctx, mission.tag, 18 + 210, 25, 10, PALETTE.muted);
  compassRibbon(ctx, w / 2, 9, Math.min(360, w * 0.32), headingDeg, targetBearing, run.mission.wind);

  const elapsed = Math.max(0, t - run.startedAt);
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
  digits(ctx, `${mm}:${ss}`, w - 132, 26, 15, PALETTE.text);
  label(ctx, 'SCORE', w - 200, 25, 9);
  digits(ctx, String(run.score), w - 200, 26, 13, PALETTE.accent, 'left');
  label(ctx, 'PAR', w - 92, 12, 8);

  // Tapes on both edges.
  const tapeTop = 46;
  const tapeBottom = h - 132;
  airspeedTape(ctx, 10, tapeTop, tapeBottom, state.speed, 74);
  altitudeTape(ctx, w - 84, tapeTop, tapeBottom, state, 74);

  // The gate pointer: an arrow around the sight that shows where the next gate is.
  const cam = view.cam;
  const tp = project(cam, target);
  const cx = w / 2;
  const cy = h * 0.46;
  const d = dist3(state, target);
  const active = currentStage(run);
  const kindText = !active ? 'runway' : active.kind === 'ring' ? 'gate' : active.kind === 'drop' ? 'marker' : 'runway';
  if (tp && tp.z > 6 && tp.x > 60 && tp.x < w - 60 && tp.y > 60 && tp.y < h - 150) {
    // In view: a bracket around the gate itself.
    const r = clamp(tp.k * MISSION.ringRadius, 8, 260);
    ctx.strokeStyle = active && active.done ? PALETTE.ringDone : PALETTE.ring;
    ctx.lineWidth = 1.6;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(tp.x + sx * r, tp.y + sy * r - sy * r * 0.28);
      ctx.lineTo(tp.x + sx * r, tp.y + sy * r);
      ctx.lineTo(tp.x + sx * r - sx * r * 0.28, tp.y + sy * r);
      ctx.stroke();
    }
    digits(ctx, `${Math.round(d)} m`, tp.x, tp.y - r - 8, 12, PALETTE.ring);
  } else {
    // Out of view: a chevron on the rim of the screen pointing the way.
    let ang = Math.atan2(-(target.y - state.y), Math.hypot(target.x - state.x, target.z - state.z));
    let rel = Math.atan2(target.x - state.x, target.z - state.z) - state.yaw;
    rel = ((rel + Math.PI * 3) % TAU) - Math.PI;
    ang = clamp(rel, -Math.PI, Math.PI) - Math.PI / 2;
    const px = cx + Math.cos(ang) * Math.min(w * 0.34, 320);
    const py = cy + Math.sin(ang) * Math.min(h * 0.3, 150);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = PALETTE.ring;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(8, 6);
    ctx.lineTo(0, 2);
    ctx.lineTo(-8, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    digits(ctx, `${Math.round(d)} m`, px, py + 24, 11, PALETTE.ring);
  }

  // Objective card, right side under the tape.
  const cardW = 200;
  const cardX = w - cardW - 10;
  const cardY = 46 + 8;
  panel(ctx, cardX, cardY, cardW, 22 + run.stages.length * 15, 0.7);
  label(ctx, `${kindText.toUpperCase()} · ${Math.round(d)} M`, cardX + 8, cardY + 15, 10, PALETTE.ring);
  for (let i = 0; i < run.stages.length; i++) {
    const s = run.stages[i];
    const y = cardY + 30 + i * 15;
    const mark = s.done ? '✓' : i === run.index ? '▸' : '·';
    const name = s.kind === 'ring' ? `Gate ${i + 1}` : s.kind === 'drop' ? 'Cargo' : 'Land';
    label(ctx, `${mark} ${name}`, cardX + 8, y, 10, s.done ? PALETTE.good : i === run.index ? PALETTE.text : PALETTE.muted);
    if (s.result?.points) digits(ctx, `+${s.result.points}`, cardX + cardW - 8, y, 10, PALETTE.muted, 'right');
  }

  // The glareshield: throttle, fuel, the six instruments, the lamps.
  const pw = Math.min(700, w - 200);
  const ph = 92;
  const px = (w - pw) / 2;
  const py = h - ph - 8;
  panel(ctx, px, py, pw, ph, 0.9);

  // Throttle and fuel bars down the left of the panel.
  const barX = px + 14;
  const barTop = py + 14;
  const barH = ph - 34;
  label(ctx, 'THR', barX, barTop - 3, 8, PALETTE.muted, 'center');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(barX - 5, barTop, 10, barH);
  ctx.fillStyle = PALETTE.good;
  ctx.fillRect(barX - 5, barTop + barH * (1 - state.throttle), 10, barH * state.throttle);
  ctx.strokeStyle = 'rgba(200,214,226,0.4)';
  ctx.strokeRect(barX - 5, barTop, 10, barH);
  digits(ctx, `${Math.round(state.throttle * 100)}`, barX, barTop + barH + 12, 10, PALETTE.text);

  const fuelX = barX + 26;
  const fuelFrac = state.fuel / AIRCRAFT.fuelCapacity;
  label(ctx, 'FUEL', fuelX, barTop - 3, 8, PALETTE.muted, 'center');
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(fuelX - 5, barTop, 10, barH);
  ctx.fillStyle = fuelFrac < 0.2 ? PALETTE.danger : PALETTE.accent;
  ctx.fillRect(fuelX - 5, barTop + barH * (1 - fuelFrac), 10, barH * fuelFrac);
  ctx.strokeStyle = 'rgba(200,214,226,0.4)';
  ctx.strokeRect(fuelX - 5, barTop, 10, barH);
  digits(ctx, `${Math.round(state.fuel)}`, fuelX, barTop + barH + 12, 10, PALETTE.text);

  // Instruments.
  const gy = py + ph / 2 + 2;
  const gr = 27;
  const gx0 = px + 96;
  attitudeGauge(ctx, gx0, gy, gr, state.pitch, state.roll);
  label(ctx, 'ADI', gx0, py + ph - 5, 8, PALETTE.muted, 'center');
  needleGauge(ctx, gx0 + 68, gy, gr, state.speed * KT, 0, 200, String(Math.round(state.speed * KT)), 'KTS', PALETTE.accent);
  label(ctx, 'IAS', gx0 + 68, py + ph - 5, 8, PALETTE.muted, 'center');
  needleGauge(ctx, gx0 + 136, gy, gr, state.throttle, 0, 1, String(Math.round(600 + state.throttle * 2200)), 'RPM', PALETTE.good);
  label(ctx, 'RPM', gx0 + 136, py + ph - 5, 8, PALETTE.muted, 'center');
  needleGauge(ctx, gx0 + 204, gy, gr, state.y * FT, 0, 12000, String(Math.round((state.y * FT) / 100)), 'HUNDREDS', PALETTE.accent);
  label(ctx, 'ALT', gx0 + 204, py + ph - 5, 8, PALETTE.muted, 'center');
  needleGauge(ctx, gx0 + 272, gy, gr, state.fuel, 0, AIRCRAFT.fuelCapacity, String(Math.round(state.fuel)), 'LITRES', fuelFrac < 0.2 ? PALETTE.danger : PALETTE.accent);
  label(ctx, 'FUEL', gx0 + 272, py + ph - 5, 8, PALETTE.muted, 'center');

  // Lamps: gear, flaps, brake, damage.
  const lampX = gx0 + 340;
  const lamps = [
    ['GEAR', state.gear > 0.9, state.gear > 0.05 && state.gear < 0.9 ? PALETTE.warn : PALETTE.good],
    ['FLAP', state.flaps > 0.5, PALETTE.accent],
    ['BRK', state.brake, PALETTE.warn],
  ];
  let ly = py + 18;
  for (const [name, on, color] of lamps) {
    ctx.fillStyle = on ? color : 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.roundRect(lampX, ly, 44, 15, 3);
    ctx.fill();
    label(ctx, name, lampX + 22, ly + 11, 9, on ? '#10141a' : PALETTE.muted, 'center', 700);
    ly += 19;
  }
  const dmgFrac = state.damage / AIRCRAFT.damageLimit;
  label(ctx, 'DMG', lampX, py + ph - 6, 8, dmgFrac > 0.3 ? PALETTE.danger : PALETTE.muted);
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(lampX + 26, py + ph - 12, 44, 7);
  ctx.fillStyle = dmgFrac > 0.5 ? PALETTE.danger : PALETTE.warn;
  ctx.fillRect(lampX + 26, py + ph - 12, 44 * dmgFrac, 7);

  // The transient message sits above the panel, where the eye is while flying.
  if (run.note && t < run.noteUntil) {
    const a = clamp((run.noteUntil - t) / 0.6, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = `600 15px ${FONT}`;
    const tw = ctx.measureText(run.note).width;
    ctx.fillStyle = 'rgba(12,16,20,0.82)';
    ctx.beginPath();
    ctx.roundRect(w / 2 - tw / 2 - 14, py - 40, tw + 28, 28, 4);
    ctx.fill();
    ctx.fillStyle = PALETTE.text;
    ctx.textAlign = 'center';
    ctx.fillText(run.note, w / 2, py - 21);
    ctx.globalAlpha = 1;
  }

  // Stall and damage warnings, drawn large and blinking.
  if (state.stalled) warnBanner(ctx, w, h, 'STALL — DROP THE NOSE', PALETTE.danger, t);
  else if (state.damage > 40) warnBanner(ctx, w, h, 'AIRFRAME DAMAGE', PALETTE.warn, t);
}

function warnBanner(ctx, w, h, text, color, t) {
  if (Math.sin(t * 9) < -0.2) return;
  ctx.font = `700 16px ${FONT}`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(20,10,10,0.75)';
  ctx.beginPath();
  ctx.roundRect(w / 2 - tw / 2 - 16, h * 0.2, tw + 32, 30, 4);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, w / 2, h * 0.2 + 21);
}

// ---------------------------------------------------------------- cards

export function drawTitle(ctx, view) {
  const { w, h, missions, selected, best, t } = view;
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#101c2c');
  grad.addColorStop(0.55, '#1b3350');
  grad.addColorStop(1, '#3d5f7a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // A ridge line under the title, drawn from the same height field the missions fly over.
  ctx.fillStyle = 'rgba(20,36,52,0.85)';
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 12) {
    const n = Math.sin(x * 0.006 + 1.2) * 0.5 + Math.sin(x * 0.017 + 0.4) * 0.3 + Math.sin(x * 0.041) * 0.12;
    ctx.lineTo(x, h * 0.62 - n * h * 0.13);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  label(ctx, 'MAKE.FUN · GAMES', 40, 46, 12, PALETTE.accent, 'left', 700);
  ctx.font = `700 ${Math.min(64, w * 0.06)}px ${FONT}`;
  ctx.fillStyle = '#f2f6fa';
  ctx.textAlign = 'left';
  ctx.fillText('Kestrel Pass', 38, 108);
  ctx.font = `400 ${Math.min(20, w * 0.02)}px ${FONT}`;
  ctx.fillStyle = 'rgba(226,238,248,0.86)';
  ctx.fillText('A mountain courier flies three sorties. Thread the gates, put the cargo on the marker, get home.', 40, 142);

  // Mission cards.
  const cardW = Math.min(300, (w - 120) / 3);
  const cardH = 148;
  const y = h * 0.44;
  missions.forEach((m, i) => {
    const x = 40 + i * (cardW + 18);
    const on = i === selected;
    ctx.fillStyle = on ? 'rgba(28,48,66,0.96)' : 'rgba(16,28,40,0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 8);
    ctx.fill();
    ctx.strokeStyle = on ? PALETTE.ring : 'rgba(140,165,185,0.3)';
    ctx.lineWidth = on ? 2 : 1;
    ctx.stroke();
    label(ctx, `SORTIE ${m.code}`, x + 16, y + 26, 10, on ? PALETTE.ring : PALETTE.muted, 'left', 700);
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = '#eef4f9';
    ctx.textAlign = 'left';
    ctx.fillText(m.name, x + 16, y + 56);
    label(ctx, m.tag, x + 16, y + 76, 11, PALETTE.accent);
    const stages = m.stages.filter((s) => s.kind === 'ring').length;
    const drops = m.stages.filter((s) => s.kind === 'drop').length;
    label(ctx, `${stages} gates · ${drops} drops · ${m.load}`, x + 16, y + 98, 11, PALETTE.muted);
    const b = best[m.id];
    label(ctx, b ? `best ${b.score} pts` : 'not flown', x + 16, y + 118, 11, b ? PALETTE.good : 'rgba(160,175,190,0.6)');
    if (on) {
      ctx.fillStyle = PALETTE.ring;
      ctx.beginPath();
      ctx.moveTo(x + cardW - 26, y + cardH - 26);
      ctx.lineTo(x + cardW - 16, y + cardH - 26);
      ctx.lineTo(x + cardW - 21, y + cardH - 18);
      ctx.closePath();
      ctx.fill();
    }
  });

  // Controls, laid out in as many columns as the window allows and pushed up so the last row never
  // falls off the bottom of a short window.
  const cols = Math.max(2, Math.min(3, Math.floor((w - 80) / 210)));
  const rows = Math.ceil(CONTROLS.length / cols);
  const rowH = 16;
  const colW = (w - 80) / cols;
  const cy = Math.min(y + cardH + 24, h - rows * rowH - 34);
  CONTROLS.forEach((c, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = 40 + col * colW;
    const yy = cy + row * rowH;
    ctx.font = `600 11px ${MONO}`;
    ctx.fillStyle = PALETTE.ring;
    ctx.textAlign = 'left';
    ctx.fillText(c[0], x, yy);
    label(ctx, c[1], x + 74, yy, 11, PALETTE.muted);
  });

  const pulse = 0.55 + 0.45 * Math.sin(t * 3);
  ctx.globalAlpha = pulse;
  label(ctx, 'ENTER to fly · ← → choose a sortie · mouse clicks work too', w - 40, h - 26, 12, '#eaf2f8', 'right', 600);
  ctx.globalAlpha = 1;
}

export function drawBrief(ctx, view) {
  const { w, h, mission, t } = view;
  ctx.fillStyle = 'rgba(8,12,18,0.86)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(720, w - 80);
  const bh = Math.min(400, h - 60);
  const bx = (w - bw) / 2;
  const by = (h - bh) / 2;
  panel(ctx, bx, by, bw, bh, 0.96);
  label(ctx, `SORTIE ${mission.code} · ${mission.tag.toUpperCase()}`, bx + 28, by + 34, 11, PALETTE.ring, 'left', 700);
  ctx.font = `700 32px ${FONT}`;
  ctx.fillStyle = '#f2f6fa';
  ctx.textAlign = 'left';
  ctx.fillText(mission.name, bx + 26, by + 74);
  ctx.font = `400 15px ${FONT}`;
  ctx.fillStyle = 'rgba(224,234,244,0.9)';
  wrapText(ctx, mission.brief, bx + 28, by + 106, bw - 56, 22);

  const rows = [
    ['Aircraft', AIRCRAFT.name],
    ['Load', mission.load],
    ['Fuel', `${AIRCRAFT.fuelCapacity} litres`],
    ['Wind', `${Math.round(Math.hypot(mission.wind.x, mission.wind.z) * KT)} kt`],
    ['Par', `${mission.par} s`],
  ];
  rows.forEach((r, i) => {
    const x = bx + 28 + (i % 3) * ((bw - 56) / 3);
    const y = by + bh - 96 + Math.floor(i / 3) * 26;
    label(ctx, r[0].toUpperCase(), x, y, 9, PALETTE.muted);
    label(ctx, r[1], x, y + 15, 12, PALETTE.text);
  });
  const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
  ctx.globalAlpha = pulse;
  label(ctx, 'ENTER / click to take off', bx + bw - 28, by + bh - 24, 13, PALETTE.accent, 'right', 700);
  ctx.globalAlpha = 1;
}

export function drawResult(ctx, view) {
  const { w, h, run, state, t, isBest } = view;
  ctx.fillStyle = 'rgba(8,12,18,0.82)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(560, w - 60);
  const rows = run.breakdown.length + 2;
  const bh = Math.min(120 + rows * 20, h - 40);
  const bx = (w - bw) / 2;
  const by = (h - bh) / 2;
  panel(ctx, bx, by, bw, bh, 0.96);
  const good = !state.crashed;
  label(ctx, good ? 'SORTIE COMPLETE' : 'AIRFRAME LOST', bx + 26, by + 32, 11, good ? PALETTE.good : PALETTE.danger, 'left', 700);
  ctx.font = `700 30px ${FONT}`;
  ctx.fillStyle = '#f2f6fa';
  ctx.textAlign = 'left';
  ctx.fillText(good ? `${run.score} points` : run.crashLine ?? state.crashReason, bx + 24, by + 68);
  if (isBest) label(ctx, 'new best', bx + bw - 26, by + 64, 12, PALETTE.ring, 'right', 700);

  run.breakdown.forEach((b, i) => {
    const y = by + 100 + i * 20;
    label(ctx, b.label, bx + 28, y, 12, PALETTE.text);
    label(ctx, b.detail, bx + 150, y, 11, PALETTE.muted);
    digits(ctx, `+${b.points}`, bx + bw - 26, y, 12, PALETTE.accent, 'right');
  });

  const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
  ctx.globalAlpha = pulse;
  label(ctx, 'ENTER / click to return to the roster', bx + bw / 2, by + bh - 18, 12, PALETTE.accent, 'center', 600);
  ctx.globalAlpha = 1;
}

export function drawPause(ctx, view) {
  const { w, h } = view;
  ctx.fillStyle = 'rgba(8,12,18,0.7)';
  ctx.fillRect(0, 0, w, h);
  label(ctx, 'PAUSED', w / 2, h / 2 - 6, 30, '#eef4f9', 'center', 700);
  label(ctx, 'P to resume · R to restart · ESC for the roster', w / 2, h / 2 + 24, 13, PALETTE.muted, 'center');
}

export function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lineHeight;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

export { BEST_KEY, AIRPORT };
