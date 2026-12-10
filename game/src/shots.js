// The screenshot scenes behind ?shot=start|play|return|end. Each one plays the
// real rules forward from a fresh world for a fixed policy, so the frame is
// what a short game really looks like and the same seed always gives the same
// frame. The autopilot walks with a breadth-first search: it fetches gear in
// its region, then follows the quest's clue to the target, and after the quest
// is done it turns back for the trailhead — through a pass that has changed.
import { GRID, SPINE_Y, TILES } from './config.js';
import { itemAt, monsterAt, passableForPlayer, questTargetPos } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * The first step of a breadth-first path from (sx, sy) to any cell passing
 * `isGoal`, through cells passing `passable`. Monsters block the way: to
 * fight one, the caller bumps into it instead.
 */
function bfsStep(state, regionIndex, sx, sy, isGoal, passable) {
  const seen = new Set([`${sx},${sy}`]);
  const queue = [[sx, sy, null]];
  while (queue.length > 0) {
    const [x, y, first] = queue.shift();
    if (first !== null && isGoal(x, y)) return first;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= GRID.width || ny >= GRID.height) continue;
      if (seen.has(`${nx},${ny}`)) continue;
      if (!passable(nx, ny)) continue;
      seen.add(`${nx},${ny}`);
      queue.push([nx, ny, first ?? [dx, dy]]);
    }
  }
  return null;
}

function liveMonsters(state, regionIndex) {
  return state.regions[regionIndex].monsters.filter((m) => m.hp > 0);
}

function adjacentMonster(state) {
  const player = state.player;
  for (const monster of liveMonsters(state, player.region)) {
    if (Math.max(Math.abs(monster.x - player.x), Math.abs(monster.y - player.y)) <= 1) return monster;
  }
  return null;
}

function passableForWalk(state, regionIndex) {
  return (x, y) => passableForPlayer(state, regionIndex, x, y) && !monsterAt(state, regionIndex, x, y);
}

/** One autopilot turn toward the quest, then back home. Returns false when done. */
function questTurn(world) {
  const { state, step } = world;
  const player = state.player;
  if (state.over) return false;
  if (player.hp <= 8 && player.herbs > 0) {
    step({ type: 'herb' });
    return true;
  }
  const foe = adjacentMonster(state);
  if (foe) {
    step({ type: 'move', dx: Math.sign(foe.x - player.x), dy: Math.sign(foe.y - player.y) });
    return true;
  }
  const region = state.regions[player.region];
  const passable = passableForWalk(state, player.region);
  let goal = null;
  if (!state.questDone) {
    // Fetch the gear in this region first; gear shapes every later decision.
    const item = region.items[0];
    if (item) goal = (x, y) => x === item.x && y === item.y;
    else if (player.region === state.targetRegion) {
      const target = questTargetPos(state);
      if (!target) return false;
      if (target.monster) goal = (x, y) => Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) <= 1;
      else goal = (x, y) => x === target.x && y === target.y;
    } else if (player.region < state.targetRegion) {
      goal = (x, y) => x === GRID.width - 1 && y === SPINE_Y;
    } else {
      goal = (x, y) => x === 0 && y === SPINE_Y;
    }
  } else if (player.region === 0) {
    goal = (x, y) => x === 3 && y === SPINE_Y;
  } else {
    goal = (x, y) => x === 0 && y === SPINE_Y;
  }
  const next = bfsStep(state, player.region, player.x, player.y, goal, passable);
  if (next) {
    step({ type: 'move', dx: next[0], dy: next[1] });
    return true;
  }
  // No path (a monster sits on the goal's approach): bump the nearest foe.
  const near = liveMonsters(state, player.region)
    .sort((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) - (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)))[0];
  if (near) {
    step({ type: 'move', dx: Math.sign(near.x - player.x), dy: Math.sign(near.y - player.y) });
    return true;
  }
  step({ type: 'wait' });
  return true;
}

/** Play until the player stands beside an ordinary monster: a real choice. */
function stagePlay(world) {
  for (let turn = 0; turn < 600 && !world.state.over; turn += 1) {
    if (turn >= 5) {
      const foe = adjacentMonster(world.state);
      if (foe && !foe.boss && world.state.player.hp > 10) return true;
    }
    questTurn(world);
  }
  return false;
}

/** Play the quest through, then turn back into a pass that has changed. */
function stageReturn(world) {
  for (let turn = 0; turn < 6000 && !world.state.over; turn += 1) {
    questTurn(world);
    const { state } = world;
    if (state.questDone && state.player.region < state.targetRegion && state.regions[state.player.region].changed) {
      // A few steps into the changed region, so the log and the map both show it.
      for (let n = 0; n < 3 && !state.over; n += 1) questTurn(world);
      return true;
    }
  }
  return false;
}

/** Play recklessly — straight at the nearest monster, never healing — until death. */
function stageDeath(world) {
  const { state, step } = world;
  for (let turn = 0; turn < 6000 && !state.over; turn += 1) {
    const player = state.player;
    const foes = liveMonsters(state, player.region);
    const foe = adjacentMonster(state);
    if (foe) {
      step({ type: 'move', dx: Math.sign(foe.x - player.x), dy: Math.sign(foe.y - player.y) });
      continue;
    }
    const passable = passableForWalk(state, player.region);
    let goal = null;
    if (foes.length > 0) {
      const near = foes.sort((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) - (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)))[0];
      goal = (x, y) => Math.max(Math.abs(x - near.x), Math.abs(y - near.y)) <= 1;
    } else if (player.region < 8) {
      goal = (x, y) => x === GRID.width - 1 && y === SPINE_Y;
    } else {
      goal = (x, y) => x === 0 && y === SPINE_Y;
    }
    const next = bfsStep(state, player.region, player.x, player.y, goal, passable);
    if (next) step({ type: 'move', dx: next[0], dy: next[1] });
    else step({ type: 'wait' });
  }
  return state.over && state.outcome === 'dead';
}

/**
 * Set `world` to the named scene (start, play, return or end; any other name
 * is start) and return the screen to draw over it.
 */
export function stageShot(name, world) {
  world.reset();
  if (name === 'play') {
    stagePlay(world);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'return') {
    stageReturn(world);
    return { screen: SCREEN_PLAY };
  }
  if (name === 'end') {
    stageDeath(world);
    return { screen: SCREEN_OVER };
  }
  return { screen: SCREEN_TITLE };
}
