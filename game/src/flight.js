// The aircraft. An arcade flight model with the parts that matter for a courier sortie: a stall that
// bites, a bank that turns, gear and flaps that change the numbers, fuel that runs out, and a
// touchdown that is either a landing or a wreck. Everything is a pure function of the state and the
// input, stepped at a fixed rate, so a scripted sortie always flies the same path.

import { AIRCRAFT, STEP, WORLD, AIRPORT } from './config.js';
import { clamp } from './random.js';
import { terrainHeight } from './terrain.js';

export function createAircraft() {
  return {
    x: 0,
    y: AIRPORT.fieldElevation,
    z: -AIRPORT.length / 2 + 60,
    yaw: AIRPORT.heading,
    pitch: 0,
    roll: 0,
    speed: 0,
    throttle: 0,
    fuel: AIRCRAFT.fuelCapacity,
    gear: 1,          // 1 = down and locked, 0 = up
    gearTarget: 1,
    flaps: 0,
    brake: false,
    onGround: true,
    sinceLiftoff: 0,   // seconds since the wheels left the strip, so a fresh climb-away is not a touch
    agl: 0,
    vspd: 0,
    damage: 0,
    stalled: false,
    crashed: false,
    crashReason: '',
    landed: false,
    events: [],
    time: 0,
    distance: 0,
  };
}

const forwardOf = (yaw, pitch) => ({
  x: Math.sin(yaw) * Math.cos(pitch),
  y: Math.sin(pitch),
  z: Math.cos(yaw) * Math.cos(pitch),
});

/** How far the stick moves the aircraft this step, given the air it is flying through. */
function authority(speed, stalled) {
  const q = clamp(speed / 42, 0.18, 1);
  return stalled ? q * 0.45 : q;
}

/**
 * One fixed step. `wind` is { x, z, y } in metres a second, `dt` defaults to the fixed step.
 * Pushes human-readable events (touchdown, crash, stall, flame-out) onto state.events.
 */
