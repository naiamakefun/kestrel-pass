// Keyboard and mouse, and nothing else: no gamepad, no touch gestures. The aircraft reads held keys
// through `held`; the cards and one-shot commands (gear, flaps, camera, drop, pause) arrive once
// through `take()` so a key held down cannot fire twice.

export function createInput(canvas) {
  const held = {
    throttleUp: false,
    throttleDown: false,
    pitchUp: false,
    pitchDown: false,
    rollLeft: false,
    rollRight: false,
    brake: false,
  };
  const once = [];
  const clicks = [];

  const KEYMAP = {
    KeyW: 'throttleUp',
    KeyS: 'throttleDown',
    ArrowUp: 'pitchDown',
    ArrowDown: 'pitchUp',
    ArrowLeft: 'rollLeft',
    ArrowRight: 'rollRight',
    KeyX: 'brake',
  };
  const ONCE = {
    KeyG: 'gear',
    KeyF: 'flaps',
    KeyC: 'camera',
    KeyP: 'pause',
    Space: 'drop',
    Enter: 'confirm',
    KeyR: 'restart',
    Escape: 'back',
    Digit1: 'select0',
    Digit2: 'select1',
    Digit3: 'select2',
    ArrowLeft2: null,
  };

  window.addEventListener('keydown', (e) => {
    if (KEYMAP[e.code]) {
      held[KEYMAP[e.code]] = true;
      e.preventDefault();
      return;
    }
    if (ONCE[e.code]) {
      if (!e.repeat) once.push(ONCE[e.code]);
      e.preventDefault();
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      // The roster uses the same arrows that roll the aircraft; main.js decides which it means.
      if (!e.repeat) once.push(e.code === 'ArrowLeft' ? 'navLeft' : 'navRight');
    }
  });
  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code]) held[KEYMAP[e.code]] = false;
  });
  window.addEventListener('blur', () => {
    for (const k of Object.keys(held)) held[k] = false;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    clicks.push({ x: e.clientX - r.left, y: e.clientY - r.top });
  });

  return {
    held,
    take() {
      const list = once.splice(0, once.length);
      return list;
    },
    takeClicks() {
      return clicks.splice(0, clicks.length);
    },
    release() {
      for (const k of Object.keys(held)) held[k] = false;
    },
  };
}

/** A stand-in input for the screenshot scripts: the state is set directly, never typed. */
export function scriptedInput(overrides = {}) {
  const held = {
    throttleUp: false,
    throttleDown: false,
    pitchUp: false,
    pitchDown: false,
    rollLeft: false,
    rollRight: false,
    brake: false,
  };
  return {
    held: Object.assign(held, overrides),
    take: () => [],
    takeClicks: () => [],
    release() {},
  };
}
