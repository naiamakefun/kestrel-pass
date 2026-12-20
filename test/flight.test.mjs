// Local proof that the game behaves: the aircraft takes off, holds level flight, lands on the strip,
// crashes when it should, threads a gate, and two identical scripted sorties end in the same state.
// Run with: node --test test/

import test from 'node:test';
import assert from 'node:assert/strict';

import { STEP, AIRCRAFT, AIRPORT, MISSION } from '../game/src/config.js';
import { createAircraft, stepAircraft } from '../game/src/flight.js';
import { terrainHeight } from '../game/src/terrain.js';
import { MISSIONS, createRun, advance, targetOf, currentStage } from '../game/src/missions.js';
import { buildShot } from '../game/src/shots.js';

const NO_WIND = { x: 0, y: 0, z: 0 };
const idle = {
  throttleUp: false,
  throttleDown: false,
  pitchUp: false,
  pitchDown: false,
  rollLeft: false,
  rollRight: false,
  brake: false,
};

/** Fly for `seconds` of simulation with a held stick, collecting events as they happen. */
function fly(s, seconds, held = {}, wind = NO_WIND) {
  const input = { ...idle, ...held };
  const events = [];
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    stepAircraft(s, input, wind, STEP);
    for (const ev of s.events) events.push(ev);
    s.events.length = 0;
    if (s.crashed) break;
  }
  return events;
}

/** Put the aircraft on a final approach to the runway, low and slow, gear and flaps out. */
function onFinal(z = -650, agl = 60) {
  const s = createAircraft();
  s.onGround = false;
  s.x = AIRPORT.x;
  s.z = z;
  s.y = terrainHeight(s.x, s.z) + agl;
  s.yaw = AIRPORT.heading;
  s.pitch = -0.03;
  s.roll = 0;
  s.speed = 42;
  s.throttle = 0.25;
  s.gear = 1;
  s.gearTarget = 1;
  s.flaps = 1;
  return s;
}

test('the terrain is finite everywhere and the airfield is flat', () => {
  for (let x = -4800; x <= 4800; x += 400) {
    for (let z = -4800; z <= 4800; z += 400) {
      const h = terrainHeight(x, z);
      assert.ok(Number.isFinite(h), `height at ${x},${z} is ${h}`);
      assert.ok(h > -200 && h < 2000, `height at ${x},${z} out of range: ${h}`);
    }
  }
  for (const [x, z] of [[0, 0], [10, 200], [-12, -300], [0, AIRPORT.length / 2 - 40]]) {
    assert.ok(Math.abs(terrainHeight(x, z) - AIRPORT.fieldElevation) < 0.5, `runway ${x},${z} is not flat`);
  }
});

test('full throttle and a pull on the stick gets it off the ground', () => {
  const s = createAircraft();
  const events = fly(s, 12, { throttleUp: true, pitchUp: true });
  assert.equal(s.crashed, false, s.crashReason);
  assert.ok(events.some((e) => e.type === 'liftoff'), 'never lifted off');
  fly(s, 14, { throttleUp: true, pitchUp: true });
  assert.equal(s.onGround, false);
  assert.ok(s.agl > 40, `only reached ${s.agl.toFixed(1)} m above the ground`);
  assert.ok(s.speed > AIRCRAFT.minSpeed, `speed ${s.speed.toFixed(1)}`);
});

test('level flight holds its height and burns fuel', () => {
  const s = createAircraft();
  s.onGround = false;
  s.y = terrainHeight(s.x, s.z) + 600;
  s.speed = 60;
  s.throttle = 0.62;
  const y0 = s.y;
  const fuel0 = s.fuel;
  fly(s, 20, {});
  assert.equal(s.crashed, false);
  assert.ok(Math.abs(s.y - y0) < 25, `drifted ${(s.y - y0).toFixed(1)} m in 20 s of level flight`);
  assert.ok(s.fuel < fuel0 - 1, 'the engine used no fuel');
  assert.ok(s.speed > 30 && s.speed <= AIRCRAFT.maxSpeed + 0.01);
});

/** A small autopilot standing in for the hands: track a sink rate, keep the speed in the flap band, flatten for the flare. */
function autoland(s) {
  const events = [];
  for (let i = 0; i < Math.round(120 / STEP); i++) {
    const cmd = { ...idle };
    const target = s.agl < 12 ? -2 : -3.4;
    if (s.vspd > target + 0.12) cmd.pitchDown = true;
    else if (s.vspd < target - 0.12) cmd.pitchUp = true;
    if (s.speed < 37) cmd.throttleUp = true;
    else if (s.speed > 43) cmd.throttleDown = true;
    stepAircraft(s, cmd, NO_WIND, STEP);
    for (const ev of s.events) events.push(ev);
    s.events.length = 0;
    if (s.crashed || s.onGround) break;
  }
  return events;
}