export function stepAircraft(s, input, wind = { x: 0, y: 0, z: 0 }, dt = STEP) {
  if (s.crashed) return s;

  // Throttle lever: W/S nudge it, it never jumps.
  s.throttle = clamp(s.throttle + (input.throttleUp ? 1 : 0) * 0.62 * dt - (input.throttleDown ? 1 : 0) * 0.9 * dt, 0, 1);
  s.brake = !!input.brake;

  // Gear and flaps run on their own little timers so they cannot be flicked like a switch.
  if (input.gear !== undefined && input.gear !== s.gearTarget) s.gearTarget = input.gear;
  s.gear = s.gearTarget > s.gear ? Math.min(1, s.gear + dt * 0.55) : Math.max(0, s.gear - dt * 0.55);
  if (input.flaps !== undefined) s.flaps = clamp(input.flaps, 0, 1);

  s.fuel = Math.max(0, s.fuel - (AIRCRAFT.fuelBurnIdle + AIRCRAFT.fuelBurnFull * s.throttle) * dt);
  const thrust = s.fuel > 0 ? AIRCRAFT.thrustAccel * s.throttle : 0;

  s.agl = s.y - terrainHeight(s.x, s.z);
  s.stalled = !s.onGround && s.speed < AIRCRAFT.minSpeed + 3;

  // ---------------------------------------------------------------- ground roll
  if (s.onGround) {
    const groundDrag = s.brake ? 3.4 : 0.35;
    s.speed = clamp(s.speed + (thrust - groundDrag - s.speed * 0.02) * dt, 0, AIRCRAFT.maxSpeed);
    // Nose wheel steering with the rudder, which the same roll keys drive on the ground.
    const steer = (input.rollRight ? 1 : 0) - (input.rollLeft ? 1 : 0);
    s.yaw += steer * clamp(s.speed / 40, 0, 1) * 0.62 * dt;
    s.pitch += ((input.pitchUp ? 1 : 0) - (input.pitchDown ? 1 : 0)) * 0.34 * dt;
    s.pitch = clamp(s.pitch, -0.05, 0.3);
    s.roll *= 1 - 2.6 * dt;

    // Rotate: nose up past a few degrees with flying speed lifts it off.
    if (s.speed > AIRCRAFT.minSpeed + 4 && s.pitch > 0.055) {
      s.onGround = false;
      s.pitch = 0.13;
      s.sinceLiftoff = 0;
      s.events.push({ type: 'liftoff' });
    }

    const f = forwardOf(s.yaw, s.pitch);
    s.x += f.x * s.speed * dt;
    s.z += f.z * s.speed * dt;
    s.y = terrainHeight(s.x, s.z);
    s.vspd = 0;
    s.distance += s.speed * dt;
    s.time += dt;

    // Rolling off the side of the runway is survivable on the grass; leaving the plateau is not.
    if (terrainHeight(s.x, s.z) < -4) crash(s, 'ran off the strip into the river');
    return s;
  }

  // ---------------------------------------------------------------- in the air
  s.sinceLiftoff += dt;
  const a = authority(s.speed, s.stalled);
  const rollInput = (input.rollRight ? 1 : 0) - (input.rollLeft ? 1 : 0);
  const pitchInput = (input.pitchUp ? 1 : 0) - (input.pitchDown ? 1 : 0);

  s.roll += rollInput * AIRCRAFT.rollRate * a * dt;
  if (!rollInput) s.roll *= 1 - clamp(1.5 * a * dt, 0, 1);
  s.roll = clamp(s.roll, -AIRCRAFT.maxRoll, AIRCRAFT.maxRoll);

  s.pitch += pitchInput * AIRCRAFT.pitchRate * a * dt;
  if (!pitchInput) s.pitch *= 1 - clamp(0.55 * dt, 0, 1);
  if (s.stalled) s.pitch -= 0.85 * dt; // the nose falls through when the wing gives up
  s.pitch = clamp(s.pitch, -AIRCRAFT.maxPitch, AIRCRAFT.maxPitch);

  // A bank turns the aircraft: the lift vector leans, the heading follows.
  const turn = Math.sin(s.roll) * AIRCRAFT.turnGain * clamp(42 / Math.max(s.speed, 12), 0.55, 1.5);
  s.yaw += turn * dt;
  if (s.yaw > Math.PI) s.yaw -= Math.PI * 2;
  if (s.yaw < -Math.PI) s.yaw += Math.PI * 2;

  // Speed: thrust up the nose, gravity along it, drag and the extra drag of hanging gear.
  const drag = AIRCRAFT.drag * (1 + s.gear * AIRCRAFT.gearDrag + s.flaps * 0.55 + (s.brake ? 1.6 : 0));
  s.speed += (thrust - 9.81 * Math.sin(s.pitch) * 0.62 - drag * s.speed * s.speed * 0.055) * dt;
  if (s.speed > AIRCRAFT.maxSpeed) s.speed = AIRCRAFT.maxSpeed;
  s.speed = Math.max(s.speed, 4);

  // Wind is a velocity added to the aircraft's own, and it drifts it visibly in a storm. Below cruise
  // power the aircraft also settles: without that, a level attitude would hang in the air forever and
  // there would be no way to judge a landing.
  const sink = 1.4 * (1 - clamp(s.throttle / AIRCRAFT.cruiseThrottle, 0, 1.6));
  const f = forwardOf(s.yaw, s.pitch);
  const vx = f.x * s.speed + wind.x;
  const vy = f.y * s.speed + wind.y - sink;
  const vz = f.z * s.speed + wind.z;
  s.x += vx * dt;
  s.y += vy * dt;
  s.z += vz * dt;
  s.vspd = vy;
  s.distance += s.speed * dt;
  s.time += dt;

  // ---------------------------------------------------------------- the ground comes up
  const ground = terrainHeight(s.x, s.z);
  s.agl = s.y - ground;
  const onRunway = Math.abs(s.x - AIRPORT.x) < AIRPORT.width / 2 + 6 &&
    Math.abs(s.z - AIRPORT.z) < AIRPORT.length / 2 + 10;

  if (s.agl <= 0.9) {
    const heading = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
    const aligned = Math.abs(Math.sin(heading)) < 0.26; // within about 15 degrees of either end
    const soft = s.vspd > -AIRCRAFT_VSPD_LIMIT;
    if (s.vspd >= 0.4 && s.sinceLiftoff < 2.5) {
      // Still climbing away from the strip: the wheels clear it, so nothing to judge yet.
      s.y = Math.max(s.y, ground + 0.02);
    } else if (onRunway && s.gear > 0.9 && aligned && soft && Math.abs(s.roll) < 0.24 && s.speed > 20) {
      s.y = ground;
      s.onGround = true;
      s.pitch = 0;
      s.roll = 0;
      s.speed = Math.max(s.speed, 22);
      s.events.push({
        type: 'touchdown',
        vspd: s.vspd,
        offset: Math.abs(s.x - AIRPORT.x),
        aligned,
        hard: s.vspd < -2.4,
      });
    } else {
      crash(s, landingFault(s, onRunway, aligned, soft));
    }
  }

  return s;
}

const AIRCRAFT_VSPD_LIMIT = 5.2;

function landingFault(s, onRunway, aligned, soft) {
  if (!onRunway) return 'flew into the ground';
  if (s.gear < 0.9) return 'touched down with the gear up';
  if (!aligned) return 'landed across the strip';
  if (!soft) return 'slammed into the runway';
  return 'ground looped on touchdown';
}

function crash(s, reason) {
  s.crashed = true;
  s.crashReason = reason;
  s.speed *= 0.15;
  s.damage = AIRCRAFT.damageLimit;
  s.events.push({ type: 'crash', reason });
}

/** Damage taken from clipping a ridge, a ring's frame or a hard touchdown. */
export function takeDamage(s, amount, reason) {
  s.damage = clamp(s.damage + amount, 0, AIRCRAFT.damageLimit);
  s.events.push({ type: 'damage', amount, reason });
  if (s.damage >= AIRCRAFT.damageLimit) crash(s, reason);
}

export { WORLD };
