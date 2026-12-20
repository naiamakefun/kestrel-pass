// The three sorties. A sortie is a list of gates — rings to thread, cargo to put on a marker, and
// the runway to get back onto — plus the wind it is flown in and the fuel it is given. All three
// share one scoring rule so a courier's score is comparable across missions.

import { MISSION, AIRPORT, AIRCRAFT } from './config.js';
import { terrainHeight } from './terrain.js';
import { clamp, noise2, lerp } from './random.js';

const runway = {
  x: AIRPORT.x,
  y: terrainHeight(AIRPORT.x, AIRPORT.z),
  z: AIRPORT.z,
};

const at = (x, y, z) => ({ x, y, z });

/** Ring gates: the altitude is the height of the gate's centre above the ground beneath it. */
const ring = (x, z, agl) => ({ kind: 'ring', x, y: terrainHeight(x, z) + agl, z, agl });

/** A cargo marker: a point on the ground the crate has to land near. */
const drop = (x, z, label) => ({
  kind: 'drop',
  x,
  y: terrainHeight(x, z) + 2,
  z,
  radius: MISSION.dropRadius,
  label,
});

export const MISSIONS = [
  {
    id: 'ridge-run',
    code: '01',
    name: 'Ridge Run',
    tag: 'Circuit',
    brief:
      'Six gates up the valley, over Kestrel Pass, out across Amber Lake and back down the western ' +
      'range. Climb early: the gates sit on the ridgeline, and the last one is a turn, not a straight.',
    load: 'Mail — 40 kg',
    fuel: 118,
    par: 240,
    wind: { x: 2.2, z: -1.4, gust: 0 },
    stages: [
      ring(-150, 620, 300),
      ring(-620, 1350, 520),
      ring(-1350, 1850, 720),
      ring(-2050, 1150, 820),
      ring(-1500, 250, 640),
      ring(-620, -520, 400),
      { kind: 'land' },
    ],
  },
  {
    id: 'valley-drop',
    code: '02',
    name: 'Valley Drop',
    tag: 'Cargo',
    brief:
      'Three supply drops on the valley floor, a marker apiece, then home. Line the marker up in the ' +
      'sight and hit SPACE: the crate lands where the nose points, and the wind carries it a little.',
    load: 'Cargo — 3 crates',
    fuel: 118,
    par: 300,
    wind: { x: -3.4, z: 2.1, gust: 1.4 },
    stages: [
      drop(780, 1180, 'Harrow Vale marker'),
      ring(320, 1900, 340),
      drop(-1250, 1500, 'Pass marker'),
      ring(-1750, 500, 520),
      drop(640, -1500, 'Cairn marker'),
      { kind: 'land' },
    ],
  },
  {
    id: 'storm-evac',
    code: '03',
    name: 'Storm Evac',
    tag: 'Night storm',
    brief:
      'A front is over the range. Four gates in the murk, a low pass over the lake shore, then the ' +
      'runway with the wind across it. Keep the speed up: the gusts take thirty knots off you.',
    load: 'Passengers — 3',
    fuel: 118,
    par: 300,
    wind: { x: 9.5, z: -5.5, gust: 6.5 },
    stages: [
      ring(-380, 900, 380),
      ring(-980, 1600, 620),
      ring(-1900, 900, 700),
      ring(-1250, -200, 460),
      { kind: 'land' },
    ],
    storm: true,
  },
];

export const missionById = (id) => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];

/** A fresh sortie state for a mission. */
export function createRun(mission) {
  return {
    mission,
    index: 0,
    stages: mission.stages.map((s) => ({ ...s, done: false, result: null })),
    score: 0,
    breakdown: [],
    cargo: mission.stages.filter((s) => s.kind === 'drop').length,
    landedAt: null,
    windPhase: 0,
    startedAt: 0,
    finished: false,
    failed: false,
    note: '',
    noteUntil: 0,
  };
}

