// Keyboard and mouse, turned into the object the world steps with.
//
// The world reads the human every step through six calls: moveVector for
// where to run, sprintHeld for Shift, passPressed and shootPressed as
// one-shot edges (Space and X), clickPoint for a pass aimed at the pitch,
// and takeActions for the menu keys (confirm, pause, mute). Edges are
// consumed when read, so holding a key never fires twice and a press made
// on a menu screen does not leak into the match.
//
// A click does two jobs at once: it confirms on the title and full-time
// screens (the same as Space or Enter), and during play it aims a pass at
// the clicked spot on the pitch. The click is converted from screen pixels
// to pitch pixels with the same fit-and-centre transform the renderer uses,
// so the pass lands where the player pointed.

import { FIELD, PITCH } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;

const MOVE_KEYS = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

/** Keys whose browser default (scrolling, button activation) we suppress. */
const SWALLOWED = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

export function createInput(canvas) {
  // Keys held down right now, by code.
  const held = new Set();
  // One-shot edges, set on keydown and cleared when the world reads them.
  let passEdge = false;
  let shootEdge = false;
  // Menu actions waiting to be collected by takeActions.
  let pendingActions = 0;
  // The last clicked spot on the pitch, in pitch pixels, or null.
  let clickedPoint = null;

  function pressConfirm() {
    pendingActions |= ACTION_CONFIRM;
  }

  function onKeyDown(event) {
    const code = event.code;
    if (SWALLOWED.has(code)) event.preventDefault();
    if (event.repeat) return;
    held.add(code);
    if (code === 'Space') {
      passEdge = true;
      pressConfirm();
    } else if (code === 'Enter') {
      pressConfirm();
    } else if (code === 'KeyX') {
      shootEdge = true;
    } else if (code === 'KeyP') {
      pendingActions |= ACTION_PAUSE;
    } else if (code === 'KeyM') {
      pendingActions |= ACTION_MUTE;
    }
  }

  function onKeyUp(event) {
    held.delete(event.code);
  }

  function onBlur() {
    // A tab switch mid-match must not leave a key stuck down.
    held.clear();
  }

  /** Turn a pointer position on the canvas into pitch coordinates. */
  function toPitch(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    // Canvas pixels are device pixels; client pixels are CSS pixels.
    const devX = (clientX - rect.left) * (canvas.width / rect.width);
    const devY = (clientY - rect.top) * (canvas.height / rect.height);
    // The same fit-and-centre transform the renderer paints with.
    const scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
    const offsetX = (canvas.width - FIELD.width * scale) / 2;
    const offsetY = (canvas.height - FIELD.height * scale) / 2;
    return {
      x: (devX - offsetX) / scale,
      y: (devY - offsetY) / scale,
    };
  }

  function onPointerDown(event) {
    pressConfirm();
    const point = toPitch(event.clientX, event.clientY);
    // Only a click on the pitch aims a pass; a click in the stands just confirms.
    if (point && point.x >= PITCH.left && point.x <= PITCH.right && point.y >= PITCH.top && point.y <= PITCH.bottom) {
      clickedPoint = point;
    }
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointerdown', onPointerDown);

  return {
    /** Where the human wants to run, as a unit vector, or {0,0} at rest. */
    moveVector() {
      let x = 0;
      let y = 0;
      for (const code of held) {
        const dir = MOVE_KEYS[code];
        if (dir) {
          x += dir.x;
          y += dir.y;
        }
      }
      if (x === 0 && y === 0) return { x: 0, y: 0 };
      const len = Math.hypot(x, y);
      return { x: x / len, y: y / len };
    },

    /** Either Shift key held down. */
    sprintHeld() {
      return held.has('ShiftLeft') || held.has('ShiftRight');
    },

    /** True once per Space press, then consumed. */
    passPressed() {
      const pressed = passEdge;
      passEdge = false;
      return pressed;
    },

    /** True once per X press, then consumed. */
    shootPressed() {
      const pressed = shootEdge;
      shootEdge = false;
      return pressed;
    },

    /** The last clicked spot on the pitch, then consumed, or null. */
    clickPoint() {
      const point = clickedPoint;
      clickedPoint = null;
      return point;
    },

    /** Menu actions pressed since the last call, as a bitmask, then consumed. */
    takeActions() {
      const actions = pendingActions;
      pendingActions = 0;
      return actions;
    },
  };
}
