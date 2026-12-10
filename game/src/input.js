// Keyboard input. Held keys are not repeated by us: every non-repeat keydown
// is one turn, queued in order, so a press between two frames is never lost
// and never counted twice. One-shot presses (start, pause, use an item) are
// queued as bit flags and taken once by the loop.
import { EVENT_OVER } from './world.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_NEW_SEED = 8;
export const ACTION_TORCH = 16;
export const ACTION_HERB = 32;
export const ACTION_HORN = 64;

const MOVES = new Map([
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['KeyW', [0, -1]],
  ['KeyS', [0, 1]],
  ['KeyA', [-1, 0]],
  ['KeyD', [1, 0]],
  ['KeyH', [-1, 0]],
  ['KeyJ', [0, 1]],
  ['KeyK', [0, -1]],
  ['KeyL', [1, 0]],
]);

const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(target) {
  const moves = [];
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyE') {
      // E eats a herb; H stays vi-style left.
      if (!event.repeat) actions |= ACTION_HERB;
    } else if (MOVES.has(event.code)) {
      if (!event.repeat) moves.push(MOVES.get(event.code));
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (event.code === 'KeyR') {
      if (!event.repeat) actions |= ACTION_RESTART;
    } else if (event.code === 'KeyN') {
      if (!event.repeat) actions |= ACTION_NEW_SEED;
    } else if (event.code === 'KeyF') {
      if (!event.repeat) actions |= ACTION_TORCH;
    } else if (event.code === 'KeyB') {
      if (!event.repeat) actions |= ACTION_HORN;
    } else if (event.code === 'Period') {
      if (!event.repeat) moves.push([0, 0]); // wait a turn
    } else return;
    event.preventDefault();
  });
  // A key released while the tab is hidden never sends keyup: drop the queue on blur.
  window.addEventListener('blur', () => {
    moves.length = 0;
  });

  return {
    /** The next queued move ([dx, dy]) or null. */
    takeMove() {
      return moves.shift() ?? null;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}

// Re-exported so main.js reads event flags from one place.
export { EVENT_OVER };