/** The wind blowing this second, including the storm's slow gusts. */
export function windAt(run, t) {
  const w = run.mission.wind ?? { x: 0, z: 0, gust: 0 };
  const g = w.gust || 0;
  const phase = t * 0.11;
  return {
    x: w.x + g * Math.sin(phase * 1.7) + g * 0.4 * Math.sin(phase * 4.3),
    z: w.z + g * Math.cos(phase * 1.3) + g * 0.35 * Math.cos(phase * 3.7),
    y: g * 0.55 * Math.sin(phase * 2.1 + 1.1),
  };
}

/** The stage the pilot is flying towards, or null when the sortie is over. */
export const currentStage = (run) => (run.index < run.stages.length ? run.stages[run.index] : null);

/** Where the guidance arrow points: the next gate, or the runway once the gates are done. */
export function targetOf(run) {
  const stage = currentStage(run);
  if (!stage) return runway;
  if (stage.kind === 'land') return runway;
  return { x: stage.x, y: stage.y, z: stage.z };
}

/** Horizontal distance to a target, in metres. */
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Advance the sortie one step: score a gate that has been threaded, hand out cargo, note a landing. */
export function advance(run, state, input, t) {
  const stage = currentStage(run);
  if (!stage || run.finished) return run;

  if (stage.kind === 'ring') {
    const d = dist3(state, stage);
    if (d < MISSION.ringRadius) {
      const precision = clamp(1 - d / MISSION.ringRadius, 0, 1);
      const points = Math.round(MISSION.ringScore * (0.45 + 0.55 * precision));
      stage.done = true;
      stage.result = { points, precision };
      run.score += points;
      run.breakdown.push({ label: `Gate ${run.index + 1}`, points, detail: `${Math.round(precision * 100)}% centre` });
      run.index++;
      run.note = `Gate ${run.index} cleared — ${points} pts`;
      run.noteUntil = t + 2.6;
    }
  } else if (stage.kind === 'drop') {
    if (input.drop) {
      const d = dist2(state, stage);
      const alt = state.y - terrainHeight(stage.x, stage.z);
      if (d < 420 && alt < 400) {
        const precision = clamp(1 - d / 220, 0, 1);
        const points = Math.round(MISSION.dropScore * (0.3 + 0.7 * precision));
        stage.done = true;
        stage.result = { points, precision, d };
        run.score += points;
        run.breakdown.push({ label: 'Cargo drop', points, detail: `${Math.round(d)} m from the marker` });
        run.index++;
        run.note = `Crate away — ${Math.round(d)} m off the marker, ${points} pts`;
        run.noteUntil = t + 3;
      } else {
        run.note = 'Too far from the marker to drop';
        run.noteUntil = t + 2;
      }
    }
  } else if (stage.kind === 'land') {
    if (state.onGround && state.speed < 34 && !stage.done) {
      const vspd = Math.abs(stage.touchdownVspd ?? 1.2);
      const offset = Math.abs(state.x - AIRPORT.x);
      const quality = clamp(1 - (vspd / 4.5) * 0.7 - (offset / (AIRPORT.width / 2)) * 0.3, 0, 1);
      const points = Math.round(MISSION.landScore * (0.4 + 0.6 * quality));
      const timeBonus = Math.max(0, Math.round((run.mission.par - (t - run.startedAt)) * 1.6));
      const fuelBonus = Math.round((state.fuel / AIRCRAFT.fuelCapacity) * 120);
      stage.done = true;
      run.score += points + timeBonus + fuelBonus;
      run.breakdown.push({ label: 'Landing', points, detail: `${vspd.toFixed(1)} m/s, ${Math.round(offset)} m off centre` });
      if (timeBonus) run.breakdown.push({ label: 'Under par', points: timeBonus, detail: `${Math.round(t - run.startedAt)} s` });
      if (fuelBonus) run.breakdown.push({ label: 'Fuel left', points: fuelBonus, detail: `${Math.round(state.fuel)} L` });
      run.index++;
      run.finished = true;
      run.landedAt = t;
    }
  }
  return run;
}

/** The storm's turbulence: a slow wobble that the aircraft has to be flown through. */
export function turbulence(run, t) {
  if (!run.mission.storm) return 0;
  return 0.16 + 0.14 * Math.sin(t * 0.7) + 0.1 * noise2(t * 1.9, 11.3, 77);
}

export { lerp, runway };
