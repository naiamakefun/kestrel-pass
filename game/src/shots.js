// The four frames the entry is judged on. Each one is a deterministic situation: the aircraft is put
// where the picture needs it, the model is stepped for a second so the instruments show live numbers,
// and the frame is drawn once. Nothing here reads the clock or a random number, so the same query
// always paints the same pixels.

import { createAircraft, stepAircraft } from './flight.js';
import { MISSIONS, createRun, windAt } from './missions.js';
import { terrainHeight } from './terrain.js';
import { STEP } from './config.js';
import { scriptedInput } from './input.js';

const missionById = (id) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];

/** Put a flying aircraft at a point, aimed at a target, and let it settle for a second of flight. */
function airborne(missionId, opts) {
  const mission = missionById(missionId);
  const run = createRun(mission);
  run.index = opts.index ?? 0;
  for (let i = 0; i < run.index; i++) {
    run.stages[i].done = true;
    run.stages[i].result = { points: 104, precision: 0.86 };
    run.score += 104;
  }
  const s = createAircraft();
  s.onGround = false;
  s.x = opts.x;
  s.z = opts.z;
  s.y = terrainHeight(opts.x, opts.z) + (opts.agl ?? 300);
  s.yaw = Math.atan2(opts.aimX - opts.x, opts.aimZ - opts.z);
  s.pitch = opts.pitch ?? 0.06;
  s.roll = opts.roll ?? 0.12;
  s.speed = opts.speed ?? 58;
  s.throttle = opts.throttle ?? 0.74;
  s.gear = opts.gear ?? 0;
  s.gearTarget = s.gear;
  s.flaps = opts.flaps ?? 0;
  s.fuel = opts.fuel ?? 92;
  s.damage = opts.damage ?? 3;

  // A second of flight with the stick held as the scenario wants it: the numbers on the panel then
  // come from the model rather than from a literal.
  const held = opts.held ?? {};
  const input = scriptedInput(held);
  const wind = windAt(run, 0);
  for (let i = 0; i < 60; i++) stepAircraft(s, input.held, wind, STEP);
  s.events.length = 0;
  run.score += opts.extraScore ?? 0;
  return { s, run };
}

const SHOTS = {
  // The cover: climbing the valley with the next two gates stacked in front.
  cover() {
    const { s, run } = airborne('ridge-run', {
      x: -330,
      z: 940,
      agl: 470,
      aimX: -620,
      aimZ: 1350,
      pitch: 0.085,
      roll: 0.2,
      speed: 62,
      throttle: 0.84,
      fuel: 84,
      index: 1,
      extraScore: 96,
    });
    return { mode: 'fly', aircraft: s, run, camMode: 'chase', simT: 74, t: 9 };
  },

  // Cockpit view, threading the pass gate: the panel, the ring and the ridges beyond it.
  gate() {
    const { s, run } = airborne('ridge-run', {
      x: -505,
      z: 1150,
      agl: 505,
      aimX: -620,
      aimZ: 1350,
      pitch: 0.04,
      roll: -0.16,
      speed: 60,
      throttle: 0.72,
      index: 1,
      fuel: 88,
      extraScore: 108,
    });
    return { mode: 'fly', aircraft: s, run, camMode: 'cockpit', simT: 96, t: 11 };
  },

  // Final approach: gear down, flaps out, the runway and its lights ahead.
  approach() {
    const { s, run } = airborne('ridge-run', {
      x: 2,
      z: -700,
      agl: 64,
      aimX: 0,
      aimZ: 0,
      pitch: -0.015,
      roll: 0.02,
      speed: 44,
      throttle: 0.3,
      gear: 1,
      flaps: 1,
      index: 6,
      fuel: 61,
      extraScore: 520,
    });
    return { mode: 'fly', aircraft: s, run, camMode: 'chase', simT: 188, t: 6.5 };
  },

  // The roster: three sorties, the controls, and the best score so far.
  roster() {
    return { mode: 'title', selected: 1, t: 5.5 };
  },
};

export function buildShot(name, seedParam) {
  const build = SHOTS[name] ?? SHOTS.cover;
  const shot = build(Number(seedParam || 1));
  shot.seed = Number(seedParam || 1);
  return shot;
}