test('a pilot can fly the approach and land on the strip', () => {
  const s = onFinal();
  const events = autoland(s);
  assert.equal(s.crashed, false, s.crashReason);
  const touchdown = events.find((e) => e.type === 'touchdown');
  assert.ok(touchdown, `no touchdown: agl ${s.agl.toFixed(1)} m, z ${s.z.toFixed(0)} m`);
  assert.equal(s.onGround, true);
  assert.ok(Math.abs(touchdown.vspd) < 4.5, `touchdown at ${touchdown.vspd.toFixed(1)} m/s`);
});

test('landing with the gear up is a crash', () => {
  const s = onFinal();
  s.gear = 0;
  s.gearTarget = 0;
  autoland(s);
  assert.equal(s.crashed, true, 'touched down with the gear up and survived');
  assert.match(s.crashReason, /gear/);
});

test('flying into a ridge is a crash', () => {
  const s = createAircraft();
  s.onGround = false;
  s.x = -2600;
  s.z = 2600;
  s.y = terrainHeight(s.x, s.z) + 30;
  s.speed = 55;
  s.throttle = 0.3;
  s.pitch = -0.5;
  fly(s, 12, {});
  assert.equal(s.crashed, true, 'flew into the ground and survived');
});

test('threading a gate scores it and moves the sortie on', () => {
  const mission = MISSIONS[0];
  const run = createRun(mission);
  const stage = currentStage(run);
  const s = createAircraft();
  s.onGround = false;
  Object.assign(s, { x: stage.x, y: stage.y, z: stage.z, speed: 60 });
  advance(run, s, {}, 10);
  assert.equal(run.index, 1);
  assert.ok(run.score > 0, 'gate scored nothing');
  assert.equal(run.stages[0].done, true);
});

test('two identical sorties end in the same state', () => {
  const flySortie = () => {
    const s = createAircraft();
    fly(s, 9, { throttleUp: true });
    fly(s, 8, { throttleUp: true, pitchUp: true });
    fly(s, 6, { rollRight: true });
    fly(s, 6, {});
    return s;
  };
  const a = flySortie();
  const b = flySortie();
  assert.deepEqual(
    { x: a.x, y: a.y, z: a.z, yaw: a.yaw, speed: a.speed, fuel: a.fuel },
    { x: b.x, y: b.y, z: b.z, yaw: b.yaw, speed: b.speed, fuel: b.fuel },
  );
});

test('every mission has a route and every target is a real point', () => {
  for (const mission of MISSIONS) {
    const run = createRun(mission);
    assert.ok(run.stages.length >= 3, `${mission.id} has only ${run.stages.length} stages`);
    assert.equal(run.stages.at(-1).kind, 'land', `${mission.id} does not end at the runway`);
    for (const stage of run.stages) {
      if (stage.kind === 'land') continue;
      assert.ok(Number.isFinite(stage.x) && Number.isFinite(stage.z) && Number.isFinite(stage.y), `${mission.id} stage off the map`);
      assert.ok(stage.y > terrainHeight(stage.x, stage.z), `${mission.id} gate is under the ground`);
    }
    const target = targetOf(run);
    assert.ok(Number.isFinite(target.x) && Number.isFinite(target.z) && Number.isFinite(target.y));
  }
});

test('the four screenshot situations build without a number out of range', () => {
  for (const name of ['cover', 'gate', 'approach', 'roster']) {
    const shot = buildShot(name, 1);
    assert.equal(shot.mode, name === 'roster' ? 'title' : 'fly');
    if (shot.mode === 'title') continue;
    const s = shot.aircraft;
    for (const key of ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'speed', 'throttle', 'fuel', 'agl', 'vspd']) {
      assert.ok(Number.isFinite(s[key]), `${name}.${key} is ${s[key]}`);
    }
    assert.ok(s.agl > 30, `${name} is only ${s.agl.toFixed(1)} m up`);
    assert.ok(shot.run.stages[shot.run.index], `${name} has no stage to fly`);
    // Two builds of the same situation must agree, or the screenshot is not reproducible.
    const again = buildShot(name, 1);
    assert.deepEqual(
      [s.x, s.y, s.z, s.yaw, s.speed].map((v) => v.toFixed(6)),
      [again.aircraft.x, again.aircraft.y, again.aircraft.z, again.aircraft.yaw, again.aircraft.speed].map((v) => v.toFixed(6)),
    );
  }
});
