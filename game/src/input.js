// Keyboard and pointer input. Held keys give a steering direction; one-shot
// presses (pass, shoot, start, pause) are queued as bit flags and taken once
// by the loop, so a press between two frames is never lost or counted twice.
// A mouse click passes toward the clicked spot (or to the teammate near it).

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const PASS = new Set(['Space', 'KeyZ', 'KeyJ']);
const SHOOT = new Set(['KeyX', 'KeyK']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUTE = new Set(['KeyM']);

export function createInput(target) {
  const held = new Set();
  let actions = 0;
  let passQueued = false;
  let shootQueued = false;
  let click = null;

  function keyDown(event) {
    if (UP.has(event.code) || DOWN.has(event.code) || LEFT.has(event.code) || RIGHT.has(event.code)) {
      held.add(event.code);
    } else if (PASS.has(event.code)) {
      if (!event.repeat) {
        passQueued = true;
        // Space is also the "kick off / play again" key on the title and
        // full-time screens, so it counts as a confirm too; the loop
        // ignores confirms while a match is in play.
        actions |= ACTION_CONFIRM;
      }
    } else if (SHOOT.has(event.code)) {
      if (!event.repeat) shootQueued = true;
    } else if (SPRINT.has(event.code)) {
      held.add(event.code);
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else {
      return;
    }
    event.preventDefault();
  }

  function keyUp(event) {
    held.delete(event.code);
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  // A key released while the tab is hidden never sends keyup: let go on blur.
  window.addEventListener('blur', () => held.clear());
  target.addEventListener('pointerdown', (event) => {
    const rect = target.getBoundingClientRect();
    click = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    passQueued = true;
    actions |= ACTION_CONFIRM;
  });

  const has = (set) => [...set].some((code) => held.has(code));

  return {
    /** A normalised steering vector from the held movement keys. */
    moveVector() {
      const x = (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0);
      const y = (has(DOWN) ? 1 : 0) - (has(UP) ? 1 : 0);
      const len = Math.hypot(x, y);
      return len > 0 ? { x: x / len, y: y / len } : { x: 0, y: 0 };
    },
    sprintHeld() {
      return has(SPRINT);
    },
    passPressed() {
      const queued = passQueued;
      passQueued = false;
      return queued;
    },
    shootPressed() {
      const queued = shootQueued;
      shootQueued = false;
      return queued;
    },
    /** The last click point in the canvas's own pixels, if a click queued a pass. */
    clickPoint() {
      const point = click;
      click = null;
      return point;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
