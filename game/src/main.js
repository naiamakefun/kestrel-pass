// The state machine and the loop: roster → briefing → sortie → result, at a fixed 60 Hz simulation
// step with the render running as fast as the display asks. The sortie clock is the simulation's
// own, so pausing stops the mission rather than the animation.

import { STEP, AIRPORT, AIRCRAFT, BEST_KEY, MISSION } from './config.js';
import { buildTerrain } from './terrain.js';
import { airfield, clouds } from './world.js';
import { createScene, renderFrame } from './render.js';
import { createAircraft, stepAircraft, takeDamage } from './flight.js';
import { MISSIONS, createRun, advance, windAt, turbulence, currentStage } from './missions.js';
import { makeCamera } from './camera.js';
import { drawHud, drawTitle, drawBrief, drawResult, drawPause } from './hud.js';
import { createInput } from './input.js';
import { buildShot } from './shots.js';

const canvas = document.getElementById('field');
const ctx = canvas.getContext('2d', { alpha: false });
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');

const terrain = buildTerrain();
const scene = createScene(terrain, airfield(), clouds());

function loadBest() {
  try {
    return JSON.parse(localStorage.getItem(BEST_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function saveBest(best) {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(best));
  } catch {
    /* a browser that refuses storage still plays the game */
  }
}

const game = {
  mode: 'title',
  selected: 0,
  t: 0,
  simT: 0,
  aircraft: null,
  run: null,
  camMode: 'chase',
  paused: false,
  best: loadBest(),
  isBest: false,
  endAt: 0,
  crashLine: '',
  frozen: false,
};

// The screenshot script and anyone poking at the console can read the live state from here.
window.__kestrel = game;
let width = 1280;
let height = 720;
const input = createInput(canvas);

function resize() {
  width = Math.max(560, Math.floor(window.innerWidth));
  height = Math.max(360, Math.floor(window.innerHeight));
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
}
window.addEventListener('resize', resize);
resize();

function startSortie(index) {
  const mission = MISSIONS[index];
  game.selected = index;
  game.run = createRun(mission);
  game.run.startedAt = 0;
  game.aircraft = createAircraft();
  game.aircraft.fuel = mission.fuel;
  game.simT = 0;
  game.mode = 'fly';
  game.paused = false;
  game.isBest = false;
  game.endAt = 0;
  game.crashLine = '';
  input.release();
}

function finishSortie() {
  const run = game.run;
  const s = game.aircraft;
  const best = game.best[run.mission.id];
  if (!s.crashed && (!best || run.score > best.score)) {
    game.best[run.mission.id] = { score: run.score, at: new Date().toISOString().slice(0, 10) };
    saveBest(game.best);
    game.isBest = true;
  }
  game.mode = 'result';
}

function handleCommands() {
  for (const cmd of input.take()) {
    if (game.mode === 'title') {
      if (cmd === 'navLeft') game.selected = (game.selected + MISSIONS.length - 1) % MISSIONS.length;
      else if (cmd === 'navRight') game.selected = (game.selected + 1) % MISSIONS.length;
      else if (cmd === 'confirm') game.mode = 'brief';
      else if (cmd.startsWith('select')) game.selected = Number(cmd.slice(6));
    } else if (game.mode === 'brief') {
      if (cmd === 'confirm' || cmd === 'drop') startSortie(game.selected);
      else if (cmd === 'back') game.mode = 'title';
    } else if (game.mode === 'fly') {
      if (cmd === 'pause') game.paused = !game.paused;
      else if (cmd === 'camera') game.camMode = game.camMode === 'chase' ? 'cockpit' : 'chase';
      else if (cmd === 'gear' && !game.paused) game.aircraft.gearTarget = game.aircraft.gearTarget > 0.5 ? 0 : 1;
      else if (cmd === 'flaps' && !game.paused) game.aircraft.flaps = game.aircraft.flaps > 0.6 ? 0 : game.aircraft.flaps > 0.1 ? 1 : 0.5;
      else if (cmd === 'drop' && !game.paused) game.dropRequest = true;
      else if (cmd === 'restart') startSortie(game.selected);
      else if (cmd === 'back') {
        game.mode = 'title';
        game.paused = false;
      }
    } else if (game.mode === 'result') {
      if (cmd === 'confirm' || cmd === 'drop') game.mode = 'title';
      else if (cmd === 'restart') startSortie(game.selected);
    }
  }
  for (const c of input.takeClicks()) {
    if (game.mode === 'title') {
      const cardW = Math.min(300, (width - 120) / 3);
      const y = height * 0.44;
      const cardH = 148;
      for (let i = 0; i < MISSIONS.length; i++) {
        const x = 40 + i * (cardW + 18);
        if (c.x >= x && c.x <= x + cardW && c.y >= y && c.y <= y + cardH) {
          game.selected = i;
          game.mode = 'brief';
          return;
        }
      }
    } else if (game.mode === 'brief') startSortie(game.selected);
    else if (game.mode === 'result') game.mode = 'title';
  }
}

function tick(dt) {
  const s = game.aircraft;
  const run = game.run;
  const wind = windAt(run, game.simT);
  const turb = turbulence(run, game.simT);
  if (turb > 0) {
    wind.y += turb * 11 * Math.sin(game.simT * 2.1);
    wind.x += turb * 5 * Math.sin(game.simT * 1.3 + 2);
    s.roll += turb * 0.5 * Math.sin(game.simT * 1.9) * dt * 8;
  }

  stepAircraft(s, input.held, wind, dt);
  for (const ev of s.events) {
    if (ev.type === 'touchdown') {
      const stage = currentStage(run);
      if (stage && stage.kind === 'land') stage.touchdownVspd = Math.abs(ev.vspd);
      if (ev.hard) takeDamage(s, 6, 'hard touchdown');
    } else if (ev.type === 'crash') {
      game.crashLine = ev.reason;
    }
  }
  s.events.length = 0;

  advance(run, s, { drop: !!game.dropRequest }, game.simT);
  game.dropRequest = false;
  game.simT += dt;

  if (run.finished || s.crashed) {
    if (!game.endAt) game.endAt = game.t + 1.5;
  }
}

function draw() {
  const s = game.aircraft;
  const run = game.run;
  if (game.mode === 'title' || !s) {
    drawTitle(ctx, { w: width, h: height, missions: MISSIONS, selected: game.selected, best: game.best, t: game.t });
    if (game.mode === 'brief') {
      drawBrief(ctx, { w: width, h: height, mission: MISSIONS[game.selected], t: game.t });
    }
    return;
  }

  const cam = makeCamera(s, game.camMode, width, height);
  renderFrame(ctx, scene, { state: s, run, mode: game.camMode, t: game.t, width, height, cam });
  if (game.mode === 'fly' || game.mode === 'result') {
    drawHud(ctx, { state: s, run, t: game.simT, width, height, mode: game.camMode, cam, best: game.best });
  }
  if (game.mode === 'result') {
    drawResult(ctx, { w: width, h: height, run, state: s, t: game.t, isBest: game.isBest });
  }
  if (game.paused) drawPause(ctx, { w: width, h: height });
  if (game.mode === 'brief') drawBrief(ctx, { w: width, h: height, mission: MISSIONS[game.selected], t: game.t });
}

// ---------------------------------------------------------------- boot

if (shotName) {
  // A screenshot is one deterministic frame: build the situation, draw it, stop.
  const shot = buildShot(shotName, params.get('seed'));
  game.mode = shot.mode;
  game.selected = shot.selected ?? 0;
  game.camMode = shot.camMode ?? 'chase';
  game.run = shot.run ?? null;
  game.aircraft = shot.aircraft ?? null;
  game.simT = shot.simT ?? 0;
  game.t = shot.t ?? 12;
  game.frozen = true;
  draw();
  window.__kestrelFrame = 1;
} else {
  let last = performance.now();
  let acc = 0;
  function frame(now) {
    const dt = Math.min(0.08, Math.max(0, (now - last) / 1000));
    last = now;
    game.t += dt;
    handleCommands();
    if (game.mode === 'fly' && !game.paused) {
      acc += dt;
      let guard = 0;
      while (acc >= STEP && guard++ < 10) {
        tick(STEP);
        acc -= STEP;
      }
      if (game.endAt && game.t >= game.endAt) finishSortie();
    } else {
      acc = 0;
    }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
