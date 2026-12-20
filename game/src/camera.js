// One pinhole camera, two mounts: a chase view behind the tail and a cockpit view just over the
// glareshield. Everything the renderer draws goes through project(), so the horizon, the ground and
// the instruments all agree on where the world is.

import { CAMERA } from './config.js';

const norm = (v) => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const scale = (v, k) => ({ x: v.x * k, y: v.y * k, z: v.z * k });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** The aircraft's own axes: forward along the nose, right over the right wing, up through the fin. */
export function aircraftAxes(state) {
  const cp = Math.cos(state.pitch);
  const forward = { x: Math.sin(state.yaw) * cp, y: Math.sin(state.pitch), z: Math.cos(state.yaw) * cp };
  const right0 = { x: Math.cos(state.yaw), y: 0, z: -Math.sin(state.yaw) };
  const up0 = norm(cross(forward, right0));
  const cr = Math.cos(state.roll);
  const sr = Math.sin(state.roll);
  const right = norm(add(scale(right0, cr), scale(up0, sr)));
  const up = norm(add(scale(up0, cr), scale(right0, -sr)));
  return { forward, right, up };
}

/**
 * Build the camera for this frame. `mode` is 'chase' or 'cockpit'; the cockpit sits on the
 * glareshield and takes the aircraft's full attitude, the chase camera lags the roll a little so the
 * horizon stays readable while banking.
 */
export function makeCamera(state, mode, width, height) {
  const axes = aircraftAxes(state);
  const fovRad = (CAMERA.fov * Math.PI) / 180;
  const focal = height / 2 / Math.tan(fovRad / 2);

  let pos;
  let look;
  let roll;
  if (mode === 'cockpit') {
    pos = add(add(state, scale(axes.up, CAMERA.cockpitUp)), scale(axes.forward, CAMERA.cockpitForward));
    look = add(pos, axes.forward);
    roll = state.roll;
  } else {
    const back = CAMERA.chaseBack;
    const up = CAMERA.chaseUp;
    pos = add(add(state, scale(axes.forward, -back)), scale(axes.up, up));
    // Look at a point ahead of the aircraft, not at the aircraft itself: the horizon then sits
    // where the pilot's eyes would put it.
    const aim = add(add(state, scale(axes.forward, CAMERA.chaseLook)), scale(axes.up, 3.2));
    look = aim;
    roll = state.roll * 0.55;
  }

  const forward = norm(sub(look, pos));
  const right0 = norm(cross({ x: 0, y: 1, z: 0 }, forward));
  const up0 = norm(cross(forward, right0));
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const right = add(scale(right0, cr), scale(up0, sr));
  const up = add(scale(up0, cr), scale(right0, -sr));

  return { pos, forward, right, up, focal, width, height, mode };
}

/**
 * Project a world point. Returns null when it is behind the near plane, otherwise the screen
 * position and the depth (metres in front of the camera).
 */
export function project(cam, p) {
  const dx = p.x - cam.pos.x;
  const dy = p.y - cam.pos.y;
  const dz = p.z - cam.pos.z;
  const z = dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z;
  if (z <= CAMERA.near) return null;
  const x = dx * cam.right.x + dy * cam.right.y + dz * cam.right.z;
  const y = dx * cam.up.x + dy * cam.up.y + dz * cam.up.z;
  const k = cam.focal / z;
  return { x: cam.width / 2 + x * k, y: cam.height / 2 - y * k, z, k };
}

/** The same projection for a direction, used to place the sun and the horizon band. */
export function projectDir(cam, d, dist = 9000) {
  return project(cam, {
    x: cam.pos.x + d.x * dist,
    y: cam.pos.y + d.y * dist,
    z: cam.pos.z + d.z * dist,
  });
}

export const distanceTo = (cam, p) => Math.hypot(p.x - cam.pos.x, p.y - cam.pos.y, p.z - cam.pos.z);

/** Turn a local point on the aircraft into a world point. */
export function localToWorld(state, axes, lx, ly, lz) {
  return {
    x: state.x + axes.right.x * lx + axes.up.x * ly + axes.forward.x * lz,
    y: state.y + axes.right.y * lx + axes.up.y * ly + axes.forward.y * lz,
    z: state.z + axes.right.z * lx + axes.up.z * ly + axes.forward.z * lz,
  };
}
