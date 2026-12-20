// Every tuning number, colour and layout size of Kestrel Pass in one place. The world is in metres
// and the HUD in CSS pixels; the renderer scales one to the other, so no rule below depends on the
// window size. Sizes marked `ui` are re-derived from the canvas size in hud.js.

export const WORLD = {
  size: 9600,        // metres across the terrain mesh (x and z)
  cells: 96,         // quads per side; the mesh is built once at boot
  water: -12,        // the lake and the river sit at this altitude
  fieldElevation: 0, // the runway's plateau is at y = 0
  seed: 20261220,
};

/** The simulation's fixed step, in seconds: the flight model never sees the display's frame rate. */
export const STEP = 1 / 60;

export const AIRPORT = {
  x: 0,
  z: 0,
  heading: 0,          // the runway runs along +z, so its heading is 360
  length: 960,
  width: 26,
  shoulder: 5,
  plateau: 620,        // flat ground within this radius of the field
  fieldElevation: WORLD.fieldElevation, // the plateau's altitude, for anything that stands on it
};

export const AIRCRAFT = {
  name: 'Kestrel KR-4',
  span: 11.2,
  length: 7.4,
  maxSpeed: 82,        // m/s, level flight at full throttle
  minSpeed: 24,        // stall
  cruiseThrottle: 0.62,
  rollRate: 2.05,      // rad/s at full stick
  maxRoll: 1.05,
  pitchRate: 0.62,
  maxPitch: 0.52,
  turnGain: 0.94,
  thrustAccel: 9.4,
  drag: 0.0125,
  fuelCapacity: 118,   // litres
  fuelBurnIdle: 0.055, // litres a second at idle
  fuelBurnFull: 0.52,  // litres a second at full throttle
  gearDrag: 0.9,
  flapLift: 0.35,
  damageLimit: 100,
};

export const CAMERA = {
  chaseBack: 21,      // metres behind the aircraft
  chaseUp: 6.4,
  chaseLook: 74,      // metres ahead of the aircraft the camera looks at
  cockpitForward: 2.1,
  cockpitUp: 1.15,
  fov: 62,            // vertical field of view, degrees
  near: 2.5,
};

export const MISSION = {
  ringRadius: 58,
  ringScore: 120,
  dropScore: 150,
  dropRadius: 34,
  landScore: 220,
  hardLandingVspd: 4.2,   // m/s of sink that costs a gear leg
  touchdownVspd: 1.1,
};

export const PALETTE = {
  skyTop: '#1d3a6b',
  skyMid: '#4d7fb5',
  skyHorizon: '#c9d8e4',
  haze: '#b9cbd9',
  sun: '#fff3d0',
  water: '#2d6f86',
  waterDeep: '#1d5168',
  grass: '#4f7340',
  grassDry: '#7d8b4c',
  rock: '#6d675e',
  rockDark: '#4a453f',
  snow: '#e8eef2',
  sand: '#b8a882',
  road: '#6b6355',
  asphalt: '#3a3d42',
  asphaltEdge: '#585c62',
  runwayPaint: '#eef0ee',
  ring: '#f6c453',
  ringDone: '#6fe0a8',
  ringWarn: '#f08a4b',
  smoke: '#e8e4dc',
  panel: '#1a1d22',
  panelFace: '#22262c',
  panelEdge: '#3c424b',
  glass: '#0d1116',
  text: '#eef2f6',
  muted: '#93a0ae',
  accent: '#7fd3f7',
  warn: '#f0a04b',
  danger: '#e0554b',
  good: '#6fe0a8',
};

export const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Where the best score of each mission is kept between visits (this browser only). */
export const BEST_KEY = 'kestrel-pass.best.v1';

/** Controls, as the title screen prints them. */
export const CONTROLS = [
  ['W / S', 'throttle up / down'],
  ['↑ / ↓', 'pitch down / up'],
  ['← / →', 'roll left / right'],
  ['SPACE', 'release cargo (drop zones)'],
  ['G', 'landing gear'],
  ['F', 'flaps'],
  ['C', 'camera: chase / cockpit'],
  ['X', 'airbrake'],
  ['P', 'pause'],
];
