// Boot and the one loop: one keypress is one turn, and the world advances only
// on a turn, so the game is a quiet board until the player acts. The renderer
// paints after every turn and on every screen change.
//
// ?seed=N fixes the pass, the quest and the clue. ?shot=start|play|return|end
// (with &seed=N) stages that scene instead of running the loop, paints it
// twice and sets window.__shotReady for a screenshot.
import { createWorld, EVENT_OVER } from './world.js';
import {
  ACTION_CONFIRM,
  ACTION_HERB,
  ACTION_HORN,
  ACTION_NEW_SEED,
  ACTION_PAUSE,
  ACTION_RESTART,
  ACTION_TORCH,
  createInput,
} from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('map');
const status = document.getElementById('status');
const els = {
  seed: document.getElementById('seed'),
  region: document.getElementById('region'),
  hp: document.getElementById('hp'),
  turns: document.getElementById('turns'),
  questName: document.getElementById('questName'),
  questGoal: document.getElementById('questGoal'),
  clue: document.getElementById('clue'),
  gear: document.getElementById('gear'),
  hint: document.getElementById('hint'),
  log: document.getElementById('log'),
  overlay: document.getElementById('overlay'),
};
const world = createWorld(seed);
const renderer = createRenderer(canvas, els);

function announce(message) {
  status.textContent = message;
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;

  function startGame() {
    world.reset();
    screen = SCREEN_PLAY;
    announce(`开始。种子 ${world.state.seed}，任务：${world.state.quest.name}。`);
  }

  function endGame() {
    screen = SCREEN_OVER;
    const outcome = world.state.outcome === 'win' ? '胜利' : '死亡';
    announce(`终局：${outcome}。${world.state.turns} 回合，击杀 ${world.state.kills}。`);
  }

  function frame() {
    requestAnimationFrame(frame);
    const actions = input.takeActions();
    if (actions & ACTION_RESTART) {
      startGame();
    } else if (actions & ACTION_NEW_SEED) {
      const fresh = createWorld(Math.floor(Math.random() * 4294967296));
      for (const key of Object.keys(world.state)) delete world.state[key];
      Object.assign(world.state, fresh.state);
      screen = SCREEN_TITLE;
    } else if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      startGame();
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('已暂停。');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('继续。');
    }
    if (screen === SCREEN_PLAY) {
      const move = input.takeMove();
      if (move) {
        const events = world.step({ type: 'move', dx: move[0], dy: move[1] });
        if (events & EVENT_OVER) endGame();
      } else if (actions & ACTION_TORCH) {
        world.step({ type: 'torch' });
        if (world.state.over) endGame();
      } else if (actions & ACTION_HERB) {
        world.step({ type: 'herb' });
        if (world.state.over) endGame();
      } else if (actions & ACTION_HORN) {
        world.step({ type: 'horn' });
        if (world.state.over) endGame();
      }
    }
    renderer.draw(world.state, screen);
  }

  announce('山在召唤。按空格开始。');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
